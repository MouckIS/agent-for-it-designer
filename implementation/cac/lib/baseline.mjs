#!/usr/bin/env node
/**
 * B0 需求基线初始化（§7）：确定性适配器，不是 Agent，不做任何专业判断。
 *
 * 职责：入口校验 → 分配 baseline_id（序号递增）→ 回填 ART-20/ART-25 的 baseline_id
 * （回填本身递增版本）→ 逐文件算哈希 → 写 ART-05（含 launch_manifest）→ 供 WF2 启动。
 *
 * 纪律：
 *   - 只有 G1 APPROVED 时才可执行；不是 Agent，不写审批记录、不改 status
 *   - baseline_id 由序号分配，不由时钟；重冻结 supersedes 旧值，不覆盖历史版本
 *   - 失败不写半份 ART-05（passed=false 不生成产物）
 *   - 哈希口径与 SRC-HASH / C28 完全一致（artifacts.freezeHashOfPath）
 *
 * 用法：
 *   node .cac/lib/baseline.mjs --us US-2026-001 [--root docs/awf] [--config .cac/cac-config.yaml]
 * 退出码：0 成功；1 校验失败（入口校验不通过，不写 ART-05）；2 参数/输入错误
 */
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { approvalHashOf, contentHashOf, freezeHashOfPath, readYaml, specSetHashOf } from './artifacts.mjs'
import { dump as dumpYaml } from './yaml.mjs'
import { loadUs, checkC01, checkC02, checkC09, checkC12, checkC19, checkC26, checkC27, checkSourceHashes } from './checks.mjs'
import { checkBaselineValidity } from './baseline-validate.mjs'
import { renderArt26 } from './questions.mjs'
import { asArray, asObject, isNonEmptyString } from './util.mjs'

const DEFAULT_FREEZE_INPUTS = [
  { artifact: 'ART-01', path: '00-workflow/analysis-baseline.yaml' },
  { artifact: 'ART-10', path: '01-source/source-package.yaml' },
  { artifact: 'ART-20', path: '02-requirement/requirement-package.yaml' },
  { artifact: 'ART-25', path: '02-requirement/acceptance-criteria.yaml' },
  { artifact: 'ART-26', path: '02-requirement/open-questions.md' },
  { artifact: 'ART-00.approvals.G1', path: '00-workflow/workflow-manifest.yaml#approvals.G1' },
  { artifact: 'SPEC-SET', path: 'docs/spec/' },
]

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) out[key] = true
    else { out[key] = next; i += 1 }
  }
  return out
}

function readJsonStdout(obj) {
  process.stdout.write(`${JSON.stringify(obj, null, 2)}\n`)
}

/**
 * 核心冻结逻辑（可被测试直接调用）。
 * @returns {{passed: boolean, baseline_id?: string, version?: number, inputs?: any[], failures: string[], checks?: any[], unchanged?: boolean, written?: string}}
 */
export function freezeBaseline({ usId, root = 'docs/awf', configPath = null }) {
  const usRoot = `${root}/${usId}`
  const config = configPath && existsSync(configPath) ? readYaml(configPath) : null
  const baselineCfg = asObject(config?.baseline)
  const freezeInputs = asArray(baselineCfg.freeze_inputs).length > 0 ? baselineCfg.freeze_inputs : DEFAULT_FREEZE_INPUTS

  const manifestPath = `${usRoot}/00-workflow/workflow-manifest.yaml`
  const manifest = readYaml(manifestPath)
  if (!manifest) return { passed: false, failures: [`${manifestPath} 不存在：A0 尚未初始化 ART-00`] }

  const failures = []
  const approval = asObject(asObject(manifest.approvals).G1)
  if (baselineCfg.require_g1_approved !== false && approval.status !== 'APPROVED') {
    failures.push(`approvals.G1.status=${approval.status ?? 'not_started'}：只有 G1 APPROVED 才可启动 B0`)
  }
  if (!isNonEmptyString(approval.approver)) failures.push('approvals.G1 缺审批人真实姓名')
  if (!isNonEmptyString(approval.decided_at)) failures.push('approvals.G1 缺 decided_at')

  const loaded = loadUs(usRoot, 'B0')
  const { art } = loaded
  // B0 不要求 ART-05 已存在；C28 在写盘前不跑
  const baseline = art['ART-01'] ?? readYaml(`${usRoot}/00-workflow/analysis-baseline.yaml`)
  if (!baseline) failures.push('ART-01 缺失：分析基线未登记')
  const baselineValidity = baseline ? checkBaselineValidity(baseline, manifest) : { valid: false, failures: ['ART-01 缺失'] }
  if (!baselineValidity.valid) failures.push(...baselineValidity.failures.map((f) => `基线无效：${f}`))

  // 入口校验：C27 / C01 / C02 / C19 / C26 / C12 / C09
  const checks = []
  const runCheck = (fn, args = {}) => {
    const r = fn(art, args)
    checks.push({ id: r.id, passed: r.passed, failures: r.failures ?? [] })
    for (const f of asArray(r.failures)) failures.push(`${r.id}: ${f}`)
    return r
  }
  runCheck(checkC27)
  const artForChecks = { ...art, 'ART-25': art['ART-25'] }
  runCheck(checkC01, {})
  const c02 = checkC02(artForChecks)
  checks.push({ id: 'C02', passed: c02.passed, failures: c02.failures ?? [] })
  for (const f of asArray(c02.failures)) failures.push(`C02: ${f}`)
  const c19 = checkC19(artForChecks, { baseline, usModules: baseline?.modules ?? [] })
  checks.push({ id: 'C19', passed: c19.passed, failures: c19.failures ?? [] })
  for (const f of asArray(c19.failures)) failures.push(`C19: ${f}`)
  runCheck(checkC26)
  const c12 = checkC12({ ...art, 'ART-05': null }, { baselineValid: baselineValidity.valid, baselineFailures: baselineValidity.failures })
  checks.push({ id: 'C12', passed: c12.passed, failures: c12.failures ?? [] })
  for (const f of asArray(c12.failures)) failures.push(`C12: ${f}`)
  const c09 = checkC09(artForChecks)
  checks.push({ id: 'C09', passed: c09.passed, failures: c09.failures ?? [] })
  for (const f of asArray(c09.failures)) failures.push(`C09: ${f}`)

  // 冻结输入文件必须存在且可解析
  for (const spec of freezeInputs) {
    const item = typeof spec === 'string' ? { artifact: spec, path: null } : spec
    if (!item.path) continue
    if (String(item.path).includes('#approvals.G1')) continue
    if (item.artifact === 'SPEC-SET') continue
    if (!existsSync(join(usRoot, item.path))) failures.push(`冻结输入 ${item.artifact} 不存在：${item.path}`)
  }
  if (failures.length > 0) {
    checks.push({ id: 'SRC-HASH', passed: true, vacuous: true, failures: [] })
    return { passed: false, failures, checks }
  }

  const existingPath = `${usRoot}/00-workflow/baseline-freeze.yaml`
  const existing = existsSync(existingPath) ? readYaml(existingPath) : null

  // 幂等：同一份输入已成功冻结且未被改动时，不重复生成新基线
  if (existing && existing.passed === true && isNonEmptyString(existing.baseline_id)) {
    const sameBid =
      asObject(asObject(art['ART-20']).artifact).baseline_id === existing.baseline_id &&
      asObject(asObject(art['ART-25']).artifact).baseline_id === existing.baseline_id
    const sameG1 = (existing.g1_approval_hash ?? asObject(existing.g1_approval).approval_hash ?? null) === (manifest.approvals?.G1?.prev_approval_hash ?? null)
    let sameInputs = true
    for (const input of asArray(existing.inputs)) {
      let actual = null
      if (input.artifact === 'SPEC-SET' || String(input.path ?? '').includes('docs/spec')) {
        actual = specSetHashOf(asObject(asObject(baseline).documentation).docs)
      } else if (String(input.path ?? '').includes('#approvals.G1')) {
        actual = approvalHashOf(manifest.approvals?.G1)
      } else {
        actual = freezeHashOfPath(usRoot, input.path)
      }
      if (actual !== input.content_hash) { sameInputs = false; break }
    }
    if (sameInputs && sameBid && sameG1) {
      checks.push({ id: 'SRC-HASH', passed: true, failures: [] })
      return { passed: true, unchanged: true, baseline_id: existing.baseline_id, version: asObject(existing.artifact).version ?? 1, inputs: asArray(existing.inputs), failures: [], checks, written: existingPath }
    }
  }

  // 分配 baseline_id：从已有 ART-05 历史推导，不读时钟
  let seq = 1
  if (existing && isNonEmptyString(existing.baseline_id)) {
    const m = new RegExp(`^BASE-${usId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`).exec(existing.baseline_id)
    if (m) seq = Number(m[1]) + 1
  }
  const baselineId = `BASE-${usId}-${String(seq).padStart(2, '0')}`

  // 回填 baseline_id 到 ART-20 / ART-25（算哈希之前；回填本身版本递增，记 rebind）
  for (const id of ['ART-20', 'ART-25']) {
    const doc = art[id]
    if (!doc) continue
    const docPath = `${usRoot}/${id === 'ART-20' ? '02-requirement/requirement-package.yaml' : '02-requirement/acceptance-criteria.yaml'}`
    const artifact = asObject(doc.artifact)
    const oldBid = artifact.baseline_id ?? doc.baseline_id ?? null
    if (oldBid !== baselineId) {
      doc.baseline_id = baselineId
      if (doc.artifact) {
        doc.artifact = { ...artifact, baseline_id: baselineId, version: Number(artifact.version ?? 1) + 1 }
      }
      if (oldBid !== null && doc.artifact) {
        doc.artifact.rebind_from = oldBid
      }
      doc.artifact = { ...doc.artifact, content_hash: contentHashOf(doc) }
      writeFileSync(docPath, dumpYaml(doc), 'utf8')
    }
  }

  // 回填完成后再机械重渲染 ART-26（视图必须反映回填后的 ART-20/ART-25 版本，否则冻结后重渲染会改变哈希）
  if (art['ART-10'] && art['ART-20']) {
    const rendered = renderArt26(usId, { ...art, 'ART-00': manifest, 'ART-25': art['ART-25'] ?? {} })
    writeFileSync(`${usRoot}/02-requirement/open-questions.md`, rendered, 'utf8')
  }

  // 逐文件算哈希（去掉 content_hash 后规范化）
  const inputs = []
  for (const spec of freezeInputs) {
    const item = typeof spec === 'string' ? { artifact: spec, path: null } : spec
    const artifact = item.artifact ?? item.id
    let inputPath = item.path ?? null
    if (!inputPath) {
      const map = {
        'ART-01': '00-workflow/analysis-baseline.yaml',
        'ART-10': '01-source/source-package.yaml',
        'ART-20': '02-requirement/requirement-package.yaml',
        'ART-25': '02-requirement/acceptance-criteria.yaml',
        'ART-26': '02-requirement/open-questions.md',
        'ART-00.approvals.G1': '00-workflow/workflow-manifest.yaml#approvals.G1',
        'SPEC-SET': 'docs/spec/',
      }
      inputPath = map[artifact] ?? null
    }
    if (!inputPath) { failures.push(`冻结输入 ${artifact} 缺 path`); continue }
    let hash = null
    let version = null
    if (artifact === 'SPEC-SET') {
      hash = specSetHashOf(asObject(asObject(baseline).documentation).docs)
      version = asArray(asObject(asObject(baseline).documentation).docs).length
    } else if (String(inputPath).includes('#approvals.G1') || String(artifact).includes('approvals.G1')) {
      hash = approvalHashOf(manifest.approvals?.G1)
      version = 1
    } else {
      hash = freezeHashOfPath(usRoot, inputPath)
      let docArtifact = {}
      if (inputPath.endsWith('.yaml') || inputPath.endsWith('.yml')) {
        try { docArtifact = asObject(readYaml(join(usRoot, inputPath))?.artifact) } catch { docArtifact = {} }
      }
      version = docArtifact.version ?? asObject(asObject(art[artifact]).artifact).version ?? null
      if (artifact === 'ART-26') version = asObject(asObject(art['ART-20']).artifact).version ?? version
    }
    if (hash === null) { failures.push(`冻结输入 ${artifact} 无法计算哈希：${inputPath}`); continue }
    inputs.push({ artifact, path: inputPath, version, content_hash: hash })
  }
  if (failures.length > 0) return { passed: false, failures, checks }

  // SRC-HASH 自检
  const computedHashes = {}
  for (const id of ['ART-10', 'ART-20', 'ART-25', 'ART-30', 'ART-40', 'ART-50']) {
    const doc = art[id]
    if (!doc || Array.isArray(doc) || !doc.artifact) continue
    try { computedHashes[id] = contentHashOf(doc) } catch { /* 头不完整由规则报 */ }
  }
  const srcHash = checkSourceHashes(art, { computedHashes })
  checks.push({ id: 'SRC-HASH', passed: srcHash.passed, vacuous: srcHash.vacuous, failures: srcHash.failures })
  if (!srcHash.passed) failures.push(...srcHash.failures.map((f) => `SRC-HASH: ${f}`))
  if (failures.length > 0) return { passed: false, failures, checks }

  const version = existing ? Number(asObject(existing.artifact).version ?? 1) + 1 : 1
  const frozenAt = new Date().toISOString()
  const art05 = {
    artifact: {
      id: 'ART-05',
      type: 'baseline-freeze',
      version,
      baseline_id: baselineId,
    },
    baseline_id: baselineId,
    us_id: usId,
    passed: true,
    frozen_at: frozenAt,
    frozen_by: 'baseline.mjs',
    change_tier: manifest.change_tier ?? 'T1',
    g1_approval: {
      status: approval.status,
      approver: approval.approver,
      decided_at: approval.decided_at,
      approval_hash: approval.prev_approval_hash ?? null,
    },
    g1_approval_hash: approval.prev_approval_hash ?? null,
    inputs,
    spec_set: {
      docs: asArray(asObject(asObject(baseline).documentation).docs).map((d) => d.doc_id),
      content_hash: inputs.find((i) => i.artifact === 'SPEC-SET')?.content_hash ?? null,
    },
    supersedes: existing?.baseline_id ?? null,
    superseded_by: null,
    checks: checks.map((c) => ({ id: c.id, passed: c.passed })),
    launch_manifest: {
      workflow: 'wf2-design',
      baseline_id: baselineId,
      required_inputs: [
        `${asObject(asObject(art['ART-10']).artifact).bundle_id ?? 'A1-001'}:v${asObject(asObject(art['ART-10']).artifact).version ?? 1}`,
        `${asObject(asObject(art['ART-20']).artifact).bundle_id ?? 'A2-001'}:v${asObject(asObject(art['ART-20']).artifact).version ?? 1}`,
      ],
      frozen_hashes: {
        'ART-20': inputs.find((i) => i.artifact === 'ART-20')?.content_hash ?? null,
        'ART-25': inputs.find((i) => i.artifact === 'ART-25')?.content_hash ?? null,
      },
      forbidden_reads: ['05-review/*', '04-design/*'],
    },
  }
  art05.artifact.content_hash = contentHashOf(art05)
  writeFileSync(existingPath, dumpYaml(art05), 'utf8')
  return { passed: true, baseline_id: baselineId, version, inputs, failures: [], checks, written: existingPath }
}

// CLI 入口
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || process.argv.length <= 2) {
    process.stdout.write('用法：node .cac/lib/baseline.mjs --us <US-ID> [--root docs/awf] [--config .cac/cac-config.yaml]\n')
    process.exit(0)
  }
  const US_ID = typeof args.us === 'string' ? args.us.trim() : ''
  if (!US_ID) {
    process.stderr.write('缺少 --us <US-ID>\n')
    process.exit(2)
  }
  const ROOT = typeof args.root === 'string' ? args.root : 'docs/awf'
  const defaultConfig = join(dirname(fileURLToPath(import.meta.url)), '..', 'cac-config.yaml')
  const configPath = typeof args.config === 'string' ? args.config : defaultConfig
  try {
    const result = freezeBaseline({ usId: US_ID, root: ROOT, configPath })
    readJsonStdout(result)
    process.exit(result.passed ? 0 : 1)
  } catch (error) {
    process.stderr.write(`${error.name ?? 'Error'}: ${error.message}\n`)
    process.exit(2)
  }
}
