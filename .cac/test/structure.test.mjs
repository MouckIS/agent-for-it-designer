/**
 * 结构一致性自测：锁住「唯一事实源」不被复制成第二份。
 *
 * 本工作流反复强调的事实源纪律：
 *   - 状态集、C 规则、产物路径只能有一处定义
 *   - 文档与技能只能引用，不能复写
 *
 * 这个测试用机械方式抓「复写」：如果某个 SKILL.md 里出现了一份完整的状态表或
 * C 规则表，改状态集时就会漏改它 —— 而漏改的那份会被当成事实。
 *
 * 运行：node .cac/test/structure.test.mjs
 */

import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ARTIFACTS, RENDERS, CHECKS, ORCHESTRATIONS, RSK_RULES, STATES, STATE_TO_ORCHESTRATION } from '../lib/constants.mjs'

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

/** 读 SKILL.md 的 frontmatter（--- 与 --- 之间）。 */
function frontmatterOf(path) {
  const text = readFileSync(path, 'utf8')
  if (!text.startsWith('---')) return ''
  const rest = text.slice(3)
  const close = rest.indexOf('\n---')
  return close === -1 ? '' : rest.slice(0, close)
}


const allFiles = walk(ROOT)
const rel = (p) => relative(REPO, p)
const skillFiles = allFiles.filter((f) => f.endsWith('SKILL.md'))
const agentFiles = allFiles.filter((f) => f.includes('/agents/') && f.endsWith('.md'))
const refFiles = allFiles.filter((f) => f.includes('/references/') && f.endsWith('.md'))

process.stdout.write('\n资产齐全性\n')

test('入口与配置根存在', () => {
  assert.ok(existsSync(join(ROOT, 'CAC.md')), '缺 CAC.md')
  assert.ok(existsSync(join(ROOT, 'cac-config.yaml')), '缺 cac-config.yaml')
})

test('五个专业 Subagent 齐全（A1–A5，无 controller）', () => {
  const names = agentFiles.map(rel).sort()
  assert.deepEqual(names, [
    '.cac/agents/a1-requirement-collector.md',
    '.cac/agents/a2-requirement-analyst.md',
    '.cac/agents/a3-impact-analyst.md',
    '.cac/agents/a4-technical-designer.md',
    '.cac/agents/a5-design-reviewer.md',
  ])
})

test('16 个技能齐全（10 领域 + 6 操作）', () => {
  assert.equal(skillFiles.length, 16, `实际 ${skillFiles.length} 个：${skillFiles.map(rel).join(', ')}`)
  const ops = ['cac-start', 'cac-run', 'cac-gate', 'cac-status', 'cac-rerun', 'cac-batch']
  for (const op of ops) {
    assert.ok(existsSync(join(ROOT, 'skills', op, 'SKILL.md')), `缺操作技能 ${op}`)
  }
})

test('两个 Workflow 脚本齐全', () => {
  assert.ok(existsSync(join(ROOT, 'workflows/wf1-requirement.js')))
  assert.ok(existsSync(join(ROOT, 'workflows/wf2-design.js')))
})

test('适配器模块齐全', () => {
  for (const f of ['constants.mjs', 'checks.mjs', 'gates.mjs', 'state.mjs', 'artifacts.mjs', 'yaml.mjs', 'util.mjs', 'verify.mjs', 'fetch.mjs']) {
    assert.ok(existsSync(join(ROOT, 'lib', f)), `缺 lib/${f}`)
  }
})

test('取数器不依赖任何 npm 包，且不引入模型能力', () => {
  const src = readFileSync(join(ROOT, 'lib/fetch.mjs'), 'utf8')
  // 零依赖：只允许 node: 内置模块与相对路径
  const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1])
  for (const spec of imports) {
    assert.ok(spec.startsWith('node:') || spec.startsWith('./'), `fetch.mjs 引入了非内置依赖：${spec}`)
  }
  // 取数器不得写任何「判断字段」：只能留空待 A1 补
  assert.ok(!/parse_status:\s*['"]parsed['"]/.test(src), 'fetch.mjs 不得替模型编造 parse_status')
  assert.ok(src.includes('pending_agent_completion'), 'fetch.mjs 必须显式标记未完成')
})

test('五类产物模板齐全', () => {
  for (const f of ['source-template.md', 'requirement-template.md', 'impact-template.md', 'design-template.md', 'review-template.md']) {
    assert.ok(existsSync(join(ROOT, 'skills/cac-doc-writing/references', f)), `缺模板 ${f}`)
  }
})

test('每个技能都有合法 frontmatter', () => {
  for (const f of skillFiles) {
    const src = readFileSync(f, 'utf8')
    assert.match(src, /^---\n/, `${rel(f)} 缺 frontmatter 起始`)
    assert.match(src, /^name: cac-[a-z-]+$/m, `${rel(f)} 缺 name`)
    assert.match(src, /^description: .+/m, `${rel(f)} 缺 description`)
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
  // 子代理需要 Write 写产物，但不得有 Edit（原地改写易造成越界与版本混乱）
  for (const f of agentFiles) {
    const src = readFileSync(f, 'utf8')
    const tools = /^tools: (.+)$/m.exec(src)[1]
    assert.doesNotMatch(tools, /\bEdit\b/, `${rel(f)} 不应授予 Edit：产物只能整文件写入，避免原地改写`)
    assert.match(tools, /\bRead\b/, `${rel(f)} 缺 Read`)
    assert.match(tools, /\bWrite\b/, `${rel(f)} 缺 Write`)
  }
})

process.stdout.write('\n唯一事实源纪律\n')

test('列出全部 17 状态的文档必须指向 constants.mjs（允许路由表，禁止第二份定义）', () => {
  // 「WF1/WF2 的路由合计覆盖这 17 个状态」是硬要求，所以路由表必须列全。
  // 禁止的不是「列出状态名」，而是「把状态集当成自己的事实源」——因此列出全表的文件
  // 必须显式声明 constants.mjs 才是唯一事实源。
  const offenders = []
  for (const f of [...skillFiles, ...refFiles, join(ROOT, 'CAC.md')]) {
    const src = readFileSync(f, 'utf8')
    const hits = STATES.filter((s) => src.includes(`\`${s}\``)).length
    if (hits >= 17 && !/constants\.mjs/.test(src)) {
      offenders.push(`${rel(f)}（${hits}/17，未声明唯一事实源）`)
    }
  }
  assert.deepEqual(offenders, [], `这些文件列全 17 状态却未声明 constants.mjs 为事实源：${offenders.join(', ')}`)
})

test('Workflow 路由合计覆盖 17 状态（比对集合，不是测一次顺利执行）', () => {
  const wf = ['workflows/wf1-requirement.js', 'workflows/wf2-design.js']
    .map((f) => readFileSync(join(ROOT, f), 'utf8'))
    .join('\n')
  // 状态以两种形式出现在路由里：status / stateAfterSuggested
  const mentioned = new Set()
  for (const m of wf.matchAll(/(?:state|stateAfterSuggested|stop): '([A-Z_0-9]+)'/g)) mentioned.add(m[1])
  for (const m of wf.matchAll(/\bstate\b[^\n]*?\b(STATES)\b/g)) mentioned.add('STATES_REF')
  // 两个脚本合起来必须能到达全部 17 状态
  const unreachable = STATES.filter((s) => !mentioned.has(s))
  // 少数状态由 A0 操作技能而非 Workflow 迁移（CREATED/BASELINE_CONFIRMED 由 cac-start，
  // WAITING_DEPENDENCY/CONDITIONAL_RESOLUTION 由 A0 组织）——它们必须在操作技能里出现
  const ops = ['cac-start', 'cac-run', 'cac-gate', 'cac-status', 'cac-rerun', 'cac-batch']
    .map((d) => readFileSync(join(ROOT, 'skills', d, 'SKILL.md'), 'utf8'))
    .join('\n')
  const trulyMissing = unreachable.filter((s) => !ops.includes(s))
  assert.deepEqual(trulyMissing, [], `这两个 Workflow 与操作技能合计未覆盖：${trulyMissing.join(', ')}`)
})

test('列出 C 规则表的文档必须指向 constants.mjs（禁止第二份定义）', () => {
  const ids = Object.keys(CHECKS)
  const offenders = []
  for (const f of [...skillFiles, ...refFiles]) {
    const src = readFileSync(f, 'utf8')
    const hits = ids.filter((id) => new RegExp(`\\b${id}\\b`).test(src)).length
    if (hits >= 12 && !/constants\.mjs|checks\.mjs|gates\.mjs/.test(src)) {
      offenders.push(`${rel(f)}（${hits}/20，未声明唯一事实源）`)
    }
  }
  assert.deepEqual(offenders, [], `这些文件列了 C 规则却未声明事实源：${offenders.join(', ')}`)
})

test('cac-workflow 的 C 规则表与 constants 一致（不是漂移的第二份）', () => {
  const src = readFileSync(join(ROOT, 'skills/cac-workflow/SKILL.md'), 'utf8')
  for (const id of Object.keys(CHECKS)) {
    assert.match(src, new RegExp(`\\b${id}\\b`), `cac-workflow 缺 ${id}`)
  }
  // 不得出现 constants 里没有的 C 编号
  const extra = [...src.matchAll(/\bC(\d\d)\b/g)].map((m) => `C${m[1]}`).filter((id) => !CHECKS[id])
  assert.deepEqual([...new Set(extra)], [], `cac-workflow 出现 constants 里没有的 C 编号：${[...new Set(extra)].join(', ')}`)
})

test('文档里不得复写完整的 RSK 规则表', () => {
  const ids = Object.keys(RSK_RULES)
  const offenders = []
  for (const f of [...skillFiles, ...refFiles]) {
    const src = readFileSync(f, 'utf8')
    const hits = ids.filter((id) => src.includes(id)).length
    if (hits >= 11) offenders.push(`${rel(f)}（${hits}/12）`)
  }
  const allowed = ['.cac/skills/cac-evidence-retrieval/SKILL.md', '.cac/skills/cac-workflow/references/gates-and-checks.md']
  const real = offenders.filter((o) => !allowed.some((a) => o.startsWith(a)))
  assert.deepEqual(real, [], `这些文件复写了完整 RSK 表：${real.join(', ')}`)
})

test('配置根登记的路径都真实存在', () => {
  const cfg = readFileSync(join(ROOT, 'cac-config.yaml'), 'utf8')
  const paths = [...cfg.matchAll(/^\s{4}path: (.+)$/gm)].map((m) => m[1].trim())
  assert.ok(paths.length > 20, `应登记 20+ 条路径，实际 ${paths.length}`)
  const missing = []
  for (const p of paths) {
    if (p.includes('<') || p.includes('#')) continue // 模板路径或章节锚点
    const abs = join(REPO, p)
    if (!existsSync(abs)) missing.push(p)
  }
  assert.deepEqual(missing, [], `配置根登记了不存在的路径：${missing.join(', ')}`)
})

test('配置根声明 run_mode 无默认值', () => {
  const cfg = readFileSync(join(ROOT, 'cac-config.yaml'), 'utf8')
  assert.match(cfg, /run_mode: null/, 'run_mode 必须显式为 null（必须由人给）')
  assert.match(cfg, /change_tier: T1/, 'change_tier 有内建默认值')
})

test('配置根的预算与常量一致（单一定义）', () => {
  const cfg = readFileSync(join(ROOT, 'cac-config.yaml'), 'utf8')
  assert.match(cfg, /a1_images_per_instance: 30/)
  assert.match(cfg, /a5_independent_queries_min: 10/)
  assert.match(cfg, /file_changes_max: 25/)
  assert.match(cfg, /new_files_max: 3/)
  assert.match(cfg, /gap_ratio_limit: 0\.3/)
  assert.match(cfg, /revision_round: 2/)
  assert.match(cfg, /evidence_retry: 2/)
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

test('操作技能只允许主线程加载', () => {
  for (const op of ['cac-start', 'cac-run', 'cac-gate', 'cac-status', 'cac-rerun', 'cac-batch']) {
    const src = readFileSync(join(ROOT, 'skills', op, 'SKILL.md'), 'utf8')
    assert.match(src, /只有主线程/, `${op} 必须声明只有主线程加载`)
  }
})

test('门禁技能声明四条不可退让的纪律', () => {
  const src = readFileSync(join(ROOT, 'skills/cac-gate/SKILL.md'), 'utf8')
  assert.match(src, /只有 A0 通过操作技能能写审批记录/)
  assert.match(src, /审批人必须是真实姓名/)
  assert.match(src, /未回复、超时、沉默均不等于通过/)
  assert.match(src, /A5 不能给自己放行/)
})

test('启动技能声明不猜 base_commit、不替人补 L0/L1', () => {
  const src = readFileSync(join(ROOT, 'skills/cac-start/SKILL.md'), 'utf8')
  assert.match(src, /不要用当前 HEAD 猜/)
  assert.match(src, /不要替人补 L0\/L1/)
})

process.stdout.write('\n状态与产物引用\n')

test('文档引用的状态名都在 17 状态集内', () => {
  const bad = new Map()
  for (const f of [...skillFiles, ...refFiles, ...agentFiles, join(ROOT, 'CAC.md')]) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(/`([A-Z][A-Z_0-9]{4,})`/g)) {
      const token = m[1]
      if (STATES.includes(token) || ORCHESTRATIONS.includes(token)) continue
      // 白名单：门禁、C 规则、RSK、产物、schema 名、constants 导出名、SQL 关键字等非状态标识
      if (/^(STAGE_SCHEMA|VERIFY_SCHEMA|PREFLIGHT_SCHEMA|REVISION_SCHEMA|STATE_TO_ORCHESTRATION|STATE_OWNER|RSK_RULES|G1_BLOCKERS|G2_BLOCKERS|G3_PREREQUISITES|DRAFT_READY|COMPLETED_AUTO|CHECKS|ARTIFACTS|STATES|ORCHESTRATIONS|POST_GATE|TRANSITION_SWEEP|BATCH_SWEEP|STAGE_PRE_GATE|CHECK_IMPL|STAGE_SELF_CHECKS|A3_DIMENSIONS|A3_DIMENSION_STATUS|A3_ANALYSIS_MODES|A3_STEP_KEYS|A3_HORIZONTAL_KINDS|A3_BUSINESS_KNOWLEDGE_SOURCES|A3_CROSS_CHECK_TYPES|A3_SEVEN_STEPS|EVIDENCE_MIN_COUNT|EVIDENCE_HARD_TYPES|GATE_SLA_DAYS|GATE_SUBJECTS|REJECT_TARGETS|CHANGE_CLASSES|READONLY_PATHS|BUNDLE_PREFIX|A5_MIN_INDEPENDENT_QUERIES|A1_MAX_IMAGES|FILE_CHANGES_MAX|NEW_FILES_MAX|MAX_ACTIONS_DEFAULT|MAX_ACTIONS_CAP|MIN_BUDGET_LEFT|EVIDENCE_GAP_FIELDS|EVIDENCE_GAP_RATIO_LIMIT|EVIDENCE_FOR_MANDATORY|EVIDENCE_REQUIRED_FIELDS|RISK_FLOOR|GATE_METRICS|REVIEW_LAYERS|REVIEW_LAYER_NAMES|REVIEW_CATEGORIES|CONFLICT_TYPES|BLOCKED_TYPES|BLOCKED_OUTPUTS|METRICS|PRINCIPLES|LIMITS|TIER_BUDGET|ARTIFACT_STATUS|RUN_MODES|CHANGE_TIERS|RISKS|IMPACT_TYPES|EVIDENCE_TYPES|CONFIDENCE|RULE_SOURCE_TYPES|DECISION_STATUS|APPROVAL_STATUS|PARSE_STATUS|BLOCK_SCOPE|CHECK_RESULTS|CONCLUSIONS|BEHAVIOR_CHANGE|COVERAGE_STATUS|TEXT_ONLY_FIELDS|G[123]|C\d\d|RSK-\d\d|ART-\d\d|SPEC-\d+|US-|BLK-|GAP-|OQ-|DEC-|AC-|R-\d|IMPACT-|DESIGN-|ADR-|REVIEW-|REV-|COND-|CONFLICT-|EVIDENCE-|SRC-|ASSET-|BASE-|WF\d?|A[1-5]|T[0-2]|L[1-8]|P\d|INF-\d+|S\d\d|D\d\d|I\d\d|CE-\d+|AE-\d+|BATCH-|HO-|CHK-|BB-|R[1-4]|DDL|DML|API|MQ|SQL|SLA|DRAFT|FINAL|STALE|SUPERSEDED|PASS|FAIL|CONDITIONAL_PASS|APPROVED|REJECTED|PARTIALLY_APPROVED|PROVISIONAL|ACTIVE|DEPRECATED|NEED_HUMAN|RETURN_TO_WF1|DELIVERY_READY|WAITING_DEPENDENCY|CONDITIONAL_RESOLUTION|DESIGN_REVISION|COMPLETED_AUTO|WAITING_RUNTIME_EVIDENCE|NEED_REWORK|MAX_ACTIONS|READY_FOR_DESIGN|READY_FOR_DELIVERY)$/.test(token)) continue
      if (!bad.has(token)) bad.set(token, rel(f))
    }
  }
  // 只报「看起来像状态但不是」的：全大写、下划线、长度 >=5 且不在白名单
  const suspicious = [...bad.entries()].filter(([token]) => /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(token))
  assert.deepEqual(suspicious, [], `文档出现疑似状态名但不在状态集内：${suspicious.map(([t, f]) => `${t}（${f}）`).join(', ')}`)
})

test('产物 ID 在 constants 与文档之间一致', () => {
  const docIds = new Set()
  // 「原 ART-XX …… 已并入」「ART-XX 已退役」这类历史说明不算现役引用：
  // 编号纪律要求保留历史含义，所以必须允许文档解释「这个编号现在是什么」。
  const HISTORICAL = /(原\s*|已并入|已退役|不再|保留不复用|历史)/
  for (const f of [...skillFiles, ...refFiles]) {
    const lines = readFileSync(f, 'utf8').split('\n')
    for (const line of lines) {
      const isNote = HISTORICAL.test(line)
      for (const m of line.matchAll(/\bART-(\d\d)\b/g)) {
        const id = `ART-${m[1]}`
        // 视图 ID 也允许出现在「由 --render 生成」的说明里
        if (isNote) continue
        docIds.add(id)
      }
    }
  }
  // 文档里允许出现两类 ID：版本化产物（ARTIFACTS）与人读视图（RENDERS），
  // 二者都必须在 constants 登记；未登记的编号不得出现在文档里。
  const known = new Set([...Object.keys(ARTIFACTS), ...Object.keys(RENDERS)])
  const unknown = [...docIds].filter((id) => !known.has(id) && !['45', '46', '47', '48', '49'].includes(id.split('-')[1]))
  assert.deepEqual(unknown, [], `文档引用了未登记的产物：${unknown.join(', ')}`)
})

test('ART-43 的产生者是适配器，不是 A4', () => {
  assert.equal(ARTIFACTS['ART-43'].producer, 'adapter')
  const src = readFileSync(join(ROOT, 'lib/checks.mjs'), 'utf8')
  assert.match(src, /export function buildCoverage/, '覆盖矩阵必须由适配器生成')
})

test('状态到架构状态的映射覆盖全部 17 状态', () => {
  assert.equal(Object.keys(STATE_TO_ORCHESTRATION).length, 17)
  for (const s of STATES) assert.ok(STATE_TO_ORCHESTRATION[s], `${s} 缺映射`)
})

process.stdout.write('\n插件打包\n')

const pluginJsonPath = join(ROOT, '.claude-plugin/plugin.json')
const marketplacePath = join(REPO, '.claude-plugin/marketplace.json')
const pluginJson = existsSync(pluginJsonPath) ? JSON.parse(readFileSync(pluginJsonPath, 'utf8')) : null
const marketplace = existsSync(marketplacePath) ? JSON.parse(readFileSync(marketplacePath, 'utf8')) : null

test('plugin.json 存在且 name 合规（kebab-case）', () => {
  assert.ok(pluginJson, '缺 .cac/.claude-plugin/plugin.json')
  assert.match(pluginJson.name, /^[a-z0-9]+(-[a-z0-9]+)*$/, `name 不是 kebab-case：${pluginJson.name}`)
  assert.ok(pluginJson.description, '缺 description')
  assert.ok(pluginJson.version, '缺 version')
})

test('plugin.json 声明的组件路径都存在', () => {
  for (const key of ['skills', 'agents', 'workflows']) {
    const v = pluginJson[key]
    assert.ok(v, `plugin.json 缺 ${key}`)
    for (const p of Array.isArray(v) ? v : [v]) {
      assert.ok(existsSync(join(ROOT, p)), `${key} 指向不存在的路径：${p}`)
    }
  }
})

test('agents 逐个声明（目录形式不被接受）', () => {
  // 清单里 agents 必须是文件数组，不能是目录
  assert.ok(Array.isArray(pluginJson.agents), 'agents 必须是路径数组')
  for (const p of pluginJson.agents) assert.match(p, /\.md$/, `agents 条目必须是 .md 文件：${p}`)
  assert.equal(pluginJson.agents.length, 5, '应声明 5 个专业 Subagent')
})

test('engines 声明了 claude-code 版本范围', () => {
  assert.ok(pluginJson.engines?.['claude-code'], '缺 engines.claude-code')
  assert.match(pluginJson.engines['claude-code'], /^>=/, '必须是版本范围')
})

test('六个操作技能带 disable-model-invocation: true', () => {
  // 这是 P6（人工最终决策）的机制保障：模型不能自行触发门禁与全局状态写入
  for (const op of ['cac-start', 'cac-run', 'cac-gate', 'cac-status', 'cac-rerun', 'cac-batch']) {
    const front = frontmatterOf(join(ROOT, 'skills', op, 'SKILL.md'))
    assert.match(front, /^disable-model-invocation: true$/m, `${op} 缺 disable-model-invocation: true`)
  }
})

test('领域技能不带 disable-model-invocation（应可被模型按 description 加载）', () => {
  const domain = ['cac-workflow', 'cac-doc-writing', 'cac-evidence-retrieval', 'cac-legacy-saas', 'cac-data-schema', 'cac-api-mq', 'cac-runtime-evidence', 'cac-design-review', 'cac-checklists', 'cac-requirement-fetch']
  for (const d of domain) {
    const front = frontmatterOf(join(ROOT, 'skills', d, 'SKILL.md'))
    assert.doesNotMatch(front, /^disable-model-invocation:/m, `${d} 不应禁止模型调用：领域技能是给子代理读的`)
  }
})

test('frontmatter 解析辅助函数自检', () => {
  const front = frontmatterOf(join(ROOT, 'skills/cac-gate/SKILL.md'))
  assert.match(front, /^name: cac-gate$/m)
  assert.match(front, /^description: /m)
})


test('marketplace.json 存在、name 合规、source 指向真实插件目录', () => {
  assert.ok(marketplace, '缺 .claude-plugin/marketplace.json')
  assert.match(marketplace.name, /^[a-z0-9]+(-[a-z0-9]+)*$/, `marketplace name 不是 kebab-case：${marketplace.name}`)
  assert.ok(marketplace.owner?.name, '缺 owner.name')
  assert.ok(Array.isArray(marketplace.plugins) && marketplace.plugins.length > 0, '缺 plugins[]')
  for (const entry of marketplace.plugins) {
    assert.ok(entry.name, 'plugin 条目缺 name')
    assert.match(entry.source, /^\.\//, `source 必须以 ./ 开头：${entry.source}`)
    const dir = join(REPO, entry.source)
    assert.ok(existsSync(join(dir, '.claude-plugin/plugin.json')), `${entry.source} 下缺 plugin.json`)
    const manifest = JSON.parse(readFileSync(join(dir, '.claude-plugin/plugin.json'), 'utf8'))
    assert.equal(manifest.name, entry.name, `marketplace 条目名 ${entry.name} 与 plugin.json 的 ${manifest.name} 不一致`)
  }
})

test('插件名不与 .claude/ 那套实现冲突', () => {
  // .claude/ 用 etp- 前缀与 awf.js；.cac 用 cac- 前缀与 awf-wf1/wf2。混用会让同名组件互相覆盖。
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
