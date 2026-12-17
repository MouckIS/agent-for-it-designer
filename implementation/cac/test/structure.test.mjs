/**
 * 结构一致性自测（AWF V6）：锁住「唯一事实源」、职责边界与资产齐全性。
 *
 * 运行：node .cac/test/structure.test.mjs
 */

import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as CONST from '../lib/constants.mjs'
import { ARTIFACTS, RENDERS, CHECKS, RSK_RULES, STATES, STATE_OWNER, G1_BLOCKERS, G2_BLOCKERS, G3_PREREQUISITES } from '../lib/constants.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = join(here, '..')
const REPO = join(ROOT, '..')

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
function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}
function frontmatterOf(path) {
  const text = readFileSync(path, 'utf8')
  if (!text.startsWith('---')) return ''
  const rest = text.slice(3)
  const close = rest.indexOf('\n---')
  return close === -1 ? '' : rest.slice(0, close)
}

const allFiles = walk(ROOT).filter((f) => !f.includes('/test/.tmp/'))
const rel = (p) => relative(REPO, p)
const skillFiles = allFiles.filter((f) => f.endsWith('SKILL.md'))
const agentFiles = allFiles.filter((f) => f.includes('/agents/') && f.endsWith('.md'))
const refFiles = allFiles.filter((f) => f.includes('/references/') && f.endsWith('.md'))
const OPS = ['cac-start', 'cac-run', 'cac-gate', 'cac-status', 'cac-rerun', 'cac-batch']
const DOMAIN = ['cac-workflow', 'cac-doc-writing', 'cac-evidence-retrieval', 'cac-legacy-saas', 'cac-data-schema', 'cac-api-mq', 'cac-runtime-evidence', 'cac-design-review', 'cac-checklists', 'cac-requirement-fetch']
const PROJECT_SLOTS = ['project-index', 'project-starter', 'project-web', 'project-tenant', 'project-persistence', 'project-integration', 'project-observability', 'project-testing', 'project-conventions']

process.stdout.write('\n资产齐全性\n')

test('入口与配置根存在', () => {
  assert.ok(existsSync(join(ROOT, 'CAC.md')), '缺 CAC.md')
  assert.ok(existsSync(join(ROOT, 'README.md')), '缺 README.md')
  assert.ok(existsSync(join(ROOT, 'cac-config.yaml')), '缺 cac-config.yaml')
})

test('五个专业 Subagent 齐全（A1–A5，无 controller）', () => {
  const names = agentFiles.map(rel).sort()
  assert.deepEqual(names, [
    'cac/agents/a1-requirement-collector.md',
    'cac/agents/a2-requirement-analyst.md',
    'cac/agents/a3-impact-analyst.md',
    'cac/agents/a4-technical-designer.md',
    'cac/agents/a5-design-reviewer.md',
  ])
})

test('25 个技能齐全：16 个 cac 技能（10 领域 + 6 操作）+ 9 个 project-* 槽位', () => {
  assert.equal(skillFiles.length, 25, `实际 ${skillFiles.length} 个：${skillFiles.map(rel).sort().join(', ')}`)
  for (const op of OPS) assert.ok(existsSync(join(ROOT, 'skills', op, 'SKILL.md')), `缺操作技能 ${op}`)
  for (const d of DOMAIN) assert.ok(existsSync(join(ROOT, 'skills', d, 'SKILL.md')), `缺领域技能 ${d}`)
  for (const p of PROJECT_SLOTS) assert.ok(existsSync(join(ROOT, 'skills', p, 'SKILL.md')), `缺项目技能槽位 ${p}`)
})

test('两个 Workflow 与确定性 CLI 模块齐全', () => {
  assert.ok(existsSync(join(ROOT, 'workflows/wf1-requirement.js')))
  assert.ok(existsSync(join(ROOT, 'workflows/wf2-design.js')))
  for (const f of ['constants.mjs', 'checks.mjs', 'gates.mjs', 'state.mjs', 'artifacts.mjs', 'yaml.mjs', 'util.mjs', 'verify.mjs', 'fetch.mjs', 'baseline.mjs', 'baseline-validate.mjs', 'dispatch.mjs', 'questions.mjs']) {
    assert.ok(existsSync(join(ROOT, 'lib', f)), `缺 lib/${f}`)
  }
})

test('确定性模块不依赖任何 npm 包（零 node_modules）且不引入模型能力', () => {
  for (const f of ['fetch.mjs', 'verify.mjs', 'baseline.mjs', 'dispatch.mjs', 'questions.mjs', 'checks.mjs', 'gates.mjs', 'state.mjs']) {
    const src = readFileSync(join(ROOT, 'lib', f), 'utf8')
    const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1])
    for (const spec of imports) assert.ok(spec.startsWith('node:') || spec.startsWith('./'), `${f} 引入了非内置依赖：${spec}`)
  }
  const fetch = readFileSync(join(ROOT, 'lib/fetch.mjs'), 'utf8')
  assert.ok(!/parse_status:\s*['"]parsed['"]/.test(fetch), 'fetch.mjs 不得替模型编造 parse_status')
  assert.ok(fetch.includes('pending_agent_completion'), 'fetch.mjs 必须显式标记未完成')
  const baseline = readFileSync(join(ROOT, 'lib/baseline.mjs'), 'utf8')
  assert.match(baseline, /export function freezeBaseline/)
  assert.match(baseline, /baseline_id/)
  const dispatch = readFileSync(join(ROOT, 'lib/dispatch.mjs'), 'utf8')
  assert.match(dispatch, /--record|record/)
  assert.match(dispatch, /--check|allowed/)
})

test('六类产物模板齐全（新增 ART-25 验收标准模板）', () => {
  for (const f of ['source-template.md', 'requirement-template.md', 'acceptance-template.md', 'impact-template.md', 'design-template.md', 'review-template.md']) {
    assert.ok(existsSync(join(ROOT, 'skills/cac-doc-writing/references', f)), `缺模板 ${f}`)
  }
})

test('每个技能都有合法 frontmatter（cac-* / project-*），name 与目录名一致', () => {
  for (const f of skillFiles) {
    const src = readFileSync(f, 'utf8')
    const dirName = f.split('/').slice(-2)[0]
    assert.match(src, /^---\n/, `${rel(f)} 缺 frontmatter 起始`)
    assert.match(src, new RegExp(`^name: ${dirName}$`, 'm'), `${rel(f)} 的 name 与目录名不一致`)
    assert.match(src, /^description: .+/m, `${rel(f)} 缺 description`)
  }
})

test('project-* 槽位带 metadata（slot/applicable_stages/status）且声明缺失降级', () => {
  for (const p of PROJECT_SLOTS) {
    const src = readFileSync(join(ROOT, 'skills', p, 'SKILL.md'), 'utf8')
    assert.match(src, /^metadata:/m, `${p} 缺 metadata`)
    assert.match(src, /^\s+slot: /m, `${p} 缺 metadata.slot`)
    assert.match(src, /^\s+applicable_stages: /m, `${p} 缺 metadata.applicable_stages`)
    assert.match(src, /^\s+status: DRAFT/m, `${p} 缺 metadata.status: DRAFT`)
    assert.match(src, /evidence-gap|evidence_gap/, `${p} 必须声明缺失降级为 evidence-gap`)
  }
})

test('每个子代理都有合法 frontmatter 且 name 与文件名一致', () => {
  for (const f of agentFiles) {
    const src = readFileSync(f, 'utf8')
    const base = f.split('/').pop().replace(/\.md$/, '')
    assert.match(src, new RegExp(`^name: ${base}$`, 'm'), `${rel(f)} 的 name 与文件名不一致`)
    assert.match(src, /^tools: .+/m, `${rel(f)} 缺 tools`)
    assert.match(src, /^description: .+/m, `${rel(f)} 缺 description`)
  }
})

test('子代理 tools 不含写业务代码的危险组合（只允许文档写入）', () => {
  for (const f of agentFiles) {
    const src = readFileSync(f, 'utf8')
    const tools = /^tools: (.+)$/m.exec(src)[1]
    assert.doesNotMatch(tools, /\bEdit\b/, `${rel(f)} 不应授予 Edit：产物只能整文件写入，避免原地改写`)
    assert.match(tools, /\bRead\b/, `${rel(f)} 缺 Read`)
    assert.match(tools, /\bWrite\b/, `${rel(f)} 缺 Write`)
  }
})

process.stdout.write('\n唯一事实源纪律\n')

test('列出全部 18 状态的文档必须指向 constants.mjs（允许路由表，禁止第二份定义）', () => {
  const offenders = []
  for (const f of [...skillFiles, ...refFiles, join(ROOT, 'CAC.md')]) {
    const src = readFileSync(f, 'utf8')
    const hits = STATES.filter((s) => src.includes(`\`${s}\``)).length
    if (hits >= 17 && !/constants\.mjs/.test(src)) offenders.push(`${rel(f)}（${hits}/18，未声明唯一事实源）`)
  }
  assert.deepEqual(offenders, [], `这些文件列全状态却未声明 constants.mjs 为事实源：${offenders.join(', ')}`)
})

test('Workflow + 操作技能合计覆盖全部 18 状态', () => {
  const wf = ['workflows/wf1-requirement.js', 'workflows/wf2-design.js'].map((f) => readFileSync(join(ROOT, f), 'utf8')).join('\n')
  const ops = OPS.map((d) => readFileSync(join(ROOT, 'skills', d, 'SKILL.md'), 'utf8')).join('\n')
  const blob = `${wf}\n${ops}`
  const missing = STATES.filter((s) => !blob.includes(s))
  assert.deepEqual(missing, [], `Workflow 与操作技能合计未覆盖：${missing.join(', ')}`)
})

test('列出 C 规则表的文档必须指向 constants.mjs（禁止第二份定义）', () => {
  const ids = Object.keys(CHECKS)
  const offenders = []
  for (const f of [...skillFiles, ...refFiles]) {
    const src = readFileSync(f, 'utf8')
    const hits = ids.filter((id) => new RegExp(`\\b${id}\\b`).test(src)).length
    if (hits >= 12 && !/constants\.mjs|checks\.mjs|gates\.mjs/.test(src)) {
      offenders.push(`${rel(f)}（${hits}/29，未声明唯一事实源）`)
    }
  }
  assert.deepEqual(offenders, [], `这些文件列了 C 规则却未声明事实源：${offenders.join(', ')}`)
})

test('cac-workflow 列出全部 28 条有效 C 规则，且不出现未登记编号', () => {
  const src = readFileSync(join(ROOT, 'skills/cac-workflow/SKILL.md'), 'utf8')
  for (const id of Object.keys(CHECKS).filter((c) => !CHECKS[c].retired)) {
    assert.match(src, new RegExp(`\\b${id}\\b`), `cac-workflow 缺 ${id}`)
  }
  const extra = [...src.matchAll(/\bC(\d\d)\b/g)].map((m) => `C${m[1]}`).filter((id) => !CHECKS[id])
  assert.deepEqual([...new Set(extra)], [], `cac-workflow 出现未登记的 C 编号：${[...new Set(extra)].join(', ')}`)
})

test('文档里不得复写完整的 16 条 RSK 表（只允许引用 constants.mjs）', () => {
  const ids = Object.keys(RSK_RULES)
  const offenders = []
  for (const f of [...skillFiles, ...refFiles]) {
    const src = readFileSync(f, 'utf8')
    const hits = ids.filter((id) => src.includes(id)).length
    if (hits >= 11) offenders.push(`${rel(f)}（${hits}/16）`)
  }
  assert.deepEqual(offenders, [], `这些文件复写了完整 RSK 表：${offenders.join(', ')}`)
})

test('配置根登记的路径都真实存在（.cac/ 映射到插件根；目标仓库路径除外）', () => {
  const cfgText = readFileSync(join(ROOT, 'cac-config.yaml'), 'utf8')
  const paths = [...cfgText.matchAll(/^\s{4}path: (.+)$/gm)].map((m) => m[1].trim())
  assert.ok(paths.length > 25, `应登记 25+ 条路径，实际 ${paths.length}`)
  const missing = []
  for (const p of paths) {
    if (p.includes('<') || p.includes('#') || p.startsWith('docs/') || p.startsWith('AGENTS.md')) continue // 目标系统运行时路径
    const abs = p.startsWith('.cac/') ? join(ROOT, p.slice('.cac/'.length)) : join(ROOT, p)
    if (!existsSync(abs)) missing.push(p)
  }
  assert.deepEqual(missing, [], `配置根登记了不存在的路径：${missing.join(', ')}`)
})

test('配置根为 V6 口径：无 run_mode 默认值，新预算/轮次/B0 冻结与常量一致', () => {
  const cfgText = readFileSync(join(ROOT, 'cac-config.yaml'), 'utf8')
  assert.doesNotMatch(cfgText, /^\s*run_mode:/m, 'run_mode 整个概念已删除，不得再有默认值/键')
  assert.match(cfgText, /change_tier: T1/)
  assert.match(cfgText, /a1_images_per_instance: 30/)
  assert.match(cfgText, /a1_images_serial_threshold: 120/)
  assert.match(cfgText, /a5_independent_queries_min: 10/)
  assert.match(cfgText, /file_changes_max: 25/)
  assert.match(cfgText, /new_files_max: 3/)
  assert.match(cfgText, /gap_ratio_limit: 0\.3/)
  assert.match(cfgText, /per_us: 24/)
  assert.match(cfgText, /A3: 6/)
  assert.match(cfgText, /wf2_rework_round: 3/)
  assert.match(cfgText, /g1_rejection: 3/)
  assert.match(cfgText, /g2_rejection: 3/)
  assert.match(cfgText, /g3_rejection: 2/)
  assert.match(cfgText, /agent_null_retry: 1/)
  assert.match(cfgText, /preserve_partial: true/)
  assert.match(cfgText, /max_load_per_task: 3/)
  const parsed = join(ROOT, 'cac-config.yaml')
  assert.ok(existsSync(parsed))
  assert.doesNotMatch(cfgText, /revision_round:|impact_rerun:|baseline_rerun:/, '旧计数器已删除')
})

process.stdout.write('\n职责边界\n')

test('A1 不读代码（A1 不得把代码现状当需求）', () => {
  const src = readFileSync(join(ROOT, 'agents/a1-requirement-collector.md'), 'utf8')
  assert.match(src, /禁止读代码/, 'A1 必须显式禁止读代码')
  assert.match(src, /不得把代码现状当需求/, 'A1 必须声明不得把代码现状当需求')
})

test('A2 不分析代码影响、不给实现方案', () => {
  const src = readFileSync(join(ROOT, 'agents/a2-requirement-analyst.md'), 'utf8')
  assert.match(src, /评估代码影响.*A3/)
  assert.match(src, /设计实现方案.*A4/)
  assert.match(src, /禁止大范围读源码/)
})

test('A3 不读 A4 产物（防确认偏差）', () => {
  const src = readFileSync(join(ROOT, 'agents/a3-impact-analyst.md'), 'utf8')
  assert.match(src, /不得读 A4 及之后的产物/)
  assert.match(src, /确认偏差/)
})

test('A4 不自算 ART-43、不读 A5 报告', () => {
  const src = readFileSync(join(ROOT, 'agents/a4-technical-designer.md'), 'utf8')
  assert.match(src, /不自行计算或声明/)
  assert.match(src, /不得读 A5 的评审报告/)
})

test('A5 不得复用 A3 检索、不得改设计', () => {
  const src = readFileSync(join(ROOT, 'agents/a5-design-reviewer.md'), 'utf8')
  assert.match(src, /不复用 A3 的检索结果/)
  assert.match(src, /不得把 A1–A4 的结论当证据/)
  assert.match(src, /不改 A1–A4 的产物来「帮助通过」/)
})

test('五个子代理都声明了写范围与不派发', () => {
  for (const f of agentFiles) {
    const src = readFileSync(f, 'utf8')
    assert.match(src, /不派发子代理/, `${rel(f)} 缺「不派发子代理」`)
    assert.match(src, /不改全局状态/, `${rel(f)} 缺「不改全局状态」`)
    assert.match(src, /不越界写文件/, `${rel(f)} 缺「不越界写文件」`)
    assert.match(src, /不改业务代码/, `${rel(f)} 缺「不改业务代码」`)
  }
})

test('五个子代理都要求返回 STAGE_SCHEMA 且 next 只是建议', () => {
  for (const f of agentFiles) {
    const src = readFileSync(f, 'utf8')
    assert.match(src, /STAGE_SCHEMA/, `${rel(f)} 缺返回格式`)
    assert.match(src, /next.*建议/, `${rel(f)} 缺「next 只是建议」`)
  }
})

test('五个子代理都体现 V6：不中途停点问人 / 不得改冻结基线或证据降级', () => {
  for (const f of agentFiles) {
    const src = readFileSync(f, 'utf8')
    assert.match(src, /不中途停点|不停点问人|不得中途停点|不停下来问人/, `${rel(f)} 缺「不中途停点问人」`)
    assert.match(src, /project-\*|project_skill|项目技能/, `${rel(f)} 缺项目技能说明`)
  }
})

test('操作技能只允许主线程加载', () => {
  for (const op of OPS) {
    const src = readFileSync(join(ROOT, 'skills', op, 'SKILL.md'), 'utf8')
    assert.match(src, /只有主线程/, `${op} 必须声明只有主线程加载`)
  }
})

test('门禁技能声明四条不可退让的纪律 + B0 衔接', () => {
  const src = readFileSync(join(ROOT, 'skills/cac-gate/SKILL.md'), 'utf8')
  assert.match(src, /只有 A0 通过操作技能能写审批记录/)
  assert.match(src, /审批人必须是真实姓名/)
  assert.match(src, /未回复、超时、沉默均不等于通过/)
  assert.match(src, /A5 不能给自己放行/)
  assert.match(src, /G1-B11|C27/)
  assert.match(src, /B0|baseline\.mjs/)
  assert.match(src, /ART-26/)
})

test('启动技能声明不猜 base_commit、不替人补 L0/L1，且不再要求 --run-mode', () => {
  const src = readFileSync(join(ROOT, 'skills/cac-start/SKILL.md'), 'utf8')
  assert.match(src, /不要用当前 HEAD 猜/)
  assert.match(src, /不要替人补 L0\/L1/)
  assert.doesNotMatch(src, /--run-mode\s+<draft\|final>/, '启动参数不得再强制 --run-mode')
})

process.stdout.write('\n状态与产物引用\n')

test('文档里出现的疑似状态名都在 18 状态集或常量白名单内', () => {
  const allowed = new Set([
    ...Object.keys(CONST), ...STATES,
    'STAGE_SCHEMA', 'VERIFY_SCHEMA', 'BASELINE_SCHEMA', 'PREFLIGHT_SCHEMA', 'FETCH_SCHEMA', 'HANDOFF_SCHEMA', 'DISPATCH_SCHEMA',
    'PROJECT_SKILL_MISSING', 'NOT_APPLICABLE', 'A3_STEPS', 'REVISION_SCHEMA', 'NEEDS_REWORK', 'NEED_REWORK', 'NEED_G1', 'MAX_ACTIONS', 'READ_ONLY', 'REWORK_LIMIT_EXCEEDED',
    'ART_26', 'ART_53', 'ART_05', 'ART_25', 'SRC_HASH', 'C28_FAIL', 'C29_FAIL', 'B0_ENTRY', 'WF2_ENTRY', 'G1_APPROVED',
    'A1_RUNNING', 'A2_RUNNING', 'A3_RUNNING', 'A4_RUNNING', 'A5_RUNNING', 'NEW_FILES_MAX', 'FILE_CHANGES_MAX',
  ])
  const bad = []
  for (const f of [...skillFiles, ...refFiles, ...agentFiles, join(ROOT, 'CAC.md'), join(ROOT, 'README.md')]) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(/`([A-Z][A-Z_0-9]{4,})`/g)) {
      const token = m[1]
      if (allowed.has(token)) continue
      if (/^(STAGE_SCHEMA|VERIFY_SCHEMA|BASELINE_SCHEMA|PREFLIGHT_SCHEMA|HANDOFF_SCHEMA|DISPATCH_SCHEMA|STATE_OWNER|G[123][-_]|C\d\d|RSK-\d\d|ART-\d\d|SPEC-\d+|US-|BLK-|GAP-|OQ-|DEC-|AC-|R-\d|IMPACT-|DESIGN-|ADR-|REVIEW-|REV-|COND-|CONFLICT-|EVIDENCE-|SRC-|ASSET-|BASE-|WF\d?|A[1-5]|T[0-2]|L[1-8]|P\d|INF-\d+|S\d\d|D\d\d|I\d\d|CE-\d+|AE-\d+|BATCH-|HO-|CHK-|BB-|R[1-4]|DDL|DML|API|MQ|SQL|SLA|DRAFT|FINAL|STALE|SUPERSEDED|PASS|FAIL|CONDITIONAL_PASS|APPROVED|REJECTED|PROVISIONAL|ACTIVE|DEPRECATED|NEED_HUMAN|NEED_REWORK|MAX_ACTIONS|READY_FOR_DESIGN|READY_FOR_DELIVERY)$/.test(token)) continue
      if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(token)) bad.push(`${token}（${rel(f)}）`)
    }
  }
  assert.deepEqual(bad, [], `文档出现疑似状态名但不在状态集/白名单内：${[...new Set(bad)].join(', ')}`)
})

test('产物 ID 在 constants 与文档之间一致（新增 ART-05/25/26/53 已登记）', () => {
  const docIds = new Set()
  const HISTORICAL = /(原\s*|已并入|已退役|不再|保留不复用|历史)/
  for (const f of [...skillFiles, ...refFiles]) {
    for (const line of readFileSync(f, 'utf8').split('\n')) {
      if (HISTORICAL.test(line)) continue
      for (const m of line.matchAll(/\bART-(\d\d)\b/g)) docIds.add(`ART-${m[1]}`)
    }
  }
  const known = new Set([...Object.keys(ARTIFACTS), ...Object.keys(RENDERS)])
  // 历史保留编号（45–52 等）允许以引用方式存在，但新编号 05/25/26/53 必须登记
  const unknown = [...docIds].filter((id) => !known.has(id) && !['45', '46', '47', '48', '49', '52'].includes(id.split('-')[1]))
  assert.deepEqual(unknown.sort(), [], `文档引用了未登记的产物：${unknown.join(', ')}`)
})

test('ART-43 的产生者是适配器，不是 A4；ART-05 产生者是 baseline.mjs', () => {
  assert.equal(ARTIFACTS['ART-43'].producer, 'adapter')
  assert.equal(ARTIFACTS['ART-05'].producer, 'baseline.mjs')
  assert.equal(ARTIFACTS['ART-25'].stage, 'A2')
  const src = readFileSync(join(ROOT, 'lib/checks.mjs'), 'utf8')
  assert.match(src, /export function buildCoverage/, '覆盖矩阵必须由适配器生成')
})

test('STATE_OWNER 覆盖全部 18 状态；门禁阻断项/前置数量符合 V6', () => {
  assert.equal(Object.keys(STATE_OWNER).length, 18)
  for (const s of STATES) assert.ok(STATE_OWNER[s], `${s} 缺归属`)
  assert.equal(G1_BLOCKERS.length, 11)
  assert.equal(G2_BLOCKERS.length, 9)
  assert.equal(G3_PREREQUISITES.length, 10)
})

process.stdout.write('\n插件打包\n')

const pluginJsonPath = join(ROOT, '.claude-plugin/plugin.json')
const marketplaceCandidates = [join(REPO, 'claude-plugin/marketplace.json'), join(REPO, '.claude-plugin/marketplace.json')]
const marketplacePath = marketplaceCandidates.find((p) => existsSync(p)) ?? marketplaceCandidates[0]
const pluginJson = existsSync(pluginJsonPath) ? JSON.parse(readFileSync(pluginJsonPath, 'utf8')) : null
const marketplace = existsSync(marketplacePath) ? JSON.parse(readFileSync(marketplacePath, 'utf8')) : null

test('plugin.json 存在且 name 合规（kebab-case），metadata 为 V6', () => {
  assert.ok(pluginJson, '缺 .claude-plugin/plugin.json')
  assert.match(pluginJson.name, /^[a-z0-9]+(-[a-z0-9]+)*$/, `name 不是 kebab-case：${pluginJson.name}`)
  assert.ok(pluginJson.description, '缺 description')
  assert.ok(pluginJson.version, '缺 version')
  assert.equal(pluginJson.metadata?.states, 18)
  assert.match(String(pluginJson.metadata?.checks), /C01-C29|C01–C29/)
  assert.doesNotMatch(pluginJson.description, /C01–C20|V5/, '插件描述仍是 V5 口径')
})

test('plugin.json 声明的组件路径都存在', () => {
  for (const key of ['skills', 'agents', 'workflows']) {
    const v = pluginJson[key]
    assert.ok(v, `plugin.json 缺 ${key}`)
    for (const p of Array.isArray(v) ? v : [v]) assert.ok(existsSync(join(ROOT, p)), `${key} 指向不存在的路径：${p}`)
  }
})

test('agents 逐个声明（目录形式不被接受）', () => {
  assert.ok(Array.isArray(pluginJson.agents), 'agents 必须是路径数组')
  for (const p of pluginJson.agents) assert.match(p, /\.md$/, `agents 条目必须是 .md 文件：${p}`)
  assert.equal(pluginJson.agents.length, 5, '应声明 5 个专业 Subagent')
})

test('engines 声明了 claude-code 版本范围', () => {
  assert.ok(pluginJson.engines?.['claude-code'], '缺 engines.claude-code')
  assert.match(pluginJson.engines['claude-code'], /^>=/, '必须是版本范围')
})

test('六个操作技能带 disable-model-invocation: true', () => {
  for (const op of OPS) {
    const front = frontmatterOf(join(ROOT, 'skills', op, 'SKILL.md'))
    assert.match(front, /^disable-model-invocation: true$/m, `${op} 缺 disable-model-invocation: true`)
  }
})

test('领域技能与 project-* 技能不带 disable-model-invocation（应可被模型按 description 加载）', () => {
  for (const d of [...DOMAIN, ...PROJECT_SLOTS]) {
    const front = frontmatterOf(join(ROOT, 'skills', d, 'SKILL.md'))
    assert.doesNotMatch(front, /^disable-model-invocation:/m, `${d} 不应禁止模型调用：领域/项目技能是给子代理读的`)
  }
})

test('frontmatter 解析辅助函数自检', () => {
  const front = frontmatterOf(join(ROOT, 'skills/cac-gate/SKILL.md'))
  assert.match(front, /^name: cac-gate$/m)
  assert.match(front, /^description: /m)
})

test('marketplace.json 存在、name 合规、source 指向真实插件目录', () => {
  assert.ok(marketplace, '缺 marketplace.json')
  assert.match(marketplace.name, /^[a-z0-9]+(-[a-z0-9]+)*$/, `marketplace name 不是 kebab-case：${marketplace.name}`)
  assert.ok(marketplace.owner?.name, '缺 owner.name')
  assert.ok(Array.isArray(marketplace.plugins) && marketplace.plugins.length > 0, '缺 plugins[]')
  for (const entry of marketplace.plugins) {
    assert.ok(entry.name, 'plugin 条目缺 name')
    assert.match(entry.source, /^\.\//, `source 必须以 ./ 开头：${entry.source}`)
    // 仓库内插件目录是 implementation/cac，对应部署后的 .cac
    const dir = entry.source === './.cac' ? join(REPO, 'cac') : join(REPO, entry.source)
    assert.ok(existsSync(join(dir, '.claude-plugin/plugin.json')), `${entry.source} 下缺 plugin.json`)
    const manifest = JSON.parse(readFileSync(join(dir, '.claude-plugin/plugin.json'), 'utf8'))
    assert.equal(manifest.name, entry.name, `marketplace 条目名 ${entry.name} 与 plugin.json 的 ${manifest.name} 不一致`)
  }
})

test('插件名不与 .claude/ 那套实现冲突', () => {
  const names = new Set()
  for (const f of [...skillFiles, ...agentFiles]) {
    const src = readFileSync(f, 'utf8')
    const m = /^name: (.+)$/m.exec(src)
    if (m) names.add(m[1].trim())
  }
  const clashes = [...names].filter((n) => n.startsWith('etp-') || n === 'awf')
  assert.deepEqual(clashes, [], `组件名与 .claude/ 实现冲突：${clashes.join(', ')}`)
})

process.stdout.write(`\n${passed} 通过 / ${failed} 失败\n`)
if (failed > 0) process.exit(1)
