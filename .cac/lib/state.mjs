/**
 * 全局状态与门禁记录的写入层（A0 操作技能的唯一写入口）。
 *
 * §2.2 K9：workflow-manifest.yaml 的 status 与 approvals 只由 A0 通过操作技能写入；
 *          专业 Subagent 无权修改，Workflow 只提交状态迁移建议。
 * §12.4 第 1 条：只有 A0 能改全局 status 与 orchestration。
 *
 * 本模块只提供「写」的能力，是否可以写由调用它的操作技能（cac-gate / cac-start /
 * cac-rerun）按门禁纪律决定。子代理 prompt 里没有这些入口。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { dump as dumpYaml, parse as parseYaml } from './yaml.mjs'
import {
  APPROVAL_STATUS,
  BLOCKED_TYPES,
  GATE_SUBJECTS,
  ORCHESTRATIONS,
  REJECT_TARGETS,
  STATES,
  STATE_TO_ORCHESTRATION,
} from './constants.mjs'
import { fileHash } from './artifacts.mjs'

export class StateError extends Error {
  constructor(message) {
    super(message)
    this.name = 'StateError'
  }
}

/** §10.1 明确禁止当审批人填写的角色名。 */
const ROLE_NAMES = new Set(['架构师', '产品', '产品经理', '研发', '开发', '技术负责人', '项目经理', '测试', '运维', '安全'])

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

/** 初始 manifest（cac-start 用）。基线六项必须由人给，绝不用当前 HEAD 猜（硬性规则 2）。 */
export function initialManifest({ usId, usRef, runMode, changeTier, baselineId }) {
  if (!STATES.includes('CREATED')) throw new StateError('状态集不一致')
  return {
    artifact: { id: 'ART-00', type: 'workflow-manifest', version: 1 },
    us_id: usId,
    us_ref: usRef ?? null,
    run_mode: runMode,
    change_tier: changeTier,
    baseline_id: baselineId,
    status: 'CREATED',
    orchestration: 'INIT',
    approvals: { G1: notStarted(), G2: notStarted(), G3: notStarted() },
    counters: {
      baseline_rerun_count: 0,
      impact_rerun_count: 0,
      revision_round: 0,
      evidence_retry_count: 0,
    },
    runs: [],
    stale: [],
    human_edits: [],
    blocked_reasons: [],
    review_rounds: [],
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
    pending_items: [],
    rejected_to: null,
    prev_approval_hash: null,
  }
}

/**
 * 状态迁移。§12.4：
 *   - 守卫不满足不得迁移，记 failed_transition
 *   - 每次迁移写 ART-03 的 transitions[]
 *   - 人工决定必须同时写 approvals
 */
export function transition(manifest, { to, reason, operator, runId = null, checks = [], requireApproval = null }) {
  if (!STATES.includes(to)) throw new StateError(`非法状态 ${to}`)
  const from = manifest.status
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
  manifest.orchestration = STATE_TO_ORCHESTRATION[to]
  manifest.updated_at = new Date().toISOString()
  return manifest
}

/** 守卫不满足时记 failed_transition，不改状态（§12.4 第 3 条：不允许「先过去再补」）。 */
export function recordFailedTransition(manifest, { to, reason, runId = null }) {
  manifest.failed_transitions = manifest.failed_transitions ?? []
  manifest.failed_transitions.push({ at: new Date().toISOString(), from: manifest.status, to, reason, run_id: runId })
  manifest.updated_at = new Date().toISOString()
  return manifest
}

/**
 * 写门禁结论。§10.1 纪律：
 *   - approver 必须是真实姓名；为空即拒绝
 *   - status=APPROVED 但阻断项未清零 → 拒绝
 *   - PARTIALLY_APPROVED 必须列待定清单 + 责任人 + 期限，且不改变状态机路径
 *   - REJECTED 必须给 rejected_to（A1/A2/A3/A4）
 *   - prev_approval_hash 构成哈希链，断链即视为记录被改动
 * 插件绝不自动通过门禁。
 */
export function recordGate(manifest, { gate, decision, approver, notes = null, decisions = [], acceptedGaps = [], pendingItems = [], rejectedTo = null, blockingItems = [] }) {
  if (!GATE_SUBJECTS[gate]) throw new StateError(`未知门禁 ${gate}`)
  if (!APPROVAL_STATUS.includes(decision)) throw new StateError(`非法门禁结论 ${decision}（${APPROVAL_STATUS.join('/')}）`)
  if (decision !== 'not_started') {
    if (typeof approver !== 'string' || approver.trim() === '') {
      throw new StateError(`${gate} 审批人必须是真实姓名；空值、角色名或代填一律无效`)
    }
    if (approver.trim() === 'A0' || /^(agent|bot|system|自动|ai)$/i.test(approver.trim())) {
      throw new StateError(`${gate} 审批人不得是 Agent 或系统：门禁只能由人作出决定（P6）`)
    }
    // §10.1：记 approver: 张工，不记 approver_role: 架构师。角色只是流程说明，责任要落到人。
    if (ROLE_NAMES.has(approver.trim()) || /^(架构师|产品经理|研发|技术负责人|项目经理|测试|leader|manager|pm|qa|tech\s*lead)$/i.test(approver.trim())) {
      throw new StateError(`${gate} 审批人必须是真实姓名，不得填角色（当前「${approver.trim()}」）：责任要落到人`)
    }
  }
  const unresolved = blockingItems.filter((b) => b && b.resolved !== true)
  if (decision === 'APPROVED' && unresolved.length > 0) {
    throw new StateError(`${gate} 有 ${unresolved.length} 个阻断项未清零，不得记 APPROVED：${unresolved.map((b) => b.id ?? b).join(', ')}`)
  }
  if (decision === 'PARTIALLY_APPROVED') {
    if (pendingItems.length === 0) throw new StateError('PARTIALLY_APPROVED 必须列待定清单（条目、责任人、期限）')
    for (const item of pendingItems) {
      for (const field of ['item', 'owner', 'due']) {
        if (!item?.[field]) throw new StateError(`PARTIALLY_APPROVED 待定项缺 ${field}`)
      }
    }
    if (unresolved.length > 0) {
      throw new StateError('PARTIALLY_APPROVED 只允许非阻断项待定：仍有阻断项未清零')
    }
  }
  if (decision === 'REJECTED') {
    if (!REJECT_TARGETS.includes(rejectedTo)) throw new StateError(`REJECTED 必须给 rejected_to（${REJECT_TARGETS.join('/')}）`)
  }
  // accepted_gaps 必须有 mitigation：接受缺口不等于不管理缺口（§7.7）
  for (const gap of acceptedGaps) {
    if (!gap?.mitigation) throw new StateError(`accepted_gaps[${gap?.impact_id ?? '?'}] 缺 mitigation`)
    if (!gap?.accepted_by) throw new StateError(`accepted_gaps[${gap?.impact_id ?? '?'}] 缺 accepted_by`)
  }

  const prev = manifest.approvals?.[gate] ?? notStarted()
  const record = {
    status: decision,
    approver: approver?.trim() ?? null,
    decided_at: decision === 'not_started' ? null : new Date().toISOString(),
    notes,
    decisions,
    accepted_gaps: acceptedGaps.map((g) => g.impact_id ?? g),
    pending_items: pendingItems,
    rejected_to: decision === 'REJECTED' ? rejectedTo : null,
    subjects: GATE_SUBJECTS[gate],
    prev_approval_hash: prev?.decided_at ? fileHash(Buffer.from(JSON.stringify(prev), 'utf8')) : null,
  }
  manifest.approvals = manifest.approvals ?? {}
  manifest.approvals[gate] = record
  manifest.updated_at = new Date().toISOString()
  return record
}

/** §13.2：BLOCKED 必须产出阻断卡。 */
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
  manifest.orchestration = 'BLOCKED'
  manifest.updated_at = new Date().toISOString()
  return id
}

/** §12.7：人工修改登记。 */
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

/** §12.6 第 4 步：向 ART-00.stale[] 追加失效记录。 */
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

export function isDeliverable(manifest) {
  return (
    manifest.run_mode === 'final' &&
    manifest.status === 'COMPLETED' &&
    ['G1', 'G2', 'G3'].every((g) => manifest.approvals?.[g]?.status === 'APPROVED') &&
    (manifest.stale ?? []).length === 0
  )
}
