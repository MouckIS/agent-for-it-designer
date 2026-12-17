/**
 * 全局状态与门禁记录的写入层（A0 操作技能的唯一写入口）。
 *
 * workflow-manifest.yaml 的 status 与 approvals 只由 A0 通过操作技能写入；
 * 专业 Subagent 无权修改，Workflow 只提交状态迁移建议。
 * V6 只有一层流程状态 status；双 Workflow 归属由状态本身表达。
 *
 * 本模块只提供「写」的能力，是否可以写由调用它的操作技能（cac-gate / cac-start /
 * cac-run / cac-rerun）按门禁纪律决定。子代理 prompt 里没有这些入口。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { dump as dumpYaml, parse as parseYaml } from './yaml.mjs'
import {
  APPROVAL_STATUS,
  BLOCKED_TYPES,
  DISPATCH_PURPOSES,
  DISPATCH_RESULTS,
  DISPATCH_ROLES,
  GATE_SUBJECTS,
  REJECT_TARGETS,
  STATES,
  TERMINAL_STATES,
  TERMINATION_REASONS,
} from './constants.mjs'
import { approvalHashOf, fileHash } from './artifacts.mjs'

export class StateError extends Error {
  constructor(message) {
    super(message)
    this.name = 'StateError'
  }
}

/** 明确禁止当审批人填写的角色名/系统名。 */
const ROLE_NAMES = new Set(['架构师', '产品', '产品经理', '研发', '开发', '技术负责人', '项目经理', '测试', '运维', '安全'])

function assertRealPerson(label, name) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new StateError(`${label} 必须是真实姓名；空值、角色名或代填一律无效`)
  }
  const trimmed = name.trim()
  if (trimmed === 'A0' || /^(agent|bot|system|自动|ai)$/i.test(trimmed)) {
    throw new StateError(`${label} 不得是 Agent 或系统：门禁只能由人作出决定（P6）`)
  }
  if (ROLE_NAMES.has(trimmed) || /^(架构师|产品经理|研发|技术负责人|项目经理|测试|leader|manager|pm|qa|tech\s*lead)$/i.test(trimmed)) {
    throw new StateError(`${label} 必须是真实姓名，不得填角色（当前「${trimmed}」）：责任要落到人`)
  }
  return trimmed
}

export function readManifest(path) {
  if (!existsSync(path)) return null
  try {
    return parseYaml(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new StateError(`${path} 不是可解析的 YAML：${error.message}`)
  }
}

export function writeYaml(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, dumpYaml(value), 'utf8')
}

/** 初始 manifest（cac-start 用）。 */
export function initialManifest({ usId, changeTier, baselineId }) {
  if (!STATES.includes('CREATED')) throw new StateError('状态集不一致')
  return {
    artifact: { id: 'ART-00', type: 'workflow-manifest', version: 1 },
    us_id: usId,
    change_tier: changeTier,
    baseline_id: baselineId,
    status: 'CREATED',
    approvals: { G1: notStarted(), G2: notStarted(), G3: notStarted() },
    counters: {
      wf2_rework_round: 0,
      g1_rejection_count: 0,
      g2_rejection_count: 0,
      g3_rejection_count: 0,
      evidence_retry_count: 0,
    },
    answers: [],
    dispatches: [],
    degradations: [],
    transitions: [],
    failed_transitions: [],
    stale: [],
    human_edits: [],
    blocked_reasons: [],
    review_rounds: [],
    termination: null,
    frozen_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }
}

function notStarted() {
  return {
    status: 'not_started',
    approver: null,
    decided_at: null,
    notes: null,
    decisions: [],
    accepted_gaps: [],
    rejected_to: null,
    prev_approval_hash: null,
    subjects: null,
  }
}

/**
 * 状态迁移：
 *   - 守卫不满足不得迁移，记 failed_transition
 *   - 每次迁移写 ART-00 的 transitions[]
 *   - 人工决定必须同时写 approvals
 *   - 终态（COMPLETED / TERMINATED）没有出边，重开必须新建实例
 */
export function transition(manifest, { to, reason, operator, runId = null, checks = [], requireApproval = null }) {
  if (!STATES.includes(to)) throw new StateError(`非法状态 ${to}`)
  const from = manifest.status
  if (TERMINAL_STATES.includes(from)) {
    throw new StateError(`${from} 是终态，没有出边；重开必须新建 US 实例（新 run_id）`)
  }
  if (from === to) {
    // 同状态可重复进入（如 A3_RUNNING 自环），但必须留下迁移记录
  }
  if (requireApproval) {
    const approval = manifest.approvals?.[requireApproval]
    if (!approval || approval.status !== 'APPROVED' || !approval.approver) {
      throw new StateError(`${requireApproval} 未 APPROVED（当前 ${approval?.status ?? 'not_started'}），不得从 ${from} 迁到 ${to}`)
    }
  }
  manifest.transitions = manifest.transitions ?? []
  manifest.transitions.push({
    at: new Date().toISOString(),
    from,
    to,
    run_id: runId,
    reason: reason ?? null,
    operator: operator ?? null,
    checks: checks.map((c) => ({ id: c.id, passed: c.passed })),
  })
  manifest.status = to
  manifest.updated_at = new Date().toISOString()
  return manifest
}

/** 守卫不满足时记 failed_transition，不改状态（不允许「先过去再补」）。 */
export function recordFailedTransition(manifest, { to, reason, runId = null }) {
  manifest.failed_transitions = manifest.failed_transitions ?? []
  manifest.failed_transitions.push({ at: new Date().toISOString(), from: manifest.status, to, reason, run_id: runId })
  manifest.updated_at = new Date().toISOString()
  return manifest
}

/**
 * 写门禁结论。门禁纪律（§11）：
 *   - approver 必须是真实姓名；为空/角色名/Agent 即拒绝
 *   - status=APPROVED 但阻断项未清零 → 拒绝
 *   - 门禁结论只有 APPROVED / REJECTED 两种决定（未开始为 not_started）：非阻断待定项写入 deferred[] 并记 approvals.decisions（含 owner/due）
 *   - REJECTED 必须给 rejected_to（A1/A2/A3/A4）并递增对应 g*_rejection_count
 *   - prev_approval_hash 构成哈希链，断链即视为记录被改动；B0 会抄进 ART-05
 * 插件绝不自动通过门禁。
 */
export function recordGate(manifest, { gate, decision, approver, notes = null, decisions = [], acceptedGaps = [], rejectedTo = null, blockingItems = [], deferred = null }) {
  if (!GATE_SUBJECTS[gate]) throw new StateError(`未知门禁 ${gate}`)
  if (!APPROVAL_STATUS.includes(decision)) throw new StateError(`非法门禁结论 ${decision}（${APPROVAL_STATUS.join('/')}）`)
  if (decision !== 'not_started') {
    assertRealPerson(`${gate} 审批人`, approver)
  }
  const unresolved = blockingItems.filter((b) => b && b.resolved !== true)
  if (decision === 'APPROVED' && unresolved.length > 0) {
    throw new StateError(`${gate} 有 ${unresolved.length} 个阻断项未清零，不得记 APPROVED：${unresolved.map((b) => b.id ?? b).join(', ')}`)
  }
  if (decision === 'REJECTED') {
    if (!REJECT_TARGETS.includes(rejectedTo)) throw new StateError(`REJECTED 必须给 rejected_to（${REJECT_TARGETS.join('/')}）`)
  }
  // accepted_gaps：对象必须带 mitigation/accepted_by；字符串 id 必须在 decisions 里有对应 mitigation
  const decisionList = Array.isArray(decisions) ? decisions : []
  for (const gap of acceptedGaps) {
    if (typeof gap === 'object' && gap !== null) {
      if (!gap.mitigation) throw new StateError(`accepted_gaps[${gap.impact_id ?? '?'}] 缺 mitigation`)
    } else if (typeof gap === 'string') {
      const hasMitigation = decisionList.some((d) => {
        if (typeof d !== 'object' || d === null) return false
        if (d.impact_id === gap || d.id === gap) return Boolean(d.mitigation || d.disposition || d.note)
        if (Object.prototype.hasOwnProperty.call(d, gap)) {
          const v = d[gap]
          return typeof v === 'string' ? v.trim() !== '' : Boolean(v?.mitigation || v?.disposition || v?.note)
        }
        return false
      })
      if (!hasMitigation) throw new StateError(`accepted_gaps[${gap}] 缺 mitigation（可在 decisions 中写 {impact_id, mitigation}）`)
    } else {
      throw new StateError('accepted_gaps 条目非法')
    }
  }
  if (Array.isArray(deferred)) {
    for (const item of deferred) {
      if (!item || typeof item !== 'object') throw new StateError('deferred 条目必须是对象')
      if (!(item.item || item.source_id || item.q_id || item.id)) throw new StateError('deferred 待定项缺 item（必须指明是哪一项）')
      for (const field of ['owner', 'due']) {
        if (!item[field]) throw new StateError(`deferred 待定项缺 ${field}（非阻断项可延期，但必须落到责任人与期限）`)
      }
    }
  }

  const prev = manifest.approvals?.[gate] ?? notStarted()
  const now = new Date().toISOString()
  const record = {
    status: decision,
    approver: decision === 'not_started' ? null : approver?.trim(),
    decided_at: decision === 'not_started' ? null : now,
    notes,
    decisions: decisionList,
    accepted_gaps: acceptedGaps.map((g) => (typeof g === 'object' && g !== null ? g.impact_id : g)),
    rejected_to: decision === 'REJECTED' ? rejectedTo : null,
    prev_approval_hash: decision === 'not_started' ? null : approvalHashOf(prev),
    subjects: GATE_SUBJECTS[gate],
  }
  if (Array.isArray(deferred)) record.deferred = deferred
  manifest.approvals = manifest.approvals ?? {}
  manifest.approvals[gate] = record
  if (decision === 'REJECTED') {
    manifest.counters = manifest.counters ?? {}
    const key = `${gate.toLowerCase()}_rejection_count`
    manifest.counters[key] = Number(manifest.counters[key] ?? 0) + 1
  }
  manifest.updated_at = now
  return record
}

/** 记录 ART-00.answers[]（A0 逐条录入人的答复，只记录不改写不推断）。 */
export function recordAnswer(manifest, { qId, answer, answeredBy, answeredAt = null, source = null }) {
  if (typeof qId !== 'string' || qId.trim() === '') throw new StateError('answer 必须给 q_id')
  if (typeof answer !== 'string' || answer.trim() === '') throw new StateError(`${qId} 的 answer 不能为空：未回复不算答复`)
  const by = assertRealPerson(`${qId} 答复人`, answeredBy)
  manifest.answers = manifest.answers ?? []
  const entry = {
    q_id: qId.trim(),
    answer: answer.trim(),
    answered_by: by,
    answered_at: answeredAt ?? new Date().toISOString(),
    source: source ?? 'manual',
  }
  const idx = manifest.answers.findIndex((a) => a.q_id === entry.q_id)
  if (idx >= 0) manifest.answers[idx] = entry
  else manifest.answers.push(entry)
  manifest.updated_at = new Date().toISOString()
  return entry
}

/**
 * 记录一次派发（ART-00.dispatches[]）。Workflow 每次 agent() 调用后写入；
 * 这里只做结构与枚举校验，预算是否合规由 C29 复算。
 */
export function recordDispatch(manifest, { stage, role, purpose, instanceLabel = null, round = 1, inputRefs = [], writeScope = [], result = 'produced', runId = null, countedAgainst = null, at = null } = {}) {
  if (!DISPATCH_ROLES.includes(role)) throw new StateError(`派发 role=${role} 不在白名单 {A1,A2,A3,A4,A5}：只有专业角色可被派发（§2.11）`)
  if (!DISPATCH_PURPOSES.includes(purpose)) throw new StateError(`派发 purpose 非法（produce/revise/merge）`)
  if (purpose === 'merge' && !['A3', 'A4'].includes(role)) throw new StateError(`purpose=merge 仅 A3 整合者与 A4 主实例可用（当前 role=${role}）`)
  if (!DISPATCH_RESULTS.includes(result)) throw new StateError(`派发 result 非法（produced/null/timeout/out_of_scope）`)
  if (typeof stage !== 'string' || stage.trim() === '') throw new StateError('派发记录缺 stage')
  manifest.dispatches = manifest.dispatches ?? []
  const seq = manifest.dispatches.length + 1
  const id = `DSP-${String(seq).padStart(3, '0')}`
  const entry = {
    id,
    at: at ?? new Date().toISOString(),
    run_id: runId,
    stage,
    role,
    purpose,
    instance_label: instanceLabel ?? (role === 'A2' || role === 'A5' ? 'main' : null),
    round,
    input_refs: Array.isArray(inputRefs) ? inputRefs : [],
    write_scope: Array.isArray(writeScope) ? writeScope : [],
    result,
    counted_against: countedAgainst ?? (purpose === 'revise' ? 'rework_budget' : 'stage_budget'),
  }
  manifest.dispatches.push(entry)
  manifest.updated_at = new Date().toISOString()
  return entry
}

/** 记录降级留痕（§2.11.4 / §14.3）。 */
export function recordDegradation(manifest, { kind, stage = null, stages = [], detail = null }) {
  manifest.degradations = manifest.degradations ?? []
  const entry = { kind, stage, stages: Array.isArray(stages) ? stages : [], detail, at: new Date().toISOString() }
  manifest.degradations.push(entry)
  manifest.updated_at = new Date().toISOString()
  return entry
}

/** 递增 WF2 统一返工轮次（US 级累计，唯一计数器）。 */
export function bumpReworkRound(manifest, reason = null) {
  manifest.counters = manifest.counters ?? {}
  manifest.counters.wf2_rework_round = Number(manifest.counters.wf2_rework_round ?? 0) + 1
  manifest.review_rounds = manifest.review_rounds ?? []
  manifest.review_rounds.push({ round: manifest.counters.wf2_rework_round, reason, at: new Date().toISOString() })
  manifest.updated_at = new Date().toISOString()
  return manifest.counters.wf2_rework_round
}

/** 终止（终态，无出边）：TERMINATED + termination 记录；ART-53 由适配器渲染。 */
export function terminate(manifest, { reason, detail = null, operator = null }) {
  if (!TERMINATION_REASONS.includes(reason)) throw new StateError(`非法终止原因 ${reason}（${TERMINATION_REASONS.join('/')}）`)
  if (TERMINAL_STATES.includes(manifest.status)) throw new StateError(`${manifest.status} 已是终态，不可再次终止`)
  const now = new Date().toISOString()
  manifest.termination = {
    reason,
    detail,
    terminated_at: now,
    report: 'ART-53',
    preserve_partial: true,
    operator,
  }
  manifest.transitions = manifest.transitions ?? []
  manifest.transitions.push({
    at: now,
    from: manifest.status,
    to: 'TERMINATED',
    run_id: null,
    reason: detail ?? reason,
    operator,
    checks: [],
  })
  manifest.status = 'TERMINATED'
  manifest.updated_at = now
  return manifest
}

/** BLOCKED 必须产出阻断卡。 */
export function addBlockedReason(manifest, { type, stage, summary, detail, returnTo, needs, owner }) {
  if (!BLOCKED_TYPES.includes(type)) throw new StateError(`非法阻断类型 ${type}（${BLOCKED_TYPES.join('/')}）`)
  if (!summary) throw new StateError('阻断卡缺 summary')
  if (!needs) throw new StateError('阻断卡缺 needs：必须写清需要谁做什么')
  manifest.blocked_reasons = manifest.blocked_reasons ?? []
  const id = `BLK-${String(manifest.blocked_reasons.length + 1).padStart(3, '0')}`
  manifest.blocked_reasons.push({
    id,
    type,
    stage,
    summary,
    detail: detail ?? null,
    return_to: returnTo ?? null,
    needs,
    owner: owner ?? null,
    created_at: new Date().toISOString(),
    resolution: null,
    resolved_by: null,
    resolved_at: null,
  })
  manifest.status = 'BLOCKED'
  manifest.updated_at = new Date().toISOString()
  return id
}

/** 人工修改登记。 */
export function addHumanEdit(manifest, { file, type, fieldSummary, recheckGate }) {
  manifest.human_edits = manifest.human_edits ?? []
  const edit = {
    file,
    type,
    at: new Date().toISOString(),
    field_summary: fieldSummary,
    recheck_gate: recheckGate ?? null,
  }
  manifest.human_edits.push(edit)
  manifest.updated_at = new Date().toISOString()
  return edit
}

/** 向 ART-00.stale[] 追加失效记录。 */
export function addStale(manifest, { stage, ref, reason, runId }) {
  manifest.stale = manifest.stale ?? []
  manifest.stale.push({ stage, ref, reason, at: new Date().toISOString(), run_id: runId ?? null })
  manifest.updated_at = new Date().toISOString()
}

/** 冻结：五个 bundle 全部置 final，写 frozen_at。 */
export function freeze(manifest) {
  manifest.frozen_at = new Date().toISOString()
  manifest.updated_at = manifest.frozen_at
}

/** 交付许可：必须 COMPLETED + 三门禁 APPROVED + 无 STALE。 */
export function isDeliverable(manifest) {
  return (
    manifest.status === 'COMPLETED' &&
    ['G1', 'G2', 'G3'].every((g) => manifest.approvals?.[g]?.status === 'APPROVED') &&
    (manifest.stale ?? []).length === 0
  )
}
