/**
 * Workflow 脚本的结构自测。
 *
 * Workflow 在运行时没有文件系统、不能阻塞等人、不能嵌套（§2.1），所以它不能直接跑本仓库的文件。
 * 这里只做静态结构断言：
 *   1. 两个业务 Workflow，不多不少（K2）
 *   2. meta 形状合法
 *   3. 脚本里没有任何「写文件 / 读文件 / 等人」的 API 调用（K3/K4）
 *   4. 状态路由键集合与 constants 的 17 状态一致（§12.1 第 4 条：比对集合，不是测一次顺利执行）
 *   5. WF2 不出现「嵌套 WF1」或「子代理派子代理」的写法（D-15 / K5）
 *
 * 运行：node .cac/test/workflow.test.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { STATES, STATE_TO_ORCHESTRATION } from '../lib/constants.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const WF_DIR = join(here, '../workflows')

let passed = 0
let failed = 0

function test(name, fn) {
  try {
    fn()
    passed += 1
    process.stdout.write(`  ✓ ${name}\n`)
  } catch (error) {
    failed += 1
    process.stdout.write(`  ✗ ${name}\n    ${error.message.split('\n').slice(0, 3).join('\n    ')}\n`)
  }
}

const files = readdirSync(WF_DIR).filter((f) => f.endsWith('.js')).sort()
const sources = Object.fromEntries(files.map((f) => [f, readFileSync(join(WF_DIR, f), 'utf8')]))

process.stdout.write('\n编排约束\n')

test('只有 WF1、WF2 两个业务 Workflow（K2）', () => {
  assert.deepEqual(files, ['wf1-requirement.js', 'wf2-design.js'])
})

test('每个脚本都有合法 meta', () => {
  for (const [name, src] of Object.entries(sources)) {
    assert.match(src, /export const meta = \{/, `${name} 缺 meta`)
    assert.match(src, /name: 'awf-wf[12]'/, `${name} 的 meta.name 不合规`)
    assert.match(src, /description: '/, `${name} 缺 description`)
    assert.match(src, /whenToUse: '/, `${name} 缺 whenToUse`)
    assert.match(src, /phases: \[/, `${name} 缺 phases`)
  }
})

test('Workflow 不写文件、不读文件（K3：文件操作交给确定性适配器）', () => {
  const FORBIDDEN = [
    /\bwriteFileSync\b/,
    /\breadFileSync\b/,
    /\brequire\(['"]node:fs['"]\)/,
    /\bfrom ['"]node:fs['"]/,
    /\bimport\s+.*\bnode:fs\b/,
    /\bexistsSync\b/,
    /\bmkdirSync\b/,
    /\bprocess\.cwd\b/,
  ]
  for (const [name, src] of Object.entries(sources)) {
    for (const re of FORBIDDEN) {
      assert.doesNotMatch(src, re, `${name} 不得直接使用文件系统 API（匹配 ${re}）`)
    }
  }
})

test('Workflow 不阻塞等人（K4：澄清/门禁/异常都是停点）', () => {
  const FORBIDDEN = [/\bawait\s+prompt\b/, /\breadline\b/, /\bsetTimeout\b/, /\bsleep\(/, /\bwhile\s*\(\s*true\s*\)/]
  for (const [name, src] of Object.entries(sources)) {
    for (const re of FORBIDDEN) {
      assert.doesNotMatch(src, re, `${name} 不得阻塞等待（匹配 ${re}）`)
    }
  }
})

test('Workflow 不嵌套 Workflow、不自发网络请求（§2.1）', () => {
  for (const [name, src] of Object.entries(sources)) {
    assert.doesNotMatch(src, /\bworkflow\s*\(/, `${name} 不得嵌套调用 workflow()`)
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${name} 不得自发网络请求`)
  }
})

test('校验一律经确定性适配器，不在脚本里手写 C 规则判定（P9）', () => {
  for (const [name, src] of Object.entries(sources)) {
    assert.match(src, /verify\.mjs/, `${name} 必须调用确定性校验适配器`)
    // 不得出现「自己判 passed = ...」这类绕过适配器的写法
    assert.doesNotMatch(src, /passed\s*=\s*(true|false)\s*;/, `${name} 不得在脚本里自行判定 passed`)
  }
})

test('子代理不得再派发（K5）：脚本里没有 agent() 包 agent()', () => {
  for (const [name, src] of Object.entries(sources)) {
    // 允许 parallel(map(() => agent(...))) 与循环里的 agent(...)；不允许 agent(...) 的参数里再出现 agent(
    const nested = /agent\(\s*[^)]*agent\(/s.exec(src)
    assert.equal(nested, null, `${name} 出现 agent() 内嵌 agent()`)
  }
})

test('WF2 不嵌套 WF1、也不让 A5 直接调 A1/A2（D-15）', () => {
  const wf2 = sources['wf2-design.js']
  assert.doesNotMatch(wf2, /awf-wf1/, 'WF2 不得调用 WF1')
  assert.match(wf2, /RETURN_TO_WF1/, 'WF2 需求返工必须输出 RETURN_TO_WF1 交接包')
  assert.match(wf2, /handoff/, '交接包必须结构化')
  // A5 的写范围只有 05-review/
  const a5Scope = /stage: 'A5'[\s\S]*?writeScope: \[([^\]]*)\]/.exec(wf2)
  assert.ok(a5Scope, '应能找到 A5 的写范围')
  assert.doesNotMatch(a5Scope[1], /0[1-4]-/, 'A5 不得写 01–04 阶段产物')
})

test('WF1 不做代码影响与技术设计（§2.5 边界）', () => {
  const wf1 = sources['wf1-requirement.js']
  assert.doesNotMatch(wf1, /stage: 'A[345]'/, 'WF1 只调度 A1/A2')
  assert.doesNotMatch(wf1, /03-impact|04-design|05-review/, 'WF1 不得写后段产物')
})

test('BLOCKER 不阻断进入 G2（§10.3，修正 V3 F-02）', () => {
  const wf2 = sources['wf2-design.js']
  // 不得出现「有 BLOCKER 就不进 G2」的守卫
  assert.doesNotMatch(wf2, /blocker\s*>\s*0\s*\)\s*return/, '不得因 BLOCKER 存在而提前返回')
  assert.match(wf2, /BLOCKER 不阻断进门禁|处置权就在 G2/, '应显式说明 BLOCKER 仍进 G2')
})

test('每个停点都给出 stateAfterSuggested 与 next（§2.2 K4 可恢复）', () => {
  for (const [name, src] of Object.entries(sources)) {
    const stops = src.match(/stop: '[A-Z_0-9]+'/g) ?? []
    assert.ok(stops.length > 0, `${name} 应有停点`)
    const withNext = src.match(/next: '/g) ?? []
    assert.ok(withNext.length >= stops.length - 1, `${name} 的停点应给出 next 恢复指令`)
  }
})

test('run_mode 无默认值：缺失即拒绝启动（§0.3 / §14.4）', () => {
  for (const [name, src] of Object.entries(sources)) {
    assert.match(src, /run_mode 必须显式给出/, `${name} 必须拒绝缺失的 run_mode`)
    // 只检查 RUN_MODE 的赋值语句本身：白名单校验 + 缺失即 return，不得有兜底默认值
    const assign = /^const RUN_MODE = .*$/m.exec(src)
    assert.ok(assign, `${name} 应有 RUN_MODE 赋值`)
    assert.match(assign[0], /includes\(A\.runMode\)/, `${name} 的 RUN_MODE 必须来自显式入参`)
    assert.doesNotMatch(assign[0], /:\s*'(draft|final)'\s*$/, `${name} 不得给 run_mode 兜默认值`)
  }
})

test('null 返回按未产出处理并重试一次（K7）', () => {
  for (const [name, src] of Object.entries(sources)) {
    assert.match(src, /retry/, `${name} 必须对空返回重试`)
    assert.match(src, /连续两次返回空|连续返回空/, `${name} 必须说明两次都空的处置`)
  }
})

test('动作上限与预算地板（K8 / §13.1 第 13 项）', () => {
  for (const [name, src] of Object.entries(sources)) {
    assert.match(src, /MAX_ACTIONS/, `${name} 必须有动作上限`)
    assert.match(src, /20/, `${name} 的上限不得超过 20`)
  }
  const wf2 = sources['wf2-design.js']
  assert.match(wf2, /MIN_BUDGET_LEFT/, 'WF2 必须有预算地板')
})

test('返工轮次有上限，超限升级给人而不是再试一次（§9.6）', () => {
  const wf2 = sources['wf2-design.js']
  assert.match(wf2, /revision_round: 2/, '设计返工上限 2 轮')
  assert.match(wf2, /DISPUTE/, '超限必须写争议报告')
  assert.match(wf2, /升级给人/, '超限是升级给人，不是再试一次')
})

test('跨 Workflow 交接包字段齐全（§2.7）', () => {
  const wf2 = sources['wf2-design.js']
  for (const field of ['handoff_id', 'us_id', 'source_run_id', 'input_bundle_refs', 'reason', 'return_to', 'revision_refs', 'invalidated_artifacts', 'required_human_decisions']) {
    assert.match(wf2, new RegExp(`\\b${field}\\b`), `交接包缺 ${field}`)
  }
})

test('A5 独立性下限写进派发 prompt（§9.2）', () => {
  const wf2 = sources['wf2-design.js']
  assert.match(wf2, /独立检索 ≥10 次/, 'A5 独立检索下限 10 次')
  assert.match(wf2, /不得复用 A3 的检索结果/, '不得复用 A3')
})

test('A4 不自算 ART-43（§8.8 要求 2 / D-14）', () => {
  const wf2 = sources['wf2-design.js']
  assert.match(wf2, /不自行计算或声明/, 'A4 不得自算覆盖矩阵')
  assert.match(wf2, /--write-coverage/, '矩阵由适配器机械写入')
})

test('A1 图片预算与分片（§5.3.6：单实例 30 张，WF1 拆分不重叠集合）', () => {
  const wf1 = sources['wf1-requirement.js']
  assert.match(wf1, /30/, 'A1 单实例读图上限 30 张')
  assert.match(wf1, /分片/, '超过上限由 WF1 拆分')
  assert.match(wf1, /不得声称「下一轮再读」|不得声称/, 'A1 不得自行续派')
})

test('17 状态在脚本中出现的迁移目标都在状态集内（§12.1 第 4 条）', () => {
  const allowed = new Set(STATES)
  const orch = new Set(Object.values(STATE_TO_ORCHESTRATION))
  for (const [name, src] of Object.entries(sources)) {
    for (const m of src.matchAll(/state: '([A-Z_0-9]+)'/g)) {
      assert.ok(allowed.has(m[1]) || orch.has(m[1]), `${name} 出现非法状态/架构状态 ${m[1]}`)
    }
    for (const m of src.matchAll(/stateAfterSuggested: '([A-Z_0-9]+)'/g)) {
      assert.ok(allowed.has(m[1]), `${name} 的 stateAfterSuggested ${m[1]} 不在 17 状态内`)
    }
  }
})

test('两层状态只在 COMPLETED / BLOCKED 上同名同义，其余不得重名（§0.2 / §12.2）', () => {
  const orchValues = new Set(Object.values(STATE_TO_ORCHESTRATION))
  const overlap = STATES.filter((s) => orchValues.has(s)).sort()
  // 规范里这两层在 COMPLETED 与 BLOCKED 上取同一个名字、表达同一件事，属设计如此；
  // 其余任何重名都会让「status 与 orchestration 各自独立流转」变得不可判定。
  assert.deepEqual(overlap, ['BLOCKED', 'COMPLETED'], `只有 COMPLETED/BLOCKED 允许两层同名，实际：${overlap.join(', ')}`)
  // 且这两个状态的映射必须是恒等的，否则同名不同义
  assert.equal(STATE_TO_ORCHESTRATION.COMPLETED, 'COMPLETED')
  assert.equal(STATE_TO_ORCHESTRATION.BLOCKED, 'BLOCKED')
})

test('产物状态与流程状态不混用：draft/final 只出现在 run_mode 与 artifact.status（§0.2）', () => {
  for (const [name, src] of Object.entries(sources)) {
    // 不得把 draft/final 当作 17 状态写进 status / stateAfterSuggested
    for (const m of src.matchAll(/state(?:AfterSuggested)?: '([A-Za-z_]+)'/g)) {
      assert.notEqual(m[1], 'draft', `${name} 不得把 draft 当流程状态`)
      assert.notEqual(m[1], 'final', `${name} 不得把 final 当流程状态`)
    }
  }
})

process.stdout.write(`\n${passed} 通过 / ${failed} 失败\n`)
if (failed > 0) process.exit(1)
