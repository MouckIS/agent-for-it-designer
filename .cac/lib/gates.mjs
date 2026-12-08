/**
 * 门禁阻断项计算与 post_gate 规则（C04 / C10）。
 *
 * §10.1 门禁共同纪律：阻断项必须逐条清零，不是「整体感觉可以」。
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
  GAP_FORBIDDEN_RISKS,
  EVIDENCE_FOR_MANDATORY,
  A5_MIN_INDEPENDENT_QUERIES,
} from './constants.mjs'

/** §6.7 / §10.2：G1 十条阻断项。返回 [{id, text, hit, detail}]。 */
export function g1Blockers(art) {
  const req = asObject(art['ART-20'])
  const dec = asObject(art['ART-22'])
  const src = asObject(art['ART-10'])
  const rules = asArray(req.rules)
  const acs = asArray(req.acceptance_criteria)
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

  const backendGaps = asArray(src.gaps).filter((g) => g.affects_backend === true && !g.handled)
  items.push({ id: 'G1-B10', text: G1_BLOCKERS[9], hit: backendGaps.length > 0, detail: backendGaps.map((g) => g.id).join(', ') })

  return items
}

/** §7.7 / §10.3：G2 四条阻断项。 */
export function g2Blockers(art, manifest) {
  const imp = asObject(art['ART-30'])
  const impacts = asArray(imp.impacts)
  const accepted = new Set(asArray(asObject(manifest).approvals?.G2?.accepted_gaps))
  const items = []

  const blockers = impacts.filter((i) => i.risk === 'BLOCKER')
  const disposed = asArray(asObject(manifest).approvals?.G2?.decisions)
  const undisposed = blockers.filter((b) => !disposed.some((d) => d.impact_id === b.id || d[b.id]))
  items.push({ id: 'G2-B01', text: G2_BLOCKERS[0], hit: undisposed.length > 0, detail: undisposed.map((i) => i.id).join(', ') })

  const gapHigh = impacts.filter((i) => GAP_FORBIDDEN_RISKS.includes(i.risk) && Object.keys(asObject(i.evidence_gap)).length > 0 && !accepted.has(i.id))
  items.push({ id: 'G2-B02', text: G2_BLOCKERS[1], hit: gapHigh.length > 0, detail: gapHigh.map((i) => i.id).join(', ') })

  const noEvidence = impacts.filter((i) => i.impact_type === 'mandatory' && !asArray(i.evidence).some((e) => EVIDENCE_FOR_MANDATORY.includes(e.type)))
  items.push({ id: 'G2-B03', text: G2_BLOCKERS[2], hit: noEvidence.length > 0, detail: noEvidence.map((i) => i.id).join(', ') })

  const openGaps = asArray(imp.evidence_gaps).filter((g) => !g.handled && !accepted.has(g.impact_id))
  items.push({ id: 'G2-B04', text: G2_BLOCKERS[3], hit: openGaps.length > 0, detail: openGaps.map((g) => g.gap_id ?? g.id).join(', ') })

  return items
}

/** §10.4：G3 七条前置 + 三条额外前置。 */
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

  const needChecks = ['C01', 'C02', 'C03', 'C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C18', 'C19', 'C20']
  const failed = verifyResults ? needChecks.filter((id) => verifyResults.some((r) => r.id === id && !r.passed)) : []
  items.push({ id: 'G3-P04', text: G3_PREREQUISITES[3], hit: failed.length > 0, detail: verifyResults ? failed.join(', ') : '未提供校验结果（先跑 verify.mjs）' })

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
  const noMitigation = accepted.filter((g) => (typeof g === 'object' ? !isNonEmptyString(g.mitigation) : false))
  items.push({ id: 'G3-P10', text: G3_PREREQUISITES[9], hit: noMitigation.length > 0, detail: noMitigation.map((g) => g.impact_id).join(', ') })

  return items
}

/**
 * C04（post_gate）：存在 BLOCKER/HIGH 时 G2 已完成（draft 除外）。
 * §7.5：出现 BLOCKER 仍然进入 G2，不得因为「有 BLOCKER」就不让进 G2。
 */
export function checkC04(art, manifest, { runMode = 'draft' } = {}) {
  const impacts = asArray(asObject(art['ART-30']).impacts)
  const high = impacts.filter((i) => i.risk === 'BLOCKER' || i.risk === 'HIGH')
  if (high.length === 0) return postResult('C04', { vacuous: true })
  if (runMode === 'draft') {
    return postResult('C04', { passed: true, pendingHuman: [`draft 模式有 ${high.length} 个 BLOCKER/HIGH 未确认：草稿不得交付`] })
  }
  const g2 = asObject(manifest).approvals?.G2
  const failures = []
  if (!g2 || g2.status === 'not_started') failures.push(`存在 ${high.length} 个 BLOCKER/HIGH 触点但 G2 未完成`)
  if (g2?.status === 'APPROVED') {
    const decisions = asArray(g2.decisions)
    const undisposed = high.filter((h) => !decisions.some((d) => d.impact_id === h.id || d[h.id]))
    if (undisposed.length > 0) failures.push(`G2 已 APPROVED 但 ${undisposed.map((i) => i.id).join(', ')} 未逐条处置（accepted/fixed/rejected）`)
  }
  return postResult('C04', { passed: failures.length === 0, failures, evidence: { high: high.map((i) => i.id) } })
}

/**
 * C10（post_gate）：关键人工修改后，对应门禁已重新确认，且 decided_at 晚于修改时间。
 * §1.4 M8：human_edits[] 中 recheck_gate 已过但未重新确认的条数必须为 0。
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
    const pendingDecisions = asArray(asObject(art['ART-22']).decisions).filter((d) => d.status === 'pending')
    const openQuestions = asArray(asObject(art['ART-20']).open_questions).filter((q) => q.status !== 'resolved')
    return { gate, blockers, pendingDecisions, openQuestions, subjects: ['ART-11', 'ART-20', 'ART-22'] }
  }
  if (gate === 'G2') {
    const blockers = g2Blockers(art, manifest)
    const impacts = asArray(asObject(art['ART-30']).impacts)
    return {
      gate,
      blockers,
      mustConfirm: G2_MUST_CONFIRM,
      gateSignals: {
        blocker: impacts.filter((i) => i.risk === 'BLOCKER').length,
        high: impacts.filter((i) => i.risk === 'HIGH').length,
        mandatory: impacts.filter((i) => i.impact_type === 'mandatory').length,
        evidence_gaps: impacts.filter((i) => Object.keys(asObject(i.evidence_gap)).length > 0).length,
      },
      subjects: ['ART-30', 'ART-31', 'ART-32'],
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
    subjects: ['ART-40', 'ART-43', 'ART-44', 'ART-42', 'ART-51'],
  }
}
