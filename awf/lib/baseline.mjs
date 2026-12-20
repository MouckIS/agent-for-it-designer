#!/usr/bin/env node
/**
 * B0 需求基线初始化/冻结（§7）：确定性适配器，不是 Agent，不做任何专业判断。
 *
 * 职责：入口校验 → 分配 baseline_id（序号递增，不复用）→ 记录输入产物版本 →
 *       生成 ART-00.baseline_freeze 记录与 WF2 启动清单。
 *
 * 纪律：
 *   - 只有 G1 通过且 C27/C01/C02/C19/C26/C12/C09 通过才可冻结
 *   - B0 不修改任何被冻结文件；只读、只算、只返回；冻结记录由 A0 写入 ART-00
 *     （CLI 的 --apply 参数供 A0 操作技能调用，写入 baselines[] 与 baseline_freeze）
 *   - 失败不写半份（passed=false 不生成冻结记录）
 *   - 重冻结追加新记录并回填旧记录 superseded_by，不覆盖历史
 *
 * 用法：
 *   node awf/lib/baseline.mjs --us US-2026-001 [--root docs/awf] [--config awf/awf-config.yaml] [--apply]
 * 退出码：0 成功；1 入口校验失败；2 参数或输入错误
 */

import { existsSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from './config.mjs'
import { loadUs, runCheck, currentVersionForInput } from './checks.mjs'
import { readYaml } from './artifacts.mjs'
import {
  applyTermination,
  readManifest,
  recordBaselineFreeze,
  writeManifest,
} from './state.mjs'
import { asArray, asObject, isNonEmptyString } from './util.mjs'

export const DEFAULT_FREEZE_INPUTS = [
  { artifact: 'ART-00.environment_baseline', path: '00-workflow/workflow-manifest.yaml#environment_baseline' },
  { artifact: 'ART-10', path: '01-source/source-package.yaml' },
  { artifact: 'ART-20', path: '02-requirement/requirement-package.yaml' },
  { artifact: 'ART-20.acceptance_criteria', path: '02-requirement/requirement-package.yaml#acceptance_criteria' },
  { artifact: 'ART-00.approvals.G1', path: '00-workflow/workflow-manifest.yaml#approvals.G1' },
  { artifact: 'SPEC-SET', path: null },
]

const pad2 = (n) => String(n).padStart(2, '0')
const pad3 = (n) => String(n).padStart(3, '0')

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) out[key] = true
    else {
      out[key] = next
      i += 1
    }
  }
  return out
}

function nextBaselineSeq(manifest, usId) {
  const re = new RegExp(`^BASE-${usId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`)
  let max = 0
  for (const b of asArray(manifest.baselines)) {
    const m = re.exec(String(b?.baseline_id ?? ''))
    if (m) max = Math.max(max, Number(m[1]))
  }
  const m2 = re.exec(String(manifest.baseline_freeze?.baseline_id ?? ''))
  if (m2) max = Math.max(max, Number(m2[1]))
  return max + 1
}

function inputPathExists(usRoot, input) {
  if (input.artifact === 'SPEC-SET' || !isNonEmptyString(input.path)) return true
  const clean = String(input.path).split('#')[0]
  if (!clean) return true
  const abs = isAbsolute(clean) ? clean : join(usRoot, clean)
  if (!existsSync(abs)) return false
  if (clean.endsWith('.yaml') || clean.endsWith('.yml')) {
    try {
      const doc = readYaml(abs)
      return doc !== null
    } catch {
      return false
    }
  }
  return true
}

export function freezeBaseline({ usId, root = 'docs/awf', configPath = null, at = null, apply = false } = {}) {
  if (!isNonEmptyString(usId)) throw new Error('usId 必填')
  const usRoot = `${root}/${usId}`
  const { config } = loadConfig(configPath)
  const baselineCfg = asObject(config.baseline)
  const freezeInputs = asArray(baselineCfg.freeze_inputs).length > 0 ? baselineCfg.freeze_inputs : DEFAULT_FREEZE_INPUTS
  const manifestPath = join(usRoot, '00-workflow', 'workflow-manifest.yaml')
  const manifest = readManifest(manifestPath)
  if (!manifest) return { passed: false, failures: [`${manifestPath} 不存在：A0 尚未初始化 ART-00`], inputs: [] }

  const failures = []
  const approval = asObject(asObject(manifest.approvals).G1)
  if (baselineCfg.require_g1_approved !== false) {
    if (approval.status !== '通过') failures.push(`approvals.G1.status=${approval.status ?? '未开始'}：只有 G1 通过才可启动 B0`)
    if (!isNonEmptyString(approval.decided_at)) failures.push('approvals.G1 缺 decided_at')
  }

  const loaded = loadUs(usRoot)
  const { art } = loaded
  if (!art['ART-10']) failures.push('ART-10 缺失：需求快照包不存在')
  if (!art['ART-20']) failures.push('ART-20 缺失：需求包不存在')

  const checks = []
  const recordCheck = (id) => {
    const r = runCheck(id, art, { usRoot, config, stage: 'B0' })
    checks.push({ id: r.id, passed: r.passed, failures: asArray(r.failures) })
    if (!r.passed) for (const f of asArray(r.failures)) failures.push(`${r.id}: ${f}`)
    for (const p of asArray(r.pendingHuman)) failures.push(`${r.id}: 待人工确认 ${p}`)
    return r
  }
  for (const id of ['C27', 'C01', 'C02', 'C19', 'C26', 'C12', 'C09']) recordCheck(id)

  // 冻结输入存在且可解析；计算版本
  const inputs = []
  for (const raw of freezeInputs) {
    const spec = typeof raw === 'string' ? { artifact: raw, path: null } : asObject(raw)
    if (spec.artifact === 'SPEC-SET') continue
    if (!inputPathExists(usRoot, spec)) {
      failures.push(`冻结输入 ${spec.artifact ?? spec.path} 文件不存在或不可解析：${spec.path ?? ''}`)
      continue
    }
    if (!isNonEmptyString(spec.artifact)) {
      failures.push(`冻结输入缺 artifact：${JSON.stringify(spec)}`)
      continue
    }
    const version = currentVersionForInput(art, spec, { usRoot })
    if (!Number.isInteger(version)) {
      failures.push(`冻结输入 ${spec.artifact} 无法确定当前版本`)
      continue
    }
    inputs.push({ artifact: spec.artifact, path: spec.path ?? null, version })
  }
  if (!inputs.some((i) => i.artifact === 'ART-10')) failures.push('冻结输入缺少 ART-10')
  if (!inputs.some((i) => i.artifact === 'ART-20')) failures.push('冻结输入缺少 ART-20')
  if (!inputs.some((i) => i.artifact === 'ART-20.acceptance_criteria')) failures.push('冻结输入缺少 ART-20.acceptance_criteria')

  const envDocs = asArray(asObject(asObject(manifest.environment_baseline).documentation).docs)
  const specDocs = envDocs
    .filter((d) => d?.status === '有效')
    .map((d) => ({ id: d.doc_id, version: String(d.version) }))

  if (failures.length > 0) {
    return { passed: false, failures, checks, inputs, spec_docs: specDocs }
  }

  // 幂等：同一份输入已成功冻结且未变，不重复生成新基线
  const existing = asObject(manifest.baseline_freeze)
  if (existing.passed === true && isNonEmptyString(existing.baseline_id)) {
    const sameInputs = JSON.stringify(asArray(existing.inputs)) === JSON.stringify(inputs)
    const sameG1 = asObject(existing.g1_approval).status === approval.status && asObject(existing.g1_approval).decided_at === approval.decided_at
    const sameSpec = JSON.stringify(asArray(asObject(existing.spec_set).docs)) === JSON.stringify(specDocs)
    if (sameInputs && sameG1 && sameSpec) {
      return {
        passed: true,
        unchanged: true,
        baseline_id: existing.baseline_id,
        inputs: asArray(existing.inputs),
        spec_docs: asArray(asObject(existing.spec_set).docs),
        frozen_at: existing.frozen_at,
        checks,
        launch_manifest: existing.launch_manifest ?? null,
        failures: [],
      }
    }
  }

  const seq = nextBaselineSeq(manifest, usId)
  const baselineId = `BASE-${usId}-${pad2(seq)}`
  const frozenAt = isNonEmptyString(at) ? at : new Date().toISOString()
  const prevId = isNonEmptyString(existing.baseline_id) ? existing.baseline_id : null
  const v10 = asObject(asObject(art['ART-10']).artifact).version
  const v20 = asObject(asObject(art['ART-20']).artifact).version
  const record = {
    baseline_id: baselineId,
    us_id: usId,
    passed: true,
    frozen_at: frozenAt,
    change_tier: manifest.change_tier ?? '标准',
    g1_approval: { status: approval.status, decided_at: approval.decided_at ?? null },
    inputs,
    spec_set: { docs: specDocs },
    supersedes: prevId,
    superseded_by: null,
    checks: checks.map((c) => ({ id: c.id, passed: c.passed })),
    launch_manifest: {
      workflow: 'wf2-design',
      baseline_id: baselineId,
      required_inputs: [`A1-${pad3(v10)}:v${v10}`, `A2-${pad3(v20)}:v${v20}`],
      forbidden_reads: ['04-design/*', '05-review/*'],
    },
  }

  if (apply) {
    if (manifest.status === '已创建' || manifest.status === '阻塞' || manifest.status === '等待依赖') {
      // 不在此处强行迁移状态；由 A0 操作技能处理状态机。
    }
    recordBaselineFreeze(manifest, record, { at: frozenAt })
    writeManifest(manifestPath, manifest)
  }
  return {
    passed: true,
    baseline_id: baselineId,
    inputs,
    spec_docs: specDocs,
    frozen_at: frozenAt,
    supersedes: prevId,
    checks,
    launch_manifest: record.launch_manifest,
    record,
    failures: [],
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || process.argv.length <= 2) {
    process.stdout.write(
      [
        'B0 需求基线冻结（确定性适配器）',
        '  --us <US-ID> --root <dir> --config <path>',
        '  --apply   由 A0 操作技能使用：把冻结记录写入 ART-00.baselines[] 与 baseline_freeze',
        '',
      ].join('\n'),
    )
    process.exit(0)
  }
  const usId = typeof args.us === 'string' ? args.us.trim() : ''
  if (!usId) {
    process.stderr.write('缺少 --us <US-ID>\n')
    process.exit(2)
  }
  const root = typeof args.root === 'string' ? args.root : 'docs/awf'
  const configPath = typeof args.config === 'string' ? args.config : null
  try {
    const out = freezeBaseline({ usId, root, configPath, apply: args.apply === true })
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
    process.exit(out.passed ? 0 : 1)
  } catch (error) {
    process.stderr.write(`${error.name ?? 'Error'}: ${error.message}\n`)
    process.exit(2)
  }
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) main()
