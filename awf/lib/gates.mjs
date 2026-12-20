/**
 * G1 / G2 / G3 人工门禁：阻断项与前置的机械计算（§6.7 / §8.11 / §11.4）。
 *
 * 本模块只计算与展示，不写审批记录。写审批记录由 A0 操作技能通过 state.recordGate 完成；
 * 未回复、超时、沉默不等于通过。
 */

import { asArray, asObject, isNonEmptyString } from './util.mjs'
import {
  EVIDENCE_FOR_MANDATORY,
  G1_BLOCKER_IDS,
  G1_BLOCKERS,
  G2_BLOCKER_IDS,
  G2_BLOCKERS,
  G3_PREREQ_IDS,
  G3_PREREQUISITES,
  G3_REQUIRED_CHECKS,
  SENSITIVITY_DIMENSIONS,
} from './constants.mjs'
import { collectQuestions } from './questions.mjs'
import { runCheck, checkC27, checkC06 } from './checks.mjs'
import { checkBaselineValidity } from './baseline-validate.mjs'

const item = (id, text, detail = '') => {
  const has = Array.isArray(detail) ? detail.length > 0 : detail !== null && detail !== undefined && detail !== '' && detail !== false
  return { id, text, hit: has, detail: has ? (Array.isArray(detail) ? detail.join(', ') : String(detail)) : '' }
}
const idsOf = (list, field = 'id') => asArray(list).map((x) => (x && typeof x === 'object' ? x[field] : x)).filter(Boolean)

export function g1Blockers(art) {
  const req = asObject(art['ART-20'])
  const src = asObject(art['ART-10'])
  const rules = asArray(req.rules)
  const acs = asArray(req.acceptance_criteria)
  const acRuleIds = new Set(acs.flatMap((a) => asArray(a.rule_ids)))
  const questions = collectQuestions(art)
  const unanswered = questions.filter((q) => !q.answered).map((q) => q.q_id)
  const items = []

  const noSource = rules.filter((r) => !isNonEmptyString(asObject(r.source).type) || !isNonEmptyString(asObject(r.source).reference))
  items.push(item(G1_BLOCKER_IDS[0], G1_BLOCKERS[0], idsOf(noSource)))

  const noAc = rules.filter((r) => r.decision_status !== '已否决' && !acRuleIds.has(r.id))
  items.push(item(G1_BLOCKER_IDS[1], G1_BLOCKERS[1], idsOf(noAc)))

  const badInferred = rules.filter((r) => {
    const s = asObject(r.source)
    if (!(s.type === '推断' && r.confirmation_required === true && r.decision_status === '已确认')) return false
    const refs = [...asArray(r.decision_refs), r.decision_ref, r.confirmed_by].filter(isNonEmptyString)
    return !asArray(req.decisions).some((d) => d?.status === '已确认' && (refs.includes(d.id) || asArray(d.rule_refs).includes(r.id)))
  })
  items.push(item(G1_BLOCKER_IDS[2], G1_BLOCKERS[2], idsOf(badInferred)))

  items.push(item(G1_BLOCKER_IDS[3], G1_BLOCKERS[3], unanswered.join(', ')))

  const pendingDecisions = asArray(req.decisions).filter((d) => d?.status === '待确认')
  items.push(item(G1_BLOCKER_IDS[4], G1_BLOCKERS[4], idsOf(pendingDecisions)))

  const backendBlocks = asArray(src.blocks).filter((b) => b?.scope === '后端' || b?.scope === '共用')
  const unknownBlocks = asArray(src.blocks).filter((b) => b?.scope === '未知')
  const unknownUnhandled = unknownBlocks.filter((b) => {
    const q = questions.find((x) => x.source_id === b.id && x.source_type === 'UNKNOWN_BLOCK')
    return !q || !q.answered
  })
  const b06detail = backendBlocks.length === 0 ? '后端范围清单为空' : idsOf(unknownUnhandled)
  items.push(item(G1_BLOCKER_IDS[5], G1_BLOCKERS[5], b06detail))

  const unresolvedConflicts = asArray(req.conflicts).filter((c) => c?.status !== '已解决')
  items.push(item(G1_BLOCKER_IDS[6], G1_BLOCKERS[6], idsOf(unresolvedConflicts)))

  const excludedIds = new Map(asArray(src.excluded).map((e) => [e?.block_id, e]))
  const noReasonBlocks = asArray(src.blocks).filter((b) => {
    if (!(b?.scope === '前端' || b?.scope === '本期不做')) return false
    const ex = excludedIds.get(b.id)
    return !ex || !isNonEmptyString(ex.reason)
  })
  const badExcluded = asArray(src.excluded).filter((e) => !isNonEmptyString(e?.reason))
  items.push(item(G1_BLOCKER_IDS[7], G1_BLOCKERS[7], [...idsOf(noReasonBlocks), ...idsOf(badExcluded)].join(', ')))

  const openScopeErrors = asArray(req.scope_errors).filter((e) => !['已关闭', '已解决', 'closed', 'resolved'].includes(e?.status))
  items.push(item(G1_BLOCKER_IDS[8], G1_BLOCKERS[8], idsOf(openScopeErrors)))

  const gapQuestions = questions.filter((q) => q.source_type === 'GAP')
  const unhandledGaps = gapQuestions.filter((q) => !q.answered)
  items.push(item(G1_BLOCKER_IDS[9], G1_BLOCKERS[9], unhandledGaps.map((q) => q.source_id ?? q.q_id).join(', ')))

  const c27 = checkC27(art)
  items.push(item(G1_BLOCKER_IDS[10], G1_BLOCKERS[10], c27.passed ? '' : (c27.failures ?? []).join('；') || unanswered.join(', ')))

  return items
}

/** 审批记录/决定条目的统一读取（数组或对象形态都接受）。 */
function decisionEntries(approval) {
  const raw = asObject(approval).decisions
  if (Array.isArray(raw)) {
    const out = []
    for (const entry of raw) {
      if (entry && typeof entry === 'object') {
        for (const [k, v] of Object.entries(entry)) out.push({ key: k, value: v, raw: entry })
      } else if (typeof entry === 'string') {
        out.push({ key: entry, value: entry, raw: entry })
      }
    }
    return out
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw).map(([k, v]) => ({ key: k, value: v, raw: v }))
  }
  return []
}

function dispositionFor(approval, id) {
  const entries = decisionEntries(approval)
  const hit = entries.find((e) => e.key === id || (typeof e.value === 'string' && e.value.includes(id)) || (e.value && typeof e.value === 'object' && (e.value.impact_id === id || e.value.ref === id)))
  const accepted = acceptedGapIds(approval).has(id)
  return { found: Boolean(hit || accepted), entry: hit ?? null, accepted }
}

function acceptedGapItems(approval) {
  return asArray(asObject(approval).accepted_gaps)
}

function acceptedGapIds(approval) {
  return new Set(
    acceptedGapItems(approval).map((g) => (typeof g === 'string' ? g : g?.impact_id ?? g?.id)).filter(isNonEmptyString),
  )
}

function impactGapPresent(impact, imp) {
  if (Object.keys(asObject(impact.evidence_gap)).length > 0) return true
  return asArray(imp.evidence_gaps).some((g) => g?.impact_id === impact.id)
}

function hasAddOnlyOrWaiver(dc) {
  if (!dc) return false
  return (
    dc.change_policy === 'add_only' ||
    asObject(dc.alternative).change_policy === 'add_only' ||
    dc.alternative_policy === 'add_only' ||
    dc.alternative_change_policy === 'add_only' ||
    isNonEmptyString(dc.semantic_change_waiver)
  )
}

function effectiveApproval(manifest, gate, proposed) {
  if (!proposed) return asObject(asObject(manifest.approvals)[gate])
  return { ...asObject(asObject(manifest.approvals)[gate]), ...proposed }
}

export function g2Blockers(art, manifest, options = {}) {
  const imp = asObject(art['ART-30'])
  const impacts = asArray(imp.impacts)
  const approval = effectiveApproval(asObject(manifest), 'G2', options.proposedApproval)
  const accepted = acceptedGapIds(approval)
  const acceptedItems = acceptedGapItems(approval)
  const items = []

  const blockers = impacts.filter((i) => i.risk === '阻断')
  const undisposed = blockers.filter((b) => !dispositionFor(approval, b.id).found)
  items.push(item(G2_BLOCKER_IDS[0], G2_BLOCKERS[0], idsOf(undisposed)))

  const gapHigh = impacts.filter((i) => (i.risk === '阻断' || i.risk === '高') && impactGapPresent(i, imp) && !accepted.has(i.id))
  items.push(item(G2_BLOCKER_IDS[1], G2_BLOCKERS[1], idsOf(gapHigh)))

  const noEvidence = impacts.filter((i) => {
    if (i.impact_type !== '必改') return false
    const evidence = asArray(i.evidence)
    const valid = evidence.filter((e) => EVIDENCE_FOR_MANDATORY.includes(e?.type))
    return valid.length === 0
  })
  items.push(item(G2_BLOCKER_IDS[2], G2_BLOCKERS[2], idsOf(noEvidence)))

  const highGaps = asArray(imp.evidence_gaps).filter((g) => {
    const impact = impacts.find((i) => i.id === g.impact_id)
    if (!impact || !(impact.risk === '阻断' || impact.risk === '高')) return false
    if (g.handled === true || ['已处理', 'handled', 'resolved'].includes(g.status)) return false
    return !accepted.has(g.impact_id ?? g.gap_id ?? g.id)
  })
  items.push(item(G2_BLOCKER_IDS[3], G2_BLOCKERS[3], highGaps.map((g) => g.gap_id ?? g.impact_id ?? g.id).join(', ')))

  const cs = asObject(imp.change_semantics)
  const dp = asObject(cs.dimension_prejudge)
  const csMissing =
    Object.keys(cs).length === 0 ||
    !['A', 'B'].includes(cs.entry) ||
    SENSITIVITY_DIMENSIONS.some((d) => typeof dp[d] !== 'boolean') ||
    (cs.entry === 'B' &&
      (!isNonEmptyString(cs.before) || !isNonEmptyString(cs.after) || asArray(cs.unchanged).length === 0))
  items.push(item(G2_BLOCKER_IDS[4], G2_BLOCKERS[4], csMissing ? 'change_semantics 缺失入口 A/B、变/不变清单或六维度预判' : ''))

  const unmodeledMissing = !Object.prototype.hasOwnProperty.call(imp, 'unmodeled') || !Array.isArray(imp.unmodeled)
  const checkHits = Object.entries(asObject(imp.unmodeled_check)).filter(([, v]) => asObject(v).hit === true).map(([k]) => k)
  const extIncomplete = asObject(imp.external_coverage).complete === false
  const unmodeledEmpty = asArray(imp.unmodeled).length === 0
  const b06 = unmodeledMissing || (unmodeledEmpty && (checkHits.length > 0 || extIncomplete))
  items.push(
    item(
      G2_BLOCKER_IDS[5],
      G2_BLOCKERS[5],
      unmodeledMissing ? 'unmodeled[] 字段缺失' : b06 ? `观测到未登记影响源（${checkHits.join(',') || 'external_coverage.complete=false'}）但 unmodeled[] 为空` : '',
    ),
  )

  const rsk13 = impacts.filter((i) => asArray(i.risk_rule_hits).includes('RSK-13'))
  const dcs = asArray(imp.data_contracts)
  const unhandledRsK = rsk13.filter((i) => {
    const refs = asArray(i.data_contract_refs)
    const related = dcs.filter((d) => refs.includes(d.id) || (isNonEmptyString(cs.entity) && `${d.table}.${d.field}` === cs.entity))
    if (related.length === 0) return true
    return !related.some(hasAddOnlyOrWaiver)
  })
  items.push(item(G2_BLOCKER_IDS[6], G2_BLOCKERS[6], idsOf(unhandledRsK)))

  const badActors = asArray(imp.external_actors).filter((a) => a?.verified === false).map((a) => a.id)
  const b08 = impacts.filter(
    (i) => i.impact_type === '必改' && asArray(i.external_refs).some((r) => badActors.includes(r)),
  )
  items.push(item(G2_BLOCKER_IDS[7], G2_BLOCKERS[7], idsOf(b08)))

  // accepted_gaps 里的条目必须有 mitigation（G3-P10 也会再查）
  for (const g of acceptedItems) {
    if (typeof g === 'object' && !isNonEmptyString(g.mitigation)) {
      items.push(item(G2_BLOCKER_IDS[1], 'accepted_gaps 对象条目缺 mitigation', g.impact_id ?? g.id ?? '(无 id)'))
    }
  }

  return items
}

function irreversibleDdl(des) {
  const migration = asObject(des.migration)
  if (migration.required !== true) return null
  const steps = asArray(migration.steps).map((s) => (typeof s === 'string' ? s : JSON.stringify(s))).join('\n')
  const re = /\b(?:DROP|TRUNCATE)\b|\bMODIFY\s+COLUMN\b|\bCHANGE\s+COLUMN\b|\bALTER\s+COLUMN\b[^;]*\bTYPE\b|\bSET\s+DATA\s+TYPE\b/i
  if (!re.test(steps)) return null
  const ra = asObject(migration.risk_acceptance ?? des.risk_acceptance)
  const ok = ra.accepted === true && isNonEmptyString(ra.decided_at)
  return { ok, detail: ok ? '' : 'DDL 含不可逆操作但缺 risk_acceptance{accepted:true, decided_at}' }
}

function hasMitigationFor(approval, item) {
  if (item && typeof item === 'object') return isNonEmptyString(item.mitigation)
  if (typeof item !== 'string') return false
  const matched = decisionEntries(approval).find((e) => {
    if (e.key === item) return true
    if (typeof e.value === 'string' && e.value.includes(item)) return true
    if (e.value && typeof e.value === 'object' && (e.value.impact_id === item || e.value.ref === item)) return true
    return false
  })
  if (!matched) return false
  if (matched.value && typeof matched.value === 'object') {
    return isNonEmptyString(matched.value.mitigation) || isNonEmptyString(matched.value.note) || isNonEmptyString(matched.value.reason)
  }
  return isNonEmptyString(String(matched.value ?? ''))
}

export function g3Prerequisites(art, manifest, options = {}) {
  const review = asObject(art['ART-50'])
  const des = asObject(art['ART-40'])
  const m = asObject(manifest)
  const items = []
  const ctx = options.ctx ?? {}

  const conclusion = review.conclusion
  const conditions = asArray(review.conditions)
  const openCond = conditions.filter((c) => c?.status !== '已关闭')
  const p01Ok = conclusion === '通过' || (conclusion === '有条件通过' && openCond.length === 0)
  items.push(
    item(
      G3_PREREQ_IDS[0],
      G3_PREREQUISITES[0],
      p01Ok ? '' : `conclusion=${conclusion ?? '缺失'}；未关闭条件=${openCond.map((c) => c.id ?? '?').join(',') || '—'}`,
    ),
  )

  const openBlocking = asArray(review.issues).filter((i) => i?.级别 === '阻断' && i?.status === '未关闭')
  items.push(item(G3_PREREQ_IDS[1], G3_PREREQUISITES[1], idsOf(openBlocking)))

  const ap = asObject(m.approvals)
  const g1 = asObject(ap.G1)
  const g2 = asObject(ap.G2)
  const gatesOk = g1.status === '通过' && isNonEmptyString(g1.decided_at) && g2.status === '通过' && isNonEmptyString(g2.decided_at)
  items.push(item(G3_PREREQ_IDS[2], G3_PREREQUISITES[2], gatesOk ? '' : `G1=${g1.status ?? '未开始'}，G2=${g2.status ?? '未开始'}`))

  const failedChecks = []
  let pending = []
  for (const id of G3_REQUIRED_CHECKS) {
    try {
      const r = runCheck(id, art, { ...ctx, stage: 'A5', coverage: ctx.coverage })
      if (!r.passed) failedChecks.push(`${id}${r.failures.length ? `（${r.failures.join('；')}）` : ''}`)
      pending = pending.concat(asArray(r.pendingHuman))
    } catch (error) {
      failedChecks.push(`${id}（无法执行：${error.message}）`)
    }
  }
  items.push(item(G3_PREREQ_IDS[3], G3_PREREQUISITES[3], failedChecks.join(' | ')))

  const rollback = asObject(des.rollback)
  const missingRb = ['strategy', 'data_rollback', 'release_order', 'gray_strategy'].filter((f) => !isNonEmptyString(rollback[f]))
  items.push(item(G3_PREREQ_IDS[4], G3_PREREQUISITES[4], missingRb.length ? `缺 ${missingRb.join('/')}` : ''))

  const stale = ['ART-10', 'ART-20', 'ART-30', 'ART-40', 'ART-50'].filter(
    (id) => asObject(asObject(asObject(art[id]).artifact)).status === '已过期',
  )
  items.push(item(G3_PREREQ_IDS[5], G3_PREREQUISITES[5], stale.join(', ')))

  const batch = m.batch
  let p07detail = ''
  if (batch && typeof batch === 'object' && Object.keys(batch).length > 0) {
    const openConflicts = asArray(asObject(batch).conflicts).filter(
      (c) => !['已关闭', '已解决', 'closed', 'resolved'].includes(c?.status),
    )
    if (openConflicts.length > 0) p07detail = openConflicts.map((c) => c.id ?? c.us_id ?? '?').join(', ')
  }
  items.push(item(G3_PREREQ_IDS[6], G3_PREREQUISITES[6], p07detail))

  const badDev = asArray(asObject(des.compatibility).deviations).filter((d) => !isNonEmptyString(d?.waiver_ref))
  items.push(item(G3_PREREQ_IDS[7], G3_PREREQUISITES[7], badDev.map((d) => d?.component ?? '?').join(', ')))

  const ddl = irreversibleDdl(des)
  items.push(item(G3_PREREQ_IDS[8], G3_PREREQUISITES[8], ddl && !ddl.ok ? ddl.detail : ''))

  const badGaps = []
  for (const gate of ['G1', 'G2', 'G3']) {
    const approval = asObject(ap[gate])
    for (const g of acceptedGapItems(approval)) {
      if (!hasMitigationFor(approval, g)) badGaps.push(`${gate}:${typeof g === 'string' ? g : g?.impact_id ?? g?.id ?? '?'}`)
    }
  }
  items.push(item(G3_PREREQ_IDS[9], G3_PREREQUISITES[9], badGaps.join(', ')))

  return items
}

/** 门禁综合评估：blockers + pendingHuman。 */
export function evaluateGate(gate, art, manifest, options = {}) {
  const ctx = options.ctx ?? {}
  let blockers = []
  let pendingHuman = []
  if (gate === 'G1') {
    blockers = g1Blockers(art)
  } else if (gate === 'G2') {
    blockers = g2Blockers(art, manifest, options)
  } else if (gate === 'G3') {
    blockers = g3Prerequisites(art, manifest, options)
  } else {
    throw new Error(`未知门禁 ${gate}`)
  }
  if (gate === 'G3') {
    const review = checkC27(art)
    pendingHuman = pendingHuman.concat(asArray(review.pendingHuman))
  }
  if (options.includePending) pendingHuman = pendingHuman.concat(asArray(options.includePending))
  const result = {
    gate,
    passed: blockers.every((b) => !b.hit) && pendingHuman.length === 0,
    blockers,
    pendingHuman,
  }
  if (gate === 'G2') {
    const unmodeled = asArray(asObject(art['ART-30']).unmodeled)
    result.signals = {
      unmodeled_count: unmodeled.length,
      unmodeled_line: `未建模/未确认的影响源：${unmodeled.length} 个`,
      unmodeled: unmodeled.map((u) => ({ id: u?.id ?? null, kind: u?.kind ?? null, what: u?.what ?? null })),
      external_coverage: asObject(asObject(art['ART-30']).external_coverage),
    }
  }
  return result
}

/** 门禁后规则（C04 / C10）。 */
export function postGateChecks(art, manifest, ctx = {}) {
  return ['C04', 'C10'].map((id) => runCheck(id, art, ctx))
}

export { G3_REQUIRED_CHECKS, checkBaselineValidity }
