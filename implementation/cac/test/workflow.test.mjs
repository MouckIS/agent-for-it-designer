/**
 * AWF V6 Workflow 脚本结构自测（静态断言）。
 *
 * Workflow 在运行时没有文件系统、不能阻塞等人、不能嵌套，所以静态锁住：
 *   1. 两个业务 Workflow，meta 形状合法
 *   2. 不写文件 / 不阻塞 / 不得自派网络 / 不嵌套 agent()
 *   3. 18 状态与终态口径；无 run_mode / orchestration
 *   4. A1/A2 不停点问人；ART-26 渲染后才到 WAITING_G1
 *   5. WF2 入口 C28 B0 校验、派发预算记录、wf2_rework_round 上限与 TERMINATED + ART-53
 *   6. REBASELINE 交接包字段齐全；A5 恒单实例与独立检索
 *
 * 运行：node .cac/test/workflow.test.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { STATES, TERMINAL_STATES } from '../lib/constants.mjs'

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

process.stdout.write('\n编排约束（V6）\n')

test('只有 WF1、WF2 两个业务 Workflow', () => {
  assert.deepEqual(files, ['wf1-requirement.js', 'wf2-design.js'])
})

test('每个脚本都有合法 meta 且可被解析为异步函数体', () => {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  for (const [name, src] of Object.entries(sources)) {
    assert.match(src, /export const meta = \{/, `${name} 缺 meta`)
    assert.match(src, /name: 'awf-wf[12]'/, `${name} 的 meta.name 不合规`)
    assert.match(src, /description: '/, `${name} 缺 description`)
    assert.match(src, /whenToUse: '/, `${name} 缺 whenToUse`)
    assert.match(src, /phases: \[/, `${name} 缺 phases`)
    const body = src.replace(/^export const meta = \{/m, 'const meta = {')
    assert.doesNotThrow(() => new AsyncFunction('args', 'agent', 'parallel', 'budget', body), `${name} 语法错误`)
  }
})

test('Workflow 不写文件、不读文件（文件操作交给确定性适配器）', () => {
  const FORBIDDEN = [
    /\bwriteFileSync\b/, /\breadFileSync\b/, /\brequire\(['"]node:fs['"]\)/,
    /\bfrom ['"]node:fs['"]/, /\bimport\s+.*\bnode:fs\b/, /\bexistsSync\b/, /\bmkdirSync\b/, /\bprocess\.cwd\b/,
  ]
  for (const [name, src] of Object.entries(sources)) {
    for (const re of FORBIDDEN) assert.doesNotMatch(src, re, `${name} 不得直接使用文件系统 API（匹配 ${re}）`)
  }
})

test('Workflow 不阻塞等人（人工门禁是停点，不是等待循环）', () => {
  const FORBIDDEN = [/\bawait\s+prompt\b/, /\breadline\b/, /\bsetTimeout\b/, /\bsleep\(/, /\bwhile\s*\(\s*true\s*\)/]
  for (const [name, src] of Object.entries(sources)) {
    for (const re of FORBIDDEN) assert.doesNotMatch(src, re, `${name} 不得阻塞等待（匹配 ${re}）`)
  }
})

test('Workflow 不嵌套 Workflow、不自发网络请求', () => {
  for (const [name, src] of Object.entries(sources)) {
    assert.doesNotMatch(src, /\bworkflow\s*\(/, `${name} 不得嵌套调用 workflow()`)
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${name} 不得自发网络请求（取数归 fetch.mjs）`)
  }
})

test('校验与取数一律经确定性 CLI（verify.mjs / fetch.mjs / baseline.mjs / dispatch.mjs）', () => {
  assert.match(sources['wf1-requirement.js'], /verify\.mjs/)
  assert.match(sources['wf1-requirement.js'], /fetch\.mjs/)
  assert.match(sources['wf1-requirement.js'], /dispatch\.mjs/)
  assert.match(sources['wf2-design.js'], /verify\.mjs/)
  assert.match(sources['wf2-design.js'], /dispatch\.mjs/)
  for (const [name, src] of Object.entries(sources)) {
    assert.doesNotMatch(src, /passed\s*=\s*(true|false)\s*;/, `${name} 不得在脚本里自行判定 passed`)
  }
})

test('子代理不得再派发：脚本里没有 agent() 包 agent()', () => {
  for (const [name, src] of Object.entries(sources)) {
    const nested = /agent\(\s*[^)]*agent\(/s.exec(src)
    assert.equal(nested, null, `${name} 出现 agent() 内嵌 agent()`)
  }
})

test('V6：没有任何 run_mode / orchestration 逻辑', () => {
  for (const [name, src] of Object.entries(sources)) {
    assert.doesNotMatch(src, /\bRUN_MODE\b/, `${name} 不得再有 RUN_MODE`)
    assert.doesNotMatch(src, /A\.runMode/, `${name} 不得读取 args.runMode`)
    assert.doesNotMatch(src, /run_mode 必须显式给出/, `${name} 不得再要求 run_mode`)
    assert.doesNotMatch(src, /orchestration:/, `${name} 不得写 orchestration 字段`)
    assert.doesNotMatch(src, /COMPLETED_AUTO|RETURN_TO_WF1|PARTIALLY_APPROVED|WAITING_RUNTIME_EVIDENCE/, `${name} 仍含已删除的 V5 概念`)
  }
})

test('所有 state / stateAfterSuggested 都落在 18 状态集内，终态无出边', () => {
  const allowed = new Set(STATES)
  for (const [name, src] of Object.entries(sources)) {
    for (const m of src.matchAll(/state: '([A-Z_0-9]+)'/g)) {
      assert.ok(allowed.has(m[1]), `${name} 出现非法状态 ${m[1]}`)
    }
    for (const m of src.matchAll(/stateAfterSuggested: '([A-Z_0-9]+)'/g)) {
      assert.ok(allowed.has(m[1]), `${name} 的 stateAfterSuggested ${m[1]} 不在 18 状态内`)
    }
    for (const m of src.matchAll(/state(?:AfterSuggested)?: '(draft|final)'/g)) {
      assert.fail(`${name} 不得把 draft/final 当流程状态`)
    }
  }
  assert.deepEqual(TERMINAL_STATES, ['COMPLETED', 'TERMINATED'])
  assert.ok(sources['wf2-design.js'].includes("state: 'TERMINATED'"))
})

test('每个停点都给出 next（可恢复指令）', () => {
  for (const [name, src] of Object.entries(sources)) {
    const stops = src.match(/stop: '[A-Za-z_0-9]+'/g) ?? []
    assert.ok(stops.length > 0, `${name} 应有停点`)
    const nexts = src.match(/next: '/g) ?? []
    assert.ok(nexts.length >= stops.length - 1, `${name} 的停点应给出 next 恢复指令（stops=${stops.length}, next=${nexts.length}）`)
  }
})

test('WF1：A1/A2 不停点问人，问题写入 ART-26 并在 G1 回收', () => {
  const wf1 = sources['wf1-requirement.js']
  assert.match(wf1, /不中途停点问人|不停点问人/)
  assert.match(wf1, /ART-26/)
  assert.match(wf1, /answers/)
  assert.match(wf1, /--render-all|render-all/)
  assert.doesNotMatch(wf1, /stop: 'NEED_HUMAN'/, 'A1/A2 不得中途停下来问人')
  assert.doesNotMatch(wf1, /stop: 'WAITING_RUNTIME_EVIDENCE'/)
  assert.match(wf1, /WAITING_G1/)
  assert.doesNotMatch(wf1, /stage: 'A[345]'/, 'WF1 只调度 A1/A2')
  assert.doesNotMatch(wf1, /03-impact|04-design|05-review/, 'WF1 不得写后段产物')
})

test('WF1：A1 图片预算 30 张/实例，并行 ≤4，超 120 串行，不得自行续派', () => {
  const wf1 = sources['wf1-requirement.js']
  assert.match(wf1, /A1_MAX_IMAGES = 30/)
  assert.match(wf1, /A1_SERIAL_THRESHOLD = 120/)
  assert.match(wf1, /DISPATCH_BUDGET = \{ A1: 4, A2: 1 \}/)
  assert.match(wf1, /分片/)
  assert.match(wf1, /不得声称「下一轮再读」|不得声称/)
  assert.match(wf1, /派发预算|dispatch\.mjs/)
})

test('WF2 不嵌套 WF1；需求/AC 问题输出 REBASELINE 交接包', () => {
  const wf2 = sources['wf2-design.js']
  assert.doesNotMatch(wf2, /awf-wf1/, 'WF2 不得调用 WF1')
  assert.match(wf2, /REBASELINE/, '需求返工必须是 REBASELINE')
  assert.match(wf2, /handoff/, '交接包必须结构化')
  for (const field of ['handoff_id', 'us_id', 'source_run_id', 'input_refs', 'input_bundle_refs', 'reason', 'return_to', 'revision_refs', 'invalidated_artifacts', 'required_human_decisions']) {
    assert.match(wf2, new RegExp(`\\b${field}\\b`), `交接包缺 ${field}`)
  }
  assert.match(wf2, /ART-05/, 'REBASELINE 必须使旧 ART-05 失效并重过 B0')
})

test('WF2 入口校验 B0 冻结（C28）；不通过立即 BLOCKED baseline_mismatch', () => {
  const wf2 = sources['wf2-design.js']
  assert.match(wf2, /stage: 'B0'/)
  assert.match(wf2, /C28/)
  assert.match(wf2, /baseline_mismatch/)
  assert.match(wf2, /BLOCKED/)
})

test('WF2：A5 恒单实例、独立检索 ≥10 次、不得复用 A3 结果', () => {
  const wf2 = sources['wf2-design.js']
  assert.match(wf2, /A5 恒为单实例|单实例/)
  assert.match(wf2, /独立检索 ≥10 次/)
  assert.match(wf2, /不得复用 A3 的检索结果/)
  assert.match(wf2, /queries/)
  assert.match(wf2, /ac_verification/)
  assert.match(wf2, /project_skill_missing/)
})

test('WF2：A5 写范围只有 05-review/，A4 不自算 ART-43', () => {
  const wf2 = sources['wf2-design.js']
  const a5Block = /writeScope: \['05-review\/review-report\.yaml'\]/.exec(wf2)
  assert.ok(a5Block, 'A5 写范围应只有 05-review/review-report.yaml')
  assert.match(wf2, /不自行计算或声明/)
  assert.match(wf2, /--write-coverage/)
  assert.match(wf2, /ART-43/)
})

test('WF2：BLOCKER 正常进入 G2（处置权在 G2）', () => {
  const wf2 = sources['wf2-design.js']
  assert.doesNotMatch(wf2, /blocker\s*>\s*0\s*\)\s*return/, '不得因 BLOCKER 存在而提前返回')
  assert.match(wf2, /BLOCKER 不阻断进门禁|处置权就在 G2/)
})

test('WF2：A3 五维度（D1 屏障 + D2/D3/D4/D5 并行 + 整合者）与 A4 专项预算', () => {
  const wf2 = sources['wf2-design.js']
  assert.match(wf2, /DISPATCH_BUDGET = \{ A3: 6, A4: 3, A5: 1 \}/)
  for (const d of ['D1', 'D2', 'D3', 'D4', 'D5']) assert.match(wf2, new RegExp(`id: '${d}'`), `缺 ${d}`)
  assert.match(wf2, /data_contracts/)
  assert.match(wf2, /external_actors/)
  assert.match(wf2, /unmodeled/)
  assert.match(wf2, /sensitivity/)
  assert.match(wf2, /ac_test_mapping/)
  assert.match(wf2, /kind: 'test'|ac_refs/)
})

test('派发预算：先查预算再派发，每次调用记录 dispatches[]（C29）', () => {
  for (const [name, src] of Object.entries(sources)) {
    assert.match(src, /dispatch\.mjs/, `${name} 必须通过 dispatch.mjs 记录派发`)
    assert.match(src, /--check/, `${name} 派发前必须查预算`)
    assert.match(src, /--record/, `${name} 派发后必须记录`)
    assert.match(src, /dispatches|dispatch\.mjs/)
  }
  assert.match(sources['wf2-design.js'], /C29|派发预算/)
  assert.match(sources['wf2-design.js'], /degradations|instance_merged|budget_trimmed/)
})

test('返工统一 3 轮、超限 TERMINATED + ART-53（不是 DISPUTE/BLOCKED）', () => {
  const wf2 = sources['wf2-design.js']
  assert.match(wf2, /wf2_rework_round: 3|LIMITS = \{ wf2_rework_round: 3/)
  assert.match(wf2, /wf2_rework_round/)
  assert.doesNotMatch(wf2, /DISPUTE/, 'V6 不再有 DISPUTE.md')
  assert.doesNotMatch(wf2, /revision_round: 2/, '旧返工计数器已删除')
  assert.match(wf2, /TERMINATED/)
  assert.match(wf2, /rework_limit_exceeded/)
  assert.match(wf2, /--render ART-53|renderView\('ART-53'/)
  assert.match(wf2, /ART-53/)
  assert.match(wf2, /stateAfterSuggested: 'TERMINATED'/)
})

test('null 返回按未产出处理并重试一次；动作上限与预算地板', () => {
  for (const [name, src] of Object.entries(sources)) {
    assert.match(src, /retry/i, `${name} 必须对空返回重试`)
    assert.match(src, /连续两次返回空|连续返回空/, `${name} 必须说明两次都空的处置`)
    assert.match(src, /MAX_ACTIONS/, `${name} 必须有动作上限`)
    assert.match(src, /20/, `${name} 的上限不得超过 20`)
  }
  assert.match(sources['wf2-design.js'], /MIN_BUDGET_LEFT/)
})

process.stdout.write(`\n${passed} 通过 / ${failed} 失败\n`)
if (failed > 0) process.exit(1)
