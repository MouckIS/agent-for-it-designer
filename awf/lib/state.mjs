/**
 * 全局状态与门禁记录的写入层（A0 操作技能的唯一写入口）。
 *
 * workflow-manifest.yaml（ART-00）的 status 与 approvals 只由 A0 通过操作技能写入；
 * 专业 Subagent 无权修改，Workflow 只提交迁移建议。
 *
 * 三层状态（§0.2）不得混用：
 *   流程状态 status（18 个中文状态，A0 写）
 *   产物状态 artifact.status（草稿/定稿/已替代/已过期，专业 Subagent 产出，适配器核验）
 *   评审结论 review-report.yaml.conclusion（通过/有条件通过/不通过，A5）
 *
 * 审批结论只记 status/decided_at/notes/decisions，不记录个人姓名类字段。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { dump as dumpYaml, parse as parseYaml } from './yaml.mjs'
import { readYaml } from './artifacts.mjs'
import { renderArt53 } from './questions.mjs'
import {
  ALLOWED_TRANSITIONS,
  APPROVAL_STATUS,
  ARTIFACTS,
  COUNTED_AGAINST,
  DISPATCH_PURPOSES,
  DISPATCH_RESULTS,
  DISPATCH_ROLES,
  LIMITS,
  REJECT_TARGETS,
  STATES,
  TERMINAL_STATES,
  TERMINATION_REASONS,
} from './constants.mjs'
import { budgetsOf, limitsOf } from './config.mjs'
import { asArray, asObject, isNonEmptyString } from './util.mjs'

export class StateError extends Error {
  constructor(message) {
    super(message)
    this.name = 'StateError'
  }
}

const now = (at) => (isNonEmptyString(at) ? at : new Date().toISOString())
const pad3 = (n) => String(n).padStart(3, '0')

export function readManifest(path) {
  if (!existsSync(path)) return null
  try {
    return parseYaml(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new StateError(`${path} 不是可解析的 YAML：${error.message}`)
  }
}

export function writeManifest(path, manifest) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, dumpYaml(manifest), 'utf8')
}

export function notStarted() {
  return {
    status: '未开始',
    decided_at: null,
    notes: null,
    decisions: [],
    accepted_gaps: [],
    rejected_to: null,
  }
}

export function initialManifest({ usId, changeTier = '标准', environmentBaseline = null, at = null, priorTerminationRef = null }) {
  if (!isNonEmptyString(usId)) throw new StateError('usId 必填')
  const ts = now(at)
  return {
    artifact: { id: 'ART-00', type: 'workflow-manifest', version: 1, status: '草稿' },
    us_id: usId,
    change_tier: changeTier,
    status: '已创建',
    environment_baseline: environmentBaseline ?? {},
    code_baseline: null,
    batch: null,
    baselines: [],
    baseline_freeze: null,
    approvals: { G1: notStarted(), G2: notStarted(), G3: notStarted() },
    answers: [],
    dispatches: [],
    degradations: [],
    checks: [],
    transitions: [],
    failed_transitions: [],
    stale: [],
    human_edits: [],
    blocked_reasons: [],
    counters: {
      wf2_rework_round: 0,
      g1_rejection_count: 0,
      g2_rejection_count: 0,
      g3_rejection_count: 0,
      evidence_retry_count: 0,
    },
    termination: null,
    frozen_at: null,
    prior_termination_ref: priorTerminationRef,
    created_at: ts,
    updated_at: ts,
  }
}

function touch(manifest, at) {
  manifest.updated_at = now(at)
  const header = asObject(manifest.artifact)
  header.version = Number.isInteger(header.version) ? header.version + 1 : 2
  manifest.artifact = header
  return manifest
}

const isTerminal = (s) => TERMINAL_STATES.includes(s)

export function transition(manifest, { to, reason = '', run_id = null, at = null, operator = 'A0', checks = [], force = false } = {}) {
  const from = manifest.status
  const ts = now(at)
  if (!STATES.includes(from)) throw new StateError(`当前状态 ${JSON.stringify(from)} 不在 18 状态机内`)
  if (!STATES.includes(to)) throw new StateError(`目标状态 ${JSON.stringify(to)} 不在 18 状态机内`)
  const fail = (why) => {
    manifest.failed_transitions = asArray(manifest.failed_transitions)
    manifest.failed_transitions.push({ at: ts, from, to, reason: why })
    throw new StateError(`非法状态迁移 ${from} → ${to}：${why}`)
  }
  if (isTerminal(from)) return fail(`终态 ${from} 没有出边，重开必须新建实例`)
  const allowed = ALLOWED_TRANSITIONS[from] ?? []
  if (!force && !allowed.includes(to)) return fail(`不在允许的迁移表中（T1–T26）`)
  if (from === to && to !== '影响分析中' && !force) return fail('同状态重复进入只允许影响分析中的补证自环')
  const record = { at: ts, from, to, run_id, reason, operator, checks: asArray(checks) }
  if (to === '等待依赖') manifest.wait_return_status = from
  if (from === '等待依赖' && manifest.wait_return_status) delete manifest.wait_return_status
  manifest.transitions = [...asArray(manifest.transitions), record]
  manifest.status = to
  touch(manifest, ts)
  return record
}

export function recordAnswers(manifest, answers = [], { at = null } = {}) {
  if (!Array.isArray(answers)) throw new StateError('answers 必须是数组')
  for (const a of answers) {
    for (const f of ['q_id', 'answer', 'answered_at', 'source']) {
      if (!isNonEmptyString(a?.[f])) throw new StateError(`answer 条目缺 ${f}（答复必须能追溯来源与时间）`)
    }
  }
  const list = [...asArray(manifest.answers)]
  for (const a of answers) {
    const idx = list.findIndex((x) => x?.q_id === a.q_id)
    const clean = { q_id: a.q_id, answer: a.answer, answered_at: a.answered_at, source: a.source }
    if (idx >= 0) list[idx] = clean
    else list.push(clean)
  }
  manifest.answers = list
  touch(manifest, at)
  return manifest.answers
}

function normalizeDecisions(decisions) {
  if (Array.isArray(decisions)) return decisions
  if (decisions && typeof decisions === 'object') return Object.entries(decisions).map(([k, v]) => ({ [k]: v }))
  return []
}

/**
 * 记录门禁审批。禁止代填、默认同意、未回复记为通过。
 * blockers 可选：传入已计算好的阻断项数组时，有 hit 且 decision=通过 直接拒绝写入。
 */
export function recordGate(manifest, options = {}) {
  const {
    gate, decision, decided_at, notes = null, decisions = [], accepted_gaps = [], rejected_to = null,
    at = null, blockers = null, limits = LIMITS, skipTerminationCheck = false,
  } = options
  if (!['G1', 'G2', 'G3'].includes(gate)) throw new StateError(`未知门禁 ${gate}`)
  if (!['通过', '驳回'].includes(decision)) throw new StateError('decision 只能是 通过 或 驳回')
  if (!isNonEmptyString(decided_at)) throw new StateError('缺少 decided_at：审批记录无效，不得推进')
  if (decision === '通过' && Array.isArray(blockers)) {
    const hits = blockers.filter((b) => b?.hit)
    if (hits.length > 0) {
      throw new StateError(`存在未清零的阻断项，拒绝写入 ${gate}=通过：${hits.map((b) => b.id).join(', ')}`)
    }
  }
  if (decision === '驳回') {
    if (!REJECT_TARGETS.includes(rejected_to)) throw new StateError('驳回必须给 rejected_to，且只能是 A1/A2/A3/A4')
    if (!isNonEmptyString(notes) && !isNonEmptyString(options.reason)) throw new StateError('驳回必须写原因（notes）')
    if (gate === 'G1' && !['A1', 'A2'].includes(rejected_to)) throw new StateError('G1 驳回只能回 A1 或 A2')
  }
  const approval = {
    status: decision,
    decided_at,
    notes: notes ?? null,
    decisions: normalizeDecisions(decisions),
    accepted_gaps: asArray(accepted_gaps),
    rejected_to: decision === '驳回' ? rejected_to : null,
    version: (Number(asObject(asObject(manifest.approvals)[gate]).version) || 0) + 1,
  }
  manifest.approvals = { ...asObject(manifest.approvals), [gate]: approval }
  const ts = now(at ?? decided_at)
  touch(manifest, ts)

  let terminated = false
  let terminationReason = null
  if (decision === '驳回' && !skipTerminationCheck) {
    const lim = { ...LIMITS, ...limitsOf({ limits }) }
    const counters = { ...asObject(manifest.counters) }
    if (gate === 'G1') {
      counters.g1_rejection_count = Number(counters.g1_rejection_count ?? 0) + 1
      if (counters.g1_rejection_count >= lim.g1_rejection) {
        terminated = true
        terminationReason = '门禁退回超限'
      }
    } else if (gate === 'G2') {
      counters.g2_rejection_count = Number(counters.g2_rejection_count ?? 0) + 1
      counters.wf2_rework_round = Number(counters.wf2_rework_round ?? 0) + 1
      if (counters.g2_rejection_count >= lim.g2_rejection || counters.wf2_rework_round >= lim.wf2_rework_round) {
        terminated = true
        terminationReason = counters.g2_rejection_count >= lim.g2_rejection ? '门禁退回超限' : '返工超限'
      }
    } else if (gate === 'G3') {
      counters.g3_rejection_count = Number(counters.g3_rejection_count ?? 0) + 1
      counters.wf2_rework_round = Number(counters.wf2_rework_round ?? 0) + 1
      if (counters.g3_rejection_count >= lim.g3_rejection || counters.wf2_rework_round >= lim.wf2_rework_round) {
        terminated = true
        terminationReason = counters.g3_rejection_count >= lim.g3_rejection ? '门禁退回超限' : '返工超限'
      }
    }
    manifest.counters = counters
    if (terminated) {
      applyTermination(manifest, {
        reason: terminationReason,
        at: ts,
        detail: `${gate} 驳回触发终止（计数：${JSON.stringify(counters)}）`,
        trigger: gate,
      })
    }
  }
  return { manifest, approval, terminated, terminationReason }
}

/** 返工计数器（wf2_rework_round）。达到上限且再次触发 → 已终止（不是第 3 轮）。 */
export function triggerRework(manifest, { limits = LIMITS, at = null, detail = '' } = {}) {
  const lim = { ...LIMITS, ...limitsOf({ limits }) }
  const counters = { ...asObject(manifest.counters) }
  const current = Number(counters.wf2_rework_round ?? 0)
  if (current >= lim.wf2_rework_round) {
    applyTermination(manifest, { reason: '返工超限', at, detail: detail || `wf2_rework_round=${current} 且再次触发返工`, trigger: 'rework' })
    return { terminated: true, round: current, reason: '返工超限', manifest }
  }
  counters.wf2_rework_round = current + 1
  manifest.counters = counters
  touch(manifest, at)
  return { terminated: false, round: counters.wf2_rework_round, reason: null, manifest }
}

export function applyTermination(manifest, { reason, at = null, detail = '', trigger = null } = {}) {
  if (!TERMINATION_REASONS.includes(reason)) throw new StateError(`termination.reason 非法：${JSON.stringify(reason)}（取值 ${TERMINATION_REASONS.join('/')}）`)
  const ts = now(at)
  manifest.termination = { reason, at: ts, detail, trigger }
  if (manifest.status !== '已终止') {
    transition(manifest, { to: '已终止', reason: reason, at: ts, operator: 'A0', checks: [] })
  }
  return manifest.termination
}

export function recordBlocked(manifest, { type, stage, summary, detail = '', return_to, needs, at = null } = {}) {
  const types = ['人工决定', '输入缺失', '依赖', '超限', '基线失效', '基线不一致']
  if (!types.includes(type)) throw new StateError(`blocked type 非法（取值 ${types.join('/')}）`)
  if (!isNonEmptyString(summary)) throw new StateError('受阻原因 summary 必填')
  if (!isNonEmptyString(return_to)) throw new StateError('阻塞必须给 return_to（恢复时回到哪个阶段）')
  if (!isNonEmptyString(needs)) throw new StateError('阻塞必须写 needs（需要人补什么）')
  const ts = now(at)
  const list = asArray(manifest.blocked_reasons)
  const seq = list.length + 1
  const item = {
    id: `BLC-${pad3(seq)}`,
    type,
    stage,
    summary,
    detail,
    return_to,
    needs,
    created_at: ts,
    resolution: null,
  }
  manifest.blocked_reasons = [...list, item]
  touch(manifest, ts)
  return item
}

export function checkDispatchBudget(manifest, spec = {}, options = {}) {
  const budgets = options.budgets ?? budgetsOf(null)
  const { stage, role, purpose = '产出', count = 1 } = spec
  const reasons = []
  if (!DISPATCH_ROLES.includes(role)) reasons.push(`role ${role || '(空)'} 不在派发白名单 {A1,A2,A3,A4,A5}`)
  if (!DISPATCH_PURPOSES.includes(purpose)) reasons.push(`purpose ${purpose || '(空)'} 非法（产出/修订/整合）`)
  if (purpose === '整合' && role !== 'A3') reasons.push('purpose=整合 仅 A3 可用')
  if (!DISPATCH_ROLES.includes(stage)) reasons.push(`stage ${stage || '(空)'} 不是专业阶段`)
  if (stage && role && stage !== role) reasons.push(`stage ${stage} 与 role ${role} 不一致`)
  const dispatches = asArray(manifest.dispatches)
  const limit = Number(budgets.dispatch.per_stage[stage] ?? 0)
  const usedStage = dispatches.filter((d) => {
    const counted = d?.counted_against ?? (d?.purpose === '修订' ? 'rework_budget' : 'stage_budget')
    return counted === 'stage_budget' && d?.stage === stage
  }).length
  const isStageBudget = purpose !== '修订'
  if (isStageBudget && DISPATCH_ROLES.includes(stage) && usedStage + count > limit) {
    reasons.push(`阶段 ${stage} 首轮实例预算 ${usedStage}+${count} 超过 ${limit}：须按 §2.11.4 降级并留痕`)
  }
  const perUs = Number(budgets.dispatch.per_us ?? 20)
  if (dispatches.length + count > perUs) reasons.push(`单 US 派发总数 ${dispatches.length + count} 超过 ${perUs}`)
  return { allowed: reasons.length === 0, reasons, usedStage, limit, total: dispatches.length, perUsed: dispatches.length, perUs }
}

export function recordDispatch(manifest, spec = {}, { at = null } = {}) {
  const {
    stage, role, purpose = '产出', instance_label = 'main', round = 1, input_refs = [],
    write_scope = [], result = '已产出', counted_against = null, run_id = null, label = null,
  } = spec
  if (!DISPATCH_ROLES.includes(role)) throw new StateError(`角色 ${role} 不在派发白名单 {A1,A2,A3,A4,A5}（C29）`)
  if (!DISPATCH_PURPOSES.includes(purpose)) throw new StateError(`purpose 非法：${purpose}`)
  if (purpose === '整合' && role !== 'A3') throw new StateError('purpose=整合 仅 A3 可用（C29）')
  if (!DISPATCH_ROLES.includes(stage)) throw new StateError(`stage 非法：${stage}`)
  if (stage !== role) throw new StateError(`stage=${stage} 与 role=${role} 不一致`)
  if (!DISPATCH_RESULTS.includes(result)) throw new StateError(`result 非法：${result}`)
  const counted = counted_against ?? (purpose === '修订' ? 'rework_budget' : 'stage_budget')
  if (!COUNTED_AGAINST.includes(counted)) throw new StateError(`counted_against 非法：${counted}`)
  const list = asArray(manifest.dispatches)
  let seq = list.length + 1
  for (;;) {
    const id = `DSP-${pad3(seq)}`
    if (!list.some((d) => d?.id === id)) {
      const item = {
        id,
        at: now(at),
        run_id,
        stage,
        role,
        purpose,
        instance_label: instance_label ?? 'main',
        round: Number(round) || 1,
        input_refs: asArray(input_refs),
        write_scope: asArray(write_scope),
        result,
        counted_against: counted,
      }
      if (label) item.label = label
      manifest.dispatches = [...list, item]
      touch(manifest, at)
      return item
    }
    seq += 1
  }
}

export function recordDegradation(manifest, { stage, type, detail = '', merged = null, before = null, after = null, at = null } = {}) {
  if (!isNonEmptyString(type)) throw new StateError('degradation.type 必填')
  const list = asArray(manifest.degradations)
  const item = {
    id: `DEG-${pad3(list.length + 1)}`,
    at: now(at),
    stage: stage ?? null,
    type,
    detail,
    merged: merged ?? null,
    before: before ?? null,
    after: after ?? null,
  }
  manifest.degradations = [...list, item]
  touch(manifest, at)
  return item
}

export function recordBaselineFreeze(manifest, freezeRecord, { at = null } = {}) {
  if (!freezeRecord || freezeRecord.passed !== true) throw new StateError('只写入 passed=true 的冻结记录：失败不写半份')
  const ts = now(at ?? freezeRecord.frozen_at)
  const record = { ...freezeRecord }
  const history = [...asArray(manifest.baselines)]
  if (isNonEmptyString(manifest.baseline_freeze?.baseline_id)) {
    const prevId = manifest.baseline_freeze.baseline_id
    const idx = history.findIndex((b) => b?.baseline_id === prevId)
    if (idx >= 0) history[idx] = { ...history[idx], superseded_by: record.baseline_id }
    if (!isNonEmptyString(record.supersedes)) record.supersedes = prevId
  }
  record.superseded_by = null
  history.push(record)
  manifest.baselines = history
  manifest.baseline_freeze = record
  manifest.baseline_id = record.baseline_id
  touch(manifest, ts)
  return record
}

export function writeTerminationReport(usRoot, usId) {
  const art = {}
  for (const id of ['ART-00', 'ART-30', 'ART-40', 'ART-50']) {
    const spec = ARTIFACTS[id]
    art[id] = readYaml(join(usRoot, spec.dir, spec.file))
  }
  const md = renderArt53(usId, art)
  const out = join(usRoot, '05-review', 'termination-report.md')
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, md, 'utf8')
  return out
}

export { APPROVAL_STATUS }
