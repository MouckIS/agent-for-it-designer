/**
 * C01–C29 规则引擎（C18 已退役，编号保留不复用）。
 *
 * 这是工作流的「确定性校验适配器」：只做存在性、集合包含、相等比较、ID 引用闭合
 * 这一类机械判定。它不做任何语义推理，也不批准任何事。
 *
 * 三条不可退让的纪律：
 *   1. 字段缺失 → FAIL，报「字段缺失」，不猜。
 *   2. 判不了 → 强度降为 C，进 pendingHuman，在门禁里要求审批人逐条给结论；绝不默认通过。
 *   3. 数据集为空 → PASS 但记 vacuous: true，避免「没检查」被读成「检查通过」。
 *
 * 强 B 规则（C13/C20）里需要「读内容做模式匹配」的部分在这里用正则/结构解析实现；
 * 真正需要语义判断的子项单独抛出进 pendingHuman，不在这里伪装成通过。
 */

import { approvalHashOf, existsNonEmpty, freezeHashOfPath, readYaml, specSetHashOf } from './artifacts.mjs'
import { asArray, asObject, isNonEmptyString } from './util.mjs'
import { BATCH_SWEEP, LOAD_BY_STAGE, STAGE_PRE_GATE, TRANSITION_SWEEP } from './constants.mjs'
import { collectQuestions } from './questions.mjs'
import {
  ARTIFACTS,
  A3_ANALYSIS_MODES,
  A3_BUSINESS_KNOWLEDGE_SOURCES,
  A3_CROSS_CHECK_TYPES,
  A3_DIMENSIONS,
  A3_DIMENSION_STATUS,
  A3_HORIZONTAL_KINDS,
  A3_STEP_KEYS,
  BEHAVIOR_CHANGE,
  CHECKS,
  CHECK_RESULTS,
  COVERAGE_STATUS,
  CONFIDENCE,
  DECISION_STATUS,
  EVIDENCE_FOR_MANDATORY,
  EVIDENCE_GAP_FIELDS,
  EVIDENCE_GAP_RATIO_LIMIT,
  EVIDENCE_HARD_TYPES,
  EVIDENCE_MIN_COUNT,
  EVIDENCE_REQUIRED_FIELDS,
  EVIDENCE_TYPES,
  FILE_CHANGES_MAX,
  IMPACT_TYPES,
  NEW_FILES_MAX,
  PARSE_STATUS,
  RISKS,
  RISK_FLOOR,
  RSK_RULES,
  RULE_SOURCE_TYPES,
  BLOCK_SCOPE,
  A5_MIN_INDEPENDENT_QUERIES,
  AC_LEVELS,
  ASSERTION_KINDS,
  CONTRACT_KINDS,
  DISPATCH_BUDGET,
  DISPATCH_BUDGET_PER_US,
  DISPATCH_PURPOSES,
  DISPATCH_ROLES,
  EXTERNAL_ACTOR_KINDS,
  FILE_CHANGE_KINDS,
  SENSITIVITY_DIMENSIONS,
  SENSITIVITY_VERDICTS,
  UNMODELED_CHECK_KINDS,
  UNMODELED_KINDS,
} from './constants.mjs'

/** 单条检查结果：{ id, passed, strength, vacuous?, failures[], pendingHuman[], evidence? } */
function result(id, { passed = true, failures = [], pendingHuman = [], vacuous = false, evidence = null }) {
  const spec = CHECKS[id]
  if (!spec) throw new Error(`未登记的 C 规则 ${id}：新增规则必须先在 constants.mjs 登记（编号接续）`)
  return { id, name: spec.name, strength: spec.strength, timing: spec.timing, passed: passed && failures.length === 0, failures, pendingHuman, vacuous, evidence }
}


/**
 * 载入一个 US 的产物。**按阶段加载**，不遍历全表。
 *
 * 为什么不再全量加载：原先 `--stage A1` 也把 19 个产物全读一遍，一次 US 跑 6 次
 * verify 等于 114 次读盘，其中大半与当阶段规则无关。现在只读 `LOAD_BY_STAGE[stage]`
 * 列出的文件（A1 读 3 个、A4 读 7 个、门禁读 9 个）。
 *
 * 未加载的 ID 不出现在 `art` 里（不是 null）—— 规则若读取它得到 undefined 会走
 * 「字段缺失」分支，因此 `LOAD_BY_STAGE` 必须覆盖该阶段所有规则的实际依赖；
 * 覆盖性由 `.cac/test/structure.test.mjs` 静态比对，不靠人工记。
 *
 * 缺失的产物为 null —— 检查规则据此判「字段缺失」，而不是跳过该规则。
 */
export function loadUs(usRoot, stage = null) {
  const ids = stage && LOAD_BY_STAGE[stage] ? LOAD_BY_STAGE[stage] : Object.keys(ARTIFACTS)
  /** @type {Record<string, any>} */
  const art = {}
  /** @type {Record<string, string>} */
  const paths = {}
  for (const id of ids) {
    const spec = ARTIFACTS[id]
    if (!spec) continue
    const path = `${usRoot}/${spec.dir}/${spec.file}`
    paths[id] = path
    art[id] = readYaml(path)
  }
  return { art, paths, usRoot }
}

/** ID → 条目索引，便于引用闭合检查。 */
function indexById(list) {
  const map = new Map()
  for (const item of asArray(list)) {
    const id = asObject(item).id
    if (isNonEmptyString(id)) map.set(id, item)
  }
  return map
}

/** 引用闭合：收集形如 *_ref / *_refs / rule_ids / references / impact_refs 的引用字段。 */
export const REF_KEY_RE = /(?:_refs?|_ids|references)$/

function collectRefs(value, path = '', out = []) {
  if (Array.isArray(value)) {
    value.forEach((v, i) => collectRefs(v, `${path}[${i}]`, out))
    return out
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const next = path ? `${path}.${k}` : k
      if (REF_KEY_RE.test(k)) {
        for (const item of asArray(v)) {
          if (isNonEmptyString(item)) out.push({ path: `${next}`, ref: item.trim() })
        }
      }
      collectRefs(v, next, out)
    }
    return out
  }
  return out
}

// ── A1：需求获取 ──────────────────────────────────────────────────────────────

/** C13：内容块归属与图内后端信号（强度 B）。 */
export function checkC13(art) {
  const src = art['ART-10']
  if (!src) return result('C13', { passed: false, failures: ['ART-10 缺失'] })
  const blocks = asArray(src.blocks)
  if (blocks.length === 0) return result('C13', { passed: false, failures: ['ART-10.blocks 为空：内容块不得静默丢弃'] })

  const failures = []
  const pendingHuman = []
  const excluded = asArray(src.excluded)
  const excludedIds = new Set(excluded.map((e) => asObject(e).block_id).filter(Boolean))

  for (const blk of blocks) {
    const id = asObject(blk).id ?? '(无 id)'
    if (!isNonEmptyString(blk.id)) failures.push(`blocks[] 存在无 id 的内容块`)
    const scope = blk.scope
    if (!BLOCK_SCOPE.includes(scope)) {
      failures.push(`${id} 的 scope 缺失或非法（取值 ${BLOCK_SCOPE.join('/')}）`)
      continue
    }
    if ((scope === 'frontend' || scope === 'out_of_scope') && !excludedIds.has(blk.id)) {
      failures.push(`${id} scope=${scope} 但未在 excluded[] 给出理由`)
    }
    if (scope === 'unknown') {
      const gapIds = asArray(src.gaps).map((g) => g.id)
      const linked = asArray(blk.gap_ids).some((g) => gapIds.includes(g)) || asArray(src.gaps).some((g) => g.block_id === blk.id)
      if (!linked) failures.push(`${id} scope=unknown 但没有任何 GAP 登记：判不了的块必须有缺口并渲染进 ART-26`)
    }
  }

  for (const ex of excluded) {
    if (!isNonEmptyString(ex.block_id)) failures.push('excluded[] 存在无 block_id 的条目')
    if (!isNonEmptyString(ex.reason)) failures.push(`excluded[${ex.block_id}] 缺 reason：剔除必须有理由`)
  }

  // 图内后端信号必须单独成块：识读卡里的 backend_signals 必须在某个 backend/shared 块里被引用。
  const backendBlockRefs = new Set()
  for (const blk of blocks) {
    if (blk.scope === 'backend' || blk.scope === 'shared') {
      for (const ref of asArray(blk.related_assets)) backendBlockRefs.add(ref)
      for (const ref of asArray(blk.asset_refs)) backendBlockRefs.add(ref)
    }
  }
  const backendBlockIds = new Set(blocks.filter((b) => b.scope === 'backend' || b.scope === 'shared').map((b) => b.id))
  for (const asset of asArray(src.assets)) {
    const signals = asArray(asset.backend_signals)
    if (signals.length === 0) continue
    // 两种合法引用方式：识读卡 related_blocks 指向 backend/shared 块，或 backend/shared 块反向引用该附件。
    const viaCard = asArray(asset.related_blocks).some((b) => backendBlockIds.has(b))
    const viaBlock = backendBlockRefs.has(asset.id)
    if (!viaCard && !viaBlock) {
      failures.push(
        `${asset.id} 含 backend_signals（${signals.slice(0, 3).join(' / ')}）但没有任何 backend/shared 内容块引用它：图内后端信号必须单独成块，不得因整图判前端而丢失`,
      )
    }
  }

  // 「是否属于前端」需要语义判断的部分：机械只能证明有理由，证明不了理由成立。
  for (const ex of excluded) {
    if (ex.category === 'frontend' && isNonEmptyString(ex.reason)) {
      pendingHuman.push(`请确认 ${ex.block_id} 的剔除理由成立：${ex.reason}`)
    }
  }

  return result('C13', { passed: failures.length === 0, failures, pendingHuman })
}

/** C14：来源可追溯与附件/图片解析状态。 */
export function checkC14(art, { usRoot = '' } = {}) {
  const src = art['ART-10']
  if (!src) return result('C14', { passed: false, failures: ['ART-10 缺失'] })
  const failures = []
  const sourceDir = `${usRoot}/01-source`
  const source = asObject(src.source)
  for (const field of ['source_url', 'fetched_at', 'content_hash']) {
    if (!isNonEmptyString(source[field])) failures.push(`ART-10.source.${field} 缺失`)
  }
  if (usRoot && !existsNonEmpty(`${sourceDir}/raw.md`)) {
    failures.push('01-source/raw.md 快照不存在或为空')
  }

  const gapIds = new Set(asArray(src.gaps).map((g) => g.id))
  const assets = asArray(src.assets)
  for (const asset of assets) {
    const id = asset.id ?? '(无 id)'
    if (!isNonEmptyString(asset.id)) failures.push('assets[] 存在无 id 的条目')
    if (!isNonEmptyString(asset.path)) {
      failures.push(`${id} 缺 path`)
      continue
    }
    if (usRoot) {
      // 模板里写成 01-source/assets/x.png；也接受相对 01-source 的 assets/x.png。
      const rel = asset.path.startsWith('01-source/') ? asset.path : `01-source/${asset.path}`
      if (!existsNonEmpty(`${usRoot}/${rel}`)) failures.push(`${id} 的 path 不存在或为空：${asset.path}`)
    }
    if (asset.type !== 'image') continue
    if (!PARSE_STATUS.includes(asset.parse_status)) {
      failures.push(`${id} 的 parse_status 非法（取值 ${PARSE_STATUS.join('/')}）`)
      continue
    }
    for (const field of ['text', 'description', 'confidence']) {
      if (field === 'confidence') {
        if (!CONFIDENCE.includes(asset.confidence)) failures.push(`${id} 缺 confidence 或取值非法`)
      } else if (!isNonEmptyString(asset[field])) {
        failures.push(`${id} 缺 ${field}：text 必须逐字照录，description 必须客观描述，两者不可合并`)
      }
    }
    if (asset.parse_status !== 'parsed') {
      if (asArray(asset.missing_parts).length === 0) failures.push(`${id} parse_status=${asset.parse_status} 但 missing_parts 为空`)
      const hasGap = asArray(asset.gap_ids).some((g) => gapIds.has(g))
      if (!hasGap) failures.push(`${id} parse_status=${asset.parse_status} 但未在 gaps[] 登记对应缺口`)
    }
  }

  return result('C14', { passed: failures.length === 0, failures, vacuous: assets.length === 0 })
}

// ── A2：需求澄清 ─────────────────────────────────────────────────────────────

/** C01：每条非 rejected 规则都被某个 AC 覆盖。 */
export function checkC01(art) {
  const req = art['ART-20']
  if (!req) return result('C01', { passed: false, failures: ['ART-20 缺失'] })
  const acDoc = art['ART-25']
  if (!acDoc) return result('C01', { passed: false, failures: ['ART-25 缺失：AC 已独立成验收标准包'] })
  const rules = asArray(req.rules)
  const acs = asArray(acDoc.acceptance_criteria)
  if (rules.length === 0) return result('C01', { passed: true, vacuous: true })
  const covered = new Set()
  for (const ac of acs) for (const id of asArray(ac.rule_ids)) covered.add(id)
  const failures = []
  for (const rule of rules) {
    if (rule.decision_status === 'rejected') continue
    if (!covered.has(rule.id)) failures.push(`${rule.id} 没有被任何 ART-25 acceptance_criteria[].rule_ids 覆盖`)
  }
  return result('C01', { passed: failures.length === 0, failures, evidence: { rules: rules.length, acs: acs.length } })
}

/** C02：推断不得被当成已确认需求。 */
export function checkC02(art) {
  const req = art['ART-20']
  if (!req) return result('C02', { passed: false, failures: ['ART-20 缺失'] })
  // 决策记录已并入 ART-20.decisions[]：一个写者、一次读盘，C02 不再跨文件对账
  const decisions = { decisions: asObject(req).decisions }
  const decIds = new Set([
    ...asArray(asObject(decisions).decisions).map((d) => d.id),
    ...asArray(asObject(decisions).decisions).flatMap((d) => asArray(d.affects_rules)),
  ])
  const failures = []
  for (const rule of asArray(req.rules)) {
    const source = asObject(rule.source)
    if (!RULE_SOURCE_TYPES.includes(source.type)) {
      failures.push(`${rule.id} 的 source.type 缺失或非法（取值 ${RULE_SOURCE_TYPES.join('/')}）`)
      continue
    }
    if (!isNonEmptyString(source.reference)) failures.push(`${rule.id} 缺 source.reference：需求必须可指回来源`)
    const isInferred = source.type === 'inferred' && rule.confirmation_required === true
    if (isInferred && rule.decision_status === 'confirmed') {
      const hasDec = asArray(rule.decision_refs).some((d) => decIds.has(d))
      if (source.type !== 'human' && !hasDec) {
        failures.push(`${rule.id} 是 inferred + confirmation_required=true 却 decision_status=confirmed，且没有 DEC 或 human 来源`)
      }
    }
    // 硬规则 1：existing 只能配 behavior_change=NO
    if (source.type === 'existing' && rule.behavior_change !== 'NO') {
      failures.push(`${rule.id} source.type=existing 只能用于「现状如此、本次不改」，behavior_change 必须为 NO（当前 ${rule.behavior_change}）`)
    }
    // 硬规则 3：behavior_change 是三值枚举，不许写布尔
    if (!BEHAVIOR_CHANGE.includes(rule.behavior_change)) {
      failures.push(`${rule.id} 的 behavior_change 必须是 YES/NO/UNKNOWN，不允许布尔值（当前 ${JSON.stringify(rule.behavior_change)}）`)
    } else if (rule.behavior_change === 'UNKNOWN' && rule.confirmation_required !== true) {
      failures.push(`${rule.id} behavior_change=UNKNOWN 必须 confirmation_required=true`)
    }
    if (rule.behavior_change === undefined || rule.behavior_change === null) {
      failures.push(`${rule.id} 缺 behavior_change`)
    }
    // 硬规则 2 的配套：confirmed 必须是合法枚举
    if (rule.decision_status !== undefined && !DECISION_STATUS.includes(rule.decision_status)) {
      failures.push(`${rule.id} 的 decision_status 非法（取值 ${DECISION_STATUS.join('/')}）`)
    }
    // 硬规则 4：confidence=low 不得进 G1 的通过结论
    if (rule.confidence === 'low' && rule.decision_status === 'confirmed') {
      failures.push(`${rule.id} confidence=low 不得为 confirmed：必须转成 OQ 或 DEC 待定项`)
    }
  }
  return result('C02', { passed: failures.length === 0, failures, vacuous: asArray(req.rules).length === 0 })
}

/** 存量行为必须与需求分离（不是 C 规则编号，但属 A2 退出条件，挂在 C01/C02 同一轮校验里报告）。 */
export function checkBaselineBehaviorSeparated(art) {
  const req = art['ART-20']
  if (!req) return { id: 'A2-SELF', passed: false, failures: ['ART-20 缺失'] }
  const failures = []
  for (const bb of asArray(req.baseline_behavior)) {
    const ev = asObject(bb.evidence)
    if (!isNonEmptyString(ev.reference)) failures.push(`${bb.id} 缺 evidence.reference：存量行为是事实，必须可复核`)
    if (typeof bb.change !== 'boolean') failures.push(`${bb.id} 的 change 必须是布尔值`)
  }
  return { id: 'A2-SELF', passed: failures.length === 0, failures }
}

// ── A3：影响分析 ─────────────────────────────────────────────────────────────

/** C03：mandatory 触点必须有需求依据。 */
export function checkC03(art) {
  const imp = art['ART-30']
  if (!imp) return result('C03', { passed: false, failures: ['ART-30 缺失'] })
  const req = art['ART-20']
  const acDoc = art['ART-25']
  const ruleIds = new Set(asArray(asObject(req).rules).map((r) => r.id))
  const acIds = new Set(asArray(asObject(acDoc).acceptance_criteria).map((a) => a.id))
  const impacts = asArray(imp.impacts)
  if (impacts.length === 0) return result('C03', { passed: true, vacuous: true })
  const failures = []
  for (const impact of impacts) {
    if (!IMPACT_TYPES.includes(impact.impact_type)) {
      failures.push(`${impact.id} 的 impact_type 缺失或非法（取值 ${IMPACT_TYPES.join('/')}）`)
      continue
    }
    if (impact.impact_type !== 'mandatory') continue
    const refs = [...asArray(impact.rule_refs), ...asArray(impact.acceptance_refs)]
    const valid = refs.filter((r) => ruleIds.has(r) || acIds.has(r))
    if (valid.length === 0) {
      failures.push(`${impact.id} 是 mandatory 但没有任何指向存在的 A2 条目的 rule_refs/acceptance_refs：触点无需求依据`)
    }
  }
  return result('C03', { passed: failures.length === 0, failures, evidence: { mandatory: impacts.filter((i) => i.impact_type === 'mandatory').length } })
}

/** mandatory 的证据底线 + 证据模型 + RSK 一致性（挂在 A3 校验轮）。 */
export function checkA3Evidence(art) {
  const imp = art['ART-30']
  if (!imp) return { id: 'A3-EVID', passed: false, failures: ['ART-30 缺失'] }
  const failures = []
  const pendingHuman = []
  const impacts = asArray(imp.impacts)
  const mandatory = impacts.filter((i) => i.impact_type === 'mandatory')
  const withGap = []

  for (const impact of impacts) {
    const evidence = asArray(impact.evidence)
    if (impact.impact_type === 'mandatory') {
      const hard = evidence.filter((e) => EVIDENCE_FOR_MANDATORY.includes(e.type))
      if (hard.length === 0) {
        failures.push(
          `${impact.id} 是 mandatory 但没有 graph_proven/static_analysis/runtime_proven/configuration_proven 证据：needs_runtime_confirm 不能单独支撑 mandatory，须降级为 potential 并在 G2 说明`,
        )
      }
    }
    for (const [i, ev] of evidence.entries()) {
      if (!EVIDENCE_TYPES.includes(ev.type)) {
        failures.push(`${impact.id}.evidence[${i}] 的 type 非法（取值 ${EVIDENCE_TYPES.join('/')}）`)
        continue
      }
      for (const field of EVIDENCE_REQUIRED_FIELDS[ev.type] ?? []) {
        if (field === 'evidence_gap') {
          if (!asObject(impact.evidence_gap) || Object.keys(asObject(impact.evidence_gap)).length === 0) {
            failures.push(`${impact.id}.evidence[${i}] type=needs_runtime_confirm 必须同时存在 evidence_gap 四要素`)
          }
          continue
        }
        if (field === 'verified') {
          if (typeof ev.verified !== 'boolean') failures.push(`${impact.id}.evidence[${i}] type=contract_declared 缺布尔字段 verified`)
          continue
        }
        if (!isNonEmptyString(ev[field])) failures.push(`${impact.id}.evidence[${i}] type=${ev.type} 缺必填字段 ${field}`)
      }
      if (ev.type === 'contract_declared') {
        const paired = evidence.some((other) => other.type === 'configuration_proven')
        if (!paired) failures.push(`${impact.id}.evidence[${i}] type=contract_declared 必须与 configuration_proven 配对才能支撑结论：声明自己不等于平台核对`)
      }
      if (ev.type === 'graph_proven') {
        pendingHuman.push(`${impact.id} 的 graph_proven 必须已被静态代码复核过（分析十步的第 4 步）：${ev.reference ?? ''}`)
      }
      if (ev.type === 'heuristic' && !isNonEmptyString(ev.inference_chain)) {
        failures.push(`${impact.id} 的 heuristic 必须写推断链，缺一步即无效`)
      }
    }

    // 按风险的证据数量下限
    const risk = impact.risk
    if (!RISKS.includes(risk)) {
      failures.push(`${impact.id} 的 risk 缺失或非法（取值 ${RISKS.join('/')}）`)
    } else {
      const need = EVIDENCE_MIN_COUNT[risk]
      if (evidence.length < need) {
        failures.push(`${impact.id} risk=${risk} 需要 ≥${need} 条证据，实际 ${evidence.length} 条`)
      }
      if ((risk === 'BLOCKER' || risk === 'HIGH') && !evidence.some((e) => EVIDENCE_HARD_TYPES.includes(e.type))) {
        failures.push(`${impact.id} risk=${risk} 必须至少含一条 static_analysis 或 runtime_proven`)
      }
    }

    // risk_rule_hits 只允许 RSK-NN，且等级必须与命中规则一致
    const hits = asArray(impact.risk_rule_hits)
    if (hits.length === 0) {
      failures.push(`${impact.id} 缺 risk_rule_hits：风险等级一律由 RSK 规则算出，不允许 A3 自评`)
    }
    for (const hit of hits) {
      if (!RSK_RULES[hit]) {
        failures.push(`${impact.id}.risk_rule_hits 含非法值 ${JSON.stringify(hit)}：只允许写 RSK-NN，不允许中文标签`)
      }
    }
    const expected = riskFromHits(hits)
    if (expected && RISKS.includes(risk) && expected !== risk) {
      failures.push(`${impact.id} risk=${risk} 与 risk_rule_hits 算出的 ${expected} 不一致`)
    }

    // evidence_gap 四要素
    const gap = asObject(impact.evidence_gap)
    if (Object.keys(gap).length > 0) {
      for (const field of EVIDENCE_GAP_FIELDS) {
        if (!isNonEmptyString(gap[field])) failures.push(`${impact.id}.evidence_gap 缺 ${field}（四要素缺一即无效）`)
      }
      if (impact.impact_type === 'mandatory') withGap.push(impact.id)
      if (risk === 'BLOCKER' || risk === 'HIGH') {
        pendingHuman.push(`${impact.id} risk=${risk} 的 evidence_gap 必须为空，或在 G2 显式记入 accepted_gaps`)
      }
    }
  }

  // 缺口占比上限
  if (mandatory.length > 0 && withGap.length / mandatory.length > EVIDENCE_GAP_RATIO_LIMIT) {
    failures.push(
      `evidence_gap 占 mandatory 触点比例 ${(withGap.length / mandatory.length * 100).toFixed(0)}% 超过 ${EVIDENCE_GAP_RATIO_LIMIT * 100}%：分析已不可信，必须 BLOCKED`,
    )
  }

  return { id: 'A3-EVID', passed: failures.length === 0, failures, pendingHuman, evidence: { mandatory: mandatory.length, withGap: withGap.length } }
}

/** 风险计算规则：取命中规则的最高等级；无命中不得低于 MEDIUM。 */
export function riskFromHits(hits) {
  const levels = asArray(hits).map((h) => RSK_RULES[h]?.level).filter(Boolean)
  if (levels.length === 0) return RISK_FLOOR
  const order = ['BLOCKER', 'HIGH', 'MEDIUM', 'LOW', 'INFO']
  let best = 99
  for (const level of levels) best = Math.min(best, order.indexOf(level))
  return order[best]
}

/** 分析十步的第 4 步（静态复核）不可跳过；检索模式降级必须登记。 */
export function checkA3Retrieval(art) {
  const imp = art['ART-30']
  if (!imp) return { id: 'A3-RETRIEVAL', passed: false, failures: ['ART-30 缺失'] }
  const failures = []
  const pendingHuman = []
  const retrieval = asObject(imp.retrieval)
  const stats = asObject(retrieval.stats)
  if (retrieval.mode === 'static') {
    if (asArray(retrieval.degraded).length === 0) {
      failures.push('retrieval.mode=static（降级）必须在 degraded[] 登记降级能力与原因（降级必须留痕）')
    }
  }
  if (retrieval.static_reviewed !== true) {
    failures.push('静态代码复核（第 3 步）未标记完成：未经代码复核的图谱结论只能是 heuristic，不能是 graph_proven')
  }
  // 键集合来自 constants.mjs（唯一事实源），不在此处另列一份
  for (const step of A3_STEP_KEYS) {
    if (!isNonEmptyString(stats[step]) && stats[step] !== true) {
      failures.push(`retrieval.stats.${step} 未记录：分析十步顺序不可颠倒、不可跳过`)
    }
  }
  // 横向七类检查：防漏，历史事故高发区
  const horizontal = asObject(stats.horizontal)
  for (const kind of A3_HORIZONTAL_KINDS) {
    if (horizontal[kind] === undefined) failures.push(`retrieval.stats.horizontal.${kind} 未记录：七类横向检查必须逐项留痕（含 external）`)
  }
  return { id: 'A3-RETRIEVAL', passed: failures.length === 0, failures, pendingHuman }
}

/**
 * A3 维度拆分校验：防止「四个维度并行后，顶层一个 true 掩盖某一维没做」。
 *
 * 这是拆分后最关键的一道闸。并行前 A3 是一个主体，分析留痕天然是它自己的；
 * 拆成 D1–D4 之后，顶层 `static_reviewed: true`、`horizontal.api: 3` 这类聚合值
 * 只要由整合者「汇总」出来，就能把「D3 根本没跑」洗成通过。所以这里**逐维度复算，
 * 不信顶层自述**：横向七类计数从 `impacts[].horizontal_kinds` 重算，不读整合者写的数。
 *
 * 只做机械可判定的事（存在性、相等、集合包含、计数），不做语义推理：
 *   1. analysis_mode 合法；single 必须写 single_mode_reason（单实例是显式降级）
 *   2. 触点 ID 唯一（并行维度各用临时 ID，正式 ID 由整合者分配，撞号即归并出错）
 *   3. 顶层 evidence_gaps[] 四要素齐全
 *   4. 每个触点必须显式写 horizontal_kinds（无横向类别写 []），取值合法
 *   5. 顶层横向计数必须等于从触点重算的计数（不得另行汇总）
 *   6. dimensions 模式：D1–D4 全部在场、status 合法、无自造维度
 *   7. produced 维度逐项留痕 required 步骤；degraded 必须写降级原因与缺口四要素
 *   8. failed 维度硬失败：整类影响未分析，不得按已完成推进
 *   9. 横向归属唯一：每类只归一个维度，维度不得写别人的类别，维度计数等于重算值
 *  10. 触点必须标明报出它的维度；横向类触点必须由该类的归属维度报出
 *  11. 顶层步骤与维度步骤不得互相矛盾（顶层 true 不得掩盖任一维度未做）
 *  12. D1 无业务知识图谱时不得给高置信业务链路结论，且必须登记 business_graph_gap
 *  13. cross_checks 必须含 requirement_code_match（拆分后唯一能发现「各说各话」的环节）
 */
export function checkA3Dimensions(art) {
  const imp = art['ART-30']
  if (!imp) return { id: 'A3-DIM', passed: false, failures: ['ART-30 缺失'] }
  const failures = []
  const pendingHuman = []
  const retrieval = asObject(imp.retrieval)
  const stats = asObject(retrieval.stats)
  const topHorizontal = asObject(stats.horizontal)
  const impacts = asArray(imp.impacts)
  const dimensionIds = Object.keys(A3_DIMENSIONS)

  /** 横向类别 → 唯一归属维度。 */
  const ownerOf = new Map()
  for (const [id, spec] of Object.entries(A3_DIMENSIONS)) {
    for (const kind of spec.horizontal) ownerOf.set(kind, id)
  }

  const mode = retrieval.analysis_mode
  if (!A3_ANALYSIS_MODES.includes(mode)) {
    failures.push(`retrieval.analysis_mode 缺失或非法（取值 ${A3_ANALYSIS_MODES.join('/')}）：A3 是单实例还是五维度拆分必须显式声明`)
    return { id: 'A3-DIM', passed: false, failures, pendingHuman }
  }
  const isDimensions = mode === 'dimensions'

  // ── 触点 ID 唯一 ──
  const idCount = new Map()
  for (const impact of impacts) {
    if (!isNonEmptyString(impact.id)) {
      failures.push('impacts[] 存在无 id 的触点')
      continue
    }
    idCount.set(impact.id, (idCount.get(impact.id) ?? 0) + 1)
  }
  for (const [id, count] of idCount) {
    if (count > 1) failures.push(`触点 ID ${id} 出现 ${count} 次：并行维度归并后 ID 必须唯一`)
  }

  // ── 顶层 evidence_gaps[] 四要素 ──
  for (const gap of asArray(imp.evidence_gaps)) {
    const label = gap.gap_id ?? gap.id ?? '(无 gap_id)'
    for (const field of EVIDENCE_GAP_FIELDS) {
      if (!isNonEmptyString(gap[field])) failures.push(`evidence_gaps ${label} 缺 ${field}（四要素缺一即无效）`)
    }
  }

  // ── 触点字段：horizontal_kinds 必写；dimensions 模式还要标明报出它的维度 ──
  /** 从触点重算的横向计数（不信整合者写的数）。 */
  const recomputed = Object.fromEntries(A3_HORIZONTAL_KINDS.map((k) => [k, 0]))
  for (const impact of impacts) {
    if (!isNonEmptyString(impact.id)) continue
    if (!Array.isArray(impact.horizontal_kinds)) {
      failures.push(`${impact.id} 缺 horizontal_kinds：必须显式写（不属任何横向类别写 []），否则横向计数无法复算`)
    } else {
      for (const kind of impact.horizontal_kinds) {
        if (!A3_HORIZONTAL_KINDS.includes(kind)) {
          failures.push(`${impact.id}.horizontal_kinds 含非法类别 ${JSON.stringify(kind)}（取值 ${A3_HORIZONTAL_KINDS.join('/')}）`)
          continue
        }
        recomputed[kind] += 1
      }
    }
    if (!isDimensions) continue

    const dims = asArray(impact.dimensions)
    if (dims.length === 0) {
      failures.push(`${impact.id} 缺 dimensions：每个触点必须标明由哪个维度报出，否则漏报无法归因`)
      continue
    }
    for (const d of dims) {
      if (!A3_DIMENSIONS[d]) failures.push(`${impact.id}.dimensions 含非法维度 ${JSON.stringify(d)}（取值 ${dimensionIds.join('/')}）`)
    }
    // 横向类触点必须由该类的归属维度报出：防止 D2 顺手报了 db 触点而 D3 的横向留痕仍是 0
    for (const kind of asArray(impact.horizontal_kinds)) {
      const owner = ownerOf.get(kind)
      if (owner && !dims.includes(owner)) {
        failures.push(`${impact.id} 标了 horizontal_kinds 含 ${kind}，但 dimensions 不含其归属维度 ${owner}：横向七类归属唯一`)
      }
    }
  }

  // ── 顶层横向计数必须等于重算值 ──
  for (const kind of A3_HORIZONTAL_KINDS) {
    if (topHorizontal[kind] === undefined) continue // 缺项由 A3-RETRIEVAL 报，这里不重复
    if (topHorizontal[kind] !== recomputed[kind]) {
      failures.push(
        `retrieval.stats.horizontal.${kind}=${JSON.stringify(topHorizontal[kind])}，但从触点重算为 ${recomputed[kind]}：顶层计数必须是触点的投影，不得另行汇总`,
      )
    }
  }

  if (!isDimensions) {
    if (!isNonEmptyString(retrieval.single_mode_reason)) {
      failures.push('retrieval.analysis_mode=single 必须写 single_mode_reason：为什么本次不拆五维度（默认应拆，单实例是显式降级）')
    } else {
      pendingHuman.push(`A3 以单实例模式跑完（理由：${retrieval.single_mode_reason}）：G2 需确认五维度盲区是否可接受`)
    }
    return { id: 'A3-DIM', passed: failures.length === 0, failures, pendingHuman, evidence: { mode, impacts: impacts.length } }
  }

  // ── dimensions 模式 ──
  const dims = asObject(retrieval.dimensions)

  for (const key of Object.keys(dims)) {
    if (!A3_DIMENSIONS[key]) failures.push(`retrieval.dimensions 含未登记的维度 ${JSON.stringify(key)}：维度集合以 constants.mjs 的 A3_DIMENSIONS 为准`)
  }

  for (const id of dimensionIds) {
    const spec = A3_DIMENSIONS[id]
    const dim = asObject(dims[id])
    if (Object.keys(dim).length === 0) {
      failures.push(`retrieval.dimensions.${id}（${spec.name}）缺失：五维度缺一即整类影响未分析`)
      continue
    }
    if (!A3_DIMENSION_STATUS.includes(dim.status)) {
      failures.push(`retrieval.dimensions.${id}.status 缺失或非法（取值 ${A3_DIMENSION_STATUS.join('/')}）`)
      continue
    }
    const steps = asObject(dim.steps)
    const horizontal = asObject(dim.horizontal)

    if (dim.status === 'failed') {
      const gap = asObject(dim.evidence_gap)
      const missing = EVIDENCE_GAP_FIELDS.filter((f) => !isNonEmptyString(gap[f]))
      if (missing.length > 0) failures.push(`维度 ${id}（${spec.name}）status=failed 但 evidence_gap 缺 ${missing.join(' / ')}：未产出必须留痕`)
      failures.push(`维度 ${id}（${spec.name}）status=failed：${spec.name}整类影响未分析，不得按已完成推进`)
      continue
    }

    // produced 与 degraded 都必须逐项留痕：degraded 是「能力降级但仍产出」，不是「没做」
    for (const step of spec.required) {
      if (steps[step] !== true) {
        failures.push(`维度 ${id}（${spec.name}）status=${dim.status} 但 ${step} 未标记完成：${spec.required.join('/')} 属该维度的必做步骤`)
      }
    }

    if (dim.status === 'degraded') {
      if (!isNonEmptyString(dim.degraded_reason)) {
        failures.push(`维度 ${id}（${spec.name}）status=degraded 必须写 degraded_reason：什么能力不可用、影响了哪些结论`)
      }
      const gap = asObject(dim.evidence_gap)
      const missing = EVIDENCE_GAP_FIELDS.filter((f) => !isNonEmptyString(gap[f]))
      if (missing.length > 0) {
        failures.push(`维度 ${id}（${spec.name}）status=degraded 但 evidence_gap 缺 ${missing.join(' / ')}：降级必须留痕，不得当作已完成`)
      }
      pendingHuman.push(`维度 ${id}（${spec.name}）降级：${dim.degraded_reason ?? '未写原因'}（G2 需确认降级可接受）`)
    }

    // 横向归属：独占类别必须有值、必须等于重算值、不得写别人的类别
    for (const kind of spec.horizontal) {
      if (horizontal[kind] === undefined) {
        failures.push(`retrieval.dimensions.${id}.horizontal.${kind} 未记录：${spec.name}独占该类，必须显式留痕（0 也要写）`)
      } else if (horizontal[kind] !== recomputed[kind]) {
        failures.push(
          `retrieval.dimensions.${id}.horizontal.${kind}=${JSON.stringify(horizontal[kind])}，但从触点重算为 ${recomputed[kind]}：维度计数必须是触点的投影`,
        )
      }
    }
    const foreign = Object.keys(horizontal).filter((k) => !spec.horizontal.includes(k))
    if (foreign.length > 0) {
      failures.push(`retrieval.dimensions.${id}.horizontal 含非本维度归属的类别 ${foreign.join(', ')}：横向七类归属唯一，重复计数会让顶层失真`)
    }
  }

  // ── 顶层步骤与维度步骤不得互相矛盾 ──
  for (const step of A3_STEP_KEYS) {
    const owners = dimensionIds.filter((id) => A3_DIMENSIONS[id].required.includes(step))
    if (owners.length === 0) continue // risk_and_conflict 归整合者，不属任何维度
    const present = owners.filter((id) => Object.keys(asObject(dims[id])).length > 0)
    if (present.length === 0) continue // 维度缺失已报
    const allDone = present.every((id) => asObject(asObject(dims[id]).steps)[step] === true)
    const topDone = stats[step] === true
    if (topDone && !allDone) {
      const laggards = present.filter((id) => asObject(asObject(dims[id]).steps)[step] !== true)
      failures.push(`顶层 retrieval.stats.${step}=true，但维度 ${laggards.join('/')} 未完成该步骤：顶层值不得掩盖单维度未做`)
    }
    if (!topDone && allDone) {
      failures.push(`维度 ${present.join('/')} 均已完成 ${step}，但顶层 retrieval.stats.${step} 不为 true：顶层留痕未反映维度结论`)
    }
  }
  if (retrieval.static_reviewed === true) {
    for (const id of dimensionIds) {
      if (!A3_DIMENSIONS[id].required.includes('static_review')) continue
      const dim = asObject(dims[id])
      if (Object.keys(dim).length === 0) continue
      if (asObject(dim.steps).static_review !== true) {
        failures.push(`顶层 retrieval.static_reviewed=true，但维度 ${id}（${A3_DIMENSIONS[id].name}）的 static_review 不为 true：第 3 步不可跳过，不得被顶层掩盖`)
      }
    }
  }

  // ── D1 业务知识源：无业务图谱时不得给高置信业务链路结论 ──
  const d1 = asObject(dims.D1)
  const source = d1.knowledge_source
  if (!A3_BUSINESS_KNOWLEDGE_SOURCES.includes(source)) {
    failures.push(
      `retrieval.dimensions.D1.knowledge_source 缺失或非法（取值 ${A3_BUSINESS_KNOWLEDGE_SOURCES.join('/')}）：业务影响分析的知识来源必须显式声明`,
    )
  } else if (source !== 'business_graph') {
    if (d1.business_chain_confidence === 'high') {
      failures.push(
        `D1.knowledge_source=${source}（无业务知识图谱）却 business_chain_confidence=high：业务链路与历史行为不能只靠代码检索反推，必须降级或补业务源`,
      )
    }
    if (['contract_registry', 'project_skill'].includes(source) && d1.business_chain_confidence === 'high') {
      failures.push(`D1.knowledge_source=${source} 不得给 business_chain_confidence=high：登记/技能只覆盖部分，置信度封顶 medium`)
    }
    if (!asArray(imp.cross_checks).some((c) => c.type === 'business_graph_gap')) {
      failures.push(`D1.knowledge_source=${source}：必须在 cross_checks 登记一条 business_graph_gap，说明哪些业务链路结论因此降级`)
    }
  }

  // ── 整合者交叉校验 ──
  const crossChecks = asArray(imp.cross_checks)
  if (!crossChecks.some((c) => c.type === 'requirement_code_match')) {
    failures.push('cross_checks 缺 requirement_code_match：整合者必须逐条核对需求依据与代码证据是否匹配')
  }
  for (const [i, c] of crossChecks.entries()) {
    if (!A3_CROSS_CHECK_TYPES.includes(c.type)) {
      failures.push(`cross_checks[${i}].type=${JSON.stringify(c.type)} 非法（取值 ${A3_CROSS_CHECK_TYPES.join('/')}）`)
    }
    if (!isNonEmptyString(c.finding)) failures.push(`cross_checks[${i}] 缺 finding：交叉校验必须写结论，不得只登记类型`)
  }

  const produced = dimensionIds.filter((id) => asObject(dims[id]).status === 'produced')
  return {
    id: 'A3-DIM',
    passed: failures.length === 0,
    failures,
    pendingHuman,
    evidence: { mode, produced: produced.length, impacts: impacts.length },
  }
}

/** 冲突登记。 */
export function checkA3Conflicts(art) {
  const imp = art['ART-30']
  if (!imp) return { id: 'A3-CONFLICT', passed: false, failures: ['ART-30 缺失'] }
  const failures = []
  for (const c of asArray(imp.conflicts)) {
    if (!['in_flight', 'cross_us', 'contract'].includes(c.type)) failures.push(`${c.id} 的 type 非法（in_flight/cross_us/contract）`)
    if (!isNonEmptyString(c.disposition)) failures.push(`${c.id} 缺 disposition：冲突必须写处置`)
  }
  return { id: 'A3-CONFLICT', passed: failures.length === 0, failures, vacuous: asArray(imp.conflicts).length === 0 }
}

// ── A4：技术设计 ─────────────────────────────────────────────────────────────

/** C05：必改项必须有设计与文件落点（两段都要）。 */
export function checkC05(art) {
  const design = art['ART-40']
  const imp = art['ART-30']
  if (!design) return result('C05', { passed: false, failures: ['ART-40 缺失'] })
  const mandatory = asArray(asObject(imp).impacts).filter((i) => i.impact_type === 'mandatory')
  if (mandatory.length === 0) return result('C05', { passed: true, vacuous: true })
  const designRefs = new Set(asArray(design.designs).flatMap((d) => asArray(d.impact_refs)))
  const fileRefs = new Set(asArray(design.file_changes).flatMap((f) => asArray(f.impact_refs)))
  const failures = []
  for (const impact of mandatory) {
    if (!designRefs.has(impact.id)) failures.push(`${impact.id} 未出现在任何 designs[].impact_refs`)
    if (!fileRefs.has(impact.id)) failures.push(`${impact.id} 未出现在任何 file_changes[].impact_refs`)
  }
  return result('C05', { passed: failures.length === 0, failures, evidence: { mandatory: mandatory.length } })
}

/**
 * ADR 集已并入 ART-40.adrs[]（原先每个 ADR 一个文件，一次 A4 校验要 glob 目录 + N 次读）。
 * 所有读 ADR 的地方走这一个函数，避免「有的规则读文件、有的读字段」。
 */
function adrsOf(art) {
  return asArray(asObject(art['ART-40']).adrs)
}

/** C06：每个 DESIGN 被 ADR 覆盖；需要迁移时必须存在 ADR。 */
export function checkC06(art) {
  const design = art['ART-40']
  if (!design) return result('C06', { passed: false, failures: ['ART-40 缺失'] })
  const adrs = adrsOf(art)
  const adrRefs = new Set(adrs.flatMap((a) => asArray(a.references)))
  const designs = asArray(design.designs)
  const failures = []
  for (const d of designs) {
    if (!adrRefs.has(d.id)) failures.push(`${d.id} 未被任何 ADR 的 references[] 覆盖：决策不可解释（P4）`)
  }
  const migration = asObject(design.migration)
  if (migration.required === true && adrs.length === 0) {
    failures.push('migration.required=true 但没有任何 ADR：迁移方式属关键决策，必须记录')
  }
  // ADR 的 options ≥ 2，被否决的选项必须写 rejected_because
  for (const adr of adrs) {
    const options = asArray(adr.options)
    if (options.length < 2) failures.push(`${adr.id} 的 options 只有 ${options.length} 个：只有一个选项的 ADR 不是决策记录`)
    for (const opt of options) {
      if (opt.selected === false && !isNonEmptyString(opt.rejected_because)) {
        failures.push(`${adr.id} 的被否决选项「${opt.name}」缺 rejected_because`)
      }
    }
    if (!options.some((o) => o.selected === true)) failures.push(`${adr.id} 没有任何 selected=true 的选项`)
  }
  return result('C06', { passed: failures.length === 0, failures, vacuous: designs.length === 0 && adrs.length === 0 })
}

/** C07：契约类触点必须有兼容策略。 */
const CONTRACT_TARGET_RE = /(controller|api|listener|producer|consumer|mq|feign|endpoint)/i

export function checkC07(art) {
  const design = art['ART-40']
  const imp = art['ART-30']
  if (!design) return result('C07', { passed: false, failures: ['ART-30/ART-40 缺失'] })
  const contractImpacts = asArray(asObject(imp).impacts).filter((i) => {
    const target = asObject(i.target)
    const hay = [target.file, target.symbol, target.module, i.kind, ...asArray(i.tags)].filter(Boolean).join(' ')
    return CONTRACT_TARGET_RE.test(hay)
  })
  if (contractImpacts.length === 0) return result('C07', { passed: true, vacuous: true })

  const compat = asObject(design.compatibility)
  const failures = []
  if (compat.required !== true) failures.push(`存在 ${contractImpacts.length} 个契约类触点但 compatibility.required 不为 true`)
  if (!isNonEmptyString(compat.strategy)) failures.push('compatibility.strategy 为空')
  const contracts = asArray(compat.contracts)
  if (contracts.length === 0) failures.push('compatibility.contracts[] 为空：契约类触点必须被覆盖')
  const blob = contracts.join(' \n ')
  for (const impact of contractImpacts) {
    const target = asObject(impact.target)
    const names = [target.symbol, target.file].filter(Boolean)
    const covered = names.length > 0 && names.some((n) => blob.includes(n))
    if (!covered) {
      failures.push(`${impact.id}（${names.join(' / ') || '无符号名'}）未被 compatibility.contracts[] 覆盖`)
    }
  }
  return result('C07', { passed: failures.length === 0, failures, evidence: { contractImpacts: contractImpacts.map((i) => i.id) } })
}

/** C11：无依据设计。 */
export function checkC11(art) {
  const design = art['ART-40']
  const imp = art['ART-30']
  if (!design) return result('C11', { passed: false, failures: ['ART-40 缺失'] })
  const impacts = new Map(asArray(asObject(imp).impacts).map((i) => [i.id, i]))
  const failures = []

  for (const d of asArray(design.designs)) {
    const refs = asArray(d.impact_refs)
    if (refs.length === 0) failures.push(`${d.id} 缺 impact_refs：设计必须挂影响`)
    for (const ref of refs) {
      const impact = impacts.get(ref)
      if (!impact) {
        failures.push(`${d.id}.impact_refs 指向不存在的 ${ref}`)
        continue
      }
      const traceable = asArray(impact.rule_refs).length > 0 || asArray(impact.acceptance_refs).length > 0
      if (!traceable) failures.push(`${d.id} 引用 ${ref}，但该触点既无 rule_refs 也无 acceptance_refs，无法回溯到规则`)
    }
  }
  for (const f of asArray(design.file_changes)) {
    if (!isNonEmptyString(f.path)) failures.push('file_changes[] 存在无 path 的条目')
    if (!['add', 'modify', 'delete'].includes(f.operation)) failures.push(`${f.path} 的 operation 非法（add/modify/delete）`)
    if (asArray(f.design_refs).length === 0) failures.push(`${f.path} 缺 design_refs`)
    if (asArray(f.impact_refs).length === 0) failures.push(`${f.path} 缺 impact_refs`)
    if (!isNonEmptyString(f.reason)) failures.push(`${f.path} 缺 reason`)
  }
  return result('C11', { passed: failures.length === 0, failures, vacuous: asArray(design.designs).length === 0 && asArray(design.file_changes).length === 0 })
}

/** 不允许顺手重构；变更规模要与需求匹配（超阈值需 ADR 说明）。 */
export function checkA4Scope(art) {
  const design = art['ART-40']
  if (!design) return { id: 'A4-SCOPE', passed: false, failures: ['ART-40 缺失'] }
  const failures = []
  const pendingHuman = []
  const changes = asArray(design.file_changes)
  const added = changes.filter((f) => f.operation === 'add')
  const adrs = adrsOf(art)
  const adrBlob = adrs.map((a) => `${a.id} ${a.title} ${asArray(a.consequences).join(' ')}`).join('\n')

  if (changes.length > FILE_CHANGES_MAX && !/文件变更数|file_changes|规模/.test(adrBlob)) {
    failures.push(`文件变更数 ${changes.length} 超过默认阈值 ${FILE_CHANGES_MAX}，且没有任何 ADR 说明理由`)
  }
  if (added.length > NEW_FILES_MAX && !/新增文件|new file|规模/.test(adrBlob)) {
    failures.push(`新增文件 ${added.length} 个超过阈值 ${NEW_FILES_MAX}，且没有任何 ADR 说明理由`)
  }
  if (changes.length > FILE_CHANGES_MAX || added.length > NEW_FILES_MAX) {
    pendingHuman.push('文件变更规模超出阈值：请人工确认是否存在无关重构（L7 合理性）')
  }
  return { id: 'A4-SCOPE', passed: failures.length === 0, failures, pendingHuman, evidence: { total: changes.length, added: added.length } }
}

/** C20：迁移与回滚成对；不可逆 DDL 需人工签署（强度 B）。 */
const IRREVERSIBLE_DDL = /\b(DROP\s+(TABLE|COLUMN|INDEX)|TRUNCATE|ALTER\s+TABLE\s+\S+\s+MODIFY|ALTER\s+COLUMN\s+\S+\s+TYPE)\b/i

export function checkC20(art) {
  const design = art['ART-40']
  if (!design) return result('C20', { passed: false, failures: ['ART-40 缺失'] })
  const failures = []
  const pendingHuman = []
  const migration = asObject(design.migration)
  const rollback = asObject(design.rollback)

  // 四段不能空，即使 required:false 也要写明理由
  if (migration.required === undefined) failures.push('migration.required 未声明')
  if (migration.required === true) {
    if (!isNonEmptyString(migration.reason)) failures.push('migration.reason 为空')
    if (asArray(migration.steps).length === 0) failures.push('migration.steps[] 为空')
    if (!isNonEmptyString(migration.order)) failures.push('migration.order 为空')
    if (!isNonEmptyString(migration.rollback)) failures.push('migration.rollback 为空：迁移必须可回滚')
    if (!isNonEmptyString(rollback.data_rollback)) failures.push('rollback.data_rollback 为空：迁移与回滚必须成对')
  } else if (migration.required === false) {
    if (!isNonEmptyString(migration.reason)) failures.push('migration.required=false 时必须写明理由')
  } else {
    failures.push('migration.required 必须是布尔值')
  }

  for (const field of ['strategy', 'data_rollback', 'release_order', 'gray_strategy']) {
    if (!isNonEmptyString(rollback[field])) failures.push(`rollback.${field} 为空（回滚四段不能空）`)
  }

  const compat = asObject(design.compatibility)
  if (compat.required === undefined) failures.push('compatibility.required 未声明')
  if (!isNonEmptyString(compat.strategy) && compat.required === true) failures.push('compatibility.strategy 为空')
  const observ = asObject(design.observability)
  for (const field of ['logging', 'metrics', 'tracing', 'audit']) {
    if (!isNonEmptyString(observ[field])) failures.push(`observability.${field} 为空（可观测四段不能空）`)
  }

  // 不可逆 DDL：从 steps 与 schema 文本里做模式匹配
  const ddlText = [asArray(migration.steps).join('\n'), asObject(design.schema).sql ?? '', asObject(design.schema).rollback_sql ?? ''].join('\n')
  const irreversible = IRREVERSIBLE_DDL.exec(ddlText)
  if (irreversible) {
    const acceptance = asObject(migration.risk_acceptance)
    if (!isNonEmptyString(acceptance.accepted_by) || !isNonEmptyString(acceptance.accepted_at)) {
      failures.push(`DDL 含不可逆操作（${irreversible[0].replace(/\s+/g, ' ')}）但没有人工签署的 migration.risk_acceptance{accepted_by,accepted_at}`)
    }
    pendingHuman.push(`DDL 含不可逆操作 ${irreversible[0].replace(/\s+/g, ' ')}：请确认备份与回滚方案（L6）`)
  }

  // 偏离公共封装必须有 ADR 与 waiver
  for (const dev of asArray(compat.deviations)) {
    if (!isNonEmptyString(dev.component)) failures.push('compatibility.deviations[] 存在无 component 的条目')
    if (!isNonEmptyString(dev.reason)) failures.push(`deviation「${dev.component}」缺 reason`)
    if (!isNonEmptyString(dev.adr_ref)) failures.push(`deviation「${dev.component}」缺 adr_ref：偏离必须走 ADR`)
    if (!isNonEmptyString(dev.waiver_ref)) {
      pendingHuman.push(`deviation「${dev.component}」缺 waiver_ref：G3 必须由架构师签署，未签署不得 final`)
    }
  }

  return result('C20', { passed: failures.length === 0, failures, pendingHuman })
}

// ── 覆盖矩阵 ART-43（由适配器机械生成，A4 不自算）────────────────────────────

/**
 * 机械生成覆盖矩阵。A4 只提供设计项、需求/影响引用与文件清单，**不自行计算或声明**最终矩阵；
 * 矩阵由本适配器基于 A2/A3/A4 事实源生成（A4 提供的 Missing 专业说明并入 note）。
 * Workflow 不补写缺失的设计理由。
 */
export function buildCoverage(art) {
  const req = asObject(art['ART-20'])
  const imp = asObject(art['ART-30'])
  const design = asObject(art['ART-40'])
  const designs = asArray(design.designs)
  const byImpact = new Map()
  for (const d of designs) for (const ref of asArray(d.impact_refs)) {
    if (!byImpact.has(ref)) byImpact.set(ref, [])
    byImpact.get(ref).push(d)
  }
  const fileByImpact = new Map()
  for (const f of asArray(design.file_changes)) for (const ref of asArray(f.impact_refs)) {
    if (!fileByImpact.has(ref)) fileByImpact.set(ref, [])
    fileByImpact.get(ref).push(f)
  }

  /** 上一轮 A4 写的 note（专业说明由 A4 提供，不由适配器编造）。 */
  const priorNotes = new Map()
  for (const row of asArray(asObject(art['ART-43']).rows)) {
    if (isNonEmptyString(row.note)) priorNotes.set(`${row.ref_id}|${row.design_id ?? ''}`, row.note)
  }

  const rows = []
  const impacts = asArray(imp.impacts)

  /**
   * 一条上游引用（规则 / AC）经由哪些触点落到设计：
   *   R-NNN   → 触点.rule_refs 含该规则；AC-NNN → 触点.acceptance_refs 含该 AC。
   * 两类都走「引用 → 触点 → 设计 → 文件」这条链，适配器不做任何语义补全。
   */
  const impactsFor = (refId, refType) => impacts.filter((i) =>
    (refType === 'R' ? asArray(i.rule_refs) : asArray(i.acceptance_refs)).includes(refId),
  )

  const emit = (refId, refType) => {
    const via = impactsFor(refId, refType)
    const ds = dedupeById(via.flatMap((i) => byImpact.get(i.id) ?? []))
    if (ds.length === 0) {
      rows.push({
        ref_id: refId,
        ref_type: refType,
        design_id: null,
        section: null,
        status: 'Missing',
        note: priorNotes.get(`${refId}|`) ?? null,
      })
      return
    }
    for (const d of ds) {
      const files = via.flatMap((i) => fileByImpact.get(i.id) ?? [])
      rows.push({
        ref_id: refId,
        ref_type: refType,
        design_id: d.id,
        section: sectionOf(d),
        status: files.length > 0 ? 'Covered' : 'Partial',
        note: files.length > 0 ? null : (priorNotes.get(`${refId}|${d.id}`) ?? '有设计但 file_changes 未挂该触点'),
      })
    }
  }

  for (const rule of asArray(req.rules)) {
    if (rule.decision_status === 'rejected') continue
    emit(rule.id, 'R')
  }
  for (const ac of asArray(asObject(art['ART-25']).acceptance_criteria)) emit(ac.id, 'AC')
  // 触点本身是直接引用键：设计直接挂 impact_refs，不经二次映射
  for (const impact of impacts) {
    const ds = byImpact.get(impact.id) ?? []
    if (ds.length === 0) {
      rows.push({ ref_id: impact.id, ref_type: 'IMPACT', design_id: null, section: null, status: 'Missing', note: priorNotes.get(`${impact.id}|`) ?? null })
      continue
    }
    for (const d of ds) {
      const files = fileByImpact.get(impact.id) ?? []
      rows.push({
        ref_id: impact.id,
        ref_type: 'IMPACT',
        design_id: d.id,
        section: sectionOf(d),
        status: files.length > 0 ? 'Covered' : 'Partial',
        note: files.length > 0 ? null : (priorNotes.get(`${impact.id}|${d.id}`) ?? '有设计但 file_changes 未挂该触点'),
      })
    }
  }

  return { rows }
}

function dedupeById(list) {
  const seen = new Set()
  return list.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)))
}

/**
 * section 定位锚点（C17）。
 *
 * 原先靠「ART-41 渲染件正文里能找到 design_id」来验证，但 ART-41 现在是按需渲染的
 * 人读视图，可能根本不存在 —— 拿一个可选视图当判定依据，等于让「有没有渲染」决定
 * 覆盖矩阵是否可复算。改为对比 `designs[].section` 这个结构化字段（A4 写入事实源）。
 */
function sectionOf(design) {
  const anchor = isNonEmptyString(design.section) ? design.section : design.id
  return `${design.id}（ART-40 §${anchor}）`
}

/** C17：覆盖矩阵每一行可复算。 */
export function checkC17(art, coverage) {
  const design = art['ART-40']
  if (!design) return result('C17', { passed: false, failures: ['ART-40 缺失'] })
  const matrix = coverage ?? asObject(art['ART-43'])
  const rows = asArray(matrix.rows)
  if (rows.length === 0) return result('C17', { passed: false, failures: ['ART-43.rows 为空：覆盖矩阵不是自述，必须逐行可复算'] })

  const req = asObject(art['ART-20'])
  const imp = asObject(art['ART-30'])
  const upstream = new Set([
    ...asArray(req.rules).map((r) => r.id),
    ...asArray(asObject(art['ART-25']).acceptance_criteria).map((a) => a.id),
    ...asArray(imp.impacts).map((i) => i.id),
  ])
  const designIds = new Map(asArray(design.designs).map((d) => [d.id, d]))
  const failures = []

  for (const row of rows) {
    const label = `${row.ref_id}/${row.design_id ?? 'null'}`
    if (!upstream.has(row.ref_id)) failures.push(`行 ${label} 的 ref_id 不存在于 A2/A3 上游`)
    if (!COVERAGE_STATUS.includes(row.status)) {
      failures.push(`行 ${label} 的 status 非法（Covered/Partial/Missing）`)
      continue
    }
    if (row.design_id !== null && row.design_id !== undefined && !designIds.has(row.design_id)) {
      failures.push(`行 ${label} 的 design_id 不存在于 designs[]`)
    }
    if (row.status === 'Missing') {
      if (!isNonEmptyString(row.note)) failures.push(`行 ${label} status=Missing 但缺 note：无说明的断链即漏覆盖`)
      if (row.design_id !== null && row.design_id !== undefined) failures.push(`行 ${label} status=Missing 却仍挂 design_id`)
    } else {
      if (!isNonEmptyString(row.design_id)) failures.push(`行 ${label} status=${row.status} 却缺 design_id`)
      if (!isNonEmptyString(row.section)) {
        failures.push(`行 ${label} 缺 section`)
      } else {
        // section 必须与 designs[].section 对得上：矩阵是机械投影，不得自造章节号
        const d = designIds.get(row.design_id)
        const want = sectionOf(d ?? { id: row.design_id })
        if (!d) {
          // design_id 已在上方报过，这里不重复报
        } else if (!row.section.includes(String(d.section ?? d.id))) {
          failures.push(`行 ${label} 的 section「${row.section}」与 ${d.id}.section「${d.section ?? d.id}」不一致（期望 ${want}）`)
        }
      }
      if (row.status === 'Partial' && !isNonEmptyString(row.note)) failures.push(`行 ${label} status=Partial 必须写 note`)
    }
  }

  // 不设统一阈值，但 Missing 必须可见
  const missing = rows.filter((r) => r.status === 'Missing')
  const pendingHuman = missing.length > 0 ? [`ART-43 有 ${missing.length} 行 Missing：必须由 G3 明确知悉并裁决是否接受`] : []
  return result('C17', { passed: failures.length === 0, failures, pendingHuman, evidence: { rows: rows.length, missing: missing.length } })
}

// ── A5：独立评审 ─────────────────────────────────────────────────────────────

/** C08：A5 结论非 FAIL 且无 open 的 blocking 问题；条件未关不得进 G3。 */
export function checkC08(art) {
  const review = art['ART-50']
  if (!review) return result('C08', { passed: false, failures: ['ART-50 缺失'] })
  const failures = []
  if (!['PASS', 'CONDITIONAL_PASS', 'FAIL'].includes(review.conclusion)) {
    failures.push(`ART-50.conclusion 非法：${JSON.stringify(review.conclusion)}（PASS/CONDITIONAL_PASS/FAIL）`)
  }
  if (review.conclusion === 'FAIL') failures.push('A5 结论为 FAIL：评审未通过')

  const issues = asArray(review.issues)
  const openBlocking = issues.filter((i) => i.blocking === true && i.status === 'open')
  if (openBlocking.length > 0) failures.push(`存在 ${openBlocking.length} 个 status=open 的 blocking 问题：${openBlocking.map((i) => i.id).join(', ')}`)

  const conditions = asArray(review.conditions)
  if (review.conclusion === 'CONDITIONAL_PASS') {
    const open = conditions.filter((c) => c.status !== 'closed')
    if (open.length > 0) failures.push(`CONDITIONAL_PASS 但有 ${open.length} 个条件未关闭：条件未关不得进 G3`)
    if (conditions.length === 0) failures.push('CONDITIONAL_PASS 但 conditions[] 为空')
  }
  if (review.conclusion === 'PASS' && openBlocking.length > 0) failures.push('PASS 与 open blocking 问题自相矛盾')

  // 条件关闭三步，缺一不可
  for (const c of conditions) {
    if (c.status === 'closed') {
      for (const field of ['closed_at', 'closed_by', 'closed_note']) {
        if (!isNonEmptyString(c[field])) failures.push(`${c.id} status=closed 但缺 ${field}：关闭三步缺一不可`)
      }
    } else if (!isNonEmptyString(c.close_condition) && !isNonEmptyString(c.description)) {
      failures.push(`${c.id} 缺关闭条件与责任人`)
    }
  }

  // 每个问题必须能定位
  for (const issue of issues) {
    if (!isNonEmptyString(issue.category)) failures.push(`${issue.id} 缺 category`)
    if (!isNonEmptyString(issue.description)) failures.push(`${issue.id} 缺 description`)
    if (asArray(issue.evidence).length === 0) failures.push(`${issue.id} 缺 evidence：L2 层仅凭命名猜测不算`)
    if (!['A1', 'A2', 'A3', 'A4', null].includes(issue.return_to ?? null)) failures.push(`${issue.id} 的 return_to 非法（A1/A2/A3/A4）`)
    if (!isNonEmptyString(issue.check)) failures.push(`${issue.id} 缺 check（八层 L1–L8 归属）`)
  }

  return result('C08', { passed: failures.length === 0, failures, vacuous: false })
}

/** A5 独立性下限。 */
export function checkA5Independence(art) {
  const review = art['ART-50']
  if (!review) return { id: 'A5-INDEP', passed: false, failures: ['ART-50 缺失'] }
  const failures = []
  const pendingHuman = []
  const iv = asObject(review.independent_verification)
  const queries = asArray(iv.queries)
  if (queries.length < A5_MIN_INDEPENDENT_QUERIES) {
    failures.push(`独立检索 ${queries.length} 次，低于硬性下限 ${A5_MIN_INDEPENDENT_QUERIES} 次：低于它评审等于复述 A3`)
  }
  for (const [i, q] of queries.entries()) {
    if (!isNonEmptyString(q.query)) failures.push(`independent_verification.queries[${i}] 缺检索词`)
    if (!isNonEmptyString(q.scope)) failures.push(`independent_verification.queries[${i}] 缺 scope`)
    if (q.reused_from_a3 === true) failures.push(`independent_verification.queries[${i}] 标了 reused_from_a3=true：独立检索不得复用 A3 的结果`)
  }

  // 每个 mandatory 触点的调用方检索 ≥1；契约消费方 ≥1；租户路径 ≥1；配置引用 ≥1
  const imp = asObject(art['ART-30'])
  const mandatory = asArray(imp.impacts).filter((i) => i.impact_type === 'mandatory')
  const scopeBlob = queries.map((q) => `${q.query} ${q.scope}`).join('\n')
  for (const impact of mandatory) {
    const target = asObject(impact.target)
    const names = [target.symbol, target.file, impact.id].filter(Boolean)
    if (!names.some((n) => scopeBlob.includes(n))) {
      failures.push(`mandatory 触点 ${impact.id} 没有对应的独立调用方检索记录`)
    }
  }
  // 租户路径检索 ≥1 次、配置引用检索 ≥1 次。判定输入是检索词与范围的文本，
  // 因此词表覆盖中英文常见写法；写不出来说明评审没做这项检索。
  const NEEDED_SEARCHES = [
    { key: 'tenant', label: '租户路径', re: /tenant|租户|多租户|taxpayer|纳税主体|isolation|隔离/i },
    { key: 'config', label: '配置引用', re: /config|配置|feature\s*flag|开关|灰度|gray|property|@Value|apollo|nacos/i },
  ]
  for (const need of NEEDED_SEARCHES) {
    if (!queries.some((q) => need.re.test(`${q.query} ${q.scope}`))) {
      failures.push(`独立检索缺少${need.label}检索（要求 ≥1 次）`)
    }
  }

  // 八层：机械只能检查是否留痕，「是否真的独立」需人看
  const covered = new Set(asArray(iv.layers_reviewed))
  for (const layer of ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8']) {
    if (!covered.has(layer)) failures.push(`八层评审缺 ${layer} 层留痕`)
  }
  if (asArray(iv.missed_impacts).length === 0) {
    pendingHuman.push('A5 未报出任何 A3 未识别的触点：请确认评审是否只是复述（M5 ≥ 0.15）')
  }
  return { id: 'A5-INDEP', passed: failures.length === 0, failures, pendingHuman, evidence: { queries: queries.length } }
}

// ── 跨阶段：C09 / C12 / C15 / C16 / C19 ──────────────────────────────────────

/** C09：A2–A5 的 *_ref 与当前上游版本一致；*_text 类重渲染可豁免。 */
export function checkC09(art) {
  const failures = []
  const current = new Map()
  for (const [id, doc] of Object.entries(art)) {
    const bundle = asObject(doc).bundle_id ?? asObject(asObject(doc).artifact).bundle_id
    const version = asObject(doc).version ?? asObject(asObject(doc).artifact).version
    if (isNonEmptyString(bundle) && Number.isInteger(version)) current.set(bundle, version)
  }

  for (const id of ['ART-20', 'ART-25', 'ART-30', 'ART-40', 'ART-50']) {
    const doc = art[id]
    if (!doc || Array.isArray(doc)) continue
    for (const { path, ref } of collectRefs(doc)) {
      const m = /^([A-Za-z]+-\d+):v(\d+)$/.exec(ref)
      if (!m) {
        // 允许写成裸 ID（规则/触点 ID），这类由 C01/C03/C05/C11 负责闭合
        continue
      }
      const [, bundle, v] = m
      if (!current.has(bundle)) continue
      if (current.get(bundle) !== Number(v)) {
        failures.push(`${id}.${path} 引用 ${ref}，但当前 ${bundle} 版本为 v${current.get(bundle)}：版本串味`)
      }
    }
  }

  // bundle 内所有文件版本必须相同（只比版本化产物，人读视图不参与）
  const byBundle = new Map()
  for (const id of Object.keys(ARTIFACTS)) {
    const doc = art[id]
    if (!doc) continue
    const header = Array.isArray(doc) ? null : (asObject(doc).artifact ?? doc)
    const bundle = isNonEmptyString(header?.bundle_id) ? header.bundle_id : null
    const version = header?.version
    if (!bundle || !Number.isInteger(version)) continue
    if (!byBundle.has(bundle)) byBundle.set(bundle, [])
    byBundle.get(bundle).push({ id, version })
  }
  for (const [bundle, items] of byBundle) {
    const versions = new Set(items.map((i) => i.version))
    if (versions.size > 1) {
      failures.push(`bundle ${bundle} 内文件版本不一致：${items.map((i) => `${i.id}=v${i.version}`).join(', ')}`)
    }
  }

  return result('C09', { passed: failures.length === 0, failures, vacuous: current.size === 0 })
}

/** C12：所有产物 baseline_id 一致；环境基线始终有效（§3.3 单一定义，无模式例外）。 */
export function checkC12(art, { baselineValid = true, baselineFailures = [] } = {}) {
  const failures = []
  const ids = new Set()
  for (const id of ['ART-10', 'ART-20', 'ART-25', 'ART-30', 'ART-40', 'ART-50']) {
    const doc = art[id]
    if (!doc || Array.isArray(doc)) continue
    const baselineId = asObject(doc).baseline_id ?? asObject(asObject(doc).artifact).baseline_id
    if (!isNonEmptyString(baselineId)) {
      failures.push(`${id} 缺 baseline_id`)
      continue
    }
    ids.add(baselineId)
  }
  if (ids.size > 1) failures.push(`产物 baseline_id 不一致：${[...ids].join(' / ')}`)
  if (baselineValid !== true) {
    const detail = asArray(baselineFailures).length > 0 ? `：${baselineFailures.join('；')}` : ''
    failures.push(`环境基线无效（知识层/工作树/图谱与 base_commit 不一致）${detail}：不得推进也不得交付`)
  }
  return result('C12', { passed: failures.length === 0, failures, vacuous: ids.size === 0 })
}

/** C15：适用当前阶段的检查项全部有结论；not_applicable 均有理由。 */
export function checkC15(art, { stage, applicable = [] }) {
  const doc = { A3: art['ART-30'], A4: art['ART-40'], A5: art['ART-50'] }[stage]
  if (!doc) return result('C15', { passed: false, failures: [`${stage} 产物缺失`] })
  const results = asArray(asObject(doc).checklist)
  const failures = []
  const byId = new Map(results.map((r) => [r.id, r]))
  for (const id of applicable) {
    const entry = byId.get(id)
    if (!entry) {
      failures.push(`检查项 ${id} 适用但没有结论`)
      continue
    }
    if (!CHECK_RESULTS.includes(entry.result)) {
      failures.push(`检查项 ${id} 的 result 非法（pass/fail/not_applicable）`)
      continue
    }
    if (entry.result === 'not_applicable' && !isNonEmptyString(entry.reason)) {
      failures.push(`检查项 ${id} result=not_applicable 但缺理由`)
    }
    if (entry.result === 'fail' && !isNonEmptyString(entry.reason)) {
      failures.push(`检查项 ${id} result=fail 必须写清问题`)
    }
  }
  const extra = results.filter((r) => !applicable.includes(r.id))
  for (const r of extra) {
    if (!isNonEmptyString(r.id)) failures.push('checklist[] 存在无 id 的条目')
  }
  return result('C15', {
    passed: failures.length === 0,
    failures,
    vacuous: applicable.length === 0,
    evidence: { applicable: applicable.length, reported: results.length },
  })
}

/** C16：批次模式下触点重叠的 US 已在 ART-04 登记。 */
export function checkC16(art, { portfolio = null } = {}) {
  const imp = art['ART-30']
  if (!imp) return result('C16', { passed: false, failures: ['ART-30 缺失'] })
  const conflicts = asArray(imp.conflicts).filter((c) => c.type === 'cross_us')
  if (conflicts.length === 0) return result('C16', { passed: true, vacuous: true })
  if (!portfolio) {
    return result('C16', { passed: false, failures: [`存在 ${conflicts.length} 个 cross_us 冲突但没有 ART-04 批次清单`] })
  }
  const failures = []
  const claims = asArray(portfolio.claims)
  const byUs = new Map(claims.map((c) => [c.us_id, c]))
  for (const conflict of conflicts) {
    for (const usId of asArray(conflict.us_ids)) {
      const claim = byUs.get(usId)
      if (!claim) {
        failures.push(`${conflict.id} 涉及 ${usId}，但 ART-04.claims 未登记该 US`)
        continue
      }
      const linked = [...asArray(claim.depends_on), ...asArray(claim.conflicts_with)].length > 0
      if (!linked) failures.push(`${conflict.id} 涉及 ${usId}，但 ART-04 未用 depends_on 或 conflicts_with 处理`)
      if (claim.status === 'PROVISIONAL' && !isNonEmptyString(claim.note)) {
        failures.push(`ART-04 中 ${usId} 为 PROVISIONAL 但缺 note`)
      }
    }
  }
  return result('C16', { passed: failures.length === 0, failures })
}

/**
 * C18（已退役）：双产物一致性。
 *
 * 原判定是「渲染件的 source_hash 等于事实源的 content_hash」，用来抓「有人手改了
 * Markdown」。v2 精简后人读视图（ART-11/21/31/41/51）不再是版本化产物：
 * 它们由 `verify.mjs --render` 从事实源现取现生成，产物目录里可有可无。
 * 既然没有 source_hash，就没有可比对的字段，这条规则失去判定对象。
 *
 * **编号保留、不复用**（编号纪律：一旦发布不得复用、不得改义）。它已从
 * `STAGE_PRE_GATE` 中移除，`CHECK_IMPL` 也不再登记，因此 verify 永不执行它。
 * 「手改马克down」这个风险并未消失，而是换了防线：视图不参与任何判定，
 * 改它不会影响机器结论，也不会被误读为「已批准」—— 判定只读事实源。
 */

/** C19：引用文档 status=ACTIVE 且 applicable_modules 与本 US 模块交集非空。 */
export function checkC19(art, { baseline = null, usModules = [] } = {}) {
  const docs = asArray(asObject(baseline).documentation?.docs)
  const cited = new Set()
  for (const id of ['ART-20', 'ART-25', 'ART-30', 'ART-40']) {
    const doc = art[id]
    if (!doc || Array.isArray(doc)) continue
    for (const { ref } of collectRefs(doc)) {
      if (/^SPEC-\d+/.test(ref)) cited.add(ref)
      if (/^docs\//.test(ref)) cited.add(ref)
    }
    for (const spec of asArray(asObject(doc).references)) cited.add(typeof spec === 'string' ? spec : spec.doc_id)
  }
  if (cited.size === 0) return result('C19', { passed: true, vacuous: true })

  const byId = new Map(docs.map((d) => [d.doc_id, d]))
  const byPath = new Map(docs.map((d) => [d.path, d]))
  const failures = []
  for (const ref of cited) {
    const spec = byId.get(ref) ?? byPath.get(ref)
    if (!spec) {
      failures.push(`引用了未纳入基线的文档 ${ref}：规范必须先进 ART-01`)
      continue
    }
    if (spec.status !== 'ACTIVE') failures.push(`${spec.doc_id} status=${spec.status}：只有 ACTIVE 可被引用`)
    if (!isNonEmptyString(spec.content_hash)) failures.push(`${spec.doc_id} 缺 content_hash：规范内容变化等同基线变化`)
    if (!isNonEmptyString(spec.path)) failures.push(`${spec.doc_id} 缺 path`)
    if (usModules.length > 0) {
      const overlap = asArray(spec.applicable_modules).filter((m) => usModules.includes(m))
      if (overlap.length === 0) {
        failures.push(`${spec.doc_id} 的 applicable_modules 与本 US 模块无交集：跨模块引用需在证据里说明理由`)
      }
    }
  }
  return result('C19', { passed: failures.length === 0, failures, evidence: { cited: [...cited] } })
}


// ── V6 新增：C21–C29（业务侧 / 外部侧 / AC / 问题文档 / 基线 / 派发）─────────

/** 判断值是否为非空（字符串/数字/布尔/非空对象或数组）。 */
function isPresent(v) {
  if (typeof v === 'string') return v.trim() !== ''
  if (typeof v === 'number' || typeof v === 'boolean') return true
  if (Array.isArray(v)) return v.length > 0
  if (v && typeof v === 'object') return Object.keys(v).length > 0
  return false
}

/** C21：六维度敏感性裁决逐点完成（§8.9）。 */
export function checkC21(art) {
  const imp = art['ART-30']
  if (!imp) return result('C21', { passed: false, failures: ['ART-30 缺失'] })
  const mandatory = asArray(imp.impacts).filter((i) => i.impact_type === 'mandatory')
  if (mandatory.length === 0) return result('C21', { passed: true, vacuous: true })
  const failures = []
  for (const impact of mandatory) {
    const id = impact.id ?? '(无 id)'
    const sensitivity = impact.sensitivity
    if (!sensitivity || typeof sensitivity !== 'object' || Array.isArray(sensitivity)) {
      failures.push(`${id} 是 mandatory 但 sensitivity 缺失：mandatory 触点必须逐点完成六维度敏感性裁决`)
      continue
    }
    for (const dim of SENSITIVITY_DIMENSIONS) {
      if (typeof sensitivity[dim] !== 'boolean') {
        failures.push(`${id}.sensitivity.${dim} 缺失或不是布尔值：六维度必须全部给出布尔值`)
        continue
      }
      if (sensitivity[dim] === false) {
        const reason = asObject(sensitivity.insensitive_reason)[dim]
        if (!isNonEmptyString(reason)) {
          failures.push(`${id}.sensitivity.${dim}=false 但缺 insensitive_reason.${dim}：允许判不敏感，但必须写清为什么`)
        }
      }
    }
    if (!SENSITIVITY_VERDICTS.includes(sensitivity.verdict)) {
      failures.push(`${id}.sensitivity.verdict 缺失或非法（取值 ${SENSITIVITY_VERDICTS.join('/')}）`)
    } else if (sensitivity.verdict === 'unknown') {
      const gap = asObject(impact.evidence_gap)
      if (Object.keys(gap).length === 0) failures.push(`${id}.sensitivity.verdict=unknown 必须挂 evidence_gap 四要素`)
      else for (const f of EVIDENCE_GAP_FIELDS) if (!isNonEmptyString(gap[f])) failures.push(`${id}.sensitivity.verdict=unknown 的 evidence_gap 缺 ${f}`)
    }
  }
  return result('C21', { passed: failures.length === 0, failures, evidence: { mandatory: mandatory.length } })
}

/** C22：外部 actor 已登记且与平台快照核对（§8.7）。 */
export function checkC22(art) {
  const imp = art['ART-30']
  if (!imp) return result('C22', { passed: false, failures: ['ART-30 缺失'] })
  const actors = asArray(imp.external_actors)
  const failures = []
  for (const actor of actors) {
    const id = actor.id ?? '(无 id)'
    if (!isNonEmptyString(actor.id)) failures.push('external_actors[] 存在无 id 的条目')
    if (!EXTERNAL_ACTOR_KINDS.includes(actor.kind)) failures.push(`${id} 的 kind 缺失或非法（取值 ${EXTERNAL_ACTOR_KINDS.join('/')}）`)
    for (const field of ['reference', 'owner', 'freq', 'evidence_type']) {
      if (!isNonEmptyString(actor[field])) failures.push(`${id} 缺必填字段 ${field}`)
    }
    if (isNonEmptyString(actor.evidence_type) && !EVIDENCE_TYPES.includes(actor.evidence_type)) {
      failures.push(`${id} 的 evidence_type=${actor.evidence_type} 非法（取值 ${EVIDENCE_TYPES.join('/')}）`)
    }
    if (actor.evidence_type === 'contract_declared') {
      if (actor.verified !== true) failures.push(`${id} evidence_type=contract_declared 但 verified 不为 true：必须与平台快照核对`)
      if (!isNonEmptyString(actor.snapshot_ref)) failures.push(`${id} evidence_type=contract_declared 但缺 snapshot_ref：没有快照就只是自述`)
    }
  }
  const coverage = asObject(imp.external_coverage)
  if (coverage.complete === false) {
    if (asArray(imp.unmodeled).length === 0) {
      failures.push('external_coverage.complete=false 但 unmodeled[] 为空：外部覆盖不完整必须在 unmodeled[] 有对应条目')
    }
  }
  return result('C22', { passed: failures.length === 0, failures, vacuous: actors.length === 0 && coverage.complete !== false, evidence: { actors: actors.length } })
}

/** C23：数据契约已登记且口径唯一（§8.8）。 */
export function checkC23(art) {
  const imp = art['ART-30']
  if (!imp) return result('C23', { passed: false, failures: ['ART-30 缺失'] })
  const failures = []
  const contracts = asArray(imp.data_contracts)
  const byId = new Map()
  const seenField = new Map()
  for (const dc of contracts) {
    const id = dc.id ?? '(无 id)'
    if (!isNonEmptyString(dc.id)) failures.push('data_contracts[] 存在无 id 的条目')
    for (const field of ['table', 'field', 'semantic']) {
      if (!isNonEmptyString(dc[field])) failures.push(`${id} 缺必填字段 ${field}`)
    }
    if (!CONTRACT_KINDS.includes(dc.contract)) failures.push(`${id} 的 contract 缺失或非法（internal/external）`)
    if (isNonEmptyString(dc.id)) byId.set(dc.id, dc)
    if (isNonEmptyString(dc.table) && isNonEmptyString(dc.field) && isNonEmptyString(dc.semantic)) {
      const key = `${dc.table}.${dc.field}`
      if (seenField.has(key) && seenField.get(key) !== dc.semantic) {
        failures.push(`${key} 存在两个冲突的 semantic 声明：同一字段不得两套口径同时写`)
      } else {
        seenField.set(key, dc.semantic)
      }
    }
  }

  const impacts = asArray(imp.impacts)
  for (const impact of impacts) {
    for (const ref of asArray(impact.data_contract_refs)) {
      if (!byId.has(ref)) failures.push(`${impact.id ?? '(无 id)'} 的 data_contract_refs 指向不存在的 ${ref}`)
    }
  }

  const cs = asObject(imp.change_semantics)
  const entity = isNonEmptyString(cs.entity) ? cs.entity : null
  let entityContract = null
  if (entity && entity.includes('.')) {
    const [table, field] = entity.split('.')
    const found = contracts.find((dc) => dc.table === table && dc.field === field)
    if (!found) failures.push(`change_semantics.entity=${entity} 未在 data_contracts[] 登记：被变更触及语义的 表.字段 必须有契约`)
    else entityContract = found
  }

  const touched = new Set()
  if (entityContract) touched.add(entityContract.id ?? `${entityContract.table}.${entityContract.field}`)
  for (const impact of impacts) {
    if (impact.impact_type === 'read_only') continue
    for (const ref of asArray(impact.data_contract_refs)) {
      const dc = byId.get(ref)
      if (dc) touched.add(dc.id ?? `${dc.table}.${dc.field}`)
    }
  }
  for (const dc of contracts) {
    const key = dc.id ?? `${dc.table}.${dc.field}`
    if (dc.contract !== 'external' || !touched.has(key)) continue
    const semanticChanged = entityContract === dc || (isNonEmptyString(cs.before) && isNonEmptyString(cs.after) && cs.before !== cs.after)
    if (!semanticChanged) continue
    const policy = `${dc.change_policy ?? ''} ${cs.add_only_alternative ?? ''} ${dc.semantic_change_waiver ?? ''} ${cs.semantic_change_waiver ?? ''}`
    const hasAddOnly = /add_only|add-only|add\s*only|只允许新增|只新增/i.test(policy) || isPresent(cs.add_only_alternative) || isPresent(dc.semantic_change_waiver) || isPresent(cs.semantic_change_waiver)
    if (!hasAddOnly) {
      failures.push(`external 字段 ${dc.table}.${dc.field} 语义改变但未处置：必须有 change_policy=add_only 的替代方案或 semantic_change_waiver`)
    }
  }
  return result('C23', { passed: failures.length === 0, failures, vacuous: contracts.length === 0 && impacts.length === 0 })
}

/** C24：未建模影响源显式暴露（§8.10）。 */
export function checkC24(art) {
  const imp = art['ART-30']
  if (!imp) return result('C24', { passed: false, failures: ['ART-30 缺失'] })
  if (!Object.prototype.hasOwnProperty.call(imp, 'unmodeled') || !Array.isArray(imp.unmodeled)) {
    return result('C24', { passed: false, failures: ['ART-30.unmodeled[] 必须存在（允许为空数组）：盲区必须显式暴露，不得用缺失字段表示没有盲区'] })
  }
  const failures = []
  const list = imp.unmodeled
  for (const item of list) {
    const id = item.id ?? '(无 id)'
    if (!UNMODELED_KINDS.includes(item.kind)) failures.push(`${id}.kind 缺失或非法（取值 ${UNMODELED_KINDS.join('/')}）`)
    for (const field of ['what', 'why_unavailable', 'impact_if_wrong']) {
      if (!isNonEmptyString(item[field])) failures.push(`${id} 缺必填字段 ${field}`)
    }
  }
  const check = asObject(imp.unmodeled_check)
  if (Object.keys(check).length > 0) {
    for (const kind of UNMODELED_CHECK_KINDS) {
      const entry = asObject(check[kind])
      if (entry.checked !== true) failures.push(`unmodeled_check.${kind} 未 checked=true：四类影响源必须逐类过检查清单`)
      if (entry.hit === true && !isNonEmptyString(entry.ref)) failures.push(`unmodeled_check.${kind} hit=true 但缺 ref：命中必须指向 unmodeled[] 条目`)
    }
  }
  const pendingHuman = list.length > 0 ? [`未建模/未确认的影响源：${list.length} 个（ART-31 首屏与 G2 审批页必须渲染）`] : []
  return result('C24', { passed: failures.length === 0, failures, pendingHuman, evidence: { unmodeled: list.length } })
}

/** C25：AC→测试落点闭合 + TDD 顺序（§9.5）。 */
export function checkC25(art) {
  const design = art['ART-40']
  const acDoc = art['ART-25']
  if (!design) return result('C25', { passed: false, failures: ['ART-40 缺失'] })
  if (!acDoc) return result('C25', { passed: false, failures: ['ART-25 缺失'] })
  const failures = []
  const acs = asArray(acDoc.acceptance_criteria)
  const acById = new Map(acs.map((a) => [a.id, a]))
  const fileChanges = asArray(design.file_changes)
  const testFiles = fileChanges.filter((f) => f.kind === 'test')
  const mapping = asArray(design.ac_test_mapping)

  for (const ac of acs) {
    if (ac.automatable !== true) continue
    const covered = testFiles.some((f) => asArray(f.ac_refs).includes(ac.id))
    if (!covered) failures.push(`${ac.id} automatable=true 但没有 file_changes[kind=test].ac_refs 覆盖的测试落点`)
    if (!mapping.some((m) => m.ac_id === ac.id)) failures.push(`${ac.id} automatable=true 但没有 ac_test_mapping[] 条目：AC→测试落点必须闭合`)
  }
  for (const f of testFiles) {
    if (asArray(f.ac_refs).length === 0) failures.push(`测试文件变更 ${f.path ?? '(无 path)'} 缺 ac_refs：测试必须挂验收依据`)
  }
  for (const m of mapping) {
    if (!acById.has(m.ac_id)) failures.push(`ac_test_mapping 的 ac_id=${m.ac_id ?? '(空)'} 不存在于 ART-25`)
    if (!['full', 'partial', 'none'].includes(m.coverage)) failures.push(`ac_test_mapping[${m.ac_id ?? '?'}] 的 coverage 非法（full/partial/none）`)
    if (['partial', 'none'].includes(m.coverage) && !isNonEmptyString(m.note)) {
      failures.push(`ac_test_mapping[${m.ac_id ?? '?'}] coverage=${m.coverage} 必须写 note`)
    }
  }

  // file_changes seq 连续无重复（§9.11 退出条件）
  const seqs = fileChanges.map((f) => f.seq)
  if (fileChanges.length > 0) {
    if (seqs.some((s) => !Number.isInteger(s) || s < 1)) failures.push('file_changes[].seq 必须是从 1 开始的正整数')
    else {
      const unique = new Set(seqs)
      if (unique.size !== seqs.length) failures.push('file_changes[].seq 存在重复')
      const sorted = [...unique].sort((a, b) => a - b)
      for (let i = 0; i < sorted.length; i += 1) {
        if (sorted[i] !== i + 1) { failures.push(`file_changes[].seq 不连续：期望 1..${sorted.length}，实际 ${sorted.join(',')}`); break }
      }
    }
  }

  const designs = asArray(design.designs)
  for (const d of designs) {
    const related = fileChanges.filter((f) => asArray(f.design_refs).includes(d.id))
    const tests = related.filter((f) => f.kind === 'test' && Number.isInteger(f.seq))
    const prods = related.filter((f) => f.kind === 'production' && Number.isInteger(f.seq))
    if (tests.length === 0 || prods.length === 0) continue
    const testSeq = Math.min(...tests.map((f) => f.seq))
    const prodSeq = Math.min(...prods.map((f) => f.seq))
    if (!(testSeq < prodSeq)) {
      failures.push(`${d.id} 的测试变更最小 seq=${testSeq} 不早于首个生产变更 seq=${prodSeq}：先写失败测试，后写实现（TDD）`)
    }
  }
  return result('C25', { passed: failures.length === 0, failures, vacuous: acs.length === 0, evidence: { automatable: acs.filter((a) => a.automatable === true).length, testFiles: testFiles.length } })
}

/** C26：AC 可测试性（§6.5）。 */
export function checkC26(art) {
  const acDoc = art['ART-25']
  if (!acDoc) return result('C26', { passed: false, failures: ['ART-25 缺失'] })
  const acs = asArray(acDoc.acceptance_criteria)
  const failures = []
  if (acs.length === 0) return result('C26', { passed: true, vacuous: true })
  for (const ac of acs) {
    const id = ac.id ?? '(无 id)'
    if (!isNonEmptyString(ac.id) || !/^AC-\d{3}$/.test(ac.id)) failures.push(`${id} 的 id 缺失或不符合 AC-\\d{3} 格式`)
    if (!isNonEmptyString(ac.title)) failures.push(`${id} 缺 title`)
    if (asArray(ac.rule_ids).length === 0) failures.push(`${id} 缺 rule_ids：每条 AC 必须挂业务规则`)
    if (!AC_LEVELS.includes(ac.level)) failures.push(`${id} 的 level 缺失或非法（unit/integration/contract）`)
    if (asArray(ac.preconditions).length === 0) failures.push(`${id} 缺 preconditions[]：每个前置条件必须是一行可 setup 的事实`)
    if (asArray(ac.steps).length === 0) failures.push(`${id} 缺 steps[]：每个 step 是一次被测调用`)
    const then = asArray(ac.then)
    if (then.length === 0) failures.push(`${id} 缺 then[]：AC 必须能被翻译成断言`)
    for (const [i, t] of then.entries()) {
      if (!ASSERTION_KINDS.includes(t.assertion_kind)) {
        failures.push(`${id}.then[${i}].assertion_kind 缺失或非法（取值 ${ASSERTION_KINDS.join('/')}）`)
      }
      if (!isPresent(t.expected)) failures.push(`${id}.then[${i}] 缺 expected：断言必须有可判定的期望值`)
    }
    if (ac.automatable === true) {
      const hint = asObject(ac.test_hint)
      for (const field of ['class', 'method', 'framework']) {
        if (!isNonEmptyString(hint[field])) failures.push(`${id} automatable=true 但 test_hint.${field} 缺失`)
      }
    } else if (ac.automatable === false) {
      if (!isNonEmptyString(ac.non_automatable_reason)) failures.push(`${id} automatable=false 必须写 non_automatable_reason`)
      if (!isPresent(ac.manual_verification)) failures.push(`${id} automatable=false 必须写 manual_verification（谁/环境/看什么/什么算通过）`)
    } else {
      failures.push(`${id} 缺 automatable 布尔字段`)
    }
    if (ac.uncertainty !== undefined && ac.uncertainty !== null) {
      if (typeof ac.uncertainty !== 'object' || Array.isArray(ac.uncertainty)) {
        failures.push(`${id}.uncertainty 必须是对象或 null`)
      } else {
        if (!isNonEmptyString(ac.uncertainty.reason)) failures.push(`${id}.uncertainty 必须写 reason`)
        if (!isNonEmptyString(ac.uncertainty.renders_to)) failures.push(`${id}.uncertainty 必须用 renders_to 关联一条 OQ/ART-26 条目`)
        if (ac.decision_status === 'confirmed' || ac.confirmed === true) failures.push(`${id} 有 uncertainty 不得标 confirmed`)
      }
    }
  }
  // 资金、权限、租户三类规则强制要求至少一条负向 AC（§6.5.5）
  const req = asObject(art['ART-20'])
  for (const rule of asArray(req.rules)) {
    if (!['billing', 'permission', 'tenant'].includes(rule.category)) continue
    if (rule.decision_status === 'rejected') continue
    const related = acs.filter((ac) => asArray(ac.rule_ids).includes(rule.id))
    const negative = related.some((ac) => {
      const first = asArray(ac.then)[0] ?? {}
      if (first.assertion_kind === 'exception' || first.assertion_kind === 'http_status') return true
      return /拒绝|报错|失败|抛出|不得|禁止|拦截|DENY|REJECT|FORBIDDEN|NOT_|INVALID|ERROR|THROW/i.test(String(first.expected ?? ''))
    })
    if (!negative) failures.push(`${rule.id}（category=${rule.category}）缺少负向 AC：资金、权限、租户三类规则至少一条负向 AC（exception/http_status 或拒绝语义）`)
  }
  return result('C26', { passed: failures.length === 0, failures, evidence: { acs: acs.length } })
}

/** C27：问题文档闭环（G1 前置，§2.5.3）。 */
export function checkC27(art) {
  const manifest = asObject(art['ART-00'])
  const questions = collectQuestions(art)
  const failures = []
  const answers = asArray(manifest.answers)
  const deferred = asArray(asObject(art['ART-20']).deferred)
  for (const q of questions) {
    if (q.blocking && !q.answered) {
      failures.push(`${q.q_id}（${q.source_type}${q.source_id ? ` ${q.source_id}` : ''}）是阻断项但没有 ART-00.answers[] 中的有效答复`)
      continue
    }
    if (q.answered) {
      if (!isNonEmptyString(q.answered_by)) failures.push(`${q.q_id} 的答复缺 answered_by：答复必须落到人`)
      if (!isNonEmptyString(q.answered_at)) failures.push(`${q.q_id} 的答复缺 answered_at`)
    }
    if (!q.blocking && !q.answered) {
      const d = q.deferred ?? deferred.find((x) => [q.source_id, q.q_id].some((k) => k && (x.source_id === k || x.q_id === k || x.item === k || x.ref === k || x.id === k)))
      if (!d) failures.push(`${q.q_id}（非阻断）未答复且未在 deferred[] 登记责任人与期限`)
      else {
        if (!isNonEmptyString(d.owner)) failures.push(`${q.q_id} 的 deferred[] 缺 owner：没有责任人的延期不算延期`)
        if (!isNonEmptyString(d.due)) failures.push(`${q.q_id} 的 deferred[] 缺 due：必须写期限`)
      }
    }
  }
  for (const [i, a] of answers.entries()) {
    if (!isNonEmptyString(a.q_id)) failures.push(`answers[${i}] 缺 q_id`)
    if (!isNonEmptyString(a.answer)) failures.push(`answers[${i}]（${a.q_id ?? '?'}）的 answer 为空：未回复不算答复`)
    if (!isNonEmptyString(a.answered_by)) failures.push(`answers[${i}]（${a.q_id ?? '?'}）缺 answered_by`)
    if (!isNonEmptyString(a.answered_at)) failures.push(`answers[${i}]（${a.q_id ?? '?'}）缺 answered_at`)
  }
  return result('C27', { passed: failures.length === 0, failures, vacuous: questions.length === 0, evidence: { questions: questions.length, blocking: questions.filter((q) => q.blocking).length, answered: questions.filter((q) => q.answered).length } })
}

/** C28：需求基线冻结一致（B0 / WF2 入口，§7.6）。 */
export function checkC28(art, { usRoot = '', manifest = null } = {}) {
  const art05 = art['ART-05']
  if (!art05) return result('C28', { passed: false, failures: ['ART-05 缺失：需求基线未冻结'] })
  const failures = []
  if (art05.passed !== true) failures.push('ART-05.passed 不为 true：冻结未通过不得继续消费')
  const baselineId = art05.baseline_id
  if (!isNonEmptyString(baselineId)) failures.push('ART-05 缺 baseline_id')
  for (const id of ['ART-20', 'ART-25']) {
    const doc = asObject(art[id])
    const bid = doc.baseline_id ?? asObject(doc.artifact).baseline_id
    if (!isNonEmptyString(bid)) failures.push(`${id} 缺 baseline_id`)
    else if (isNonEmptyString(baselineId) && bid !== baselineId) failures.push(`${id}.baseline_id=${bid} 与 ART-05 的 ${baselineId} 不一致`)
  }
  const inputs = asArray(art05.inputs)
  if (inputs.length === 0) failures.push('ART-05.inputs[] 为空：冻结清单缺失')
  const m = manifest ?? asObject(art['ART-00'])
  for (const input of inputs) {
    const label = input.artifact ?? input.path ?? '(未登记)'
    if (!isNonEmptyString(input.path)) { failures.push(`${label} 缺 path`); continue }
    if (!isNonEmptyString(input.content_hash)) { failures.push(`${label} 缺 content_hash`); continue }
    let actual = null
    if (input.artifact === 'SPEC-SET' || String(input.path).includes('docs/spec')) {
      actual = specSetHashOf(asObject(asObject(art['ART-01']).documentation).docs)
    } else if (String(input.path).includes('#approvals.G1') || String(input.artifact ?? '').includes('approvals.G1')) {
      actual = approvalHashOf(asObject(m.approvals).G1)
    } else if (usRoot) {
      actual = freezeHashOfPath(usRoot, input.path)
    }
    if (actual === null) {
      if (usRoot) failures.push(`${label} 的 path 不存在：${input.path}`)
      else failures.push(`${label} 无法复算哈希（缺 usRoot）`)
    } else if (actual !== input.content_hash) {
      failures.push(`${label}（${input.path}）哈希不符：声明 ${input.content_hash}，实算 ${actual} —— 冻结后被改动`)
    }
  }
  const g1Hash = art05.g1_approval_hash ?? asObject(art05.g1_approval).approval_hash ?? null
  const manifestHash = asObject(asObject(m.approvals).G1).prev_approval_hash ?? null
  if (g1Hash !== manifestHash) {
    failures.push(`ART-05.g1_approval_hash=${g1Hash ?? 'null'} 与 approvals.G1.prev_approval_hash=${manifestHash ?? 'null'} 不衔接：冻结基线必须对应这次 G1 审批`)
  }
  if (asObject(m.approvals).G1?.status !== 'APPROVED') failures.push('approvals.G1 不是 APPROVED：未通过 G1 的基线不得冻结')
  return result('C28', { passed: failures.length === 0, failures, evidence: { baseline_id: baselineId ?? null, inputs: inputs.length } })
}

/** C29：派发合规（§2.11.5）。 */
export function checkC29(art) {
  const manifest = asObject(art['ART-00'])
  const dispatches = asArray(manifest.dispatches)
  if (dispatches.length === 0) {
    return result('C29', { passed: true, vacuous: true, pendingHuman: ['dispatches[] 为空：若本 US 尚无派发则属空集通过（已标记 vacuous）'] })
  }
  const failures = []
  const perStage = {}
  for (const [i, d] of dispatches.entries()) {
    const label = d.id ?? `dispatches[${i}]`
    if (!DISPATCH_ROLES.includes(d.role)) failures.push(`${label} 的 role=${JSON.stringify(d.role)} 不在白名单 {A1,A2,A3,A4,A5}：只有专业角色可被派发`)
    if (!DISPATCH_PURPOSES.includes(d.purpose)) failures.push(`${label} 的 purpose 缺失或非法（produce/revise/merge）`)
    if (d.purpose === 'merge' && !['A3', 'A4'].includes(d.role)) {
      failures.push(`${label} purpose=merge 但 role=${d.role}：merge 仅 A3 整合者与 A4 整合实例可用`)
    }
    if (!isNonEmptyString(d.stage)) failures.push(`${label} 缺 stage`)
    else perStage[d.stage] = (perStage[d.stage] ?? 0) + 1
  }
  const degradations = asArray(manifest.degradations)
  const hasDegradation = (pred) => degradations.some((x) => pred(x))
  let over = false
  for (const [stage, count] of Object.entries(perStage)) {
    const limit = DISPATCH_BUDGET[stage]
    if (limit === undefined) {
      failures.push(`dispatches[] 出现未登记阶段 ${stage}（预算表只有 ${Object.keys(DISPATCH_BUDGET).join('/')}）`)
      continue
    }
    if (count > limit) {
      over = true
      failures.push(`阶段 ${stage} 派发 ${count} 次超过预算 ${limit}`)
      if (!hasDegradation((x) => (x.kind === 'instance_merged' || x.kind === 'budget_trimmed') && (x.stage === stage || asArray(x.stages).includes(stage)))) {
        failures.push(`阶段 ${stage} 超预算但没有 degradations[].instance_merged / budget_trimmed 留痕`)
      }
    }
  }
  if (dispatches.length > DISPATCH_BUDGET_PER_US) {
    over = true
    failures.push(`单 US 派发 ${dispatches.length} 次超过总预算 ${DISPATCH_BUDGET_PER_US}`)
    if (!hasDegradation((x) => x.kind === 'budget_trimmed')) failures.push('单 US 总预算超限但没有 degradations[].budget_trimmed 留痕')
  }
  const pendingHuman = over ? ['派发预算超限：请确认降级留痕可接受（§2.11.4）'] : []
  return result('C29', { passed: failures.length === 0, failures, pendingHuman, evidence: { dispatches: dispatches.length, per_stage: perStage } })
}

/** A5 AC 可验证性复核（§10.4 / §10.8，非 C 规则的自检项）。 */
export function checkA5AcVerification(art) {
  const review = art['ART-50']
  if (!review) return { id: 'A5-AC', passed: false, failures: ['ART-50 缺失'], pendingHuman: [], vacuous: false }
  const acDoc = asObject(art['ART-25'])
  const automatable = asArray(acDoc.acceptance_criteria).filter((a) => a.automatable === true)
  const av = asArray(review.ac_verification)
  const failures = []
  const byId = new Map(av.map((v) => [v.ac_id, v]))
  for (const ac of automatable) {
    if (!byId.has(ac.id)) failures.push(`ac_verification[] 未覆盖可自动化 AC ${ac.id}`)
  }
  for (const [i, v] of av.entries()) {
    if (!isNonEmptyString(v.ac_id)) failures.push(`ac_verification[${i}] 缺 ac_id`)
    if (!['pass', 'weak', 'wrong'].includes(v.verdict)) failures.push(`ac_verification[${i}]（${v.ac_id ?? '?'}）的 verdict 非法（pass/weak/wrong）`)
    if (v.verdict === 'wrong') failures.push(`ac_verification[${v.ac_id ?? '?'}] verdict=wrong：AC 断言写不出来或测试与 AC 不符，必须退还 A2/A4`)
    if (v.verdict === 'weak') failures.push(`ac_verification[${v.ac_id ?? '?'}] verdict=weak：非阻断问题，必须进入 G3 notes`)
  }
  return { id: 'A5-AC', passed: failures.length === 0, failures, pendingHuman: [], vacuous: automatable.length === 0 }
}

// ── 阶段入口 ─────────────────────────────────────────────────────────────────

/**
 * C 规则 → 实现函数的唯一映射。STAGE_PRE_GATE / TRANSITION_SWEEP（constants.mjs）
 * 决定「跑哪些」，本表决定「怎么跑」；两者都不复写对方的语义。
 * 强度 C（人工）的规则不在此表：它们由门禁审批人给结论。
 */
export const CHECK_IMPL = {
  C01: checkC01,
  C02: checkC02,
  C03: checkC03,
  C05: checkC05,
  C06: checkC06,
  C07: checkC07,
  C08: checkC08,
  C09: checkC09,
  C11: checkC11,
  C12: checkC12,
  C13: checkC13,
  C14: checkC14,
  C15: checkC15,
  C16: checkC16,
  C17: checkC17,
  C19: checkC19,
  C20: checkC20,
  C21: checkC21,
  C22: checkC22,
  C23: checkC23,
  C24: checkC24,
  C25: checkC25,
  C26: checkC26,
  C27: checkC27,
  C28: checkC28,
  C29: checkC29,
  // C18 已退役：人读视图不再版本化，无 source_hash 可比对。编号保留不复用，
  // 但它既不在 STAGE_PRE_GATE 也不在本表里，verify 永不执行。
  // C04 / C10 是 post_gate，见 gates.mjs（需要 manifest / approvals 才能判）
}

/**
 * 各阶段除 C 规则外的**自检附加项**（不是 C 规则编号，但属该阶段退出条件）。
 * 它们与 C 规则同轮报告，但不得冒充 C 规则进入 M1 统计。
 */
/**
 * 事实源哈希自洽（取代 C18 中「事实源被手改但未重算」那一半）。
 *
 * C18 退役时它原本还兼管一件事：如果 YAML 正文被手改却没重算 content_hash，
 * 就该报出来。这条风险不因视图降级而消失 —— 哈希登记仍在（ART-02 的版本审计、
 * 门禁哈希链都依赖它），所以单独留一个自检项把它接住。
 *
 * 只对**已写 content_hash** 的产物判：头里没有该字段说明走的是精简路径，不算缺陷。
 */
export function checkSourceHashes(art, { computedHashes = null } = {}) {
  const failures = []
  let checked = 0
  if (!computedHashes) return { id: 'SRC-HASH', passed: true, failures, vacuous: true, pendingHuman: [] }
  for (const [id, expected] of Object.entries(computedHashes)) {
    const doc = art[id]
    if (!doc || Array.isArray(doc)) continue
    const declared = asObject(asObject(doc).artifact).content_hash
    if (!isNonEmptyString(declared)) continue
    checked += 1
    if (declared !== expected) {
      failures.push(`${id} 的 content_hash 与实际内容不符：事实源被手工改过但未重算哈希`)
    }
  }
  return { id: 'SRC-HASH', passed: failures.length === 0, failures, vacuous: checked === 0, pendingHuman: [] }
}

export const STAGE_SELF_CHECKS = {
  A2: [checkBaselineBehaviorSeparated, checkSourceHashes],
  A3: [checkA3Evidence, checkA3Retrieval, checkA3Dimensions, checkA3Conflicts, checkSourceHashes],
  A4: [checkA4Scope, checkSourceHashes],
  A5: [checkA5Independence, checkA5AcVerification, checkSourceHashes],
}

/**
 * 跑一个阶段的机械校验，返回 VERIFY_SCHEMA。
 *
 * 执行范围 = 该阶段的 pre_gate 规则 + 状态迁移前的 sweep。
 * VERIFY_SCHEMA 不是专业正确性证明，也不是审批结论；stateAfterSuggested 恒为 null。
 */
export function verifyStage(stage, loaded, context = {}) {
  const { art, paths, usRoot } = loaded
  const results = []
  const seen = new Set()

  // 机械生成的覆盖矩阵：C17 的第二参数是矩阵本身，不是 context。
  let coverage = null
  if (stage === 'A4') coverage = buildCoverage(art)

  const run = (id) => {
    if (seen.has(id)) return
    seen.add(id)
    const fn = CHECK_IMPL[id]
    if (!fn) return
    // 三个规则的第二参数不是通用 context，必须显式构造：
    //   C15 —— 按阶段决定读哪份产物的 checklist
    //   C17 —— 第二参数是机械生成的覆盖矩阵
    let second
    if (id === 'C15') second = { stage, applicable: context.applicableChecks ?? [] }
    else if (id === 'C17') second = coverage
    else if (id === 'C25' || id === 'C26' || id === 'C27' || id === 'C29') second = { paths, usRoot, ...context }
    else second = { paths, usRoot, ...context }
    results.push(normalize(fn(art, second)))
  }

  for (const id of STAGE_PRE_GATE[stage] ?? []) run(id)
  for (const id of TRANSITION_SWEEP) run(id)
  if (context.portfolio) for (const id of BATCH_SWEEP) run(id)

  if (stage === 'A4') results.push(coverageResult(coverage))

  for (const fn of STAGE_SELF_CHECKS[stage] ?? []) results.push(normalize(fn(art, { paths, usRoot, ...context })))

  const checks = results.map((r) => ({
    id: r.id,
    passed: r.passed,
    strength: r.strength ?? 'A',
    vacuous: r.vacuous ?? false,
    failures: r.failures ?? [],
    pendingHuman: r.pendingHuman ?? [],
    evidence: r.evidence ?? null,
  }))
  const failures = checks.filter((c) => !c.passed)
  const pendingHuman = checks.flatMap((c) => c.pendingHuman)
  return {
    passed: failures.length === 0,
    stage,
    checks,
    failures: failures.flatMap((c) => c.failures.map((f) => `${c.id}: ${f}`)),
    pendingHuman,
    coverage,
    stateAfterSuggested: null, // 由 Workflow 的固定路由表决定，适配器不提状态迁移
  }
}

function coverageResult(coverage) {
  const missing = coverage.rows.filter((r) => r.status === 'Missing')
  return {
    id: 'ART-43',
    passed: true,
    strength: 'A',
    vacuous: coverage.rows.length === 0,
    failures: [],
    pendingHuman: missing.length > 0 ? [`ART-43 有 ${missing.length} 行 Missing，已写入 note 交 G3 裁决`] : [],
    evidence: { rows: coverage.rows.length, missing: missing.length },
  }
}

function normalize(r) {
  return { ...r, failures: r.failures ?? [], pendingHuman: r.pendingHuman ?? [], vacuous: r.vacuous ?? false }
}
