/**
 * C01–C29 规则引擎 + A5 自检（确定性机械校验）。
 *
 * 三条纪律：
 *   1. 字段缺失 → FAIL，报「字段缺失」，不猜。
 *   2. 判不了 → 进 pendingHuman，门禁里逐条要求结论；不默认通过。
 *   3. 空集通过 → 标记 vacuous: true。
 *
 * 本模块只做存在性、集合包含、相等比较、ID 引用闭合、顺序比较、计数比较。
 */

import { existsSync, statSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'

import { readYaml } from './artifacts.mjs'
import { asArray, asObject, isNonEmptyString } from './util.mjs'
import { checkBaselineValidity } from './baseline-validate.mjs'
import { budgetsOf, acceptanceOf, limitsOf } from './config.mjs'
import { collectQuestions } from './questions.mjs'
import {
  ACCEPTANCE_DEFAULTS,
  AC_LEVELS,
  AC_VERIFICATION_VERDICTS,
  ADR_STATUSES,
  A3_CROSS_CHECK_TYPES,
  A3_DIMENSION_STATUS,
  A3_DIMENSIONS,
  ARTIFACTS,
  ASSERTION_KINDS,
  BEHAVIOR_CHANGE,
  CHANGE_CLASSES,
  CHECKLIST_RESULTS,
  CHECKS,
  CONCLUSIONS,
  CONDITION_STATUSES,
  CONFIDENCE,
  DATA_CONTRACT_SCOPES,
  DECISION_STATUS,
  DISPATCH_PURPOSES,
  DISPATCH_RESULTS,
  DISPATCH_ROLES,
  EVIDENCE_FOR_MANDATORY,
  EVIDENCE_GAP_FIELDS,
  EVIDENCE_HARD_TYPES,
  EVIDENCE_REQUIRED_FIELDS,
  EVIDENCE_TYPES,
  EXTERNAL_ACTOR_KINDS,
  FILE_CHANGE_KINDS,
  FILE_OPERATIONS,
  GAP_TYPES,
  IMPACT_TYPES,
  PARSE_STATUS,
  RISK_ORDER,
  RISKS,
  RSK_RULES,
  RULE_CATEGORIES,
  RULE_SOURCE_TYPES,
  SCOPES,
  SENSITIVITY_DIMENSIONS,
  SENSITIVITY_VERDICTS,
  TERMINATION_REASONS,
  UNMODELED_CHECK_KINDS,
  UNMODELED_KINDS,
  isContractImpact,
  riskFromHits,
} from './constants.mjs'

function result(id, { passed = true, failures = [], pendingHuman = [], vacuous = false, evidence = null } = {}) {
  const spec = CHECKS[id]
  if (!spec) throw new Error(`未登记的 C 规则 ${id}`)
  return {
    id,
    name: spec.name,
    strength: spec.strength,
    timing: spec.timing,
    passed: passed && failures.length === 0 && pendingHuman.length === 0,
    failures,
    pendingHuman,
    vacuous: vacuous === true,
    evidence,
  }
}

function selfResult(id, name, { failures = [], pendingHuman = [], evidence = null } = {}) {
  return {
    id,
    name,
    strength: 'A',
    timing: '门禁前',
    passed: failures.length === 0 && pendingHuman.length === 0,
    failures,
    pendingHuman,
    vacuous: false,
    evidence,
  }
}

/** 载入一个 US 的全部 6 个事实源（缺失为 null，由规则判失败）。 */
export function loadUs(usRoot) {
  const art = {}
  const paths = {}
  for (const [id, spec] of Object.entries(ARTIFACTS)) {
    const path = `${usRoot}/${spec.dir}/${spec.file}`
    paths[id] = path
    art[id] = readYaml(path)
  }
  return { art, paths, usRoot }
}

const indexById = (list) => {
  const map = new Map()
  for (const item of asArray(list)) {
    if (isNonEmptyString(item?.id)) map.set(item.id, item)
  }
  return map
}

const intersects = (a, b) => {
  const set = new Set(asArray(b))
  return asArray(a).some((x) => set.has(x))
}

// ── A1 ───────────────────────────────────────────────────────────────────────

export function checkC13(art) {
  const src = art['ART-10']
  if (!src) return result('C13', { passed: false, failures: ['ART-10 缺失'] })
  const failures = []
  const blocks = asArray(src.blocks)
  const excluded = asArray(src.excluded)
  const assets = asArray(src.assets)
  const gaps = asArray(src.gaps)
  if (src.pending_agent_completion) {
    failures.push('ART-10 仍带 pending_agent_completion：A1 尚未补齐判断字段，本阶段未完成')
  }
  if (blocks.length === 0) failures.push('ART-10.blocks[] 为空：内容块未划分，内容可能被静默丢弃')
  for (const block of blocks) {
    const id = block?.id ?? '(无 id)'
    if (!isNonEmptyString(block?.id)) failures.push('blocks[] 存在无 id 的内容块')
    if (!SCOPES.includes(block?.scope)) {
      failures.push(`内容块 ${id} 的 scope 缺失或非法（取值 ${SCOPES.join('/')}）`)
      continue
    }
    if (block.scope === '前端' || block.scope === '本期不做') {
      const ex = excluded.find((e) => e.block_id === block.id)
      if (!ex || !isNonEmptyString(ex.reason)) {
        failures.push(`内容块 ${id} scope=${block.scope} 但 excluded[] 缺理由`)
      }
    }
    if (block.scope === '未知') {
      const hasGap = gaps.some((g) => g.block_id === block.id || asArray(block.gap_refs).includes(g.id))
      if (!hasGap) failures.push(`内容块 ${id} scope=未知 但未登记 GAP（未知必须显式登记缺口并生成 OQ）`)
    }
  }
  for (const ex of excluded) {
    if (!isNonEmptyString(ex.block_id) || !isNonEmptyString(ex.reason)) {
      failures.push('excluded[] 条目必须含 block_id 与理由')
    }
  }
  // 图内后端信号必须单独成块（C13 核心）
  for (const asset of assets) {
    if (asArray(asset.backend_signals).length === 0) continue
    const aid = asset.id ?? '(无 id)'
    const hasBlock = blocks.some(
      (b) =>
        (b.scope === '后端' || b.scope === '共用') &&
        (asArray(b.related_assets).includes(asset.id) ||
          String(b.location ?? '').includes(String(asset.id)) ||
          asArray(asset.related_blocks).includes(b.id)),
    )
    if (!hasBlock) {
      failures.push(`资产 ${aid} 含 backend_signals，但没有任何 后端/共用 内容块承载这些图内信息（C13：图里的接口/字段不许丢）`)
    }
  }
  return result('C13', { passed: failures.length === 0, failures, evidence: { blocks: blocks.length, assets: assets.length } })
}

function resolveAssetFile(usRoot, p) {
  if (!isNonEmptyString(p)) return null
  const candidates = []
  if (isAbsolute(p)) candidates.push(p)
  else {
    candidates.push(join(usRoot, p))
    candidates.push(join(usRoot, '01-source', p))
    candidates.push(join(usRoot, '01-source', 'assets', p))
  }
  for (const c of candidates) {
    try {
      if (existsSync(c) && statSync(c).isFile() && statSync(c).size > 0) return c
    } catch { /* continue */ }
  }
  return null
}

export function checkC14(art, { usRoot = '', config = null } = {}) {
  const src = art['ART-10']
  if (!src) return result('C14', { passed: false, failures: ['ART-10 缺失'] })
  const failures = []
  if (src.pending_agent_completion) failures.push('ART-10 仍带 pending_agent_completion：A1 尚未完成')
  const source = asObject(src.source)
  if (!isNonEmptyString(source.source_url)) failures.push('ART-10.source 缺 source_url')
  if (!isNonEmptyString(source.fetched_at)) failures.push('ART-10.source 缺 fetched_at')
  const snapshot = isNonEmptyString(source.snapshot) ? source.snapshot : '01-source/raw.md'
  const snapshotCandidates = [join(usRoot, snapshot), join(usRoot, '01-source', snapshot)]
  if (!snapshotCandidates.some((p) => existsSync(p) && statSync(p).isFile() && statSync(p).size > 0)) {
    failures.push(`快照文件不存在或为空：${snapshot}`)
  }
  const assets = asArray(src.assets)
  const gaps = asArray(src.gaps)
  for (const asset of assets) {
    const aid = asset.id ?? '(无 id)'
    if (!isNonEmptyString(asset.path)) {
      failures.push(`资产 ${aid} 缺 path`)
    } else if (!resolveAssetFile(usRoot, asset.path)) {
      failures.push(`资产 ${aid} 的 path 不存在或为空：${asset.path}`)
    }
    if (asset.type === '图片' || asset.type === 'image') {
      if (!PARSE_STATUS.includes(asset.parse_status)) {
        failures.push(`图片 ${aid} 的 parse_status 缺失或非法（取值 ${PARSE_STATUS.join('/')}）`)
        continue
      }
      if (!Object.prototype.hasOwnProperty.call(asset, 'text') || !Object.prototype.hasOwnProperty.call(asset, 'description')) {
        failures.push(`图片 ${aid} 必须带 text（逐字照录）与 description（客观描述）`)
      }
      if (!CONFIDENCE.includes(asset.confidence)) {
        failures.push(`图片 ${aid} 的 confidence 缺失或非法（取值 ${CONFIDENCE.join('/')}）`)
      }
      if (asset.parse_status !== '已解析') {
        if (asArray(asset.missing_parts).length === 0) failures.push(`图片 ${aid} parse_status=${asset.parse_status} 但 missing_parts 为空`)
        const hasGap = gaps.some(
          (g) =>
            g.asset_id === asset.id ||
            g.block_id === asset.id ||
            asArray(asset.gap_refs).includes(g.id) ||
            asArray(asset.related_blocks).includes(g.block_id) ||
            asArray(g.asset_ids).includes(asset.id),
        )
        if (!hasGap) failures.push(`图片 ${aid} parse_status=${asset.parse_status} 但未登记 gap`)
      }
    }
  }
  // A1 恒为单实例，单实例最多识读 budgets.a1_images_max 张图；超限部分必须逐张登记 GAP(type=图片数量超限)
  const images = assets.filter((a) => a?.type === '图片' || a?.type === 'image')
  const imageMax = budgetsOf(config).a1_images_max
  if (Number.isInteger(imageMax) && images.length > imageMax) {
    const overLimitGaps = gaps.filter((g) => g?.type === '图片数量超限')
    const required = images.length - imageMax
    if (overLimitGaps.length < required) {
      failures.push(
        `图片数 ${images.length} 超过 A1 单实例识读上限 ${imageMax}：必须为超限的 ${required} 张逐张登记 GAP(type=图片数量超限)`,
      )
    }
  }
  return result('C14', { passed: failures.length === 0, failures, evidence: { assets: assets.length } })
}

// ── A2 ───────────────────────────────────────────────────────────────────────

export function checkC01(art) {
  const req = art['ART-20']
  if (!req) return result('C01', { passed: false, failures: ['ART-20 缺失'] })
  const rules = asArray(req.rules)
  const acs = asArray(req.acceptance_criteria)
  const failures = []
  for (const rule of rules) {
    if (rule.decision_status === '已否决') continue
    if (!isNonEmptyString(rule.id)) {
      failures.push('rules[] 存在无 id 的规则')
      continue
    }
    if (!acs.some((ac) => asArray(ac.rule_ids).includes(rule.id))) {
      failures.push(`规则 ${rule.id} 没有任何 acceptance_criteria[].rule_ids 覆盖：需求无法验收`)
    }
  }
  return result('C01', { passed: failures.length === 0, failures, vacuous: rules.length === 0, evidence: { rules: rules.length, acs: acs.length } })
}

function hasConfirmedDecision(req, rule) {
  const decisions = asArray(req.decisions)
  const refs = [...asArray(rule.decision_refs), rule.decision_ref, rule.confirmed_by].filter(isNonEmptyString)
  return decisions.some((d) => {
    if (!d || d.status !== '已确认') return false
    if (refs.includes(d.id)) return true
    if (asArray(d.rule_refs).includes(rule.id)) return true
    return false
  })
}

export function checkC02(art) {
  const req = art['ART-20']
  if (!req) return result('C02', { passed: false, failures: ['ART-20 缺失'] })
  const failures = []
  const rules = asArray(req.rules)
  for (const rule of rules) {
    const id = rule.id ?? '(无 id)'
    const source = asObject(rule.source)
    const type = source.type
    if (!RULE_SOURCE_TYPES.includes(type)) {
      failures.push(`${id} source.type 缺失或非法（取值 ${RULE_SOURCE_TYPES.join('/')}）`)
    }
    if (type === '现状' && rule.behavior_change !== '否') {
      failures.push(`${id} source.type=现状 只能用于「现状如此、本次不改」，behavior_change 必须为 否（当前 ${rule.behavior_change}）`)
    }
    if (!BEHAVIOR_CHANGE.includes(rule.behavior_change)) {
      failures.push(`${id} behavior_change 缺失或非法（取值 ${BEHAVIOR_CHANGE.join('/')}）`)
    } else if (rule.behavior_change === '未知' && rule.confirmation_required !== true) {
      failures.push(`${id} behavior_change=未知 必须 confirmation_required=true`)
    }
    if (!DECISION_STATUS.includes(rule.decision_status)) {
      failures.push(`${id} decision_status 缺失或非法（取值 ${DECISION_STATUS.join('/')}）`)
    }
    if (!CONFIDENCE.includes(rule.confidence)) {
      failures.push(`${id} confidence 缺失或非法（取值 ${CONFIDENCE.join('/')}）`)
    }
    if (type === '推断' && rule.confirmation_required === true && rule.decision_status === '已确认') {
      if (!hasConfirmedDecision(req, rule)) {
        failures.push(`${id} 是 推断 + confirmation_required=true + 已确认，但没有 DEC 或人工来源：推断被当成需求（C02）`)
      }
    }
    if (rule.confidence === '低' && rule.decision_status === '已确认') {
      failures.push(`${id} confidence=低 不得为 已确认：必须转成 OQ 或待确认决策`)
    }
  }
  return result('C02', { passed: failures.length === 0, failures, vacuous: rules.length === 0, evidence: { rules: rules.length } })
}

export function checkC19(art, ctx = {}) {
  const failures = []
  const env = asObject(asObject(art['ART-00']).environment_baseline)
  const docs = asArray(asObject(env.documentation).docs)
  const modules = asArray(env.modules ?? ctx.usModules)
  const referenced = new Map() // id -> sources[]
  const addRef = (id, src) => {
    if (!isNonEmptyString(id)) return
    if (!referenced.has(id)) referenced.set(id, [])
    referenced.get(id).push(src)
  }
  const docIds = docs.map((d) => d.doc_id).filter(isNonEmptyString)
  const req = art['ART-20']
  if (req) {
    for (const rule of asArray(req.rules)) {
      const source = asObject(rule.source)
      if (source.type === '规范') {
        if (!isNonEmptyString(source.reference)) {
          failures.push(`${rule.id} source.type=规范 但缺 source.reference`)
          continue
        }
        if (isNonEmptyString(source.doc_id)) addRef(source.doc_id, `ART-20.${rule.id}`)
        const hit = docIds.filter((id) => source.reference.includes(id))
        if (hit.length > 0) hit.forEach((id) => addRef(id, `ART-20.${rule.id}`))
        else {
          const tokens = source.reference.match(/\b(?:SPEC|DOC|STD)-[A-Za-z0-9_-]+\b/g) ?? []
          if (tokens.length > 0) tokens.forEach((t) => addRef(t, `ART-20.${rule.id}`))
          else failures.push(`${rule.id} 引用的规范无法识别为已登记文档：${source.reference}`)
        }
      }
    }
  }
  const des = art['ART-40']
  if (des) {
    const walk = (v, path) => {
      if (typeof v === 'string') {
        const hit = docIds.filter((id) => v.includes(id))
        hit.forEach((id) => addRef(id, `ART-40.${path}`))
        const tokens = v.match(/\b(?:SPEC|DOC|STD)-[A-Za-z0-9_-]+\b/g) ?? []
        tokens.forEach((t) => addRef(t, `ART-40.${path}`))
        return
      }
      if (Array.isArray(v)) {
        v.forEach((x, i) => walk(x, `${path}[${i}]`))
        return
      }
      if (v && typeof v === 'object') {
        for (const [k, val] of Object.entries(v)) {
          if (k.endsWith('_text')) continue
          walk(val, path ? `${path}.${k}` : k)
        }
      }
    }
    for (const key of ['designs', 'adrs', 'compatibility', 'migration']) {
      if (des[key] !== undefined) walk(des[key], key)
    }
  }
  if (referenced.size === 0) {
    return result('C19', { passed: failures.length === 0, failures, vacuous: failures.length === 0, evidence: { referenced: 0 } })
  }
  for (const [docId, sources] of referenced) {
    const doc = docs.find((d) => d.doc_id === docId)
    if (!doc) {
      failures.push(`引用了未登记的规范文档 ${docId}（来自 ${sources.join(', ')}）`)
      continue
    }
    if (doc.status !== '有效') {
      failures.push(`引用的规范 ${docId} status=${doc.status ?? '缺失'}：只有 有效 可被引用`)
    }
    const mods = asArray(doc.applicable_modules)
    if (mods.length === 0) {
      failures.push(`引用的规范 ${docId} applicable_modules 为空：与本 US 模块无交集`)
    } else if (modules.length > 0 && !intersects(mods, modules)) {
      failures.push(`引用的规范 ${docId} applicable_modules=[${mods.join(',')}] 与本 US 模块 [${modules.join(',')}] 交集为空`)
    }
  }
  return result('C19', { passed: failures.length === 0, failures, evidence: { referenced: referenced.size } })
}

export function checkC26(art, ctx = {}) {
  const req = art['ART-20']
  if (!req) return result('C26', { passed: false, failures: ['ART-20 缺失'] })
  const acs = asArray(req.acceptance_criteria)
  const rules = asArray(req.rules)
  const failures = []
  const cfg = { ...ACCEPTANCE_DEFAULTS, ...(ctx.config ? acceptanceOf(ctx.config) : {}) }
  const levels = asArray(cfg.levels).length ? asArray(cfg.levels) : AC_LEVELS
  const kinds = asArray(cfg.assertion_kinds).length ? asArray(cfg.assertion_kinds) : ASSERTION_KINDS
  const minAssertions = Number(cfg.min_assertions_per_ac ?? 1)
  let idPattern = null
  try { idPattern = new RegExp(cfg.id_pattern) } catch { idPattern = /^AC-\d{3}$/ }

  const acsById = indexById(acs)
  const oqs = asArray(req.open_questions)

  for (const ac of acs) {
    const id = ac.id ?? '(无 id)'
    if (!isNonEmptyString(ac.id) || !idPattern.test(String(ac.id))) {
      failures.push(`AC id 缺失或不匹配 ${cfg.id_pattern}：${JSON.stringify(ac.id ?? null)}`)
    }
    if (!isNonEmptyString(ac.title)) failures.push(`${id} 缺 title`)
    if (asArray(ac.rule_ids).length === 0) failures.push(`${id} rule_ids 不能为空`)
    for (const rid of asArray(ac.rule_ids)) {
      if (!rules.some((r) => r.id === rid)) failures.push(`${id} rule_ids 引用了不存在的规则 ${rid}`)
    }
    if (asArray(ac.preconditions).length === 0) failures.push(`${id} preconditions 不能为空（每项须是一行可 setup 的事实）`)
    else {
      for (const [i, p] of asArray(ac.preconditions).entries()) {
        if (typeof p === 'string' ? !isNonEmptyString(p) : !isNonEmptyString(asObject(p).given)) {
          failures.push(`${id}.preconditions[${i}] 不可 setup：必须给 given 或非空描述`)
        }
      }
    }
    if (asArray(ac.steps).length === 0) failures.push(`${id} steps 不能为空（每步一个 action）`)
    else {
      for (const [i, s] of asArray(ac.steps).entries()) {
        if (typeof s === 'string' ? !isNonEmptyString(s) : !isNonEmptyString(asObject(s).action)) {
          failures.push(`${id}.steps[${i}] 缺 action`)
        }
      }
    }
    const thens = asArray(ac.then)
    if (thens.length < minAssertions) failures.push(`${id} then[] 至少 ${minAssertions} 条断言`)
    for (const [i, t] of thens.entries()) {
      const tt = asObject(t)
      if (!kinds.includes(tt.assertion_kind)) {
        failures.push(`${id}.then[${i}].assertion_kind 缺失或非法（取值 ${kinds.join('/')}）`)
      }
      if (tt.expected === undefined || tt.expected === null || tt.expected === '') {
        failures.push(`${id}.then[${i}].expected 不能为空`)
      }
    }
    if (!levels.includes(ac.level)) failures.push(`${id}.level 缺失或非法（取值 ${levels.join('/')}）`)
    if (typeof ac.automatable !== 'boolean') {
      failures.push(`${id}.automatable 必须是布尔值`)
    } else if (ac.automatable) {
      const hint = asObject(ac.test_hint)
      for (const field of ['class', 'method', 'framework']) {
        if (!isNonEmptyString(hint[field])) failures.push(`${id} automatable=true 但 test_hint.${field} 缺失`)
      }
    } else {
      if (!isNonEmptyString(ac.non_automatable_reason)) failures.push(`${id} automatable=false 但缺 non_automatable_reason`)
      if (!isNonEmptyString(ac.manual_verification)) failures.push(`${id} automatable=false 但缺 manual_verification（不是免检通道）`)
    }
    const uncertainty = ac.uncertainty
    if (uncertainty && typeof uncertainty === 'object' && Object.keys(uncertainty).length > 0) {
      const ref = uncertainty.renders_to ?? uncertainty.oq_ref
      if (!isNonEmptyString(ref)) {
        failures.push(`${id} 有 uncertainty 但未关联一条 OQ（必须写 renders_to）`)
      } else {
        const matched = oqs.some((q) => q.id === ref || q.renders_to === ref)
        if (!matched) failures.push(`${id} uncertainty.renders_to=${ref} 找不到对应 OQ`)
      }
      if (ac.decision_status === '已确认') failures.push(`${id} 有 uncertainty 不得标 已确认`)
    }
  }

  // 资金/权限/租户规则必须至少有一条负向 AC（C26 子检查）
  const negativeRe = /拒绝|失败|错误|不允许|不足|非法|无效|deny|reject|fail|error|throw/i
  const isNegativeAc = (ac) => {
    const thens = asArray(ac.then)
    return thens.some((t) => {
      const tt = asObject(t)
      if (tt.assertion_kind === '异常' || tt.assertion_kind === 'HTTP状态') return true
      return negativeRe.test(String(tt.expected ?? ''))
    })
  }
  for (const rule of rules) {
    if (!['计费', '权限', '租户'].includes(rule.category)) continue
    const related = acs.filter((ac) => asArray(ac.rule_ids).includes(rule.id))
    if (related.length > 0 && !related.some(isNegativeAc)) {
      failures.push(`规则 ${rule.id}（category=${rule.category}）强制要求至少一条负向 AC（异常/HTTP状态/拒绝语义）`)
    }
    if (asArray(rule.ac_refs).length > 0) {
      for (const ref of asArray(rule.ac_refs)) {
        if (!acsById.has(ref)) failures.push(`规则 ${rule.id} 的 ac_refs 指向不存在的 ${ref}`)
      }
    }
  }
  for (const rule of rules) {
    for (const ref of asArray(rule.ac_refs)) {
      if (!acsById.has(ref)) failures.push(`规则 ${rule.id} 的 ac_refs 指向不存在的 ${ref}`)
    }
  }

  return result('C26', { passed: failures.length === 0, failures, vacuous: acs.length === 0 && rules.length === 0, evidence: { acs: acs.length } })
}

// ── A3 ───────────────────────────────────────────────────────────────────────

export function checkC03(art) {
  const imp = art['ART-30']
  if (!imp) return result('C03', { passed: false, failures: ['ART-30 缺失'] })
  const req = asObject(art['ART-20'])
  const ruleIds = new Set(asArray(req.rules).map((r) => r.id))
  const acIds = new Set(asArray(req.acceptance_criteria).map((a) => a.id))
  const impacts = asArray(imp.impacts)
  const failures = []
  for (const impact of impacts) {
    if (!IMPACT_TYPES.includes(impact.impact_type)) {
      failures.push(`${impact.id ?? '(无 id)'} impact_type 缺失或非法（取值 ${IMPACT_TYPES.join('/')}）`)
      continue
    }
    if (impact.impact_type !== '必改') continue
    const refs = [...asArray(impact.rule_refs), ...asArray(impact.acceptance_refs)]
    if (!refs.some((r) => ruleIds.has(r) || acIds.has(r))) {
      failures.push(`${impact.id} 是 必改 但 rule_refs/acceptance_refs 没有任何指向存在的 A2 条目：触点无需求依据`)
    }
  }
  return result('C03', { passed: failures.length === 0, failures, vacuous: impacts.length === 0, evidence: { mandatory: impacts.filter((i) => i.impact_type === '必改').length } })
}

export function checkC21(art) {
  const imp = art['ART-30']
  if (!imp) return result('C21', { passed: false, failures: ['ART-30 缺失'] })
  const impacts = asArray(imp.impacts)
  const mandatory = impacts.filter((i) => i.impact_type === '必改')
  const failures = []
  for (const impact of mandatory) {
    const id = impact.id ?? '(无 id)'
    const s = asObject(impact.sensitivity)
    if (Object.keys(s).length === 0) {
      failures.push(`${id} 是 必改 但 sensitivity 为 null/缺失：必改触点必须逐点裁决`)
      continue
    }
    for (const dim of SENSITIVITY_DIMENSIONS) {
      if (typeof s[dim] !== 'boolean') {
        failures.push(`${id}.sensitivity.${dim} 必须是布尔值（缺失或非布尔）`)
      } else if (s[dim] === false && !isNonEmptyString(asObject(s.insensitive_reason)[dim])) {
        failures.push(`${id}.sensitivity.${dim}=false 但缺 insensitive_reason.${dim}`)
      }
    }
    if (!SENSITIVITY_VERDICTS.includes(s.verdict)) {
      failures.push(`${id}.sensitivity.verdict 缺失或非法（取值 ${SENSITIVITY_VERDICTS.join('/')}）`)
    }
    if (!isNonEmptyString(s.reason)) failures.push(`${id}.sensitivity 缺 reason`)
    if (s.verdict === '未知') {
      const gap = Object.keys(asObject(impact.evidence_gap)).length > 0 ? asObject(impact.evidence_gap) : asObject(s.evidence_gap)
      for (const f of EVIDENCE_GAP_FIELDS) {
        if (!isNonEmptyString(gap[f])) failures.push(`${id} sensitivity.verdict=未知 但 evidence_gap 缺 ${f}`)
      }
    }
  }
  return result('C21', { passed: failures.length === 0, failures, vacuous: mandatory.length === 0, evidence: { mandatory: mandatory.length } })
}

export function checkC22(art) {
  const imp = art['ART-30']
  if (!imp) return result('C22', { passed: false, failures: ['ART-30 缺失'] })
  const actors = asArray(imp.external_actors)
  const coverage = asObject(imp.external_coverage)
  const failures = []
  const pendingHuman = []
  const snapshots = asArray(imp.platform_snapshots)
  for (const actor of actors) {
    const id = actor.id ?? '(无 id)'
    if (!EXTERNAL_ACTOR_KINDS.includes(actor.kind)) failures.push(`${id}.kind 缺失或非法（取值 ${EXTERNAL_ACTOR_KINDS.join('/')}）`)
    for (const f of ['reference', 'freq', 'notify_channel']) {
      if (!isNonEmptyString(actor[f])) failures.push(`${id} 缺 ${f}`)
    }
    if (!EVIDENCE_TYPES.includes(actor.evidence_type)) {
      failures.push(`${id}.evidence_type 缺失或非法（取值 ${EVIDENCE_TYPES.join('/')}）`)
    }
    if (actor.evidence_type === '契约声明') {
      if (actor.verified !== true) failures.push(`${id} evidence_type=契约声明 但 verified!=true`)
      if (!isNonEmptyString(actor.snapshot_ref)) failures.push(`${id} evidence_type=契约声明 但缺 snapshot_ref`)
    }
    if (actor.verified === true && !isNonEmptyString(actor.snapshot_ref)) {
      failures.push(`${id} verified=true 但缺 snapshot_ref`)
    }
    if (actor.verified === true && snapshots.length > 0) {
      const snap = snapshots.find((s) => s.id === actor.snapshot_ref || s.snapshot_id === actor.snapshot_ref)
      if (!snap) {
        failures.push(`${id}.snapshot_ref=${actor.snapshot_ref} 在平台快照中不存在`)
      } else {
        const items = asArray(snap.tasks ?? snap.items)
        const item = items.find((t) => t.reference === actor.reference || t.task_id === actor.reference)
        if (!item) failures.push(`${id}.reference=${actor.reference} 在快照 ${actor.snapshot_ref} 中不存在`)
        else if (isNonEmptyString(actor.freq) && isNonEmptyString(item.freq) && item.freq !== actor.freq) {
          failures.push(`${id}.freq=${actor.freq} 与快照 ${item.freq} 不一致`)
        }
      }
    } else if (actor.verified === true) {
      pendingHuman.push(`${id} 已 verified=true 但未提供平台快照数据，需门禁人工核对 reference/freq`)
    }
  }
  if (coverage.complete === false && asArray(imp.unmodeled).length === 0) {
    failures.push('external_coverage.complete=false 但 unmodeled[] 为空：未覆盖的外部影响必须在 unmodeled[] 有对应条目')
  }
  return result('C22', { passed: failures.length === 0, failures, pendingHuman, vacuous: actors.length === 0 && coverage.complete !== false, evidence: { actors: actors.length } })
}

export function checkC23(art) {
  const imp = art['ART-30']
  if (!imp) return result('C23', { passed: false, failures: ['ART-30 缺失'] })
  const dcs = asArray(imp.data_contracts)
  const failures = []
  const byField = new Map()
  for (const dc of dcs) {
    const id = dc.id ?? '(无 id)'
    for (const f of ['id', 'table', 'field', 'semantic']) {
      if (!isNonEmptyString(dc[f])) failures.push(`data_contracts ${id} 缺 ${f}`)
    }
    if (!DATA_CONTRACT_SCOPES.includes(dc.contract)) {
      failures.push(`data_contracts ${id}.contract 缺失或非法（取值 ${DATA_CONTRACT_SCOPES.join('/')}）`)
    }
    if (dc.writers !== undefined && !Array.isArray(dc.writers)) failures.push(`data_contracts ${id}.writers 必须是数组`)
    if (dc.readers !== undefined && !Array.isArray(dc.readers)) failures.push(`data_contracts ${id}.readers 必须是数组`)
    const key = `${dc.table}.${dc.field}`
    if (isNonEmptyString(dc.semantic)) {
      if (!byField.has(key)) byField.set(key, new Set())
      byField.get(key).add(dc.semantic)
    }
  }
  for (const [key, sem] of byField) {
    if (sem.size > 1) failures.push(`字段 ${key} 存在 ${sem.size} 套冲突的 semantic 声明：同一字段不得存在两个冲突口径`)
  }
  const dcIds = new Set(dcs.map((d) => d.id))
  const impacts = asArray(imp.impacts)
  for (const impact of impacts) {
    for (const ref of asArray(impact.data_contract_refs)) {
      if (!dcIds.has(ref)) failures.push(`${impact.id} data_contract_refs 指向不存在的数据契约 ${ref}`)
    }
  }
  const cs = asObject(imp.change_semantics)
  const hasAddOnly = (dc) =>
    dc.change_policy === 'add_only' ||
    asObject(dc.alternative).change_policy === 'add_only' ||
    dc.alternative_change_policy === 'add_only' ||
    dc.alternative_policy === 'add_only'
  for (const dc of dcs) {
    if (dc.contract !== '外部') continue
    const changed =
      dc.semantic_changed === true ||
      dc.changed === true ||
      (isNonEmptyString(cs.entity) && cs.entity === `${dc.table}.${dc.field}` && isNonEmptyString(cs.before) && isNonEmptyString(cs.after) && cs.before !== cs.after) ||
      impacts.some((i) => asArray(i.data_contract_refs).includes(dc.id) && asArray(i.risk_rule_hits).includes('RSK-13'))
    if (!changed) continue
    if (!hasAddOnly(dc) && !isNonEmptyString(dc.semantic_change_waiver)) {
      failures.push(`外部字段 ${dc.table}.${dc.field} 口径变更但既无 change_policy=add_only 的替代方案，也无 semantic_change_waiver`)
    }
  }
  return result('C23', { passed: failures.length === 0, failures, vacuous: dcs.length === 0 && !impacts.some((i) => asArray(i.data_contract_refs).length > 0), evidence: { contracts: dcs.length } })
}

export function checkC24(art) {
  const imp = art['ART-30']
  if (!imp) return result('C24', { passed: false, failures: ['ART-30 缺失'] })
  const failures = []
  if (!Object.prototype.hasOwnProperty.call(imp, 'unmodeled') || !Array.isArray(imp.unmodeled)) {
    failures.push('ART-30.unmodeled[] 必须存在（允许为空数组）：盲区必须显式暴露，不得用缺失字段表示没有盲区')
  }
  const unmodeled = asArray(imp.unmodeled)
  for (const [i, item] of unmodeled.entries()) {
    const id = item.id ?? `unmodeled[${i}]`
    if (!UNMODELED_KINDS.includes(item.kind)) failures.push(`${id}.kind 缺失或非法（取值 ${UNMODELED_KINDS.join('/')}）`)
    for (const f of ['what', 'why_unavailable', 'impact_if_wrong']) {
      if (!isNonEmptyString(item[f])) failures.push(`${id} 缺 ${f}`)
    }
  }
  const check = asObject(imp.unmodeled_check)
  for (const kind of UNMODELED_CHECK_KINDS) {
    const entry = asObject(check[kind])
    if (entry.checked !== true) failures.push(`unmodeled_check.${kind} 未标记 checked: true（四类检查清单必须逐类留痕）`)
  }
  const hitAny = UNMODELED_CHECK_KINDS.some((k) => asObject(check[k]).hit === true)
  if (hitAny && unmodeled.length === 0) {
    failures.push('unmodeled_check 有 hit=true 但 unmodeled[] 为空：观测到的未登记影响源未暴露')
  }
  return result('C24', { passed: failures.length === 0, failures, evidence: { unmodeled: unmodeled.length } })
}

// ── A4 ───────────────────────────────────────────────────────────────────────

export function checkC05(art) {
  const imp = art['ART-30']
  const des = art['ART-40']
  if (!imp || !des) return result('C05', { passed: false, failures: [!imp ? 'ART-30 缺失' : null, !des ? 'ART-40 缺失' : null].filter(Boolean) })
  const mandatory = asArray(imp.impacts).filter((i) => i.impact_type === '必改')
  const designs = asArray(des.designs)
  const files = asArray(des.file_changes)
  const failures = []
  for (const impact of mandatory) {
    const inDesign = designs.some((d) => asArray(d.impact_refs).includes(impact.id))
    const inFile = files.some((f) => asArray(f.impact_refs).includes(impact.id))
    if (!inDesign) failures.push(`必改触点 ${impact.id} 未被任何 designs[].impact_refs 覆盖`)
    if (!inFile) failures.push(`必改触点 ${impact.id} 未被任何 file_changes[].impact_refs 覆盖`)
  }
  return result('C05', { passed: failures.length === 0, failures, vacuous: mandatory.length === 0, evidence: { mandatory: mandatory.length } })
}

export function checkC06(art) {
  const des = art['ART-40']
  if (!des) return result('C06', { passed: false, failures: ['ART-40 缺失'] })
  const designs = asArray(des.designs)
  const adrs = asArray(des.adrs)
  const failures = []
  for (const design of designs) {
    if (!adrs.some((a) => asArray(a.references).includes(design.id))) {
      failures.push(`DESIGN ${design.id} 未被任何 ADR 的 references[] 覆盖：决策不可解释`)
    }
  }
  if (asObject(des.migration).required === true && adrs.length === 0) {
    failures.push('migration.required=true 但 adrs[] 为空：迁移必须存在 ADR')
  }
  for (const adr of adrs) {
    const id = adr.id ?? '(无 id)'
    if (!isNonEmptyString(adr.id)) failures.push('ADRs 存在无 id 条目')
    if (!isNonEmptyString(adr.title)) failures.push(`${id} 缺 title`)
    if (adr.status !== undefined && !ADR_STATUSES.includes(adr.status)) failures.push(`${id}.status 非法（取值 ${ADR_STATUSES.join('/')}）`)
    if (asArray(adr.context).length === 0) failures.push(`${id} context 不能为空`)
    const opts = asArray(adr.options)
    if (opts.length < 2) failures.push(`${id}.options 必须 ≥2（含被否决的选项与理由）`)
    if (!opts.some((o) => asObject(o).selected === true)) failures.push(`${id}.options 必须有一个 selected: true`)
    for (const opt of opts) {
      if (asObject(opt).selected !== true && !isNonEmptyString(asObject(opt).rejected_because)) {
        failures.push(`${id} 的被否决选项 ${asObject(opt).name ?? ''} 必须写 rejected_because`)
      }
    }
    if (asArray(adr.consequences).length === 0) failures.push(`${id} consequences 不能为空`)
    if (asArray(adr.references).length === 0) failures.push(`${id} references 不能为空`)
  }
  return result('C06', { passed: failures.length === 0, failures, vacuous: designs.length === 0 && adrs.length === 0 && asObject(des.migration).required !== true, evidence: { designs: designs.length, adrs: adrs.length } })
}

export function checkC07(art) {
  const imp = art['ART-30']
  const des = art['ART-40']
  if (!imp || !des) return result('C07', { passed: false, failures: [!imp ? 'ART-30 缺失' : null, !des ? 'ART-40 缺失' : null].filter(Boolean) })
  const contractImpacts = asArray(imp.impacts).filter(isContractImpact)
  const failures = []
  if (contractImpacts.length === 0) {
    return result('C07', { passed: true, vacuous: true, failures: [], evidence: { contractImpacts: 0 } })
  }
  const compat = asObject(des.compatibility)
  if (compat.required !== true) failures.push('存在契约类触点但 compatibility.required != true')
  if (!isNonEmptyString(compat.strategy)) failures.push('存在契约类触点但 compatibility.strategy 为空')
  const contracts = asArray(compat.contracts)
  if (contracts.length === 0) failures.push('存在契约类触点但 compatibility.contracts[] 为空')
  for (const impact of contractImpacts) {
    const target = asObject(impact.target)
    const covered = contracts.some((c) => {
      if (c && typeof c === 'object') {
        if (asArray(c.impact_refs).includes(impact.id) || c.impact_ref === impact.id) return true
      }
      const s = typeof c === 'string' ? c : JSON.stringify(c)
      return (
        s.includes(impact.id) ||
        (isNonEmptyString(target.symbol) && s.includes(target.symbol)) ||
        (isNonEmptyString(target.file) && s.includes(target.file)) ||
        (isNonEmptyString(target.interface) && s.includes(target.interface)) ||
        (isNonEmptyString(target.path) && s.includes(target.path))
      )
    })
    if (!covered) failures.push(`契约类触点 ${impact.id} 未被 compatibility.contracts[] 覆盖`)
  }
  return result('C07', { passed: failures.length === 0, failures, evidence: { contractImpacts: contractImpacts.length } })
}

export function checkC11(art) {
  const des = art['ART-40']
  if (!des) return result('C11', { passed: false, failures: ['ART-40 缺失'] })
  const imp = asObject(art['ART-30'])
  const req = asObject(art['ART-20'])
  const impactsById = indexById(imp.impacts)
  const ruleIds = new Set(asArray(req.rules).map((r) => r.id))
  const acIds = new Set(asArray(req.acceptance_criteria).map((a) => a.id))
  const designs = asArray(des.designs)
  const files = asArray(des.file_changes)
  const designsById = indexById(designs)
  const failures = []
  if (designs.length === 0 && files.length === 0) {
    return result('C11', { passed: false, failures: ['ART-40 无 designs 与 file_changes：设计包为空'] })
  }
  for (const design of designs) {
    const id = design.id ?? '(无 id)'
    if (!isNonEmptyString(design.id)) failures.push('designs[] 存在无 id 条目')
    const refs = asArray(design.impact_refs)
    if (refs.length === 0) failures.push(`DESIGN ${id} 缺 impact_refs`)
    for (const ref of refs) {
      const impact = impactsById.get(ref)
      if (!impact) {
        failures.push(`DESIGN ${id} 引用了不存在的触点 ${ref}`)
        continue
      }
      const traceable =
        asArray(impact.rule_refs).some((r) => ruleIds.has(r)) ||
        asArray(impact.acceptance_refs).some((a) => acIds.has(a))
      if (!traceable) failures.push(`DESIGN ${id} 的触点 ${ref} 无法回溯到存在的规则/AC`)
    }
    for (const ref of asArray(design.ac_refs)) {
      if (!acIds.has(ref)) failures.push(`DESIGN ${id} 的 ac_refs 指向不存在的 ${ref}`)
    }
  }
  for (const fc of files) {
    const label = `file_changes[seq=${fc.seq ?? '?'} ${fc.path ?? '?'}]`
    const drefs = asArray(fc.design_refs)
    const irefs = asArray(fc.impact_refs)
    if (drefs.length === 0) failures.push(`${label} 缺 design_refs`)
    if (irefs.length === 0) failures.push(`${label} 缺 impact_refs`)
    for (const d of drefs) if (!designsById.has(d)) failures.push(`${label} design_refs 指向不存在的 ${d}`)
    for (const i of irefs) if (!impactsById.has(i)) failures.push(`${label} impact_refs 指向不存在的 ${i}`)
    const linked = drefs.some((d) => {
      const design = designsById.get(d)
      return design && intersects(design.impact_refs, irefs)
    })
    if (drefs.length > 0 && irefs.length > 0 && !linked) {
      failures.push(`${label} 的 design_refs 与 impact_refs 没有交集：文件变更必须挂上对应设计的触点`)
    }
  }
  return result('C11', { passed: failures.length === 0, failures, evidence: { designs: designs.length, files: files.length } })
}

export function computeCoverage(art) {
  const req = asObject(art['ART-20'])
  const imp = asObject(art['ART-30'])
  const des = asObject(art['ART-40'])
  const rules = asArray(req.rules)
  const acs = asArray(req.acceptance_criteria)
  const impacts = asArray(imp.impacts)
  const designs = asArray(des.designs)
  const files = asArray(des.file_changes)
  const notes = coverageNotesMap(des)
  const rows = []
  const idsOf = (list) => list.map((x) => x.id)

  const statusOf = (designsFor, filesFor) => {
    if (designsFor.length === 0) return '未覆盖'
    if (filesFor.length === 0) return '部分覆盖'
    return '已覆盖'
  }
  const pushRow = (ref_id, kind, designsFor, filesFor) => {
    if (!isNonEmptyString(ref_id)) return
    const first = designsFor[0] ?? null
    const status = statusOf(designsFor, filesFor)
    rows.push({
      ref_id,
      kind,
      design_id: first ? first.id ?? null : null,
      design_ids: idsOf(designsFor),
      section: first ? first.section ?? null : null,
      file_count: filesFor.length,
      status,
      note: notes.get(ref_id) ?? null,
    })
  }

  for (const rule of rules) {
    const relatedImpacts = impacts.filter((i) => asArray(i.rule_refs).includes(rule.id))
    const relatedAcs = acs.filter((ac) => asArray(ac.rule_ids).includes(rule.id))
    const designsFor = designs.filter(
      (d) =>
        asArray(d.rules).includes(rule.id) ||
        intersects(d.impact_refs, idsOf(relatedImpacts)) ||
        intersects(d.ac_refs, idsOf(relatedAcs)),
    )
    const filesFor = files.filter(
      (f) => intersects(f.design_refs, idsOf(designsFor)) || intersects(f.impact_refs, idsOf(relatedImpacts)),
    )
    pushRow(rule.id, 'rule', designsFor, filesFor)
  }
  for (const ac of acs) {
    const relatedImpacts = impacts.filter(
      (i) => asArray(i.acceptance_refs).includes(ac.id) || intersects(i.rule_refs, asArray(ac.rule_ids)),
    )
    const designsFor = designs.filter(
      (d) => asArray(d.ac_refs).includes(ac.id) || intersects(d.impact_refs, idsOf(relatedImpacts)),
    )
    const filesFor = files.filter(
      (f) =>
        asArray(f.ac_refs).includes(ac.id) ||
        intersects(f.design_refs, idsOf(designsFor)) ||
        intersects(f.impact_refs, idsOf(relatedImpacts)),
    )
    pushRow(ac.id, 'ac', designsFor, filesFor)
  }
  for (const impact of impacts) {
    const designsFor = designs.filter((d) => asArray(d.impact_refs).includes(impact.id))
    const filesFor = files.filter((f) => asArray(f.impact_refs).includes(impact.id))
    pushRow(impact.id, 'impact', designsFor, filesFor)
  }
  return {
    rows,
    summary: {
      已覆盖: rows.filter((r) => r.status === '已覆盖').length,
      部分覆盖: rows.filter((r) => r.status === '部分覆盖').length,
      未覆盖: rows.filter((r) => r.status === '未覆盖').length,
      total: rows.length,
    },
  }
}

function coverageNotesMap(des) {
  const map = new Map()
  const notes = des.coverage_notes
  if (Array.isArray(notes)) {
    for (const n of notes) {
      if (n && typeof n === 'object' && isNonEmptyString(n.ref_id)) map.set(n.ref_id, n.note ?? null)
    }
  } else if (notes && typeof notes === 'object') {
    for (const [k, v] of Object.entries(notes)) map.set(k, typeof v === 'string' ? v : v?.note ?? null)
  }
  return map
}

export function checkC17(art, ctx = {}) {
  const des = art['ART-40']
  if (!des) return result('C17', { passed: false, failures: ['ART-40 缺失'] })
  const coverage = ctx.coverage ?? computeCoverage(art)
  const failures = []
  const designsById = indexById(des.designs)
  const refs = new Set([
    ...asArray(asObject(art['ART-20']).rules).map((r) => r.id),
    ...asArray(asObject(art['ART-20']).acceptance_criteria).map((a) => a.id),
    ...asArray(asObject(art['ART-30']).impacts).map((i) => i.id),
  ])
  for (const row of coverage.rows) {
    if (!refs.has(row.ref_id)) failures.push(`覆盖行 ref_id=${row.ref_id} 不存在于上游`)
    if (row.design_id !== null && !designsById.has(row.design_id)) {
      failures.push(`覆盖行 ${row.ref_id} 的 design_id=${row.design_id} 不存在于 ART-40.designs[]`)
    }
    if (row.design_id && designsById.has(row.design_id)) {
      const d = designsById.get(row.design_id)
      if (row.section !== (d.section ?? null)) failures.push(`覆盖行 ${row.ref_id} 的 section 与 DESIGN ${row.design_id} 不一致`)
    }
    if ((row.status === '未覆盖' || row.status === '部分覆盖') && !isNonEmptyString(row.note)) {
      failures.push(`覆盖行 ${row.ref_id} 状态=${row.status} 但 ART-40.coverage_notes[] 无说明`)
    }
  }
  return result('C17', { passed: failures.length === 0, failures, vacuous: coverage.rows.length === 0, evidence: coverage.summary })
}

export function checkC20(art) {
  const des = art['ART-40']
  if (!des) return result('C20', { passed: false, failures: ['ART-40 缺失'] })
  const failures = []
  const migration = asObject(des.migration)
  if (Object.keys(migration).length === 0) {
    failures.push('ART-40.migration 缺失（即使 required=false 也要写明理由）')
  }
  if (typeof migration.required !== 'boolean') {
    failures.push('migration.required 必须是布尔值')
  }
  if (!isNonEmptyString(migration.reason)) failures.push('migration.reason 不能为空')
  if (migration.required === true) {
    const steps = asArray(migration.steps)
    if (steps.length === 0) failures.push('migration.required=true 但 migration.steps 为空')
    if (!isNonEmptyString(migration.rollback)) failures.push('migration.required=true 但 migration.rollback 为空')
    const rollback = asObject(des.rollback)
    if (!isNonEmptyString(rollback.data_rollback)) failures.push('migration.required=true 但 rollback.data_rollback 为空')
    const ddl = steps.map((s) => (typeof s === 'string' ? s : JSON.stringify(s))).join('\n')
    const irreversible = /\b(?:DROP|TRUNCATE)\b|\bMODIFY\s+COLUMN\b|\bCHANGE\s+COLUMN\b|\bALTER\s+COLUMN\b[^;]*\bTYPE\b|\bSET\s+DATA\s+TYPE\b/i.test(ddl)
    if (irreversible) {
      const ra = asObject(migration.risk_acceptance ?? des.risk_acceptance)
      if (ra.accepted !== true || !isNonEmptyString(ra.decided_at)) {
        failures.push('DDL 含不可逆操作（DROP/TRUNCATE/改类型）但缺人工签署的 risk_acceptance{accepted:true, decided_at}')
      }
    }
  }
  return result('C20', { passed: failures.length === 0, failures, evidence: { migrationRequired: migration.required === true } })
}

export function checkC25(art, ctx = {}) {
  const req = art['ART-20']
  const des = art['ART-40']
  if (!req || !des) return result('C25', { passed: false, failures: [!req ? 'ART-20 缺失' : null, !des ? 'ART-40 缺失' : null].filter(Boolean) })
  const acs = asArray(req.acceptance_criteria)
  const acById = indexById(acs)
  const designs = asArray(des.designs)
  const designsById = indexById(designs)
  const files = asArray(des.file_changes)
  const mappings = asArray(des.ac_test_mapping)
  const failures = []
  const pendingHuman = []

  // ① 每条 automatable=true 的 AC 至少被一个 file_changes[kind=测试].ac_refs 覆盖
  for (const ac of acs) {
    if (ac.automatable !== true) continue
    const covered = files.some((f) => f.kind === '测试' && asArray(f.ac_refs).includes(ac.id))
    if (!covered) failures.push(`AC ${ac.id} 是 automatable=true 但没有 kind=测试 的 file_changes[].ac_refs 覆盖：TDD 落点缺失`)
    const maps = mappings.filter((m) => m.ac_id === ac.id)
    if (maps.length === 0) failures.push(`AC ${ac.id} 是 automatable=true 但 ac_test_mapping[] 没有条目`)
    else if (!maps.some((m) => m.coverage === '完整')) {
      pendingHuman.push(`AC ${ac.id} 的 ac_test_mapping[] 无 coverage=完整 条目：G3 必须明确知悉补齐计划`)
    }
  }
  for (const f of files) {
    if (f.kind === '测试' && asArray(f.ac_refs).length === 0) {
      failures.push(`file_changes[seq=${f.seq ?? '?'} ${f.path ?? '?'}] kind=测试 但缺 ac_refs`)
    }
  }

  // ② mapping 引用闭合
  for (const [i, m] of mappings.entries()) {
    const label = `ac_test_mapping[${i}]`
    if (!acById.has(m.ac_id)) failures.push(`${label}.ac_id=${m.ac_id} 不存在于 ART-20.acceptance_criteria`)
    if (isNonEmptyString(m.design_ref) && !designsById.has(m.design_ref)) {
      failures.push(`${label}.design_ref=${m.design_ref} 不存在于 ART-40.designs[]`)
    }
    if (!['完整', '部分', '无'].includes(m.coverage)) {
      failures.push(`${label}.coverage 缺失或非法（取值 完整/部分/无）`)
    }
    if ((m.coverage === '部分' || m.coverage === '无') && !isNonEmptyString(m.note)) {
      failures.push(`${label} coverage=${m.coverage} 但缺 note`)
    }
    for (const tf of asArray(m.test_files)) {
      if (!isNonEmptyString(tf.path) || !isNonEmptyString(tf.method)) failures.push(`${label}.test_files[] 缺 path 或 method`)
    }
  }

  // ③ 同一 DESIGN 下测试变更 seq 必须小于首个生产变更 seq
  for (const design of designs) {
    const did = design.id
    const testSeqs = files.filter((f) => f.kind === '测试' && asArray(f.design_refs).includes(did)).map((f) => Number(f.seq))
    const prodSeqs = files.filter((f) => f.kind === '生产' && asArray(f.design_refs).includes(did)).map((f) => Number(f.seq))
    if (testSeqs.length > 0 && prodSeqs.length > 0) {
      const tMin = Math.min(...testSeqs)
      const pMin = Math.min(...prodSeqs)
      if (!(tMin < pMin)) {
        failures.push(`DESIGN ${did} 的测试变更最小 seq=${tMin} 不早于首个生产变更 seq=${pMin}：实现先于测试（TDD 名存实亡）`)
      }
    }
  }

  // seq 连续无重复
  const seqs = files.map((f) => f.seq)
  for (const s of seqs) {
    if (!Number.isInteger(s) || s < 1) failures.push(`file_changes[].seq 必须是正整数（当前 ${JSON.stringify(s)}）`)
  }
  const sorted = seqs.filter((s) => Number.isInteger(s)).sort((a, b) => a - b)
  if (new Set(sorted).size !== sorted.length) failures.push('file_changes[].seq 存在重复')
  if (sorted.length > 0 && sorted.some((s, i) => s !== i + 1)) {
    failures.push(`file_changes[].seq 必须从 1 连续无重复（当前 ${sorted.join(',')}）`)
  }
  for (const f of files) {
    if (!FILE_CHANGE_KINDS.includes(f.kind)) failures.push(`file_changes seq=${f.seq} 的 kind 非法（取值 ${FILE_CHANGE_KINDS.join('/')}）`)
    if (!FILE_OPERATIONS.includes(f.operation)) failures.push(`file_changes seq=${f.seq} 的 operation 非法（取值 ${FILE_OPERATIONS.join('/')}）`)
  }

  return result('C25', {
    passed: failures.length === 0,
    failures,
    pendingHuman,
    vacuous: acs.length === 0 && files.length === 0 && mappings.length === 0,
    evidence: { automatable: acs.filter((a) => a.automatable === true).length, mappings: mappings.length },
  })
}

// ── A5 ───────────────────────────────────────────────────────────────────────

export function checkC08(art) {
  const review = art['ART-50']
  if (!review) return result('C08', { passed: false, failures: ['ART-50 缺失'] })
  const failures = []
  if (!CONCLUSIONS.includes(review.conclusion)) {
    failures.push(`ART-50.conclusion 缺失或非法（取值 ${CONCLUSIONS.join('/')}）`)
  }
  if (review.conclusion === '不通过') {
    failures.push('A5 结论为 不通过：不得进入 G3')
  }
  for (const issue of asArray(review.issues)) {
    if (issue?.级别 === '阻断' && issue?.status === '未关闭') {
      failures.push(`问题 ${issue.id ?? '(无 id)'} 级别=阻断 且 status=未关闭：评审未通过`)
    }
  }
  return result('C08', { passed: failures.length === 0, failures, evidence: { conclusion: review.conclusion ?? null } })
}

export function checkC09(art) {
  const failures = []
  const current = new Map()
  for (const [id, doc] of Object.entries(art)) {
    if (!doc || Array.isArray(doc)) continue
    const header = asObject(doc.artifact)
    if (isNonEmptyString(header.bundle_id) && Number.isInteger(header.version)) current.set(header.bundle_id, header.version)
    if (!header.id) failures.push(`${id} 缺 artifact 公共头（artifact.id/type/version/status）`)
    else if (id !== 'ART-00' && header.id !== id) failures.push(`${id} 的 artifact.id=${header.id} 不一致`)
    if (id !== 'ART-00' && header.version !== undefined && !Number.isInteger(header.version)) {
      failures.push(`${id}.artifact.version 必须是整数`)
    }
  }

  const REF_RE = /^(A1|A2|A3|A4|A5)-\d+:v(\d+)$/
  const prefixMap = { A1: 'ART-10', A2: 'ART-20', A3: 'ART-30', A4: 'ART-40', A5: 'ART-50' }
  let refCount = 0
  const walk = (value, id, path) => {
    if (Array.isArray(value)) {
      value.forEach((v, i) => walk(v, id, `${path}[${i}]`))
      return
    }
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (k.endsWith('_text')) continue
        const next = path ? `${path}.${k}` : k
        if (/(?:_refs?|_ids|inputs|required_inputs)$/.test(k)) {
          for (const item of asArray(v)) {
            if (typeof item !== 'string') continue
            const m = REF_RE.exec(item.trim())
            if (!m) continue
            refCount += 1
            const [, prefix, ver] = m
            const targetId = prefixMap[prefix]
            const target = asObject(art[targetId])
            const cur = asObject(target.artifact).version
            if (!target || !Number.isInteger(cur)) {
              failures.push(`${id}.${next} 引用 ${item}，但当前 ${targetId} 缺失或无版本`)
            } else if (cur !== Number(ver)) {
              failures.push(`${id}.${next} 引用 ${item}，但当前 ${prefixMap[prefix]} 版本为 v${cur}：版本串味`)
            }
          }
        }
        walk(v, id, next)
      }
    }
  }
  for (const id of ['ART-20', 'ART-30', 'ART-40', 'ART-50']) {
    const doc = art[id]
    if (!doc || Array.isArray(doc)) continue
    walk(doc, id, '')
  }

  // bundle 内版本一致（若声明了 bundle_id）
  const byBundle = new Map()
  for (const [id, doc] of Object.entries(art)) {
    if (!doc || Array.isArray(doc)) continue
    const h = asObject(doc.artifact)
    if (!isNonEmptyString(h.bundle_id) || !Number.isInteger(h.version)) continue
    if (!byBundle.has(h.bundle_id)) byBundle.set(h.bundle_id, [])
    byBundle.get(h.bundle_id).push({ id, version: h.version })
  }
  for (const [bundle, items] of byBundle) {
    if (new Set(items.map((i) => i.version)).size > 1) {
      failures.push(`bundle ${bundle} 内文件版本不一致：${items.map((i) => `${i.id}=v${i.version}`).join(', ')}`)
    }
  }

  // baseline_id 与冻结记录一致（若产物上写了 baseline_id）
  const bf = asObject(asObject(art['ART-00']).baseline_freeze)
  if (isNonEmptyString(bf.baseline_id)) {
    for (const id of ['ART-10', 'ART-20', 'ART-30', 'ART-40', 'ART-50']) {
      const bid = asObject(art[id]).baseline_id
      if (isNonEmptyString(bid) && bid !== bf.baseline_id) {
        failures.push(`${id}.baseline_id=${bid} 与 baseline_freeze.baseline_id=${bf.baseline_id} 不一致`)
      }
    }
  }
  return result('C09', { passed: failures.length === 0, failures, vacuous: refCount === 0 && Object.values(art).every((d) => !d), evidence: { versionRefs: refCount } })
}

export function checkC10(art) {
  const manifest = asObject(art['ART-00'])
  const edits = asArray(manifest.human_edits)
  const failures = []
  if (edits.length === 0) return result('C10', { passed: true, vacuous: true, failures: [], evidence: { human_edits: 0 } })
  const gatesOfEdit = (edit) => {
    if (Array.isArray(edit.gates)) return edit.gates
    if (isNonEmptyString(edit.gate)) return [edit.gate]
    if (isNonEmptyString(edit.requires_gate)) return [edit.requires_gate]
    const cls = CHANGE_CLASSES[edit.type]
    return Array.isArray(cls?.gates) ? cls.gates : null
  }
  for (const edit of edits) {
    const label = edit.path ?? edit.field ?? edit.id ?? '(未登记修改)'
    if (!isNonEmptyString(edit.at)) {
      failures.push(`human_edits ${label} 缺 at：修改时间未知无法复核`)
      continue
    }
    const gates = gatesOfEdit(edit)
    if (gates === null) {
      failures.push(`human_edits ${label} 的变化类型无法机械判定对应门禁`)
      continue
    }
    for (const gate of gates) {
      const ap = asObject(asObject(manifest.approvals)[gate])
      if (ap.status !== '通过' || !isNonEmptyString(ap.decided_at)) {
        failures.push(`人工修改 ${label}（${edit.type ?? gate}）后 ${gate} 未重新确认为 通过`)
        continue
      }
      const dAt = Date.parse(ap.decided_at)
      const eAt = Date.parse(edit.at)
      if (Number.isNaN(dAt) || Number.isNaN(eAt) || !(dAt > eAt)) {
        failures.push(`人工修改 ${label}（at=${edit.at}）后 ${gate}.decided_at=${ap.decided_at} 不晚于修改时间`)
      }
    }
  }
  return result('C10', { passed: failures.length === 0, failures, evidence: { human_edits: edits.length } })
}

export function currentVersionForInput(art, input, ctx = {}) {
  const artifact = String(input?.artifact ?? '')
  const manifest = asObject(art['ART-00'])
  // ART-00 是 A0 的写入口，状态/派发每次写入都会递增其 artifact.version；
  // 冻结的输入是其中的「字段」而不是整份清单，因此各自按字段版本计
  // （environment_baseline_version / approvals.G1.version，缺省为 1）。
  if (artifact === 'ART-00.environment_baseline') {
    const v = Number(asObject(manifest).environment_baseline_version)
    return Number.isInteger(v) && v > 0 ? v : 1
  }
  if (artifact === 'ART-00.approvals.G1') {
    const v = Number(asObject(asObject(asObject(manifest.approvals).G1)).version)
    return Number.isInteger(v) && v > 0 ? v : 1
  }
  if (artifact.startsWith('ART-00.')) {
    return asObject(manifest.artifact).version ?? null
  }
  if (artifact === 'ART-20.acceptance_criteria') return asObject(asObject(art['ART-20']).artifact).version ?? null
  if (ARTIFACTS[artifact]) return asObject(asObject(art[artifact]).artifact).version ?? null
  const p = String(input?.path ?? '').split('#')[0]
  if (isNonEmptyString(p) && isNonEmptyString(ctx.usRoot)) {
    const abs = isAbsolute(p) ? p : join(ctx.usRoot, p)
    try {
      const doc = readYaml(abs)
      return asObject(asObject(doc).artifact).version ?? null
    } catch {
      return null
    }
  }
  return null
}

function freezeInputVersionFailures(art, ctx) {
  const manifest = asObject(art['ART-00'])
  const bf = asObject(manifest.baseline_freeze)
  const failures = []
  if (Object.keys(bf).length === 0) return failures
  const inputs = asArray(bf.inputs)
  if (inputs.length === 0) failures.push('baseline_freeze.inputs[] 为空：冻结记录未列出输入版本')
  for (const input of inputs) {
    const cur = currentVersionForInput(art, input, ctx)
    if (!Number.isInteger(input.version)) {
      failures.push(`baseline_freeze.inputs 中 ${input.artifact ?? input.path ?? '(未命名)'} 缺整数 version`)
      continue
    }
    if (cur === null) {
      failures.push(`baseline_freeze.inputs 中 ${input.artifact ?? input.path} 对应的当前产物不存在或不可解析`)
      continue
    }
    if (cur !== input.version) {
      // ART-00.approvals.G1 的“版本”按 G1 审批快照判定：冻结记录里的 g1_approval 与当前一致即视为未变化
      // （兼容没有字段 version 的既有记录，同时仍能发现 G1 被重新审批/变更）。
      let excused = false
      if (input.artifact === 'ART-00.approvals.G1') {
        const g1 = asObject(asObject(manifest.approvals).G1)
        const frozenG1 = asObject(bf.g1_approval)
        excused =
          g1.status === '通过' &&
          frozenG1.status === '通过' &&
          isNonEmptyString(g1.decided_at) &&
          g1.decided_at === frozenG1.decided_at
      }
      if (!excused) {
        failures.push(`基线记录 ${input.artifact ?? input.path}=v${input.version} 与当前版本 v${cur} 不一致`)
      }
    }
  }
  return failures
}

export function checkC12(art, ctx = {}) {
  const manifest = asObject(art['ART-00'])
  const failures = []
  const env = checkBaselineValidity(art, {
    specDocRequiredFields: ctx.specDocRequiredFields,
    changeTier: manifest.change_tier,
  })
  if (!env.valid) failures.push(...env.failures.map((f) => `环境基线无效：${f}`))
  // B0 是修复“冻结版本失配”的入口：重冻结时旧 baseline_freeze 必然与当前版本不同，
  // 由 C28 在冻结记录层面核对；此处只看环境基线本身（stage=B0 跳过旧冻结比对）。
  if (ctx.stage !== 'B0') failures.push(...freezeInputVersionFailures(art, ctx))
  return result('C12', { passed: failures.length === 0, failures, pendingHuman: env.pendingHuman, evidence: { baseline_valid: env.valid } })
}

export function checkC15(art, ctx = {}) {
  const stage = ctx.stage
  const map = { A1: 'ART-10', A2: 'ART-20', A3: 'ART-30', A4: 'ART-40', A5: 'ART-50' }
  const targets = stage === 'ALL' || stage === 'all' ? ['ART-10', 'ART-20', 'ART-30', 'ART-40', 'ART-50'] : [map[stage] ?? 'ART-50']
  const applicable = asArray(ctx.applicableChecks ?? ctx.applicable)
  const failures = []
  let reported = 0
  let missingDoc = false
  for (const id of targets) {
    const doc = art[id]
    if (!doc) {
      if (targets.length === 1) {
        failures.push(`${id} 缺失，无法核验检查项`)
        missingDoc = true
      }
      continue
    }
    const checklist = asArray(asObject(doc).checklist)
    reported += checklist.length
    const byId = new Map(checklist.map((c) => [c?.id, c]))
    if (targets.length === 1) {
      for (const cid of applicable) {
        if (!byId.has(cid)) failures.push(`${id} 检查项 ${cid} 适用但没有结论`)
      }
    }
    for (const entry of checklist) {
      const cid = entry?.id ?? '(无 id)'
      if (!isNonEmptyString(entry?.id)) failures.push(`${id}.checklist[] 存在无 id 条目`)
      if (!CHECKLIST_RESULTS.includes(entry?.result)) {
        failures.push(`${id} 检查项 ${cid} 的 result 非法（取值 ${CHECKLIST_RESULTS.join('/')}）`)
        continue
      }
      if (entry.result === '不适用' && !isNonEmptyString(entry.reason)) {
        failures.push(`${id} 检查项 ${cid} result=不适用 但缺理由`)
      }
      if (entry.result === '失败' && !isNonEmptyString(entry.reason)) {
        failures.push(`${id} 检查项 ${cid} result=失败 必须写清问题`)
      }
      if (entry.result === '失败') failures.push(`${id} 检查项 ${cid} 结论为 失败`)
    }
  }
  return result('C15', {
    passed: failures.length === 0,
    failures,
    vacuous: applicable.length === 0 && reported === 0 && !missingDoc,
    evidence: { applicable: applicable.length, reported },
  })
}

export function checkC16(art) {
  const manifest = asObject(art['ART-00'])
  const batch = manifest.batch
  if (!batch || typeof batch !== 'object' || Object.keys(batch).length === 0) {
    return result('C16', { passed: true, vacuous: true, failures: [], evidence: { batch: false } })
  }
  const imp = asObject(art['ART-30'])
  const ourFiles = new Set(asArray(imp.impacts).map((i) => asObject(i.target).file).filter(isNonEmptyString))
  const usId = manifest.us_id
  const b = asObject(batch)
  const claims = asArray(b.claims ?? b.us ?? [])
  const failures = []
  const dep = new Set(asArray(b.depends_on))
  const con = new Set(asArray(b.conflicts_with))
  for (const claim of claims) {
    const cid = claim.us_id ?? claim.id
    if (!isNonEmptyString(cid) || cid === usId) continue
    const files = [...asArray(claim.files), ...asArray(claim.touches)]
    const overlaps = claim.overlaps === true || files.some((f) => ourFiles.has(String(f))) || (ourFiles.size === 0 && asArray(claim.impacts).length > 0)
    if (!overlaps) continue
    const handled =
      dep.has(cid) ||
      con.has(cid) ||
      asArray(claim.depends_on).includes(usId) ||
      asArray(claim.conflicts_with).includes(usId) ||
      asArray(b.relationships).some((r) => (r?.us_id === cid && (r.depends_on === usId || r.conflicts_with === usId)))
    if (!handled) {
      failures.push(`批次模式下 US ${cid} 与当前 US 触点重叠，但未在 ART-00.batch 以 depends_on 或 conflicts_with 处理`)
    }
  }
  return result('C16', { passed: failures.length === 0, failures, evidence: { batch: true, overlappingUnhandled: failures.length } })
}

// ── G1 / B0 / 全阶段 ─────────────────────────────────────────────────────────

const NON_ANSWERS = /^(延期|待定|待确认|待补|稍后|以后再补|TODO|TBD)$/i

export function checkC27(art) {
  const questions = collectQuestions(art)
  if (questions.length === 0) return result('C27', { passed: true, vacuous: true, failures: [], evidence: { questions: 0 } })
  const answers = asArray(asObject(art['ART-00']).answers)
  const failures = []
  for (const q of questions) {
    const rec = [...answers].reverse().find((a) => asObject(a).q_id === q.q_id)
    if (!rec) {
      failures.push(`${q.q_id}（${q.source_id ?? q.source_type}）未在 ART-00.answers[] 中答复`)
      continue
    }
    if (!isNonEmptyString(rec.answer) || NON_ANSWERS.test(rec.answer.trim())) {
      failures.push(`${q.q_id} 的答复为空或属于延期表达：所有问题均为必答项`)
    }
    if (!isNonEmptyString(rec.answered_at)) failures.push(`${q.q_id} 的答复缺 answered_at`)
    if (!isNonEmptyString(rec.source)) failures.push(`${q.q_id} 的答复缺 source`)
  }
  return result('C27', { passed: failures.length === 0, failures, evidence: { questions: questions.length, answered: questions.filter((q) => q.answered).length } })
}

export function checkC28(art, ctx = {}) {
  const manifest = asObject(art['ART-00'])
  const bf = asObject(manifest.baseline_freeze)
  const failures = []
  if (Object.keys(bf).length === 0) {
    return result('C28', { passed: false, failures: ['ART-00.baseline_freeze 缺失：需求基线未冻结'] })
  }
  if (bf.passed !== true) failures.push('baseline_freeze.passed 不是 true')
  if (!isNonEmptyString(bf.baseline_id)) failures.push('baseline_freeze.baseline_id 缺失')
  const runBid = manifest.baseline_id
  if (isNonEmptyString(runBid) && runBid !== bf.baseline_id) {
    failures.push(`当前运行 baseline_id=${runBid} 与 baseline_freeze.baseline_id=${bf.baseline_id} 不一致`)
  }
  const launchBid = asObject(bf.launch_manifest).baseline_id
  if (isNonEmptyString(launchBid) && launchBid !== bf.baseline_id) {
    failures.push(`launch_manifest.baseline_id=${launchBid} 与 baseline_freeze.baseline_id=${bf.baseline_id} 不一致`)
  }
  failures.push(...freezeInputVersionFailures(art, ctx))
  const g1 = asObject(asObject(manifest.approvals).G1)
  if (g1.status !== '通过') failures.push(`approvals.G1.status=${g1.status ?? '未开始'}：需求基线仅在 G1 通过后冻结`)
  if (!isNonEmptyString(g1.decided_at)) failures.push('approvals.G1 缺 decided_at')
  if (!isNonEmptyString(bf.frozen_at)) failures.push('baseline_freeze 缺 frozen_at')
  if (isNonEmptyString(g1.decided_at) && isNonEmptyString(bf.frozen_at)) {
    const gAt = Date.parse(g1.decided_at)
    const fAt = Date.parse(bf.frozen_at)
    if (Number.isNaN(gAt) || Number.isNaN(fAt)) failures.push('G1.decided_at 或 baseline_freeze.frozen_at 不是合法时间')
    else if (!(fAt > gAt)) failures.push(`冻结时间 ${bf.frozen_at} 必须晚于 G1 通过时间 ${g1.decided_at}`)
  }
  if (bf.g1_approval && typeof bf.g1_approval === 'object') {
    if (bf.g1_approval.status !== '通过') failures.push('baseline_freeze.g1_approval.status 不是 通过')
  }
  // 规范集版本
  const envDocs = asArray(asObject(asObject(manifest.environment_baseline).documentation).docs)
  const specSet = asObject(bf.spec_set)
  if (envDocs.length > 0) {
    if (!Array.isArray(specSet.docs)) failures.push('baseline_freeze.spec_set.docs 缺失：规范版本必须参与冻结')
    else {
      for (const sd of asArray(specSet.docs)) {
        const cur = envDocs.find((d) => d.doc_id === sd.id || d.doc_id === sd.doc_id)
        if (!cur) failures.push(`baseline_freeze.spec_set 引用了当前不存在的规范 ${sd.id ?? sd.doc_id}`)
        else if (String(cur.version) !== String(sd.version)) {
          failures.push(`规范 ${sd.id ?? sd.doc_id} 冻结版本 ${sd.version} 与当前版本 ${cur.version} 不一致`)
        }
      }
    }
  }
  return result('C28', { passed: failures.length === 0, failures, evidence: { baseline_id: bf.baseline_id ?? null } })
}

export function checkC29(art, ctx = {}) {
  const manifest = asObject(art['ART-00'])
  const dispatches = asArray(manifest.dispatches)
  if (dispatches.length === 0) {
    return result('C29', { passed: true, vacuous: true, failures: [], evidence: { dispatches: 0, note: '空集通过（尚未派发）' } })
  }
  const budgets = ctx.config ? budgetsOf(ctx.config) : budgetsOf(null)
  const perStage = budgets.dispatch.per_stage
  const perUs = budgets.dispatch.per_us
  const failures = []
  const stageCounts = {}
  const required = ['id', 'at', 'run_id', 'stage', 'role', 'purpose', 'instance_label', 'round', 'input_refs', 'write_scope', 'result', 'counted_against']
  for (const [i, d] of dispatches.entries()) {
    const label = d?.id ?? `dispatches[${i}]`
    for (const f of required) {
      if (d?.[f] === undefined || d?.[f] === null || (typeof d[f] === 'string' && d[f].trim() === '')) {
        failures.push(`${label} 缺字段 ${f}`)
      }
    }
    if (!DISPATCH_ROLES.includes(d?.role)) failures.push(`${label}.role=${JSON.stringify(d?.role)} 不在派发白名单 {A1,A2,A3,A4,A5}`)
    if (!DISPATCH_PURPOSES.includes(d?.purpose)) failures.push(`${label}.purpose=${JSON.stringify(d?.purpose)} 非法（产出/修订/整合）`)
    if (d?.purpose === '整合' && d?.role !== 'A3') failures.push(`${label} purpose=整合 但 role=${d?.role}：整合仅 A3 可用`)
    if (isNonEmptyString(d?.stage) && d.stage !== d?.role) failures.push(`${label}.stage=${d.stage} 与 role=${d?.role} 不一致`)
    if (!DISPATCH_RESULTS.includes(d?.result)) failures.push(`${label}.result=${JSON.stringify(d?.result)} 非法（已产出/空返回/超时/越界）`)
    if (d?.counted_against !== undefined && !['stage_budget', 'rework_budget'].includes(d.counted_against)) {
      failures.push(`${label}.counted_against=${JSON.stringify(d.counted_against)} 非法（stage_budget/rework_budget）`)
    }
    if (d?.input_refs !== undefined && !Array.isArray(d.input_refs)) failures.push(`${label}.input_refs 必须是数组`)
    if (d?.write_scope !== undefined && !Array.isArray(d.write_scope)) failures.push(`${label}.write_scope 必须是数组`)
    const counted = d?.counted_against ?? (d?.purpose === '修订' ? 'rework_budget' : 'stage_budget')
    if (counted === 'stage_budget' && DISPATCH_ROLES.includes(d?.stage)) {
      stageCounts[d.stage] = (stageCounts[d.stage] ?? 0) + 1
    }
  }
  if (dispatches.length > perUs) {
    failures.push(`单 US 派发总数 ${dispatches.length} 超过预算 ${perUs}：派发预算耗尽`)
  }
  const degradations = asArray(manifest.degradations)
  for (const [stage, count] of Object.entries(stageCounts)) {
    const limit = Number(perStage[stage] ?? 0)
    if (count <= limit) continue
    const deg = degradations.find(
      (g) =>
        ['实例合并', '预算裁剪'].includes(g?.type) &&
        (g.stage === stage || asArray(g.stages).includes(stage) || String(g.detail ?? g.reason ?? '').includes(stage)),
    )
    if (!deg) {
      failures.push(`阶段 ${stage} 首轮实例数 ${count} 超过预算 ${limit}，且 ART-00.degradations[] 无 实例合并/预算裁剪 留痕`)
    }
  }
  return result('C29', {
    passed: failures.length === 0,
    failures,
    evidence: { dispatches: dispatches.length, per_us: perUs, stage_counts: stageCounts, budget: perStage },
  })
}

// ── A5 自检（非 C 编号，A5 退出条件）──────────────────────────────────────────

export function checkA5Independence(art, ctx = {}) {
  const review = asObject(art['ART-50'])
  if (!art['ART-50']) return selfResult('A5-IND', 'A5 独立检索下限', { failures: ['ART-50 缺失'] })
  const budgets = ctx.config ? budgetsOf(ctx.config) : budgetsOf(null)
  const failures = []
  const inv = asObject(review.independent_verification)
  const queries = asArray(inv.queries)
  const valid = queries.filter((q) => q && q.reused_from_a3 !== true)
  const reused = queries.filter((q) => q && q.reused_from_a3 === true)
  if (reused.length > 0) failures.push(`independent_verification.queries[] 有 ${reused.length} 条 reused_from_a3=true：A5 必须自己检索，不得复用 A3`)
  if (valid.length < budgets.a5_independent_queries_min) {
    failures.push(`独立检索次数 ${valid.length} < ${budgets.a5_independent_queries_min}（§10.2 硬性下限）`)
  }
  for (const q of valid) {
    if (!isNonEmptyString(q.query)) failures.push('independent_verification.queries[] 条目缺 query 检索词')
  }
  const matchesImpact = (q, impact) => {
    if (q.impact_ref === impact.id) return true
    const target = asObject(impact.target)
    const text = `${q.query ?? ''} ${q.scope ?? ''} ${q.target ?? ''}`
    return (
      text.includes(String(impact.id ?? '')) ||
      (isNonEmptyString(target.file) && text.includes(target.file)) ||
      (isNonEmptyString(target.symbol) && text.includes(target.symbol))
    )
  }
  const impacts = asArray(asObject(art['ART-30']).impacts)
  for (const impact of impacts) {
    if (impact.impact_type === '必改') {
      const ok = valid.some((q) => q.kind === 'caller' && matchesImpact(q, impact))
      if (!ok) failures.push(`必改触点 ${impact.id} 缺独立调用方检索（kind=caller 且指向该触点，≥${budgets.a5_mandatory_caller_queries_min} 次）`)
    }
    if (isContractImpact(impact)) {
      const ok = valid.some((q) => q.kind === 'contract_consumer' && matchesImpact(q, impact))
      if (!ok) failures.push(`契约类触点 ${impact.id} 缺独立消费方检索（kind=contract_consumer，≥${budgets.a5_contract_consumer_queries_min} 次）`)
    }
  }
  const countKind = (k) => valid.filter((q) => q.kind === k).length
  if (countKind('tenant') < budgets.a5_tenant_queries_min) failures.push(`租户路径独立检索 < ${budgets.a5_tenant_queries_min} 次（kind=tenant）`)
  if (countKind('config') < budgets.a5_config_queries_min) failures.push(`配置引用独立检索 < ${budgets.a5_config_queries_min} 次（kind=config）`)
  const reviewed = new Set(asArray(inv.layers_reviewed))
  const tier = asObject(asObject(art['ART-00']).change_tier)
  const requiredLayers = tier === '轻量' ? ['L1', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8'] : ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8']
  for (const l of requiredLayers) {
    if (!reviewed.has(l)) failures.push(`八层评审缺 ${l} 的记录（change_tier=${tier ?? '未记录'}）`)
  }
  return selfResult('A5-IND', 'A5 独立检索下限', { failures, evidence: { queries: valid.length, reused: reused.length } })
}

export function checkA5AcVerification(art) {
  if (!art['ART-50']) return selfResult('A5-AC', 'A5 AC 可验证性复核', { failures: ['ART-50 缺失'] })
  const review = asObject(art['ART-50'])
  const req = asObject(art['ART-20'])
  const acs = asArray(req.acceptance_criteria)
  const acIds = new Set(acs.map((a) => a.id))
  const failures = []
  const verifications = asArray(review.ac_verification)
  for (const v of verifications) {
    if (!AC_VERIFICATION_VERDICTS.includes(v?.verdict)) {
      failures.push(`ac_verification ${v?.ac_id ?? '(无 ac_id)'} verdict 缺失或非法（取值 ${AC_VERIFICATION_VERDICTS.join('/')}）`)
    }
    if (!acIds.has(v?.ac_id)) failures.push(`ac_verification 的 ac_id=${v?.ac_id} 不存在于 ART-20.acceptance_criteria`)
    if (!isNonEmptyString(v?.assertion_check)) failures.push(`ac_verification ${v?.ac_id} 缺 assertion_check`)
    if (!isNonEmptyString(v?.test_mapping_check)) failures.push(`ac_verification ${v?.ac_id} 缺 test_mapping_check`)
    if (v?.verdict === '错误') failures.push(`ac_verification ${v?.ac_id} verdict=错误：AC 断言不成立或测试与 AC 不符（阻断）`)
  }
  for (const ac of acs) {
    if (ac.automatable !== true) continue
    if (!verifications.some((v) => v?.ac_id === ac.id)) {
      failures.push(`ac_verification[] 未覆盖 automatable=true 的 AC ${ac.id}`)
    }
  }
  const weak = verifications.filter((v) => v?.verdict === '偏弱')
  return selfResult('A5-AC', 'A5 AC 可验证性复核', {
    failures,
    evidence: { acs: acs.length, verifications: verifications.length, weak: weak.length },
  })
}

export function checkA5Consistency(art) {
  if (!art['ART-50']) return selfResult('A5-SELF', 'A5 结论与问题状态自洽', { failures: ['ART-50 缺失'] })
  const review = asObject(art['ART-50'])
  const failures = []
  const conclusion = review.conclusion
  const issues = asArray(review.issues)
  const openBlocking = issues.filter((i) => i['级别'] === '阻断' && i.status === '未关闭')
  if (conclusion === '不通过' && openBlocking.length === 0) {
    failures.push('conclusion=不通过 但没有 级别=阻断 且 status=未关闭 的问题：结论与问题状态不自洽')
  }
  if ((conclusion === '通过' || conclusion === '有条件通过') && openBlocking.length > 0) {
    failures.push(`conclusion=${conclusion} 但存在未关闭的阻断问题`)
  }
  const conditions = asArray(review.conditions)
  if (conclusion === '有条件通过') {
    if (conditions.length === 0) failures.push('conclusion=有条件通过 但 conditions[] 为空')
    for (const c of conditions) {
      if (!CONDITION_STATUSES.includes(c?.status)) failures.push(`条件 ${c?.id ?? '(无 id)'} status 缺失或非法（取值 ${CONDITION_STATUSES.join('/')}）`)
      if (!isNonEmptyString(c?.description)) failures.push(`条件 ${c?.id ?? '(无 id)'} 缺 description（明确关闭条件）`)
      if (c?.status === '已关闭') {
        if (!isNonEmptyString(c.closed_at)) failures.push(`条件 ${c.id} 已关闭 但缺 closed_at`)
        if (!isNonEmptyString(c.closed_note)) failures.push(`条件 ${c.id} 已关闭 但缺 closed_note`)
      }
    }
  } else if (conditions.length > 0) {
    for (const c of conditions) {
      if (!CONDITION_STATUSES.includes(c?.status)) failures.push(`条件 ${c?.id ?? '(无 id)'} status 非法`)
    }
  }
  if (conclusion === '不通过') {
    const revs = asArray(review.revision_instructions)
    if (revs.length === 0) failures.push('conclusion=不通过 但 revision_instructions[] 为空：无法定向返工')
    for (const r of revs) {
      const target = r?.return_to ?? r?.target ?? r?.target_agent
      if (!['A1', 'A2', 'A3', 'A4'].includes(target)) failures.push(`revision_instructions ${r?.id ?? '(无 id)'} 的 return_to/target 非法（A1-A4）`)
    }
  }
  for (const issue of issues) {
    if (issue?.级别 === '阻断' && issue.status === '未关闭' && !isNonEmptyString(issue.return_to)) {
      failures.push(`阻断问题 ${issue.id ?? '(无 id)'} 缺 return_to：无法定向返工`)
    }
  }
  if (typeof review.round !== 'number' || review.round < 1) failures.push('ART-50.round 缺失或非法')
  return selfResult('A5-SELF', 'A5 结论与问题状态自洽', { failures, evidence: { conclusion, open_blocking: openBlocking.length } })
}

export function checkC06_ADR(art) { return checkC06(art) }

// ── 校验引擎 ─────────────────────────────────────────────────────────────────

const CHECK_IMPL = {
  C01: checkC01,
  C02: checkC02,
  C03: checkC03,
  C04: (art) => {
    const imp = art['ART-30']
    if (!imp) return result('C04', { passed: false, failures: ['ART-30 缺失'] })
    const highs = asArray(imp.impacts).filter((i) => i.risk === '阻断' || i.risk === '高')
    if (highs.length === 0) return result('C04', { passed: true, vacuous: true, failures: [], evidence: { highImpacts: 0 } })
    const g2 = asObject(asObject(asObject(art['ART-00']).approvals).G2)
    const failures = []
    if (g2.status !== '通过' || !isNonEmptyString(g2.decided_at)) {
      failures.push(`存在 阻断/高 风险触点（${highs.map((h) => h.id).join(', ')}）但 G2 尚未 通过（当前 ${g2.status ?? '未开始'}）`)
    }
    return result('C04', { passed: failures.length === 0, failures, evidence: { highImpacts: highs.length } })
  },
  C05: checkC05,
  C06: checkC06,
  C07: checkC07,
  C08: checkC08,
  C09: checkC09,
  C10: checkC10,
  C11: checkC11,
  C12: checkC12,
  C13: checkC13,
  C14: checkC14,
  C15: checkC15,
  C16: checkC16,
  C17: checkC17,
  C18: () => result('C18', { passed: true, vacuous: true, failures: [], evidence: { reserved: true } }),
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
}

export function runCheck(id, art, ctx = {}) {
  const fn = CHECK_IMPL[id]
  if (!fn) throw new Error(`未实现 C 规则 ${id}`)
  const c = { ...ctx }
  if (id === 'C17') c.coverage = ctx.coverage ?? computeCoverage(art)
  if (id === 'C15' && !c.stage) c.stage = ctx.stage ?? 'A5'
  return fn(art, c)
}

const ALL_CHECKS = Object.keys(CHECKS).filter((id) => id !== 'C18')

export function checksListForStage(stage, art) {
  if (stage === 'A1') return ['C13', 'C14', 'C12', 'C29']
  if (stage === 'A2') return ['C01', 'C02', 'C19', 'C26', 'C12', 'C29', 'C09']
  if (stage === 'A3') return ['C03', 'C21', 'C22', 'C23', 'C24', 'C12', 'C29', 'C16', 'C09']
  if (stage === 'A4') return ['C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C19', 'C20', 'C25', 'C12', 'C29', 'C09']
  if (stage === 'A5') return ['C08', 'C09', 'C12', 'C15', 'C29']
  if (stage === 'B0') return ['C28', 'C12', 'C09']
  if (stage === 'G1') return ['C27', 'C12', 'C29']
  if (stage === 'G2') return ['C12', 'C28', 'C29', 'C04']
  if (stage === 'G3') return ['C01', 'C02', 'C03', 'C05', 'C06', 'C07', 'C08', 'C09', 'C11', 'C12', 'C15', 'C17', 'C19', 'C20', 'C25', 'C26', 'C27', 'C28', 'C29']
  if (stage === 'ALL' || stage === 'all') return [...ALL_CHECKS, 'C10']
  return []
}

export function verifyStage(stage, loaded, ctx = {}) {
  const { art } = loaded
  const ids = checksListForStage(stage, art)
  const results = []
  const seen = new Set()
  const run = (id) => {
    if (seen.has(id)) return
    seen.add(id)
    const subCtx = { ...ctx, stage: stage === 'G3' ? 'A5' : stage === 'ALL' || stage === 'all' ? 'ALL' : stage }
    results.push(runCheck(id, art, subCtx))
  }
  for (const id of ids) run(id)
  if (stage === 'A5') {
    results.push(checkA5Independence(art, ctx))
    results.push(checkA5AcVerification(art))
    results.push(checkA5Consistency(art))
  }
  if (stage === 'G3' || stage === 'ALL' || stage === 'all') {
    // G3 同时需要 A5 的自检项
    const a5ids = ['A5-IND', 'A5-AC', 'A5-SELF']
    if (!a5ids.every((id) => results.some((r) => r.id === id))) {
      results.push(checkA5Independence(art, ctx))
      results.push(checkA5AcVerification(art))
      results.push(checkA5Consistency(art))
    }
  }
  let coverage = null
  if (stage === 'A4' || stage === 'G3' || stage === 'ALL' || stage === 'all') {
    coverage = computeCoverage(art)
  }
  const checks = results.map((r) => ({
    id: r.id,
    name: r.name ?? CHECKS[r.id]?.name ?? r.id,
    strength: r.strength ?? 'A',
    timing: r.timing ?? '门禁前',
    passed: r.passed,
    vacuous: r.vacuous === true,
    failures: r.failures ?? [],
    pendingHuman: r.pendingHuman ?? [],
    evidence: r.evidence ?? null,
  }))
  const failedChecks = checks.filter((c) => !c.passed)
  const pendingHuman = checks.flatMap((c) => c.pendingHuman)
  const failures = failedChecks.flatMap((c) =>
    c.failures.length > 0 ? c.failures.map((f) => `${c.id}: ${f}`) : [`${c.id}: 存在未自动判定的项（pendingHuman），不得默认通过`],
  )
  return {
    passed: failedChecks.length === 0 && pendingHuman.length === 0,
    stage,
    us_id: loaded.art?.['ART-00']?.us_id ?? null,
    checks,
    failures,
    pendingHuman,
    coverage,
    stateAfterSuggested: null,
  }
}

export { limitsOf }
