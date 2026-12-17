/**
 * 门禁阻断项计算与 post_gate 规则（C04 / C10）。
 *
 * 门禁共同纪律：阻断项必须逐条清零，不是「整体感觉可以」。
 * 本模块只**计算**阻断项与待决策项供 A0 展示；写审批记录由 cac-gate 操作技能
 * 调 state.recordGate 完成，且要求真实姓名。插件绝不自动通过门禁。
 */

import { asArray, asObject, isNonEmptyString } from './util.mjs'
import {
  CHECKS,
  G1_BLOCKERS,
  G2_BLOCKERS,
  G2_MUST_CONFIRM,
  G3_PREREQUISITES,
  GATE_SUBJECTS,
  GAP_FORBIDDEN_RISKS,
  EVIDENCE_FOR_MANDATORY,
  A5_MIN_INDEPENDENT_QUERIES,
  G3_REQUIRED_CHECKS,
  SENSITIVITY_DIMENSIONS,
} from './constants.mjs'
import { collectQuestions } from './questions.mjs'

/** G1 十条阻断项。返回 [{id, text, hit, detail}]。 */
export function g1Blockers(art) {
  const req = asObject(art['ART-20'])
  const dec = { decisions: asObject(art['ART-20']).decisions, deferred: asObject(art['ART-20']).deferred }
  const src = asObject(art['ART-10'])
  const rules = asArray(req.rules)
  const acs = asArray(asObject(art['ART-25']).acceptance_criteria)
  const acRuleIds = new Set(acs.flatMap((a) => asArray(a.rule_ids)))
  const items = []

  const noSource = rules.filter((r) => !r.source?.type || !r.source?.reference)
  items.push({ id: 'G1-B01', text: G1_BLOCKERS[0], hit: noSource.length > 0, detail: noSource.map((r) => r.id).join(', ') })

  const noAc = rules.filter((r) => r.decision_status !== 'rejected' && !acRuleIds.has(r.id))
  items.push({ id: 'G1-B02', text: G1_BLOCKERS[1], hit: noAc.length > 0, detail: noAc.map((r) => r.id).join(', ') })

  const badInferred = rules.filter((r) => r.source?.type === 'inferred' && r.confirmation_required === true && r.decision_status === 'confirmed' && r.source?.type !== 'human' && asArray(r.decision_refs).length === 0)
  items.push({ id: 'G1-B03', text: G1_BLOCKERS[2], hit: badInferred.length > 0, detail: badInferred.map((r) => r.id).join(', ') })

  const openBlocking = asArray(req.open_questions).filter((q) => q.blocking === true && q.status === 'open')
  items.push({ id: 'G1-B04', text: G1_BLOCKERS[3], hit: openBlocking.length > 0, detail: openBlocking.map((q) => q.id).join(', ') })

  const pending = rules.filter((r) => r.decision_status === 'pending')
  const deferredIds = new Set(asArray(dec.deferred).map((d) => d.rule_id ?? d.id))
  const unowned = pending.filter((r) => !deferredIds.has(r.id))
  items.push({ id: 'G1-B05', text: G1_BLOCKERS[4], hit: unowned.length > 0, detail: unowned.map((r) => r.id).join(', ') })

  const backendBlocks = asArray(src.blocks).filter((b) => b.scope === 'backend' || b.scope === 'shared')
  const unknownBlocks = asArray(src.blocks).filter((b) => b.scope === 'unknown')
  const gapIds = new Set(asArray(src.gaps).map((g) => g.id))
  const unhandledUnknown = unknownBlocks.filter((b) => !asArray(b.gap_ids).some((g) => gapIds.has(g)))
  items.push({ id: 'G1-B06', text: G1_BLOCKERS[5], hit: backendBlocks.length === 0 || unhandledUnknown.length > 0, detail: backendBlocks.length === 0 ? '后端范围清单为空' : unhandledUnknown.map((b) => b.id).join(', ') })

  const openConflicts = asArray(req.conflicts).filter((c) => c.status !== 'resolved')
  items.push({ id: 'G1-B07', text: G1_BLOCKERS[6], hit: openConflicts.length > 0, detail: openConflicts.map((c) => c.id).join(', ') })

  const excludedIds = new Set(asArray(src.excluded).map((e) => e.block_id))
  const noReason = asArray(src.blocks).filter((b) => (b.scope === 'frontend' || b.scope === 'out_of_scope') && !excludedIds.has(b.id))
  items.push({ id: 'G1-B08', text: G1_BLOCKERS[7], hit: unknownBlocks.length > 0 || noReason.length > 0, detail: [...unknownBlocks, ...noReason].map((b) => b.id).join(', ') })

  const scopeErrors = asArray(req.scope_errors).filter((e) => e.status !== 'closed')
  items.push({ id: 'G1-B09', text: G1_BLOCKERS[8], hit: scopeErrors.length > 0, detail: scopeErrors.map((e) => e.id).join(', ') })

  const backendGaps = asArray(src.gaps).filter((g) => (g.affects_backend === true || g.blocking === true) && !g.handled)
  items.push({ id: 'G1-B10', text: G1_BLOCKERS[9], hit: backendGaps.length > 0, detail: backendGaps.map((g) => g.id).join(', ') })

  const openAnswered = collectQuestions(art).filter((q) => q.blocking === true && !q.answered)
  items.push({ id: 'G1-B11', text: G1_BLOCKERS[10], hit: openAnswered.length > 0, detail: openAnswered.map((q) => q.q_id).join(', ') })

  return items
}

/** G2 九条阻断项（§8.12）。 */
export function g2Blockers(art, manifest) {
  const imp = asObject(art['ART-30'])
  const impacts = asArray(imp.impacts)
  const m = asObject(manifest)
  const acceptedRaw = asArray(asObject(m.approvals?.G2?.accepted_gaps))
  const acceptedIds = new Set(acceptedRaw.map((g) => (typeof g === 'object' ? g?.impact_id : g)))
  const hasAccepted = (id) => acceptedIds.has(id)
  const items = []

  const blockers = impacts.filter((i) => i.risk === 'BLOCKER')
  const disposed = asArray(asObject(m.approvals?.G2?.decisions))
  const undisposed = blockers.filter((b) => !disposed.some((d) => (typeof d === 'object' ? d.impact_id === b.id || d[b.id] === true || d.id === b.id : d === b.id)))
  items.push({ id: 'G2-B01', text: G2_BLOCKERS[0], hit: undisposed.length > 0, detail: undisposed.map((i) => i.id).join(', ') })

  const gapHigh = impacts.filter((i) => GAP_FORBIDDEN_RISKS.includes(i.risk) && Object.keys(asObject(i.evidence_gap)).length > 0 && !hasAccepted(i.id))
  items.push({ id: 'G2-B02', text: G2_BLOCKERS[1], hit: gapHigh.length > 0, detail: gapHigh.map((i) => i.id).join(', ') })

  const noEvidence = impacts.filter((i) => i.impact_type === 'mandatory' && !asArray(i.evidence).some((e) => EVIDENCE_FOR_MANDATORY.includes(e.type)))
  items.push({ id: 'G2-B03', text: G2_BLOCKERS[2], hit: noEvidence.length > 0, detail: noEvidence.map((i) => i.id).join(', ') })

  const openGaps = asArray(imp.evidence_gaps).filter((g) => !g.handled && !hasAccepted(g.impact_id ?? g.gap_id ?? g.id))
  items.push({ id: 'G2-B04', text: G2_BLOCKERS[3], hit: openGaps.length > 0, detail: openGaps.map((g) => g.gap_id ?? g.id).join(', ') })

  const noOwner = impacts.filter((i) => !isNonEmptyString(i.owner))
  items.push({ id: 'G2-B05', text: G2_BLOCKERS[4], hit: noOwner.length > 0, detail: noOwner.map((i) => i.id).join(', ') })

  const cs = asObject(imp.change_semantics)
  const dp = asObject(cs.dimension_prejudge)
  const csMissing =
    Object.keys(cs).length === 0 ||
    (cs.entry === 'B' && (!isNonEmptyString(cs.before) || !isNonEmptyString(cs.after) || asArray(cs.unchanged).length === 0 || SENSITIVITY_DIMENSIONS.some((d) => typeof dp[d] !== 'boolean')))
  items.push({ id: 'G2-B06', text: G2_BLOCKERS[5], hit: csMissing, detail: csMissing ? 'change_semantics 缺失或入口 B 缺变/不变清单与六维度预判' : '' })

  const unmodeledMissing = !Object.prototype.hasOwnProperty.call(imp, 'unmodeled') || !Array.isArray(imp.unmodeled)
  const checkHits = Object.entries(asObject(imp.unmodeled_check)).filter(([, v]) => asObject(v).hit === true)
  const externalIncomplete = asObject(imp.external_coverage).complete === false
  const unmodeledEmpty = asArray(imp.unmodeled).length === 0
  const b07 = unmodeledMissing || (unmodeledEmpty && (checkHits.length > 0 || externalIncomplete))
  items.push({ id: 'G2-B07', text: G2_BLOCKERS[6], hit: b07, detail: b07 ? 'unmodeled[] 未暴露观测到的未登记写入方/调用方' : '' })

  const rsk13 = impacts.some((i) => asArray(i.risk_rule_hits).includes('RSK-13'))
  const dcs = asArray(imp.data_contracts)
  const hasWaiverOrAddOnly = (dc) => {
    const policy = `${dc.change_policy ?? ''} ${dc.semantic_change_waiver ?? ''} ${cs.add_only_alternative ?? ''} ${cs.semantic_change_waiver ?? ''}`
    return isNonEmptyString(dc.semantic_change_waiver) || isNonEmptyString(cs.semantic_change_waiver) || /add_only|add-only|add\s*only|只允许新增|只新增/i.test(policy)
  }
  const b08 = rsk13 && !((dcs.length > 0 && dcs.filter((dc) => dc.contract === 'external').some(hasWaiverOrAddOnly)) || isNonEmptyString(cs.semantic_change_waiver) || isNonEmptyString(cs.add_only_alternative))
  items.push({ id: 'G2-B08', text: G2_BLOCKERS[7], hit: b08, detail: b08 ? 'contract=external 字段语义改变未处置（缺 add_only 替代方案或 semantic_change_waiver）' : '' })

  const unverified = asArray(imp.external_actors).filter((a) => a.verified === false)
  const unverifiedIds = new Set(unverified.map((a) => a.id))
  const badAttach = impacts.filter((i) => i.impact_type === 'mandatory' && asArray(i.external_refs).some((r) => unverifiedIds.has(r)))
  items.push({ id: 'G2-B09', text: G2_BLOCKERS[8], hit: badAttach.length > 0, detail: badAttach.map((i) => i.id).join(', ') })

  return items
}

/** G3 七条前置 + 三条额外前置。 */
export function g3Prerequisites(art, manifest, { verifyResults = null } = {}) {
  const review = asObject(art['ART-50'])
  const design = asObject(art['ART-40'])
  const items = []
  const m = asObject(manifest)

  const conditions = asArray(review.conditions)
  const conclusionOk = review.conclusion === 'PASS' || (review.conclusion === 'CONDITIONAL_PASS' && conditions.length > 0 && conditions.every((c) => c.status === 'closed'))
  items.push({ id: 'G3-P01', text: G3_PREREQUISITES[0], hit: !conclusionOk, detail: `conclusion=${review.conclusion}, open conditions=${conditions.filter((c) => c.status !== 'closed').length}` })

  const openBlocking = asArray(review.issues).filter((i) => i.blocking === true && i.status === 'open')
  items.push({ id: 'G3-P02', text: G3_PREREQUISITES[1], hit: openBlocking.length > 0, detail: openBlocking.map((i) => i.id).join(', ') })

  const g12 = ['G1', 'G2'].filter((g) => m.approvals?.[g]?.status !== 'APPROVED')
  items.push({ id: 'G3-P03', text: G3_PREREQUISITES[2], hit: g12.length > 0, detail: g12.map((g) => `${g}=${m.approvals?.[g]?.status ?? 'not_started'}`).join(', ') })

  const needChecks = G3_REQUIRED_CHECKS
  const results = Array.isArray(verifyResults)
    ? verifyResults
    : Array.isArray(asObject(verifyResults).checks)
      ? asObject(verifyResults).checks
      : null
  const failed = results ? needChecks.filter((id) => results.some((r) => r.id === id && !r.passed)) : []
  const missingChecks = results ? needChecks.filter((id) => !results.some((r) => r.id === id)) : needChecks
  const p04Hit = !results || failed.length > 0 || missingChecks.length > 0
  items.push({
    id: 'G3-P04',
    text: G3_PREREQUISITES[3],
    hit: p04Hit,
    detail: !results
      ? '未提供校验结果（先跑 verify.mjs）：判不了不得默认通过'
      : [failed.length ? `FAIL: ${failed.join(', ')}` : null, missingChecks.length ? `缺校验结果: ${missingChecks.join(', ')}` : null].filter(Boolean).join('；') || '',
  })

  const rb = asObject(design.rollback)
  const missingRb = ['strategy', 'data_rollback', 'release_order', 'gray_strategy'].filter((f) => !isNonEmptyString(rb[f]))
  items.push({ id: 'G3-P05', text: G3_PREREQUISITES[4], hit: missingRb.length > 0, detail: missingRb.join(', ') })

  const stale = asArray(m.stale)
  items.push({ id: 'G3-P06', text: G3_PREREQUISITES[5], hit: stale.length > 0, detail: stale.map((s) => `${s.stage}/${s.ref}`).join(', ') })

  const portfolioConflicts = asArray(asObject(art.__portfolio).conflicts).filter((c) => c.status !== 'closed')
  items.push({ id: 'G3-P07', text: G3_PREREQUISITES[6], hit: portfolioConflicts.length > 0, detail: portfolioConflicts.map((c) => c.id).join(', ') })

  const noWaiver = asArray(asObject(design.compatibility).deviations).filter((d) => !isNonEmptyString(d.waiver_ref))
  items.push({ id: 'G3-P08', text: G3_PREREQUISITES[7], hit: noWaiver.length > 0, detail: noWaiver.map((d) => d.component).join(', ') })

  const ra = asObject(asObject(design.migration).risk_acceptance)
  const irreversible = /DROP\s+(TABLE|COLUMN|INDEX)|TRUNCATE|MODIFY|TYPE/i.test([asArray(asObject(design.migration).steps).join('\n'), asObject(design.schema).sql ?? ''].join('\n'))
  items.push({ id: 'G3-P09', text: G3_PREREQUISITES[8], hit: irreversible && !(isNonEmptyString(ra.accepted_by) && isNonEmptyString(ra.accepted_at)), detail: irreversible ? 'DDL 含不可逆操作' : '' })

  const accepted = asArray(m.approvals?.G2?.accepted_gaps_detail ?? m.approvals?.G2?.accepted_gaps)
  const decisions = asArray(m.approvals?.G2?.decisions)
  const hasDecisionMitigation = (g) => decisions.some((d) => {
    if (typeof d !== 'object' || d === null) return false
    if (d.impact_id === g || d.id === g) return isNonEmptyString(d.mitigation) || isNonEmptyString(d.disposition) || isNonEmptyString(d.note)
    if (Object.prototype.hasOwnProperty.call(d, g)) {
      const v = d[g]
      return typeof v === 'string' ? v.trim() !== '' : Boolean(v?.mitigation || v?.disposition || v?.note)
    }
    return false
  })
  const noMitigation = accepted.filter((g) => {
    if (typeof g === 'object') return !isNonEmptyString(g.mitigation)
    return !hasDecisionMitigation(g)
  })
  items.push({ id: 'G3-P10', text: G3_PREREQUISITES[9], hit: noMitigation.length > 0, detail: noMitigation.map((g) => (typeof g === 'object' ? g.impact_id : g)).join(', ') })

  return items
}

/**
 * C04（post_gate）：存在 BLOCKER/HIGH 时 G2 必须已完成（APPROVED 且逐条处置）。
 * 出现 BLOCKER 仍然进入 G2，不得因为「有 BLOCKER」就不让进 G2。
 */
export function checkC04(art, manifest) {
  const impacts = asArray(asObject(art['ART-30']).impacts)
  const high = impacts.filter((i) => i.risk === 'BLOCKER' || i.risk === 'HIGH')
  if (high.length === 0) return postResult('C04', { vacuous: true })
  const g2 = asObject(manifest).approvals?.G2
  const failures = []
  if (!g2 || g2.status !== 'APPROVED') failures.push(`存在 ${high.length} 个 BLOCKER/HIGH 触点但 G2 未完成（当前 ${g2?.status ?? 'not_started'}）`)
  if (g2?.status === 'APPROVED') {
    const decisions = asArray(g2.decisions)
    const undisposed = high.filter((h) => !decisions.some((d) => d.impact_id === h.id || d[h.id]))
    if (undisposed.length > 0) failures.push(`G2 已 APPROVED 但 ${undisposed.map((i) => i.id).join(', ')} 未逐条处置（accepted/fixed/rejected）`)
  }
  return postResult('C04', { passed: failures.length === 0, failures, evidence: { high: high.map((i) => i.id) } })
}

/**
 * C10（post_gate）：关键人工修改后，对应门禁已重新确认，且 decided_at 晚于修改时间。
 * M8：human_edits[] 中 recheck_gate 已过但未重新确认的条数必须为 0。
 */
export function checkC10(manifest) {
  const m = asObject(manifest)
  const edits = asArray(m.human_edits).filter((e) => isNonEmptyString(e.recheck_gate))
  if (edits.length === 0) return postResult('C10', { vacuous: true })
  const failures = []
  for (const edit of edits) {
    const gate = edit.recheck_gate
    const approval = m.approvals?.[gate]
    if (!approval || approval.status !== 'APPROVED') {
      failures.push(`${edit.file} 于 ${edit.at} 的 ${edit.type} 修改要求重验 ${gate}，但 ${gate} 当前为 ${approval?.status ?? 'not_started'}`)
      continue
    }
    if (new Date(approval.decided_at).getTime() <= new Date(edit.at).getTime()) {
      failures.push(`${edit.file} 的修改时间 ${edit.at} 晚于 ${gate} 的 decided_at ${approval.decided_at}：人工改动未复核`)
    }
  }
  return postResult('C10', { passed: failures.length === 0, failures, evidence: { edits: edits.length } })
}

function postResult(id, { passed = true, failures = [], pendingHuman = [], vacuous = false, evidence = null }) {
  const spec = CHECKS[id]
  return { id, name: spec.name, strength: spec.strength, timing: spec.timing, passed: passed && failures.length === 0, failures, pendingHuman, vacuous, evidence }
}

/** 门禁预览：A0 展示用，不写任何记录。 */
export function previewGate(gate, art, manifest, context = {}) {
  if (gate === 'G1') {
    const blockers = g1Blockers(art)
    const req = asObject(art['ART-20'])
    const pendingDecisions = asArray(req.decisions).filter((d) => d.status === 'pending')
    const openQuestions = asArray(req.open_questions).filter((q) => q.status !== 'resolved')
    return { gate, blockers, pendingDecisions, openQuestions, subjects: GATE_SUBJECTS.G1 }
  }
  if (gate === 'G2') {
    const blockers = g2Blockers(art, manifest)
    const imp = asObject(art['ART-30'])
    const impacts = asArray(imp.impacts)
    const unmodeled = asArray(imp.unmodeled)
    return {
      gate,
      blockers,
      mustConfirm: G2_MUST_CONFIRM,
      gateSignals: {
        blocker: impacts.filter((i) => i.risk === 'BLOCKER').length,
        high: impacts.filter((i) => i.risk === 'HIGH').length,
        mandatory: impacts.filter((i) => i.impact_type === 'mandatory').length,
        evidence_gaps: impacts.filter((i) => Object.keys(asObject(i.evidence_gap)).length > 0).length,
        unmodeled: unmodeled.length,
        no_owner: impacts.filter((i) => !isNonEmptyString(i.owner)).length,
      },
      unmodeledBanner: unmodeled.length > 0 ? `未建模/未确认的影响源：${unmodeled.length} 个` : null,
      subjects: GATE_SUBJECTS.G2,
    }
  }
  const prereq = g3Prerequisites(art, manifest, context)
  const review = asObject(art['ART-50'])
  const iv = asObject(review.independent_verification)
  return {
    gate,
    prerequisites: prereq,
    blockers: prereq.filter((p) => p.hit),
    knownLimits: asArray(asObject(art['ART-43']).rows).filter((r) => r.status === 'Missing').map((r) => ({ ref_id: r.ref_id, note: r.note })),
    reviewConclusion: review.conclusion ?? null,
    independentQueries: asArray(iv.queries).length,
    minIndependentQueries: A5_MIN_INDEPENDENT_QUERIES,
    subjects: GATE_SUBJECTS.G3,
  }
}
