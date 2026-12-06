// awf.js 编排脚本自测：不调用任何子代理，用 stub 验证格式约束、状态路由与停点行为。
//
// 运行：node tests/awf-workflow.test.mjs
//
// 为什么需要这个测试：`.claude/workflows/awf.js` 里的顶层 `return`、全局 agent()/log()/phase()
// 都只在 Workflow 运行时存在，普通 node 无法直接执行。这里用 AsyncFunction 包一层，
// 把这些全局替换成 stub，就能在本地验证「脚本能不能被解析、路由表是否自洽、停点是否按预期返回」。

import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..')
const scriptPath = path.join(repoRoot, '.claude/workflows/awf.js')
const rulesPath = path.join(repoRoot, '.claude/skills/etp-awf-workflow/references/orchestration-rules.md')

// 归一化行尾：仓库 core.autocrlf=true，检出可能是 CRLF；比对逻辑必须与行尾无关。
const normalize = (text) => text.replace(/\r\n/g, '\n')

// 配置根用插件自带的零依赖 YAML 子集解析：仓库没有 node_modules，
// 不能指望 js-yaml；而且这样测的就是运行时真正会用的那个解析器。
const { parse: parseYaml } = await import(
  path.join(repoRoot, 'plugins/dsh-awf/lib/yaml.js')
)

const src = normalize(fs.readFileSync(scriptPath, 'utf8'))

// ── 1. 拆出 meta 与脚本正文 ─────────────────────────────────────────────────

const metaMatch = src.match(/^export const meta = (\{[\s\S]*?\n\})\n/)
assert.ok(metaMatch, '脚本必须以 `export const meta = {...}` 作为第一条语句开头')
const metaLiteral = metaMatch[1]
const body = src.slice(metaMatch[0].length)
assert.ok(body.trim().length > 0, 'meta 之后必须有脚本正文')

// meta 必须是纯字面量：能被求值成对象，且不含函数/引用
const meta = new Function(`return (${metaLiteral})`)()
assert.equal(typeof meta.name, 'string', 'meta.name 必填')
assert.equal(typeof meta.description, 'string', 'meta.description 必填')

// 确定性约束：脚本不得使用 Date.now()/Math.random()/new Date()
for (const banned of ['Date.now', 'Math.random', 'new Date']) {
  assert.ok(!src.includes(banned), `脚本不得使用 ${banned}（破坏 resume 的确定性）`)
}
// 脚本环境无 fs / Node API
for (const banned of ['require(', 'from "node:', "from 'node:", 'process.env', 'import ']) {
  assert.ok(!src.includes(banned), `脚本不得使用 ${banned}（workflow 环境无 Node API）`)
}
// 不许 TS 语法
assert.ok(!/^\s*(interface|type)\s+\w+/m.test(body), '脚本必须是纯 JavaScript，不能出现 TS 类型声明')

// ── 2. 静态一致性：phase 标题、agentType、C 检查项 ──────────────────────────

const phaseTitles = (meta.phases || []).map((p) => p.title)
assert.ok(phaseTitles.length > 0, 'meta.phases 不能为空')

// 所有 phase()/opts.phase 用到的标题都必须在 meta.phases 里（标题必须完全一致）
const usedPhases = new Set()
for (const m of body.matchAll(/^\s*phase:\s*'([^']+)'/gm)) usedPhases.add(m[1])
for (const t of usedPhases) {
  assert.ok(phaseTitles.includes(t), `脚本使用了未在 meta.phases 声明的阶段标题：${t}`)
}

// 每个阶段派发的 agentType 必须在 .claude/agents/ 下存在
const agentTypes = new Set()
for (const m of body.matchAll(/agentType:\s*'([^']+)'/g)) agentTypes.add(m[1])
assert.ok(agentTypes.size >= 6, `至少应派发 6 类代理（A0 控制器 + A1–A5），实际 ${agentTypes.size}`)
for (const t of agentTypes) {
  const f = path.join(repoRoot, '.claude/agents', `${t}.md`)
  assert.ok(fs.existsSync(f), `agentType「${t}」没有对应的 .claude/agents/${t}.md`)
  const fm = normalize(fs.readFileSync(f, 'utf8')).match(/^---\n([\s\S]*?)\n---/)
  assert.ok(fm, `${t}.md 缺少 frontmatter`)
  assert.ok(new RegExp(`^name:\\s*${t}$`, 'm').test(fm[1]), `${t}.md 的 frontmatter name 必须等于文件名`)
}

// 17 个状态必须全部出现在 ROUTE 表里
const STATES = [
  'CREATED', 'BASELINE_CONFIRMED', 'A1_RUNNING', 'A2_RUNNING', 'WAITING_G1',
  'A3_RUNNING', 'WAITING_RUNTIME_EVIDENCE', 'WAITING_G2', 'A4_RUNNING', 'A5_RUNNING',
  'CONDITIONAL_RESOLUTION', 'DESIGN_REVISION', 'WAITING_DEPENDENCY', 'WAITING_G3',
  'COMPLETED_AUTO', 'COMPLETED', 'BLOCKED',
]
for (const s of STATES) {
  assert.ok(new RegExp(`^\\s{2}${s}:`, 'm').test(body), `ROUTE 表缺少状态 ${s}`)
}
// 状态清单必须与 state-machine.md 一致
const stateMachine = fs.readFileSync(
  path.join(repoRoot, '.claude/skills/etp-awf-workflow/references/state-machine.md'), 'utf8')
for (const s of STATES) {
  assert.ok(stateMachine.includes(`\`${s}\``), `state-machine.md 缺少状态 ${s}`)
}

// 五个阶段与其 C 检查项必须与 orchestration-rules.md §2.4 一致
const rules = normalize(fs.readFileSync(rulesPath, 'utf8'))
const EXPECT_CHECKS = {
  A1: ['C13', 'C14'],
  A2: ['C01', 'C02'],
  A3: ['C03', 'C04', 'C19'],
  A4: ['C05', 'C06', 'C07', 'C11', 'C15', 'C20'],
  A5: ['C08', 'C09', 'C12', 'C15', 'C16', 'C17', 'C18'],
}
for (const [stage, checks] of Object.entries(EXPECT_CHECKS)) {
  const m = body.match(new RegExp(`\\n  ${stage}: \\{[\\s\\S]*?checks: \\[([^\\]]+)\\]`))
  assert.ok(m, `STAGES.${stage} 缺少 checks`)
  const got = m[1].match(/C\d+/g)
  assert.deepEqual(got, checks, `STAGES.${stage}.checks 与规则不一致：${got} ≠ ${checks}`)
  const ruleLine = rules.match(new RegExp(`- ${stage} → ([^\\n]+)`))
  assert.ok(ruleLine, `orchestration-rules.md §2.4 缺少 ${stage} 的 C 检查项`)
  assert.deepEqual(ruleLine[1].match(/C\d+/g), checks, `orchestration-rules.md §2.4 中 ${stage} 的 C 检查项不一致`)
}

// ── 3. 用 stub 执行脚本 ────────────────────────────────────────────────────

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const workflow = new AsyncFunction('args', 'agent', 'log', 'phase', 'budget', body)

async function run(args, script, opts = {}) {
  const calls = []
  const logs = []
  const phases = []
  const agentImpl = async (prompt, options = {}) => {
    calls.push({ label: options.label, agentType: options.agentType, phase: options.phase, prompt })
    const next = script.shift()
    if (next === undefined) throw new Error(`未预设的 agent 调用：${options.label}`)
    if (typeof next === 'function') return next(prompt)
    return next
  }
  const budget = opts.budget || { total: null, spent: () => 0, remaining: () => Infinity }
  const result = await workflow(args, agentImpl, (m) => logs.push(m), (t) => phases.push(t), budget)
  return { result, calls, logs, phases, leftover: script }
}

const PREFLIGHT = (state, extra = {}) => ({
  repoRoot: '/repo',
  usId: 'US-2026-001',
  verifyMode: 'iterative',
  state,
  nextStage: 'A1',
  artifacts: [],
  worktree: {
    path: '/repo-wt', branch: 'awf/US-2026-001',
    baseCommit: 'abc123', headCommit: 'abc123', headMatches: true, ideOpened: true,
  },
  baseline: { repository: 'etp@abc123', knowledgeGraph: 'none', documentation: 'v1', skills: 'v1' },
  stop: { stop: false, reason: '', baselineValid: true },
  ...extra,
})

const STAGE_OK = (stage, extra = {}) => ({
  stage,
  bundleId: `${stage}-001`,
  version: 1,
  status: 'final',
  files: [{ path: `${stage}/x.yaml` }],
  counts: { summary: 'ok' },
  blocked: [],
  needHuman: [],
  next: 'next',
  ...extra,
})

const VERIFY_OK = (stateAfter, checks = []) => ({
  passed: true,
  stateAfter,
  checks,
  failures: [],
})

const tests = []
const test = (name, fn) => tests.push({ name, fn })

// ── 3.1 入参与模式 ──────────────────────────────────────────────────────────

test('缺少 usId 直接报错，不派发任何代理', async () => {
  const { result, calls } = await run({}, [])
  assert.equal(result.status, 'error')
  assert.match(result.error, /usId/)
  assert.equal(calls.length, 0)
})

test('dryRun 只做 Preflight，不改状态', async () => {
  const { result, calls } = await run({ usId: 'US-2026-001', dryRun: true }, [PREFLIGHT('A3_RUNNING')])
  assert.equal(result.status, 'stopped')
  assert.equal(result.state, 'A3_RUNNING')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].agentType, 'etp-awf-controller')
})

test('未知状态报错并列出合法状态', async () => {
  const { result } = await run({ usId: 'US-2026-001' }, [PREFLIGHT('WHATEVER')])
  assert.equal(result.status, 'error')
  assert.ok(result.detail.allowed.includes('WAITING_G1'))
})

test('forceStage 与 manifest 状态不一致时拒绝执行', async () => {
  const { result, calls } = await run({ usId: 'US-2026-001', forceStage: 'A4' }, [PREFLIGHT('BASELINE_CONFIRMED')])
  assert.equal(result.status, 'error')
  assert.match(result.error, /forceStage=A4/)
  assert.equal(calls.length, 1, '不应派发阶段代理')
})

// ── 3.2 停点 ────────────────────────────────────────────────────────────────

test('CREATED 是停点，指向 /etp-awf-start', async () => {
  const { result } = await run({ usId: 'US-2026-001' }, [PREFLIGHT('CREATED')])
  assert.equal(result.status, 'stopped')
  assert.match(result.next, /\/etp-awf-start/)
})

test('WAITING_G1/G2/G3 都停点并给出门禁命令', async () => {
  for (const [state, gate] of [['WAITING_G1', 'G1'], ['WAITING_G2', 'G2'], ['WAITING_G3', 'G3']]) {
    const { result } = await run({ usId: 'US-2026-001' }, [PREFLIGHT(state)])
    assert.equal(result.status, 'stopped')
    assert.equal(result.gate, gate)
    assert.equal(result.next, `/etp-awf-gate ${gate}`)
  }
})

test('COMPLETED / BLOCKED / WAITING_DEPENDENCY 停点且不再派发', async () => {
  for (const state of ['COMPLETED', 'BLOCKED', 'WAITING_DEPENDENCY']) {
    const { result, calls } = await run({ usId: 'US-2026-001' }, [PREFLIGHT(state)])
    assert.equal(result.status, 'stopped')
    assert.equal(result.state, state)
    assert.equal(calls.length, 1)
  }
})

// ── 3.3 正常推进 ────────────────────────────────────────────────────────────

test('final 模式：A1 → A2 → 停在 G1', async () => {
  const script = [
    PREFLIGHT('BASELINE_CONFIRMED'),
    STAGE_OK('A1'), VERIFY_OK('A2_RUNNING', [{ id: 'C13', result: 'pass' }]),
    STAGE_OK('A2'), VERIFY_OK('WAITING_G1', [{ id: 'C01', result: 'pass' }]),
  ]
  const { result, calls, leftover } = await run({ usId: 'US-2026-001' }, script)
  assert.equal(leftover.length, 0, '脚本用光了预设响应')
  assert.equal(result.status, 'stopped')
  assert.equal(result.gate, 'G1')
  assert.equal(result.lastStage.stage, 'A2')
  const order = calls.map((c) => c.label)
  assert.deepEqual(order, ['preflight', 'a1 etp-requirement-collector', 'verify A1', 'a2 etp-requirement-analyst', 'verify A2'])
  assert.deepEqual(calls.map((c) => c.agentType), [
    'etp-awf-controller', 'etp-requirement-collector', 'etp-awf-controller',
    'etp-requirement-analyst', 'etp-awf-controller',
  ])
  assert.equal(result.actions, 2)
})

test('quick 模式：A2/A3 不进 G1/G2，A5 PASS 后落 COMPLETED_AUTO 而不是 G3', async () => {
  const script = [
    PREFLIGHT('A2_RUNNING', { verifyMode: 'quick' }),
    STAGE_OK('A2'), VERIFY_OK('A3_RUNNING'),
    STAGE_OK('A3'), VERIFY_OK('A4_RUNNING'),
    STAGE_OK('A4'), VERIFY_OK('A5_RUNNING'),
    STAGE_OK('A5', { conclusion: 'PASS' }), VERIFY_OK('WAITING_G3'),
  ]
  const { result, calls, leftover } = await run({ usId: 'US-2026-001', verifyMode: 'quick' }, script)
  assert.equal(leftover.length, 0)
  assert.equal(result.status, 'stopped')
  assert.equal(result.state, 'COMPLETED_AUTO', 'quick 模式不得停在人工门禁，A5 通过后落 COMPLETED_AUTO')
  assert.equal(result.gate, undefined, 'quick 模式不应返回 gate')
  assert.equal(result.verifyMode, 'quick')
  const stages = calls.map((c) => c.label)
  assert.deepEqual(stages, [
    'preflight',
    'a2 etp-requirement-analyst', 'verify A2',
    'a3 etp-impact-analyst', 'verify A3',
    'a4 etp-technical-designer', 'verify A4',
    'a5 etp-design-reviewer', 'verify A5',
  ])
})

test('旧 draft 参数按 quick 语义处理，产物不可交付', async () => {
  // A0 就算返回 WAITING_G2，quick 模式下也会被纠正为 A4_RUNNING
  const script = [
    PREFLIGHT('A3_RUNNING', { verifyMode: 'quick' }),
    STAGE_OK('A3'), VERIFY_OK('WAITING_G2'),
    STAGE_OK('A4'), VERIFY_OK('A5_RUNNING'),
    STAGE_OK('A5', { conclusion: 'PASS' }), VERIFY_OK('WAITING_G3'),
  ]
  const { result } = await run({ usId: 'US-2026-001', mode: 'draft', maxActions: 1 }, script)
  assert.equal(result.verifyMode, 'quick')
  assert.equal(result.status, 'max_actions')
  assert.equal(result.state, 'A4_RUNNING', 'draft 等价 quick：WAITING_G2 被纠正为下一阶段 A4_RUNNING')
})

test('子代理上报的 omissions 会被累积进返回值（供 ART-49）', async () => {
  const script = [
    PREFLIGHT('A1_RUNNING', { verifyMode: 'quick' }),
    STAGE_OK('A1', {
      omissions: [{ elementId: 'CE-03', reason: '未确认租户隔离方式', impactIfWrong: '串租户', suggestedOwner: '研发负责人' }],
    }),
    VERIFY_OK('A2_RUNNING'),
  ]
  const { result } = await run({ usId: 'US-2026-001', verifyMode: 'quick', maxActions: 1 }, script)
  assert.equal(result.omissions.length, 1)
  assert.equal(result.omissions[0].elementId, 'CE-03')
  assert.equal(result.omissions[0].stage, 'A1')
})

test('工作树 HEAD 与 base_commit 不一致时直接报错，不派发阶段', async () => {
  const pre = PREFLIGHT('A1_RUNNING', {
    worktree: { path: '/repo-wt', branch: 'awf/US-2026-001', baseCommit: 'abc123', headCommit: 'def456', headMatches: false },
  })
  const { result, calls } = await run({ usId: 'US-2026-001' }, [pre])
  assert.equal(result.status, 'error')
  assert.match(result.error, /工作树 HEAD/)
  assert.equal(calls.length, 1, '只允许 Preflight 这一次调用')
})

test('缺少工作树时拒绝推进', async () => {
  const pre = PREFLIGHT('A1_RUNNING', { worktree: undefined })
  const { result } = await run({ usId: 'US-2026-001' }, [pre])
  assert.equal(result.status, 'error')
  assert.match(result.error, /工作树/)
})

test('基线无效（缺 L0/L1）时拒绝推进', async () => {
  const pre = PREFLIGHT('A1_RUNNING', { stop: { stop: true, reason: 'AGENTS.md 缺少 L1 ETP 章节', baselineValid: false } })
  const { result } = await run({ usId: 'US-2026-001' }, [pre])
  assert.equal(result.status, 'error')
  assert.match(result.error, /基线无效/)
})

test('CONDITIONAL_RESOLUTION 是停点，脚本不自行关闭条件', async () => {
  const { result } = await run({ usId: 'US-2026-001' }, [PREFLIGHT('CONDITIONAL_RESOLUTION')])
  assert.equal(result.status, 'stopped')
  assert.equal(result.state, 'CONDITIONAL_RESOLUTION')
  assert.match(result.next, /\/etp-awf-review/)
})

test('WAITING_RUNTIME_EVIDENCE 是停点', async () => {
  const { result } = await run({ usId: 'US-2026-001' }, [PREFLIGHT('WAITING_RUNTIME_EVIDENCE')])
  assert.equal(result.status, 'stopped')
  assert.equal(result.state, 'WAITING_RUNTIME_EVIDENCE')
})

test('COMPLETED_AUTO 是停点并提示不可交付', async () => {
  const { result } = await run({ usId: 'US-2026-001' }, [PREFLIGHT('COMPLETED_AUTO')])
  assert.equal(result.status, 'stopped')
  assert.match(result.reason, /不得作为开发交接依据/)
})

test('maxActions 达到上限时返回 max_actions 停点', async () => {
  const script = [
    PREFLIGHT('BASELINE_CONFIRMED'),
    STAGE_OK('A1'), VERIFY_OK('A2_RUNNING'),
    STAGE_OK('A2'), VERIFY_OK('WAITING_G1'),
  ]
  const { result } = await run({ usId: 'US-2026-001', maxActions: 1 }, script)
  assert.equal(result.status, 'max_actions')
  assert.equal(result.state, 'A2_RUNNING')
  assert.equal(result.actions, 1)
})

test('token 预算不足时主动停下，不改状态', async () => {
  const budget = { total: 100000, spent: () => 60000, remaining: () => 40000 }
  const { result, calls } = await run({ usId: 'US-2026-001' }, [PREFLIGHT('A1_RUNNING')], { budget })
  assert.equal(result.status, 'max_actions')
  assert.equal(result.state, 'A1_RUNNING')
  assert.match(result.reason, /预算/)
  assert.equal(calls.length, 1)
})

// ── 3.4 失败与重试 ──────────────────────────────────────────────────────────

test('阶段校验连续两次失败 → BLOCKED', async () => {
  const script = [
    PREFLIGHT('A1_RUNNING'),
    STAGE_OK('A1'), { passed: false, stateAfter: 'A1_RUNNING', checks: [], failures: ['字段缺失'] },
    STAGE_OK('A1'), { passed: false, stateAfter: 'A1_RUNNING', checks: [], failures: ['字段缺失'] },
  ]
  const { result, leftover } = await run({ usId: 'US-2026-001' }, script)
  assert.equal(leftover.length, 0)
  assert.equal(result.status, 'stopped')
  assert.equal(result.state, 'BLOCKED')
})

test('第二次校验通过则继续推进', async () => {
  const script = [
    PREFLIGHT('A1_RUNNING'),
    STAGE_OK('A1'), { passed: false, stateAfter: 'A1_RUNNING', checks: [], failures: ['引用未闭合'] },
    STAGE_OK('A1', { version: 2 }), VERIFY_OK('A2_RUNNING'),
    STAGE_OK('A2'), VERIFY_OK('WAITING_G1'),
  ]
  const { result, leftover } = await run({ usId: 'US-2026-001' }, script)
  assert.equal(leftover.length, 0)
  assert.equal(result.gate, 'G1')
  assert.equal(result.lastStage.stage, 'A2')
})

test('子代理返回 null 两次 → 报错停止，不按成功推进', async () => {
  const { result } = await run({ usId: 'US-2026-001' }, [PREFLIGHT('A1_RUNNING'), null, null])
  assert.equal(result.status, 'error')
  assert.match(result.error, /A1/)
})

test('Preflight 返回 null → 直接报错', async () => {
  const { result } = await run({ usId: 'US-2026-001' }, [null])
  assert.equal(result.status, 'error')
  assert.match(result.error, /Preflight/)
})

test('A0 控制面返回非法状态时报错', async () => {
  const script = [PREFLIGHT('A1_RUNNING'), STAGE_OK('A1'), VERIFY_OK('NOT_A_STATE')]
  const { result } = await run({ usId: 'US-2026-001' }, script)
  assert.equal(result.status, 'error')
  assert.match(result.error, /非法状态|未知状态/)
})

// ── 3.5 评审回流 ────────────────────────────────────────────────────────────

test('A5 FAIL → DESIGN_REVISION → 定向回派 A3 → 重跑 A5', async () => {
  const script = [
    PREFLIGHT('A5_RUNNING'),
    STAGE_OK('A5', { conclusion: 'FAIL' }), VERIFY_OK('DESIGN_REVISION'),
    { targetAgent: 'A3', round: 1, issues: ['IMPACT-007 缺运行时证据'], invalidated: ['A3-001'], stop: false },
    STAGE_OK('A3', { version: 2 }), VERIFY_OK('A5_RUNNING'),
    STAGE_OK('A5', { version: 2, conclusion: 'PASS' }), VERIFY_OK('WAITING_G3'),
  ]
  const { result, calls, leftover } = await run({ usId: 'US-2026-001' }, script)
  assert.equal(leftover.length, 0)
  assert.equal(result.gate, 'G3')
  const labels = calls.map((c) => c.label)
  assert.ok(labels.includes('a3 etp-impact-analyst'), '必须回派 A3')
  assert.equal(labels.filter((l) => l === 'a5 etp-design-reviewer').length, 2, 'A5 必须重跑')
  // 修订指令必须进 prompt
  const a3Call = calls.find((c) => c.label === 'a3 etp-impact-analyst')
  assert.match(a3Call.prompt, /IMPACT-007/)
  assert.match(a3Call.prompt, /本轮修订指令/)
})

test('回流轮次超过两轮 → DISPUTE 并 BLOCKED，不再派发', async () => {
  const script = [
    PREFLIGHT('DESIGN_REVISION'),
    { targetAgent: 'A4', round: 3, issues: ['DESIGN-003'], invalidated: [], stop: true, stopReason: '超过两轮' },
  ]
  const { result, calls } = await run({ usId: 'US-2026-001' }, script)
  assert.equal(result.status, 'stopped')
  assert.equal(result.state, 'BLOCKED')
  assert.equal(calls.length, 2, '不应再派发阶段代理')
})

// ── 3.6 prompt 装配 ─────────────────────────────────────────────────────────

test('阶段 prompt 含必读、基线、约束与输出目录', async () => {
  const script = [
    PREFLIGHT('BASELINE_CONFIRMED'),
    STAGE_OK('A1'), VERIFY_OK('A2_RUNNING'),
    STAGE_OK('A2'), VERIFY_OK('WAITING_G1'),
  ]
  const { calls } = await run({ usId: 'US-2026-001', usRef: 'https://us/1' }, script)
  const a1 = calls.find((c) => c.label === 'a1 etp-requirement-collector').prompt
  for (const must of [
    '/repo', 'docs/awf/US-2026-001/01-source/',
    'etp-awf-workflow/SKILL.md', 'orchestration-rules.md', 'artifact-protocol.md',
    'etp-requirement-fetch/SKILL.md', 'https://us/1',
    'repository: etp@abc123', 'evidence_gap', 'not_applicable',
  ]) {
    assert.ok(a1.includes(must), `A1 prompt 缺少「${must}」`)
  }
  for (const must of ['AGENTS.md', '财经云', '检索纪律', '验证模式：iterative', 'retrieval_mode']) {
    assert.ok(a1.includes(must), `A1 prompt 缺少「${must}」`)
  }
  const a2 = calls.find((c) => c.label === 'a2 etp-requirement-analyst').prompt
  assert.ok(a2.includes('docs/awf/US-2026-001/02-requirement/'))
  assert.ok(a2.includes('C01'), 'A2 prompt 应提示适用检查项所在文件')
  const ctrl = calls.find((c) => c.label === 'verify A1').prompt
  for (const must of ['校验八步', 'C13', 'C14', 'sha256', 'workflow-report.md', '证据引用存在性', 'platform_context']) {
    assert.ok(ctrl.includes(must), `校验 prompt 缺少「${must}」`)
  }
})

// ── 3.6b 配置根（约定配置的唯一事实源） ────────────────────────────────────

// 为什么测这个：设计文档 §2.2 把路径登记成一份清单，但清单本身会腐坏——
// 有人改技能目录名、删模板、换文件名，配置根却还指着旧路径，于是子代理
// 装配时读到不存在的文件，最后退化成「按常识编」。这里把清单和磁盘钉死。
const configPath = path.join(repoRoot, '.claude/awf-config.yaml')
const configSrc = normalize(fs.readFileSync(configPath, 'utf8'))

test('配置根可解析，且声明了 paths 与 defaults 两段', () => {
  const cfg = parseYaml(configSrc)
  assert.equal(cfg.kind, 'awf-config')
  assert.equal(typeof cfg.version, 'number', '配置根必须有数字版本号')
  assert.ok(cfg.paths && Object.keys(cfg.paths).length > 0, 'paths 段不能为空')
  assert.ok(cfg.defaults && Object.keys(cfg.defaults).length > 0, 'defaults 段不能为空')
})

test('配置根登记的每个路径都在磁盘上存在', () => {
  const cfg = parseYaml(configSrc)
  const missing = []
  for (const [key, spec] of Object.entries(cfg.paths)) {
    // origin: generated 表示这是每个批次由人新建的产物（如 portfolio.yaml），
    // 缺失是常态，不该按"配置腐坏"处理。
    if (spec.origin === 'generated') continue
    for (const raw of [spec.path, spec.path_alt].filter(Boolean)) {
      const p = raw.split('#')[0]
      if (p.includes('<module>')) continue // 占位符，按 applicable_modules 展开
      if (!fs.existsSync(path.join(repoRoot, p))) missing.push(`${key} -> ${p}`)
    }
  }
  assert.deepEqual(missing, [], `配置根指向了不存在的文件：${missing.join('；')}`)
})

test('generated 项必须说明缺失时的行为是 ignore（不阻断）', () => {
  const cfg = parseYaml(configSrc)
  for (const [key, spec] of Object.entries(cfg.paths)) {
    if (spec.origin !== 'generated') continue
    assert.equal(spec.missing, 'ignore',
      `${key} 是生成物，缺失不该阻断流程`)
  }
})

test('配置根的自指项指向自己（defaults 键）', () => {
  const cfg = parseYaml(configSrc)
  assert.equal(cfg.paths.defaults.path, '.claude/awf-config.yaml')
})

test('配置根覆盖全部 11 个技能，不多不少', () => {
  const cfg = parseYaml(configSrc)
  const registered = Object.keys(cfg.paths)
    .filter((k) => k.startsWith('skills.'))
    .map((k) => k.slice('skills.'.length))
    .sort()
  const onDisk = fs.readdirSync(path.join(repoRoot, '.claude/skills'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
  assert.deepEqual(registered, onDisk, '配置根的技能清单与 .claude/skills/ 目录必须一致')
})

test('verify_mode 在配置根里没有默认值（必须由人每次给）', () => {
  const cfg = parseYaml(configSrc)
  assert.equal(cfg.defaults.verify_mode, null,
    'verify_mode 是风险态度而非技术参数：给了默认值就等于允许「不问就按未评审跑」')
})

test('配置根的默认值与 awf.js 的内建值一致', () => {
  const cfg = parseYaml(configSrc)
  const maxM = src.match(/const MAX_ACTIONS = [^\n]*: (\d+)/)
  const budgetM = src.match(/const MIN_BUDGET_LEFT = (\d+)/)
  assert.ok(maxM && Number(maxM[1]) === cfg.defaults.max_actions,
    `max_actions 不一致：脚本 ${maxM && maxM[1]} vs 配置 ${cfg.defaults.max_actions}`)
  assert.ok(budgetM && Number(budgetM[1]) === cfg.defaults.budget_floor,
    `budget_floor 不一致：脚本 ${budgetM && budgetM[1]} vs 配置 ${cfg.defaults.budget_floor}`)
})

test('verify_mode 无静默默认值：缺参即拒绝，不得回落 iterative', () => {
  // 设计约束：verify_mode 是「风险态度」，缺失时按默认推进会让产物被静默标成 VALID 可交付。
  assert.ok(!/ARG_VERIFY_MODE\s*\|\|\s*'iterative'/.test(src),
    'awf.js 不得在 verify_mode 缺失时回落 iterative')
  assert.ok(!/normalizeVerifyMode\(pre\.verifyMode\)\s*\|\|\s*'iterative'/.test(src),
    'awf.js 不得用 Preflight 结果回落 iterative')
  assert.ok(/verify_mode 缺失：/.test(src),
    'awf.js 必须在 verify_mode 缺失时显式报错')
})

test('change_tier：默认 T1、可从 manifest 读取、并且真的下发给子代理', () => {
  const cfg = parseYaml(configSrc)
  assert.equal(cfg.defaults.change_tier, 'T1', '配置根必须登记 change_tier 默认值')
  // 内建默认值必须与配置根一致
  assert.ok(/changeTier:\s*ARG_CHANGE_TIER\s*\|\|\s*'T1'/.test(src),
    'awf.js 的内建 change_tier 默认值必须与配置根一致（T1）')
  // Preflight schema 必须能收回 manifest 里的 change_tier，否则 manifest 不是事实源
  assert.ok(/changeTier:\s*\{\s*enum:\s*\['T0',\s*'T1',\s*'T2'\]\s*\}/.test(src),
    'PREFLIGHT_SCHEMA 必须包含 changeTier 枚举')
  assert.ok(/ctx\.changeTier\s*=\s*ARG_CHANGE_TIER\s*\|\|\s*normalizeChangeTier\(pre\.changeTier\)/.test(src),
    'change_tier 必须按 调用参数 > manifest > 默认 取值')
  // 三个等级都必须有下发给子代理的说明，否则「按 tier 裁剪」是空指令
  for (const tier of ['T0', 'T1', 'T2']) {
    assert.ok(new RegExp(`\\b${tier}:\\s*\\[`).test(src), `TIER_NOTE 缺少 ${tier} 的说明`)
  }
  assert.ok(/briefChangeTier\(\)/.test(src), 'change_tier 说明必须真的进入派发 prompt')
})

test('gates-and-checks 里必须有 change_tier 与风险规则表（不得只留裸编号）', () => {
  const g = normalize(fs.readFileSync(
    path.join(repoRoot, '.claude/skills/etp-awf-workflow/references/gates-and-checks.md'), 'utf8'))
  assert.ok(/### 0\.1 change_tier 判定/.test(g), 'change_tier 判定表必须落在 gates-and-checks.md')
  assert.ok(/### 4\.1 风险等级确定性规则/.test(g), '风险规则表必须落在 gates-and-checks.md')
  // 五级齐全
  for (const lv of ['BLOCKER', 'HIGH', 'MEDIUM', 'LOW', 'INFO']) {
    assert.ok(g.includes(lv), `风险规则表缺少等级 ${lv}`)
  }
  // 判定归属：模型只提案，controller 决定
  assert.ok(/change_tier_hits\[\]/.test(g), '必须定义 change_tier_hits[] 上报字段')
})

test('S01–S15 在 saas-checklist.md 里逐条有编号（不是只有区间端点）', () => {
  const c = normalize(fs.readFileSync(
    path.join(repoRoot, '.claude/skills/etp-legacy-saas-analysis/references/saas-checklist.md'), 'utf8'))
  const heads = [...c.matchAll(/^## (S\d{2}) /gm)].map((m) => m[1])
  assert.deepEqual(heads, Array.from({ length: 15 }, (_, i) => `S${String(i + 1).padStart(2, '0')}`),
    'S01–S15 必须逐个有独立章节，缺项或乱序都算缺陷')
})

test('ID 前缀表登记了所有在用的前缀（含 EVIDENCE/GLOSS/IV/CONTRACT/WF）', () => {
  const ap = normalize(fs.readFileSync(
    path.join(repoRoot, '.claude/skills/etp-awf-workflow/references/artifact-protocol.md'), 'utf8'))
  for (const p of ['EVIDENCE-NNN', 'GLOSS-NNN', 'IV-NNN', 'CONTRACT-NNN', 'WF-NNN']) {
    assert.ok(ap.includes(p), `ID 前缀表缺少 ${p}`)
  }
  assert.ok(!/`EVD-/.test(ap.replace(/`EVD-` 是历史别名/g, '')),
    'artifact-protocol 不得再以 EVD- 作为正式前缀')
})

test('配置根不硬编码业务内容（CF-1：无具体表名/字段名/平台类名）', () => {
  const cfg = parseYaml(configSrc)
  // 值里允许出现路径与键名，但不允许出现具体业务标识
  const json = JSON.stringify(cfg)
  for (const banned of ['ETP_RELATED_PARTY', 'his-starter-mq', 'com.his.', 'tenant_id', 'belong_period']) {
    assert.ok(!json.includes(banned), `配置根不得出现业务标识「${banned}」（应放在 §2.4 登记的文件里）`)
  }
})

// ── 3.7 awf-batch 静态约束与排程 ────────────────────────────────────────────

const batchPath = path.join(repoRoot, '.claude/workflows/awf-batch.js')

test('awf-batch.js 满足与 awf.js 相同的平台约束', async () => {
  const bsrc = normalize(fs.readFileSync(batchPath, 'utf8'))
  const bm = bsrc.match(/^export const meta = (\{[\s\S]*?\n\})\n/)
  assert.ok(bm, 'awf-batch.js 必须以 export const meta 开头')
  const bmeta = new Function(`return (${bm[1]})`)()
  assert.equal(bmeta.name, 'awf-batch')
  for (const banned of ['Date.now', 'Math.random', 'new Date', 'require(', "from 'node:", 'process.env', 'import ']) {
    assert.ok(!bsrc.includes(banned), `awf-batch.js 不得使用 ${banned}`)
  }
  const bbody = bsrc.slice(bm[0].length)
  const declared = bmeta.phases.map((p) => p.title)
  for (const m of bbody.matchAll(/^\s*phase:\s*'([^']+)'/gm)) {
    assert.ok(declared.includes(m[1]), `awf-batch.js 使用了未声明的阶段标题：${m[1]}`)
  }
  for (const m of bbody.matchAll(/agentType:\s*'([^']+)'/g)) {
    assert.ok(fs.existsSync(path.join(repoRoot, '.claude/agents', `${m[1]}.md`)), `awf-batch 派发了不存在的代理 ${m[1]}`)
  }
})

async function runBatch(args, script) {
  const bsrc = normalize(fs.readFileSync(batchPath, 'utf8'))
  const bm = bsrc.match(/^export const meta = (\{[\s\S]*?\n\})\n/)
  const bbody = bsrc.slice(bm[0].length)
  const wf = new AsyncFunction('args', 'agent', 'log', 'phase', 'budget', bbody)
  const calls = []
  const agentImpl = async (prompt, options = {}) => {
    calls.push({ label: options.label, agentType: options.agentType, prompt })
    const next = script.shift()
    if (next === undefined) throw new Error(`未预设的 batch 调用：${options.label}`)
    return typeof next === 'function' ? next(prompt) : next
  }
  const result = await wf(args, agentImpl, () => {}, () => {}, { total: null, spent: () => 0, remaining: () => Infinity })
  return { result, calls, leftover: script }
}

const BATCH_PRE = (extra = {}) => ({
  repoRoot: '/repo',
  batchId: 'BATCH-001',
  portfolioFound: true,
  parallelLimit: 2,
  resourceLimits: 'ide_windows=2',
  usList: [
    {
      usId: 'US-2026-011', status: 'A3_RUNNING', priority: 1, verifyMode: 'iterative',
      worktreePath: '/wt/11', worktreeOk: true, headMatches: true,
      dependsOn: [], dependsSatisfied: true, blockedByConflict: '',
    },
  ],
  stop: { stop: false, reason: '' },
  ...extra,
})

test('awf-batch：portfolio 不存在时停在 Preflight，不调度', async () => {
  const { result, calls } = await runBatch({ batchId: 'BATCH-001' }, [
    BATCH_PRE({ portfolioFound: false, stop: { stop: true, reason: '缺少 docs/awf/portfolio.yaml' } }),
  ])
  assert.equal(result.status, 'stopped')
  assert.match(result.reason, /portfolio/)
  assert.equal(calls.length, 1, '只允许 Preflight 一次调用')
  assert.equal(result.scheduled.length, 0)
})

test('awf-batch：dryRun 只做 Preflight 与候选筛选', async () => {
  const { result, calls } = await runBatch({ batchId: 'BATCH-001', dryRun: true }, [BATCH_PRE()])
  assert.equal(result.status, 'stopped')
  assert.equal(calls.length, 1)
  assert.equal(result.candidates.length, 1)
  assert.match(result.next, /去掉 dryRun/)
})

test('awf-batch：正常排程返回 scheduled/deferred 与各 US 的下一步命令', async () => {
  const { result, calls } = await runBatch({ batchId: 'BATCH-001' }, [
    BATCH_PRE(),
    {
      scheduled: [{ usId: 'US-2026-011', stage: 'A3', verifyMode: 'iterative', worktree: '/wt/11', nextCommand: '/etp-awf-run US-2026-011 --verify iterative --worktree /wt/11', reason: '优先级最高' }],
      deferred: [{ usId: 'US-2026-013', reason: '与 US-2026-011 在 ETP_RELATED_PARTY 上冲突', waitingFor: 'US-2026-011' }],
      notes: '本轮两个 US 互斥',
    },
  ])
  assert.equal(calls.length, 2)
  assert.equal(result.status, 'stopped')
  assert.equal(result.scheduled.length, 1)
  assert.equal(result.deferred.length, 1)
  assert.match(result.next, /\/etp-awf-run US-2026-011/)
})

test('awf-batch：排程返回空时报错，不静默成功', async () => {
  const { result } = await runBatch({ batchId: 'BATCH-001' }, [BATCH_PRE(), null])
  assert.equal(result.status, 'error')
  assert.match(result.error, /排程/)
})

// ── 4. 运行 ────────────────────────────────────────────────────────────────

let failed = 0
for (const t of tests) {
  try {
    await t.fn()
    console.log(`  ✓ ${t.name}`)
  } catch (e) {
    failed += 1
    console.log(`  ✗ ${t.name}`)
    console.log(`    ${e.message.split('\n').join('\n    ')}`)
  }
}

console.log(`\n${tests.length - failed}/${tests.length} passed`)
if (failed > 0) process.exit(1)
