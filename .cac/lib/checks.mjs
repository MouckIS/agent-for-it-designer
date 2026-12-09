/**
 * C01–C20 规则引擎。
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

import { existsNonEmpty, listYamlFiles, readMarkdown, readYaml } from './artifacts.mjs'
import { asArray, asObject, isNonEmptyString } from './util.mjs'
import { BATCH_SWEEP, STAGE_PRE_GATE, TRANSITION_SWEEP } from './constants.mjs'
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
} from './constants.mjs'

/** 单条检查结果：{ id, passed, strength, vacuous?, failures[], pendingHuman[], evidence? } */
function result(id, { passed = true, failures = [], pendingHuman = [], vacuous = false, evidence = null }) {
  const spec = CHECKS[id]
  if (!spec) throw new Error(`未登记的 C 规则 ${id}：新增规则必须先在 constants.mjs 登记（编号接续）`)
  return { id, name: spec.name, strength: spec.strength, timing: spec.timing, passed: passed && failures.length === 0, failures, pendingHuman, vacuous, evidence }
}


/**
 * 载入一个 US 的全部产物。
 * 缺失的产物为 null —— 检查规则据此判「字段缺失」，而不是跳过该规则。
 */
export function loadUs(usRoot) {
  /** @type {Record<string, any>} */
  const art = {}
  /** @type {Record<string, string>} */
  const paths = {}
  for (const [id, spec] of Object.entries(ARTIFACTS)) {
    const path = `${usRoot}/${spec.dir}/${spec.file}`
    paths[id] = path
    if (spec.kind === 'yaml') art[id] = readYaml(path)
    else if (spec.kind === 'md') art[id] = readMarkdown(path)
    else if (spec.kind === 'yaml-dir') art[id] = listYamlFiles(path).map((p) => ({ path: p, doc: readYaml(p) }))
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
    if (asset.confidence === 'low') {
      // low 的识读卡不得被 A2 直接当 explicit 来源 —— 机械只能标记，由 A2/A5 遵守。
      failures.push(`${id} confidence=low：其内容不得被 A2 直接作为 explicit 来源，只能作 inferred 且 confirmation_required=true`)
    }
  }

  return result('C14', { passed: failures.length === 0, failures, vacuous: assets.length === 0 })
}

// ── A2：需求澄清 ─────────────────────────────────────────────────────────────

/** C01：每条非 rejected 规则都被某个 AC 覆盖。 */
export function checkC01(art) {
  const req = art['ART-20']
  if (!req) return result('C01', { passed: false, failures: ['ART-20 缺失'] })
  const rules = asArray(req.rules)
  const acs = asArray(req.acceptance_criteria)
  if (rules.length === 0) return result('C01', { passed: true, vacuous: true })
  const covered = new Set()
  for (const ac of acs) for (const id of asArray(ac.rule_ids)) covered.add(id)
  const failures = []
  for (const rule of rules) {
    if (rule.decision_status === 'rejected') continue
    if (!covered.has(rule.id)) failures.push(`${rule.id} 没有被任何 acceptance_criteria[].rule_ids 覆盖`)
  }
  return result('C01', { passed: failures.length === 0, failures, evidence: { rules: rules.length, acs: acs.length } })
}

/** C02：推断不得被当成已确认需求。 */
export function checkC02(art) {
  const req = art['ART-20']
  if (!req) return result('C02', { passed: false, failures: ['ART-20 缺失'] })
  const decisions = art['ART-22']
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
  const ruleIds = new Set(asArray(asObject(req).rules).map((r) => r.id))
  const acIds = new Set(asArray(asObject(req).acceptance_criteria).map((a) => a.id))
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
        if (!isNonEmptyString(ev[field])) failures.push(`${impact.id}.evidence[${i}] type=${ev.type} 缺必填字段 ${field}`)
      }
      if (ev.type === 'graph_proven') {
        pendingHuman.push(`${impact.id} 的 graph_proven 必须已被静态代码复核过（分析七步的第 3 步）：${ev.reference ?? ''}`)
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

/** 分析七步的第 3 步（静态复核）不可跳过；检索模式降级必须登记。 */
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
      failures.push(`retrieval.stats.${step} 未记录：七步顺序不可颠倒、不可跳过`)
    }
  }
  // 横向六类检查：防漏，历史事故高发区
  const horizontal = asObject(stats.horizontal)
  for (const kind of A3_HORIZONTAL_KINDS) {
    if (horizontal[kind] === undefined) failures.push(`retrieval.stats.horizontal.${kind} 未记录：六类横向检查必须逐项留痕`)
  }
  return { id: 'A3-RETRIEVAL', passed: failures.length === 0, failures, pendingHuman }
}

/**
 * A3 维度拆分校验：防止「四个维度并行后，顶层一个 true 掩盖某一维没做」。
 *
 * 这是拆分后最关键的一道闸。并行前 A3 是一个主体，七步留痕天然是它自己的；
 * 拆成 D1–D4 之后，顶层 `static_reviewed: true`、`horizontal.api: 3` 这类聚合值
 * 只要由整合者「汇总」出来，就能把「D3 根本没跑」洗成通过。所以这里**逐维度复算，
 * 不信顶层自述**：横向六类计数从 `impacts[].horizontal_kinds` 重算，不读整合者写的数。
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
    failures.push(`retrieval.analysis_mode 缺失或非法（取值 ${A3_ANALYSIS_MODES.join('/')}）：A3 是单实例还是四维度拆分必须显式声明`)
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
        failures.push(`${impact.id} 标了 horizontal_kinds 含 ${kind}，但 dimensions 不含其归属维度 ${owner}：横向六类归属唯一`)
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
      failures.push('retrieval.analysis_mode=single 必须写 single_mode_reason：为什么本次不拆四维度（默认应拆，单实例是显式降级）')
    } else {
      pendingHuman.push(`A3 以单实例模式跑完（理由：${retrieval.single_mode_reason}）：G2 需确认四维度盲区是否可接受`)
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
      failures.push(`retrieval.dimensions.${id}（${spec.name}）缺失：四维度缺一即整类影响未分析`)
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
      failures.push(`retrieval.dimensions.${id}.horizontal 含非本维度归属的类别 ${foreign.join(', ')}：横向六类归属唯一，重复计数会让顶层失真`)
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

/** C06：每个 DESIGN 被 ADR 覆盖；需要迁移时必须存在 ADR。 */
export function checkC06(art) {
  const design = art['ART-40']
  if (!design) return result('C06', { passed: false, failures: ['ART-40 缺失'] })
  const adrs = asArray(art['ART-42']).map((x) => x.doc).filter(Boolean)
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
  const adrs = asArray(art['ART-42']).map((x) => x.doc).filter(Boolean)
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
  for (const ac of asArray(req.acceptance_criteria)) emit(ac.id, 'AC')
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

/** section 必须能在 ART-41 中定位（C17）。 */
function sectionOf(design) {
  const anchor = isNonEmptyString(design.section) ? design.section : design.id
  return `${design.id}（ART-41 §${anchor}）`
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
    ...asArray(req.acceptance_criteria).map((a) => a.id),
    ...asArray(imp.impacts).map((i) => i.id),
  ])
  const designIds = new Set(asArray(design.designs).map((d) => d.id))
  const art41 = asObject(art['ART-41']).text ?? ''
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
      } else if (art41 && !art41.includes(row.design_id)) {
        failures.push(`行 ${label} 的 section 声称在 ART-41，但 ART-41 中找不到 ${row.design_id}`)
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

// ── 跨阶段：C09 / C12 / C15 / C16 / C18 / C19 ────────────────────────────────

/** C09：A2–A5 的 *_ref 与当前上游版本一致；*_text 类重渲染可豁免。 */
export function checkC09(art) {
  const failures = []
  const current = new Map()
  for (const [id, doc] of Object.entries(art)) {
    const bundle = asObject(doc).bundle_id ?? asObject(asObject(doc).artifact).bundle_id
    const version = asObject(doc).version ?? asObject(asObject(doc).artifact).version
    if (isNonEmptyString(bundle) && Number.isInteger(version)) current.set(bundle, version)
  }

  for (const id of ['ART-20', 'ART-30', 'ART-40', 'ART-50']) {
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

  // bundle 内所有文件版本必须相同
  const byBundle = new Map()
  for (const id of ['ART-10', 'ART-11', 'ART-20', 'ART-21', 'ART-22', 'ART-30', 'ART-31', 'ART-32', 'ART-40', 'ART-41', 'ART-44', 'ART-50', 'ART-51', 'ART-52']) {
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

/** C12：baseline_id 一致；final 下基线有效。 */
export function checkC12(art, { runMode = 'draft', baselineValid = true } = {}) {
  const failures = []
  const ids = new Set()
  for (const id of ['ART-10', 'ART-20', 'ART-30', 'ART-40', 'ART-50']) {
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
  if (runMode === 'final' && !baselineValid) failures.push('run_mode=final 但基线无效（知识层/工作树/图谱与 base_commit 不一致）：不得推进')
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
 * C18：双产物一致。
 *   render.version == source.version
 *   render.source_hash == source.content_hash
 *   render.artifact.id == source.artifact.id
 * render_revision 不参与。
 */
export function checkC18(art, { computedHashes = null } = {}) {
  const PAIRS = [
    ['ART-10', 'ART-11'],
    ['ART-20', 'ART-21'],
    ['ART-30', 'ART-31'],
    ['ART-40', 'ART-41'],
    ['ART-50', 'ART-51'],
  ]
  const failures = []
  let checked = 0
  for (const [srcId, mdId] of PAIRS) {
    const src = art[srcId]
    const md = art[mdId]
    if (!src) {
      failures.push(`${srcId} 事实源缺失`)
      continue
    }
    if (!md) {
      failures.push(`${mdId} 渲染件缺失：Markdown 只能由 YAML 渲染，不得缺失`)
      continue
    }
    checked += 1
    const sHeader = asObject(src).artifact
    const rHeader = asObject(md).header
    if (!sHeader || !rHeader) {
      failures.push(`${srcId}/${mdId} 缺 artifact 公共头`)
      continue
    }
    if (sHeader.id !== rHeader.id) failures.push(`${mdId}.artifact.id=${rHeader.id} 与 ${srcId} 的 ${sHeader.id} 不一致`)
    if (sHeader.version !== rHeader.version) failures.push(`${mdId}.version=${rHeader.version} 与 ${srcId} 的 ${sHeader.version} 不一致`)

    const expected = computedHashes?.[srcId] ?? sHeader.content_hash
    if (!isNonEmptyString(sHeader.content_hash)) {
      failures.push(`${srcId}.artifact.content_hash 缺失`)
    } else if (computedHashes?.[srcId] && computedHashes[srcId] !== sHeader.content_hash) {
      failures.push(`${srcId} 的 content_hash 与实际内容不符：文件被手工改过但未重算哈希`)
    }
    if (!isNonEmptyString(rHeader.source_hash)) {
      failures.push(`${mdId}.artifact.source_hash 缺失`)
    } else if (isNonEmptyString(sHeader.content_hash) && rHeader.source_hash !== sHeader.content_hash) {
      failures.push(`${mdId}.source_hash 与 ${srcId}.content_hash 不一致：Markdown 被手工编辑过`)
    } else if (isNonEmptyString(expected) && rHeader.source_hash !== expected) {
      failures.push(`${mdId}.source_hash 与实际事实源哈希不一致`)
    }
  }
  return result('C18', { passed: failures.length === 0, failures, evidence: { pairs: checked } })
}

/** C19：引用文档 status=ACTIVE 且 applicable_modules 与本 US 模块交集非空。 */
export function checkC19(art, { baseline = null, usModules = [] } = {}) {
  const docs = asArray(asObject(baseline).documentation?.docs)
  const cited = new Set()
  for (const id of ['ART-20', 'ART-30', 'ART-40']) {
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
  C18: checkC18,
  C19: checkC19,
  C20: checkC20,
  // C04 / C10 是 post_gate，见 gates.mjs（需要 manifest / approvals 才能判）
}

/**
 * 各阶段除 C 规则外的**自检附加项**（不是 C 规则编号，但属该阶段退出条件）。
 * 它们与 C 规则同轮报告，但不得冒充 C 规则进入 M1 统计。
 */
export const STAGE_SELF_CHECKS = {
  A2: [checkBaselineBehaviorSeparated],
  A3: [checkA3Evidence, checkA3Retrieval, checkA3Dimensions, checkA3Conflicts],
  A4: [checkA4Scope],
  A5: [checkA5Independence],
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
