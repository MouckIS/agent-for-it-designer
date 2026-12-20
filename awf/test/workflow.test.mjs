import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { createSuite } from './runner.mjs'
import { here, US } from './fixtures.mjs'

const AWF_ROOT = join(here, '..')
const suite = createSuite('workflow.test')
const AsyncFn = Object.getPrototypeOf(async function () {}).constructor

function loadScript(file) {
  const text = readFileSync(join(AWF_ROOT, 'workflows', file), 'utf8')
  const m = /^export const meta = (\{[\s\S]*?\n\})\n/.exec(text)
  assert.ok(m, `${file} 缺 meta`)
  const meta = new Function(`return (${m[1]})`)()
  const body = text.slice(m[0].length)
  return { meta, body }
}

function extractCommand(prompt) {
  const m = /命令：([^\n]+)/.exec(String(prompt))
  return m ? m[1] : ''
}

function flagValue(cmd, flag) {
  const m = new RegExp(`${flag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+([^\\s]+)`).exec(cmd)
  return m ? m[1] : null
}

const A3_HAPPY = [
  { match: (label) => label === 'A3 D1 业务影响', result: { taskId: 't', stage: 'A3', dimension: 'D1', dimensionStatus: '已产出', bundleId: 'A3-001', version: 1, status: '已产出', files: ['03-impact/.work/D1.yaml'], counts: {}, blocked: [], needHuman: [], next: '' } },
  { match: (label) => label.startsWith('A3 D2'), result: { taskId: 't', stage: 'A3', dimension: 'D2', dimensionStatus: '已产出', bundleId: 'A3-001', version: 1, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], next: '' } },
  { match: (label) => label.startsWith('A3 D3') || label.startsWith('A3 D2D3'), result: { taskId: 't', stage: 'A3', dimension: 'D3', dimensionStatus: '已产出', bundleId: 'A3-001', version: 1, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], next: '' } },
  { match: (label) => label.startsWith('A3 D4'), result: { taskId: 't', stage: 'A3', dimension: 'D4', dimensionStatus: '已产出', bundleId: 'A3-001', version: 1, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], next: '' } },
  { match: (label) => label.startsWith('A3 D5') || label.startsWith('A3 D4D5'), result: { taskId: 't', stage: 'A3', dimension: 'D5', dimensionStatus: '已产出', bundleId: 'A3-001', version: 1, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], next: '' } },
  { match: (label) => label === 'A3 整合者' || label === 'A3 整合者（补证）', result: { taskId: 't', stage: 'A3', dimension: '整合', dimensionStatus: '已产出', bundleId: 'A3-001', version: 1, status: '已产出', files: ['03-impact/impact-package.yaml'], counts: { impacts: 1 }, blocked: [], needHuman: [], next: '' } },
]

function a4Result() {
  return { taskId: 't', stage: 'A4', bundleId: 'A4-001', version: 1, status: '已产出', files: ['04-design/technical-design-package.yaml'], counts: { designs: 1 }, blocked: [], needHuman: [], next: '' }
}

function a5Result(over = {}) {
  return {
    taskId: 't', stage: 'A5', bundleId: 'A5-001', version: 1, status: '已产出',
    files: ['05-review/review-report.yaml'], counts: { issues: 0 }, blocked: [], needHuman: [], next: '',
    conclusion: '通过', conditions: [], return_to: [], issues: [], ...over,
  }
}

async function runWorkflow(file, args, opts = {}) {
  const { body } = loadScript(file)
  const adapterCalls = []
  const commands = []
  const professional = []
  const dispatches = []
  const parallelCalls = []
  const stageCalls = {}
  let agentCallCount = 0
  let budget = opts.budget ?? { remaining: () => 1_000_000 }

  const manifestSummary = opts.manifestSummary ?? {
    us_id: US, status: '影响分析中', change_tier: '标准', baseline_id: `BASE-${US}-01`,
    approvals: { G1: { status: '通过' }, G2: { status: '未开始' } },
    counters: { wf2_rework_round: 0 }, dispatches: 0, baseline_freeze: { baseline_id: `BASE-${US}-01`, passed: true },
  }

  function defaultAdapter(command, meta) {
    const cmd = command
    const out = { label: meta.label, command: cmd, phase: meta.phase }
    adapterCalls.push(out)
    commands.push(cmd)
    if (cmd.includes('preflight.mjs')) {
      return opts.preflight ?? { ready: true, state: '基线已确认', checks: [{ id: 'CONFIG', passed: true }], failures: [] }
    }
    if (cmd.includes('fetch.mjs')) {
      return opts.fetch ?? {
        ok: true, us_id: US, provider: 'file', source_url: 'file:///tmp/x.md', fetched_at: '2026-12-17T09:00:00Z',
        content_hash: 'sha256:x', snapshot: '01-source/raw.md', assets_total: 1, assets: [], version: 1, written: arrayInit(['01-source/raw.md']), unchanged: false, preserved_judgment: [], errors: [],
      }
    }
    if (cmd.includes('dispatch.mjs')) {
      if (cmd.includes('--check')) {
        if (typeof opts.dispatchCheck === 'function') return opts.dispatchCheck(cmd)
        return opts.dispatchCheck ?? { allowed: true, reasons: [] }
      }
      const rec = {
        stage: flagValue(cmd, '--stage'), role: flagValue(cmd, '--role'), purpose: flagValue(cmd, '--purpose'),
        instance: flagValue(cmd, '--instance'), round: Number(flagValue(cmd, '--round') ?? 1),
        result: flagValue(cmd, '--result'), counted_against: flagValue(cmd, '--counted-against') ?? (flagValue(cmd, '--purpose') === '修订' ? 'rework_budget' : 'stage_budget'),
        input_refs: flagValue(cmd, '--input-ref'), write_scope: flagValue(cmd, '--write-scope'),
      }
      dispatches.push(rec)
      return { recorded: true, dispatch: { id: `DSP-${String(dispatches.length).padStart(3, '0')}`, ...rec } }
    }
    if (cmd.includes('verify.mjs')) {
      if (cmd.includes('--manifest')) return manifestSummary
      if (cmd.includes('--render ART-26')) return { view: 'ART-26', markdown: opts.art26 ?? '# US-2026-001 待确认问题（0 条）\n\n_（无）_' }
      if (cmd.includes('--gate G2')) return opts.gatePreview ?? { gate: 'G2', passed: true, blockers: [], pendingHuman: [] }
      const stage = flagValue(cmd, '--stage')
      stageCalls[stage] = (stageCalls[stage] ?? 0) + 1
      if (typeof opts.verify === 'function') {
        const r = opts.verify(stage, stageCalls[stage], cmd)
        if (r !== undefined) return r
      }
      return { passed: true, stage, checks: [{ id: 'C-X', passed: true }], failures: [], pendingHuman: [] }
    }
    if (cmd.includes('state-cli.mjs') && cmd.includes('--action degrade')) {
      return { ok: true, degradation: { type: '实例合并' } }
    }
    return { ok: true }
  }

  const agentStub = async (prompt, meta) => {
    agentCallCount += 1
    if (meta.label.startsWith('[adapter]')) {
      if (typeof opts.adapter === 'function') {
        const r = opts.adapter(prompt, meta, defaultAdapter)
        if (r !== undefined) return r
      }
      return defaultAdapter(extractCommand(prompt), meta)
    }
    professional.push({ label: meta.label, phase: meta.phase, prompt })
    if (typeof opts.onProfessional === 'function') return opts.onProfessional(meta, prompt, professional)
    return null
  }

  const parallel = async (thunks) => {
    parallelCalls.push(thunks.length)
    return Promise.all(thunks.map((t) => t()))
  }

  const fn = new AsyncFn('args', 'agent', 'parallel', 'log', 'phase', 'budget', `return (async () => {\n${body}\n})()`)
  const logs = []
  const result = await fn(
    args,
    agentStub,
    parallel,
    (m) => logs.push(m),
    () => {},
    budget,
  )
  return { result, adapterCalls, commands, professional, dispatches, parallelCalls, stageCalls, logs, agentCallCount }
}

function arrayInit(v) {
  return v
}

// ── WF1 ─────────────────────────────────────────────────────────────────────

const WF1 = { usId: US, changeTier: '标准', root: '/tmp/awf-test-root', maxActions: 8 }

suite.testAsync('WF1 快乐路径：Preflight → fetch → A1 单实例 → verify A1 → A2 单实例 → verify A2 → ART-26 → 停 等待需求确认', async () => {
  let a1 = 0
  let a2 = 0
  const run = await runWorkflow('wf1-requirement.js', WF1, {
    onProfessional: (meta, prompt) => {
      if (meta.label === 'A1 需求获取') {
        a1 += 1
        return { taskId: 't', stage: 'A1', bundleId: 'A1-001', version: 1, status: '已产出', files: ['01-source/source-package.yaml'], counts: {}, blocked: [], needHuman: [], assets_total: 1, assets_parsed: 1, next: '' }
      }
      if (meta.label === 'A2 需求结构化') {
        a2 += 1
        return { taskId: 't', stage: 'A2', bundleId: 'A2-001', version: 1, status: '已产出', files: ['02-requirement/requirement-package.yaml'], counts: {}, blocked: [], needHuman: [], open_questions: [], scope_errors: [], next: '' }
      }
      return null
    },
  })
  const r = run.result
  assert.equal(r.status, 'stopped')
  assert.equal(r.stop, '等待需求确认')
  assert.equal(r.stateAfterSuggested, '等待需求确认')
  assert.ok(r.art26.includes('待确认问题'))
  assert.equal(a1, 1)
  assert.equal(a2, 1)
  assert.equal(run.professional.length, 2, '只派 A1 与 A2 各一次，单实例')
  assert.equal(run.parallelCalls.length, 0)
  const cmdStr = run.commands.join('\n')
  assert.ok(cmdStr.includes('preflight.mjs'))
  assert.ok(cmdStr.includes('fetch.mjs'))
  assert.equal(run.commands.filter((c) => c.includes('verify.mjs') && c.includes('--stage A1')).length, 1)
  assert.equal(run.commands.filter((c) => c.includes('verify.mjs') && c.includes('--stage A2')).length, 1)
  assert.ok(cmdStr.includes('--render ART-26'))
  assert.equal(run.dispatches.length, 2)
  assert.deepEqual(run.dispatches.map((d) => `${d.stage}:${d.role}:${d.purpose}:${d.counted_against}`), ['A1:A1:产出:stage_budget', 'A2:A2:产出:stage_budget'])
  assert.equal(run.dispatches.every((d) => d.instance === 'main'), true, 'A1/A2 恒单实例 main')
  // 13 项上下文装配关键段落
  const p = run.professional[0].prompt
  for (const token of ['角色与边界', '必读文件', '输入产物路径与版本', '环境基线、工作树与知识层', '知识层与运行时通道', '适用项目技能清单', '本任务输出目录与写范围', '适用检查项清单', '批次依赖与冲突', '本轮修订指令', '硬性约束', '上下文预算', '返回格式']) {
    assert.ok(p.includes(token), `A1 prompt 缺上下文段：${token}`)
  }
  assert.ok(p.includes('不中途停点问人'))
  assert.ok(p.includes('10 张'))
  // 不写全局状态：命令中只有读取/记录派发，没有 transition/gate
  assert.equal(cmdStr.includes('--action transition'), false)
  assert.equal(cmdStr.includes('--action gate'), false)
})

suite.testAsync('WF1：Preflight 失败 → 停 阻塞，不取数、不派 A1/A2', async () => {
  const run = await runWorkflow('wf1-requirement.js', WF1, {
    preflight: { ready: false, state: '已创建', checks: [], failures: ['KNOWLEDGE-L0: 文件不存在'] },
  })
  assert.equal(run.result.stop, '阻塞')
  assert.equal(run.result.stateAfterSuggested, '阻塞')
  assert.ok(run.result.reason.includes('Preflight'))
  assert.equal(run.professional.length, 0)
  assert.equal(run.commands.some((c) => c.includes('fetch.mjs')), false)
})

suite.testAsync('WF1：取数失败 → 停 阻塞，不派 A1', async () => {
  const run = await runWorkflow('wf1-requirement.js', WF1, {
    fetch: { ok: false, errors: ['取数源不可达'], assets_total: 0 },
  })
  assert.equal(run.result.stop, '阻塞')
  assert.ok(run.result.reason.includes('取数失败'))
  assert.equal(run.professional.length, 0)
})

suite.testAsync('WF1：A1 连续两次空返回（同输入重试一次）→ 停 阻塞；重试计 rework_budget', async () => {
  const run = await runWorkflow('wf1-requirement.js', WF1, {
    onProfessional: (meta, prompt, list) => {
      if (meta.label.startsWith('A1 需求获取')) return null
      return null
    },
  })
  assert.equal(run.result.stop, '阻塞')
  assert.ok(run.result.reason.includes('A1 连续两次返回空'))
  assert.equal(run.professional.length, 2)
  assert.ok(run.professional[1].label.includes('重试'))
  assert.equal(run.dispatches.length, 2)
  assert.equal(run.dispatches[0].result, '空返回')
  assert.equal(run.dispatches[0].counted_against, 'stage_budget')
  assert.equal(run.dispatches[1].result, '空返回')
  assert.equal(run.dispatches[1].counted_against, 'rework_budget', '空返回重试不记为返工但计入总量')
  assert.equal(run.commands.some((c) => c.includes('verify.mjs') && c.includes('--stage A1')), false, 'A1 空返回不进入校验')
})

suite.testAsync('WF1：A1 机械校验失败自动修订一次（不计 wf2_rework_round）；重试通过后继续 A2', async () => {
  let a1Verify = 0
  const run = await runWorkflow('wf1-requirement.js', WF1, {
    verify: (stage) => {
      if (stage === 'A1') {
        a1Verify += 1
        if (a1Verify === 1) return { passed: false, stage: 'A1', checks: [], failures: ['C13: 图内后端信号未单独成块'], pendingHuman: [] }
        return { passed: true, stage: 'A1', checks: [{ id: 'C13', passed: true }], failures: [], pendingHuman: [] }
      }
      return { passed: true, stage, checks: [], failures: [], pendingHuman: [] }
    },
    onProfessional: (meta) => {
      if (meta.label.startsWith('A1 需求获取')) {
        return { taskId: 't', stage: 'A1', bundleId: 'A1-001', version: 1, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], assets_total: 1, assets_parsed: 1, next: '' }
      }
      if (meta.label === 'A2 需求结构化') {
        return { taskId: 't', stage: 'A2', bundleId: 'A2-001', version: 1, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], open_questions: [], scope_errors: [], next: '' }
      }
      return null
    },
  })
  assert.equal(run.result.stop, '等待需求确认')
  const a1Calls = run.professional.filter((x) => x.label.startsWith('A1 需求获取'))
  assert.equal(a1Calls.length, 2)
  assert.equal(a1Calls[1].label, 'A1 需求获取')
  // dispatch：A1 产出 + 修订
  assert.equal(run.dispatches[0].stage, 'A1')
  assert.equal(run.dispatches[0].purpose, '产出')
  assert.equal(run.dispatches[1].stage, 'A1')
  assert.equal(run.dispatches[1].purpose, '修订')
  assert.equal(run.dispatches[1].counted_against, 'rework_budget')
  assert.equal(run.dispatches[2].stage, 'A2')
})

suite.testAsync('WF1：A1 校验两次仍失败 → 停 阻塞 并带 failures', async () => {
  const run = await runWorkflow('wf1-requirement.js', WF1, {
    verify: (stage) => ({ passed: false, stage, checks: [], failures: ['C13: 块无 scope'], pendingHuman: [] }),
    onProfessional: (meta) => {
      if (meta.label.startsWith('A1 需求获取')) {
        return { taskId: 't', stage: 'A1', bundleId: 'A1-001', version: 1, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], assets_total: 1, assets_parsed: 1, next: '' }
      }
      return null
    },
  })
  assert.equal(run.result.stop, '阻塞')
  assert.ok(run.result.reason.includes('C13'))
  assert.ok(run.result.failures.includes('C13: 块无 scope'))
  assert.equal(run.professional.some((x) => x.label === 'A2 需求结构化'), false)
})

suite.testAsync('WF1：consumeAnswers / resumeFrom A2 跳过 fetch 与 A1，A2 以 修订 执行并携带答复', async () => {
  const run = await runWorkflow('wf1-requirement.js', {
    ...WF1, consumeAnswers: true, resumeFrom: 'A2',
    answers: [{ q_id: 'Q-001', answer: '7 天', answered_at: '2026-12-17T10:00:00Z', source: 'G1 纪要' }],
  }, {
    onProfessional: (meta, prompt) => {
      if (meta.label === 'A2 需求结构化') {
        return { taskId: 't', stage: 'A2', bundleId: 'A2-002', version: 2, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], open_questions: [], scope_errors: [], next: '' }
      }
      return null
    },
  })
  assert.equal(run.result.stop, '等待需求确认')
  assert.equal(run.professional.filter((x) => x.label === 'A1 需求获取').length, 0)
  assert.equal(run.professional.filter((x) => x.label === 'A2 需求结构化').length, 1)
  assert.equal(run.commands.some((c) => c.includes('fetch.mjs')), false)
  assert.equal(run.stageCalls.A1, undefined)
  assert.equal(run.dispatches.length, 1)
  assert.equal(run.dispatches[0].role, 'A2')
  assert.equal(run.dispatches[0].purpose, '修订')
  assert.equal(run.dispatches[0].round, 2)
  assert.ok(run.professional[0].prompt.includes('7 天'))
  assert.ok(run.professional[0].prompt.includes('不得自行确认推断项'))
  assert.equal(run.result.artifacts['ART-20'], 'A2 v2')
})

suite.testAsync('WF1：A2 上报 scope_errors → 停 需求获取中，指示回 A1 修正（不越权写状态）', async () => {
  const run = await runWorkflow('wf1-requirement.js', WF1, {
    onProfessional: (meta) => {
      if (meta.label.startsWith('A1 需求获取')) {
        return { taskId: 't', stage: 'A1', bundleId: 'A1-001', version: 1, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], assets_total: 1, assets_parsed: 1, next: '' }
      }
      if (meta.label === 'A2 需求结构化') {
        return { taskId: 't', stage: 'A2', bundleId: 'A2-001', version: 1, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], open_questions: [], scope_errors: ['BLK-003 应归后端而非前端'], next: '' }
      }
      return null
    },
  })
  assert.equal(run.result.stop, '需求获取中')
  assert.equal(run.result.stateAfterSuggested, '需求获取中')
  assert.deepEqual(run.result.scope_errors, ['BLK-003 应归后端而非前端'])
  assert.ok(run.result.next.includes('revision.return_to=A1'))
  assert.equal(run.result.stateAfterSuggested === '等待需求确认', false)
})

suite.testAsync('WF1：派发预算拒绝 → 停 阻塞；dryRun 只跑 preflight；maxActions 用尽返回 cursor', async () => {
  const blocked = await runWorkflow('wf1-requirement.js', WF1, {
    dispatchCheck: { allowed: false, reasons: ['A1 阶段预算已用尽'] },
  })
  assert.equal(blocked.result.stop, '阻塞')
  assert.ok(blocked.result.reason.includes('A1 派发预算拒绝'))
  assert.equal(blocked.professional.length, 0)

  const dry = await runWorkflow('wf1-requirement.js', { ...WF1, dryRun: true })
  assert.equal(dry.result.stop, 'dry_run')
  assert.equal(dry.commands.length, 1)
  assert.ok(dry.commands[0].includes('preflight.mjs'))

  const capped = await runWorkflow('wf1-requirement.js', { ...WF1, maxActions: 1 }, {
    onProfessional: (meta) => {
      if (meta.label.startsWith('A1 需求获取')) {
        return { taskId: 't', stage: 'A1', bundleId: 'A1-001', version: 1, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], assets_total: 1, assets_parsed: 1, next: '' }
      }
      return null
    },
  })
  assert.equal(capped.result.status, 'max_actions')
  assert.equal(capped.result.cursor.stage, 'A2')
  assert.equal(capped.result.state, '需求结构化中')
  assert.equal(capped.professional.some((x) => x.label === 'A2 需求结构化'), false)
})

// ── WF2 ─────────────────────────────────────────────────────────────────────

const WF2 = { usId: US, changeTier: '标准', root: '/tmp/awf-test-root', maxActions: 8 }

function a3Agent(overrides = {}) {
  return (meta, prompt) => {
    const label = meta.label
    if (label.startsWith('A3 ')) {
      if (overrides[label]) return overrides[label](meta, prompt)
      const dim = /^A3 (D\w+|D2D3|D4D5|D2|D4)/.exec(label)?.[1] ?? '整合'
      if (label === 'A3 整合者' || label === 'A3 整合者（补证）') {
        return { taskId: 't', stage: 'A3', dimension: '整合', dimensionStatus: '已产出', bundleId: 'A3-001', version: 1, status: '已产出', files: ['03-impact/impact-package.yaml'], counts: {}, blocked: [], needHuman: [], next: '' }
      }
      return { taskId: 't', stage: 'A3', dimension: dim, dimensionStatus: '已产出', bundleId: 'A3-001', version: 1, status: '已产出', files: [], counts: {}, blocked: [], needHuman: [], next: '' }
    }
    if (label === 'A4 技术设计') return a4Result()
    if (label === 'A5 独立评审') return overrides.a5 ? overrides.a5(meta, prompt) : a5Result()
    return null
  }
}

suite.testAsync('WF2 正常 A3：B0 入口 → D1 屏障 → D2/D3/D4/D5 并行 → 整合者 → A3 校验 → 停 等待影响确认', async () => {
  const run = await runWorkflow('wf2-design.js', WF2, { onProfessional: a3Agent() })
  const r = run.result
  assert.equal(r.status, 'stopped')
  assert.equal(r.stop, '等待影响确认')
  assert.equal(r.stateAfterSuggested, '等待影响确认')
  assert.equal(run.professional.length, 6, 'A3 六实例（D1 + 四维度并行 + 整合者）')
  assert.equal(run.parallelCalls.length, 1)
  assert.equal(run.parallelCalls[0], 4, 'D2/D3/D4/D5 四路并行')
  assert.equal(run.stageCalls.B0, 1)
  assert.equal(run.stageCalls.A3, 1)
  assert.equal(run.stageCalls.A4, undefined)
  assert.equal(run.stageCalls.A5, undefined)
  assert.equal(run.commands.some((c) => c.includes('verify.mjs') && c.includes('--stage B0')), true)
  assert.equal(run.commands.some((c) => c.includes('--stage A4')), false)
  // 派发记录：6 条全部阶段预算（整合者 purpose=整合）
  assert.equal(run.dispatches.length, 6)
  assert.equal(run.dispatches.filter((d) => d.purpose === '产出').length, 5)
  assert.equal(run.dispatches.filter((d) => d.purpose === '整合').length, 1)
  assert.equal(run.dispatches.find((d) => d.purpose === '整合').role, 'A3')
  assert.equal(run.dispatches.every((d) => d.counted_against === 'stage_budget'), true)
  assert.deepEqual(run.dispatches.map((d) => d.instance), ['D1', 'D2', 'D3', 'D4', 'D5', 'integrator'])
  // D1 先于并行维度：professional 顺序第 1 是 D1，后三个是并行，最后是整合者
  assert.ok(run.professional[0].label.startsWith('A3 D1'))
  assert.equal(run.professional[5].label, 'A3 整合者')
  // D1 与并行提示词中的屏障纪律
  assert.ok(run.professional[0].prompt.includes('必须先完成规则→入口映射'))
  assert.ok(run.professional[1].prompt.includes('不得自己从代码搜索起步反推入口'))
  assert.ok(run.professional[1].prompt.includes('.work/D2.yaml'))
  // 不写状态
  assert.equal(run.commands.some((c) => c.includes('state-cli.mjs') && c.includes('--action transition')), false)
})

suite.testAsync('WF2：A3 请求 >6 实例降级为 4，并写 ART-00.degradations（实例合并）', async () => {
  const run = await runWorkflow('wf2-design.js', { ...WF2, a3Instances: 7 }, { onProfessional: a3Agent() })
  assert.equal(run.result.stop, '等待影响确认')
  assert.equal(run.professional.length, 4, '降级为 D1、D2D3、D4D5、integrator 四实例')
  const labels = run.professional.map((p) => p.label)
  assert.ok(labels.includes('A3 D2D3 代码影响 + 数据与接口影响'), labels.join(' | '))
  assert.ok(labels.includes('A3 D4D5 非功能及运行影响 + 外部依赖影响'), labels.join(' | '))
  assert.equal(run.dispatches.length, 4)
  assert.deepEqual(run.dispatches.map((d) => d.instance), ['D1', 'D2D3', 'D4D5', 'integrator'])
  const degrade = run.adapterCalls.find((a) => a.command.includes('state-cli.mjs') && a.command.includes('--action degrade'))
  assert.ok(degrade, '必须写降级记录')
  assert.ok(degrade.command.includes('--stage A3'))
  assert.ok(degrade.command.includes('--type 实例合并'))
  assert.ok(degrade.command.includes('--merged D2,D3,D4,D5'))
  assert.ok(degrade.command.includes('--before 7') && degrade.command.includes('--after 4'))
  // 合并提示词同时包含两个维度说明
  const merged = run.professional.find((p) => p.label.includes('D2D3'))
  assert.ok(merged.prompt.includes('维度 D2') && merged.prompt.includes('维度 D3'))
  assert.ok(merged.prompt.includes('接口↔表映射边'))
})

suite.testAsync('WF2：某维度连续两次空返回 → 停 阻塞，不派整合者、不做 A3 校验', async () => {
  const run = await runWorkflow('wf2-design.js', WF2, {
    onProfessional: (meta) => {
      if (meta.label.startsWith('A3 D3')) return null
      return a3Agent()(meta)
    },
  })
  assert.equal(run.result.stop, '阻塞')
  assert.ok(run.result.reason.includes('D3'))
  assert.equal(run.professional.some((p) => p.label === 'A3 整合者'), false)
  assert.equal(run.stageCalls.A3, undefined)
  const d3Calls = run.dispatches.filter((d) => d.instance === 'D3')
  assert.equal(d3Calls.length, 2)
  assert.equal(d3Calls[0].counted_against, 'stage_budget')
  assert.equal(d3Calls[1].counted_against, 'rework_budget')
})

suite.testAsync('WF2：D1 返回 dimensionStatus=失败 → 停 阻塞（屏障维度未完成）', async () => {
  const run = await runWorkflow('wf2-design.js', WF2, {
    onProfessional: (meta) => {
      if (meta.label === 'A3 D1 业务影响') {
        return { taskId: 't', stage: 'A3', dimension: 'D1', dimensionStatus: '失败', bundleId: 'A3-001', version: 1, status: '失败', files: [], counts: {}, blocked: ['无法定位入口'], needHuman: [], next: '' }
      }
      return a3Agent()(meta)
    },
  })
  assert.equal(run.result.stop, '阻塞')
  assert.ok(run.result.reason.includes('D1'))
  assert.equal(run.professional.some((p) => p.label.includes('D2')), false, 'D1 失败不得进入并行波次')
})

suite.testAsync('WF2：A3 校验失败 → 整合者补证一次（purpose=修订）→ 通过后继续；两次失败转 阻塞', async () => {
  let a3v = 0
  const run = await runWorkflow('wf2-design.js', WF2, {
    verify: (stage, n) => {
      if (stage === 'A3') {
        a3v += 1
        if (a3v === 1) return { passed: false, stage: 'A3', checks: [], failures: ['C21: IMPACT-007 缺敏感度'], pendingHuman: [] }
        return { passed: true, stage: 'A3', checks: [], failures: [], pendingHuman: [] }
      }
      return { passed: true, stage, checks: [], failures: [], pendingHuman: [] }
    },
    onProfessional: a3Agent(),
  })
  assert.equal(run.result.stop, '等待影响确认')
  const repair = run.professional.find((p) => p.label === 'A3 整合者（补证）')
  assert.ok(repair, '应派整合者补证')
  assert.ok(repair.prompt.includes('C21'))
  const repairDispatch = run.dispatches.find((d) => d.purpose === '修订')
  assert.ok(repairDispatch)
  assert.equal(repairDispatch.role, 'A3')
  assert.equal(repairDispatch.counted_against, 'rework_budget')
  assert.equal(run.professional.filter((p) => p.label === 'A3 整合者（补证）').length, 1)

  const fail = await runWorkflow('wf2-design.js', WF2, {
    verify: (stage) => (stage === 'A3' ? { passed: false, stage, checks: [], failures: ['C22: 外部 actor 缺通知渠道'], pendingHuman: [] } : { passed: true, stage, checks: [], failures: [], pendingHuman: [] }),
    onProfessional: a3Agent(),
  })
  assert.equal(fail.result.stop, '阻塞')
  assert.ok(fail.result.reason.includes('C22'))
})

suite.testAsync('WF2：G2 已通过且 resumeFrom=A4 → 跳过 A3，A4 单实例 → A5 单实例 → 停 等待交付确认', async () => {
  const run = await runWorkflow('wf2-design.js', { ...WF2, resumeFrom: 'A4' }, {
    manifestSummary: {
      us_id: US, status: '技术设计中', change_tier: '标准', baseline_id: `BASE-${US}-01`,
      approvals: { G1: { status: '通过', decided_at: '2026-12-17T10:00:00Z' }, G2: { status: '通过', decided_at: '2026-12-17T12:00:00Z' } },
      counters: { wf2_rework_round: 0 }, dispatches: 6, baseline_freeze: { baseline_id: `BASE-${US}-01`, passed: true },
    },
    onProfessional: (meta, prompt) => {
      const fn = a3Agent()
      return fn(meta, prompt)
    },
  })
  const r = run.result
  assert.equal(r.stop, '等待交付确认')
  assert.equal(r.stateAfterSuggested, '等待交付确认')
  assert.equal(run.stageCalls.B0, 1)
  assert.equal(run.stageCalls.A3, undefined)
  assert.equal(run.stageCalls.A4, 1)
  assert.equal(run.stageCalls.A5, 1)
  assert.equal(run.professional.length, 2)
  assert.deepEqual(run.professional.map((p) => p.label), ['A4 技术设计', 'A5 独立评审'])
  assert.equal(run.dispatches.length, 2)
  assert.equal(run.dispatches[0].stage, 'A4')
  assert.equal(run.dispatches[0].instance, 'main')
  assert.equal(run.dispatches[1].stage, 'A5')
  assert.equal(run.dispatches[1].instance, 'main')
  // A4 prompt 必须含模板要点；A5 prompt 必须含独立性与八层
  assert.ok(run.professional[0].prompt.includes('ac_test_mapping'))
  assert.ok(run.professional[0].prompt.includes('coverage_notes'))
  assert.ok(run.professional[0].prompt.includes('不自行计算'))
  assert.ok(run.professional[0].prompt.includes('G2 已通过') || run.professional[0].prompt.includes('G2'))
  const p5 = run.professional[1].prompt
  assert.ok(p5.includes('独立检索 ≥10 次'))
  assert.ok(p5.includes('八层评审'))
  assert.ok(p5.includes('ac_verification'))
  assert.ok(p5.includes('L1 需求覆盖') && p5.includes('L8 跨 US 一致性'))
  assert.ok(p5.includes('不得把 A1–A4 的结论当证据'))
})

suite.testAsync('WF2：入口 B0 校验失败（C28/版本不一致）→ 停 阻塞，不派任何专业 Agent', async () => {
  const run = await runWorkflow('wf2-design.js', WF2, {
    verify: (stage) => (stage === 'B0'
      ? { passed: false, stage: 'B0', checks: [], failures: ['C28: 基线记录 ART-20=v1 与当前版本 v2 不一致'], pendingHuman: [] }
      : { passed: true, stage, checks: [], failures: [], pendingHuman: [] }),
    onProfessional: a3Agent(),
  })
  assert.equal(run.result.stop, '阻塞')
  assert.equal(run.result.stateAfterSuggested, '阻塞')
  assert.ok(run.result.reason.includes('入口校验未通过'))
  assert.equal(run.professional.length, 0)
  assert.equal(run.commands.some((c) => c.includes('--stage A3')), false)
})

suite.testAsync('WF2：A4/A5 空返回重试机制；A5 独立自检失败重试一次后仍失败 → 阻塞', async () => {
  const retryRun = await runWorkflow('wf2-design.js', { ...WF2, resumeFrom: 'A4' }, {
    manifestSummary: {
      us_id: US, status: '技术设计中', approvals: { G1: { status: '通过' }, G2: { status: '通过' } },
      counters: { wf2_rework_round: 0 }, baseline_freeze: { baseline_id: `BASE-${US}-01`, passed: true },
    },
    onProfessional: (meta) => {
      if (meta.label.startsWith('A4 技术设计')) return meta.label === 'A4 技术设计' ? null : a4Result()
      if (meta.label.startsWith('A5 独立评审')) return a5Result()
      return null
    },
  })
  assert.equal(retryRun.result.stop, '等待交付确认')
  assert.equal(retryRun.professional.filter((p) => p.label.startsWith('A4 技术设计')).length, 2)
  const a4Retry = retryRun.dispatches.find((d) => d.stage === 'A4' && d.counted_against === 'rework_budget')
  assert.ok(a4Retry, '空返回重试计入 rework_budget')

  let a5verify = 0
  const bad = await runWorkflow('wf2-design.js', { ...WF2, resumeFrom: 'A4' }, {
    manifestSummary: {
      us_id: US, status: '技术设计中', approvals: { G1: { status: '通过' }, G2: { status: '通过' } },
      counters: { wf2_rework_round: 0 }, baseline_freeze: { baseline_id: `BASE-${US}-01`, passed: true },
    },
    verify: (stage) => {
      if (stage === 'A5') {
        a5verify += 1
        return { passed: false, stage: 'A5', checks: [], failures: ['A5-IND: 独立检索不足 10 次'], pendingHuman: [] }
      }
      return { passed: true, stage, checks: [], failures: [], pendingHuman: [] }
    },
    onProfessional: a3Agent(),
  })
  assert.equal(bad.result.stop, '阻塞')
  assert.ok(bad.result.reason.includes('不自洽'))
  assert.ok(bad.result.failures.includes('A5-IND: 独立检索不足 10 次'))
  assert.equal(bad.professional.filter((p) => p.label === 'A5 独立评审').length, 2, 'A5 重试一次')
})

suite.testAsync('WF2：A5 有条件通过且条件未关闭 → 停 条件关闭中；条件全部关闭 → 等待交付确认', async () => {
  const open = await runWorkflow('wf2-design.js', { ...WF2, resumeFrom: 'A4' }, {
    manifestSummary: {
      us_id: US, status: '技术设计中', approvals: { G1: { status: '通过' }, G2: { status: '通过' } },
      counters: { wf2_rework_round: 0 }, baseline_freeze: { baseline_id: `BASE-${US}-01`, passed: true },
    },
    onProfessional: a3Agent({
      a5: () => a5Result({ conclusion: '有条件通过', conditions: [{ id: 'COND-001', description: '补充客服入口影响点', status: '未关闭' }] }),
    }),
  })
  assert.equal(open.result.stop, '条件关闭中')
  assert.equal(open.result.stateAfterSuggested, '条件关闭中')
  assert.equal(open.result.conditions.length, 1)

  const closed = await runWorkflow('wf2-design.js', { ...WF2, resumeFrom: 'A4' }, {
    manifestSummary: {
      us_id: US, status: '技术设计中', approvals: { G1: { status: '通过' }, G2: { status: '通过' } },
      counters: { wf2_rework_round: 0 }, baseline_freeze: { baseline_id: `BASE-${US}-01`, passed: true },
    },
    onProfessional: a3Agent({
      a5: () => a5Result({ conclusion: '有条件通过', conditions: [{ id: 'COND-001', description: '补充客服入口影响点', status: '已关闭', closed_at: '2026-12-18T09:00:00Z', closed_note: '已补充' }] }),
    }),
  })
  assert.equal(closed.result.stop, '等待交付确认')
})

suite.testAsync('WF2：A5 不通过（A3/A4 问题）→ 停 设计返工，返回 reworkRequired 与 returnTo，不自行写状态/计数', async () => {
  const run = await runWorkflow('wf2-design.js', { ...WF2, resumeFrom: 'A4' }, {
    manifestSummary: {
      us_id: US, status: '技术设计中', approvals: { G1: { status: '通过' }, G2: { status: '通过' } },
      counters: { wf2_rework_round: 1 }, baseline_freeze: { baseline_id: `BASE-${US}-01`, passed: true },
    },
    onProfessional: a3Agent({
      a5: () => a5Result({
        conclusion: '不通过',
        issues: [{ id: 'REVIEW-003', 级别: '阻断', status: '未关闭', return_to: 'A3', description: '客服入口未识别' }],
        return_to: ['A3'],
      }),
    }),
  })
  const r = run.result
  assert.equal(r.stop, '设计返工')
  assert.equal(r.stateAfterSuggested, '设计返工')
  assert.deepEqual(r.returnTo, ['A3'])
  assert.deepEqual(r.reworkRequired, { current: 1, next: 2 })
  assert.deepEqual(r.countersSuggested, { wf2_rework_round: 2 })
  assert.ok(r.reason.includes('REVIEW-003'))
  assert.ok(r.next.includes('--action rework'))
  // Workflow 不得直接调用 state-cli rework/terminate/transition
  assert.equal(run.commands.some((c) => c.includes('--action rework')), false)
  assert.equal(run.commands.some((c) => c.includes('--action terminate')), false)
  assert.equal(run.commands.some((c) => c.includes('--action transition')), false)
})

suite.testAsync('WF2：wf2_rework_round 已达 2 且 A5 再判不通过 → 停 已终止（返工超限），不进入第 3 轮', async () => {
  const run = await runWorkflow('wf2-design.js', { ...WF2, resumeFrom: 'A4' }, {
    manifestSummary: {
      us_id: US, status: '技术设计中', approvals: { G1: { status: '通过' }, G2: { status: '通过' } },
      counters: { wf2_rework_round: 2 }, baseline_freeze: { baseline_id: `BASE-${US}-01`, passed: true },
    },
    onProfessional: a3Agent({
      a5: () => a5Result({
        conclusion: '不通过',
        issues: [{ id: 'REVIEW-004', 级别: '阻断', status: '未关闭', return_to: 'A4', description: '迁移缺回滚' }],
        return_to: ['A4'],
      }),
    }),
  })
  const r = run.result
  assert.equal(r.status, 'stopped')
  assert.equal(r.stop, '已终止')
  assert.equal(r.stateAfterSuggested, '已终止')
  assert.equal(r.termination.reason, '返工超限')
  assert.equal(r.termination.report, '05-review/termination-report.md')
  assert.equal(r.reworkRequired, false)
  assert.ok(r.reason.includes('wf2_rework_round=2'))
  assert.equal(r.reason.includes('第 3'), false)
  assert.equal(run.professional.filter((p) => p.label === 'A4 技术设计').length, 1)
  assert.equal(run.professional.filter((p) => p.label === 'A5 独立评审').length, 1)
})

suite.testAsync('WF2：A5 不通过且 return_to 含 A2 → 停 重建基线 并交接包（不在 WF2 内嵌套 WF1）', async () => {
  const run = await runWorkflow('wf2-design.js', { ...WF2, resumeFrom: 'A4' }, {
    manifestSummary: {
      us_id: US, status: '技术设计中', baseline_id: `BASE-${US}-01`,
      approvals: { G1: { status: '通过' }, G2: { status: '通过' } },
      counters: { wf2_rework_round: 0 }, baseline_freeze: { baseline_id: `BASE-${US}-01`, passed: true },
    },
    onProfessional: a3Agent({
      a5: () => a5Result({
        conclusion: '不通过',
        issues: [{ id: 'REVIEW-009', 级别: '阻断', status: '未关闭', return_to: 'A2', description: 'AC 不可断言' }],
        return_to: ['A2'],
      }),
    }),
  })
  const r = run.result
  assert.equal(r.stop, '重建基线')
  assert.equal(r.stateAfterSuggested, '重建基线')
  assert.equal(r.handoff.to, 'WF1')
  assert.equal(r.handoff.reason, '需求缺陷')
  assert.equal(r.handoff.return_to, 'A2')
  assert.equal(r.handoff.baseline_id, `BASE-${US}-01`)
  assert.ok(r.handoff.handoff_id.startsWith(`HO-${US}-`))
  assert.deepEqual(r.handoff.invalidated_artifacts, ['ART-30', 'ART-40', 'ART-50'])
  assert.ok(r.handoff.revision_refs.includes('REVIEW-009'))
  assert.deepEqual(r.reworkRequired, { current: 0, next: 1 })
  assert.ok(r.next.includes('重新执行 B0'))
  assert.equal(run.commands.some((c) => c.includes('fetch.mjs')), false)
})

suite.testAsync('WF2：A5 返回非法/缺失结论 → 停 阻塞；dryRun 只做 B0 预览', async () => {
  const bad = await runWorkflow('wf2-design.js', { ...WF2, resumeFrom: 'A4' }, {
    manifestSummary: {
      us_id: US, status: '技术设计中', approvals: { G1: { status: '通过' }, G2: { status: '通过' } },
      counters: { wf2_rework_round: 0 }, baseline_freeze: { baseline_id: `BASE-${US}-01`, passed: true },
    },
    onProfessional: a3Agent({ a5: () => a5Result({ conclusion: '再看看' }) }),
  })
  assert.equal(bad.result.stop, '阻塞')
  assert.ok(bad.result.reason.includes('结论非法或缺失'))

  const dry = await runWorkflow('wf2-design.js', { ...WF2, dryRun: true })
  assert.equal(dry.result.stop, 'dry_run')
  assert.equal(dry.professional.length, 0)
  assert.ok(dry.commands.some((c) => c.includes('--stage B0')))
})

suite.testAsync('WF2：派发预算拒绝 → 停 阻塞；A3 校验失败且补证空返回 → 阻塞', async () => {
  const blockedA4 = await runWorkflow('wf2-design.js', { ...WF2, resumeFrom: 'A4' }, {
    manifestSummary: {
      us_id: US, status: '技术设计中', approvals: { G1: { status: '通过' }, G2: { status: '通过' } },
      counters: { wf2_rework_round: 0 }, baseline_freeze: { baseline_id: `BASE-${US}-01`, passed: true },
    },
    dispatchCheck: (cmd) => (cmd.includes('--stage A4') ? { allowed: false, reasons: ['A4 阶段预算 1 已用'] } : { allowed: true, reasons: [] }),
    onProfessional: a3Agent(),
  })
  assert.equal(blockedA4.result.stop, '阻塞')
  assert.ok(blockedA4.result.reason.includes('A4 派发预算拒绝'))
  assert.equal(blockedA4.professional.length, 0)

  const repairNull = await runWorkflow('wf2-design.js', WF2, {
    verify: (stage) => (stage === 'A3' ? { passed: false, stage, checks: [], failures: ['C03: 必改无需求依据'], pendingHuman: [] } : { passed: true, stage, checks: [], failures: [], pendingHuman: [] }),
    onProfessional: (meta, prompt) => {
      if (meta.label === 'A3 整合者（补证）') return null
      if (meta.label.includes('整合者') && meta.label.includes('重试')) return null
      return a3Agent()(meta, prompt)
    },
  })
  assert.equal(repairNull.result.stop, '阻塞')
  assert.ok(repairNull.result.reason.includes('补证未产出'))
})

await suite.runAsync()
const out = suite.summarize()
if (out.failed > 0) process.exit(1)
