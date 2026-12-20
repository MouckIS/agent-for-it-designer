#!/usr/bin/env node
/**
 * A0 操作入口（仅 A0 操作技能使用）：唯一写入口写入 ART-00 的状态、审批、答复、计数与终止。
 *
 * 子命令用 --action：
 *   init        初始化 workflow-manifest.yaml（需要 --us、--tier、--baseline-json 或 @file）
 *   transition  状态迁移（--to、--reason、--run-id）
 *   gate        记录门禁审批（--gate G1|G2|G3 --decision 通过|驳回 --decided-at ...）
 *   gate-preview 只计算阻断项/前置，不写盘
 *   answer      录入问题答复（--q-id --answer --source --answered-at）
 *   rework      触发一次返工计数（达到上限且再次触发 → 已终止 + ART-53）
 *   terminate   显式终止（--reason 返工超限|门禁退回超限|预算耗尽|不可恢复缺陷）
 *   block       记录阻塞卡并迁到 阻塞（--type --stage --summary --return-to --needs）
 *   human-edit  记录人工修改（--type --path --at，供 C10 复核）
 *
 * 纪律：不记录个人姓名类字段；禁止代填、默认同意；没有 --decision 只预览不写。
 */

import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig, limitsOf } from './config.mjs'
import {
  applyTermination,
  initialManifest,
  readManifest,
  recordAnswers,
  recordBlocked,
  recordDegradation,
  recordGate,
  transition,
  triggerRework,
  writeManifest,
  writeTerminationReport,
} from './state.mjs'
import { evaluateGate } from './gates.mjs'
import { loadUs } from './checks.mjs'
import { asArray, asObject } from './util.mjs'
import { parse as parseYaml } from './yaml.mjs'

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

function outJson(obj, code = 0) {
  process.stdout.write(`${JSON.stringify(obj, null, 2)}\n`)
  process.exit(code)
}

function readJsonOrFile(value) {
  if (value === undefined || value === null || value === true) return null
  if (typeof value === 'string' && value.startsWith('@')) {
    const p = resolve(process.cwd(), value.slice(1))
    const text = readFileSync(p, 'utf8')
    try { return JSON.parse(text) } catch { return parseYaml(text) }
  }
  if (typeof value === 'string') {
    try { return JSON.parse(value) } catch { return parseYaml(value) }
  }
  return null
}

function splitList(v) {
  if (Array.isArray(v)) return v
  if (typeof v !== 'string') return []
  return v.split(',').map((s) => s.trim()).filter(Boolean)
}

const HELP = `AWF A0 状态写入口（仅操作技能）
  node awf/lib/state-cli.mjs --us <US> --root docs/awf --action <init|transition|gate|gate-preview|answer|rework|terminate|block|human-edit> ...
`

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || process.argv.length <= 2) {
    process.stdout.write(HELP)
    process.exit(0)
  }
  const usId = typeof args.us === 'string' ? args.us.trim() : ''
  if (!usId) outJson({ ok: false, error: '缺少 --us' }, 2)
  const root = typeof args.root === 'string' ? args.root : 'docs/awf'
  const usRoot = join(root, usId)
  const manifestPath = join(usRoot, '00-workflow', 'workflow-manifest.yaml')
  let config = null
  if (!args.action || args.action === 'init') {
    // 其余动作需要 config 计算 limits
  }
  try {
    const cfgPath = typeof args.config === 'string' ? args.config : null
    config = loadConfig(cfgPath).config
  } catch (error) {
    outJson({ ok: false, error: error.message }, 2)
  }
  const limits = limitsOf(config)
  const action = typeof args.action === 'string' ? args.action : ''

  if (action === 'init') {
    if (existsSync(manifestPath) && !args.force) outJson({ ok: false, error: `${manifestPath} 已存在（加 --force 才覆盖）` }, 1)
    const env = readJsonOrFile(args['baseline-json']) ?? readJsonOrFile(args['env-file']) ?? {}
    const manifest = initialManifest({
      usId,
      changeTier: typeof args.tier === 'string' ? args.tier : '标准',
      environmentBaseline: env,
      at: typeof args.at === 'string' ? args.at : null,
      priorTerminationRef: typeof args['prior-termination-ref'] === 'string' ? args['prior-termination-ref'] : null,
    })
    writeManifest(manifestPath, manifest)
    outJson({ ok: true, written: manifestPath, manifest })
  }

  if (!existsSync(manifestPath)) outJson({ ok: false, error: `缺少 ART-00：${manifestPath}` }, 2)
  const manifest = readManifest(manifestPath)
  const loaded = loadUs(usRoot)
  const art = loaded.art

  if (action === 'gate-preview' || action === 'gate') {
    const gate = typeof args.gate === 'string' ? args.gate.toUpperCase() : ''
    if (!['G1', 'G2', 'G3'].includes(gate)) outJson({ ok: false, error: '--gate 只能是 G1/G2/G3' }, 2)
    const decision = typeof args.decision === 'string' ? args.decision : null
    const notes = typeof args.notes === 'string' ? args.notes : null
    const decidedAt = typeof args['decided-at'] === 'string' ? args['decided-at'] : null
    const decisions = readJsonOrFile(args.decisions) ?? []
    const acceptedGapsRaw = readJsonOrFile(args['accepted-gaps'])
    const acceptedGaps = Array.isArray(acceptedGapsRaw) ? acceptedGapsRaw : splitList(args['accepted-gaps'])
    const rejectedTo = typeof args['rejected-to'] === 'string' ? args['rejected-to'] : null
    const ctx = {
      usRoot,
      config,
      applicableChecks: splitList(args.applicable),
      specDocRequiredFields: config.spec_doc_required_fields,
    }
    if (action === 'gate-preview') {
      const proposed = decision ? { status: decision, decided_at: decidedAt ?? new Date().toISOString(), notes, decisions, accepted_gaps: acceptedGaps, rejected_to: rejectedTo } : null
      const result = evaluateGate(gate, art, manifest, { proposedApproval: proposed, ctx })
      outJson({ ok: true, ...result }, result.passed ? 0 : 1)
    }
    if (!decision) outJson({ ok: false, error: '缺少 --decision（只预览请用 --action gate-preview）' }, 2)
    // 通过前必须用拟写入的审批记录评估阻断项
    if (decision === '通过') {
      const proposed = { status: '通过', decided_at: decidedAt ?? new Date().toISOString(), notes, decisions, accepted_gaps: acceptedGaps, rejected_to: null }
      const evalResult = evaluateGate(gate, art, manifest, { proposedApproval: proposed, ctx })
      if (!evalResult.passed) {
        outJson({ ok: false, error: '阻断项未清零，拒绝写入 通过', ...evalResult }, 1)
      }
    }
    const res = recordGate(manifest, {
      gate,
      decision,
      decided_at: decidedAt ?? new Date().toISOString(),
      notes,
      decisions,
      accepted_gaps: acceptedGaps,
      rejected_to: rejectedTo,
      limits,
    })
    writeManifest(manifestPath, manifest)
    let report = null
    if (res.terminated) report = writeTerminationReport(usRoot, usId)
    outJson({ ok: true, approval: res.approval, terminated: res.terminated, terminationReason: res.terminationReason, termination_report: report, counters: manifest.counters })
  }

  if (action === 'transition') {
    const to = typeof args.to === 'string' ? args.to : ''
    if (!to) outJson({ ok: false, error: '缺少 --to' }, 2)
    try {
      const rec = transition(manifest, {
        to,
        reason: typeof args.reason === 'string' ? args.reason : '',
        run_id: typeof args['run-id'] === 'string' ? args['run-id'] : null,
        at: typeof args.at === 'string' ? args.at : null,
        checks: readJsonOrFile(args.checks) ?? [],
      })
      writeManifest(manifestPath, manifest)
      let report = null
      if (to === '已终止') report = writeTerminationReport(usRoot, usId)
      outJson({ ok: true, transition: rec, status: manifest.status, termination_report: report })
    } catch (error) {
      writeManifest(manifestPath, manifest)
      outJson({ ok: false, error: error.message, status: manifest.status, failed_transitions: manifest.failed_transitions }, 1)
    }
  }

  if (action === 'answer') {
    const answers = []
    if (typeof args['answers-json'] === 'string') {
      const parsed = readJsonOrFile(args['answers-json'])
      if (Array.isArray(parsed)) answers.push(...parsed)
    } else {
      answers.push({
        q_id: args['q-id'],
        answer: args.answer,
        answered_at: typeof args['answered-at'] === 'string' ? args['answered-at'] : new Date().toISOString(),
        source: args.source,
      })
    }
    recordAnswers(manifest, answers, { at: typeof args['answered-at'] === 'string' ? args['answered-at'] : null })
    writeManifest(manifestPath, manifest)
    outJson({ ok: true, answers: manifest.answers })
  }

  if (action === 'degrade') {
    const item = recordDegradation(manifest, {
      stage: typeof args.stage === 'string' ? args.stage : null,
      type: typeof args.type === 'string' ? args.type : '',
      detail: typeof args.detail === 'string' ? args.detail : '',
      merged: splitList(args.merged),
      before: args.before !== undefined ? Number(args.before) : null,
      after: args.after !== undefined ? Number(args.after) : null,
      at: typeof args.at === 'string' ? args.at : null,
    })
    writeManifest(manifestPath, manifest)
    outJson({ ok: true, degradation: item, degradations: manifest.degradations })
  }

  if (action === 'rework') {
    const res = triggerRework(manifest, { limits, at: typeof args.at === 'string' ? args.at : null, detail: typeof args.detail === 'string' ? args.detail : '' })
    writeManifest(manifestPath, manifest)
    let report = null
    if (res.terminated) report = writeTerminationReport(usRoot, usId)
    outJson({ ok: true, terminated: res.terminated, round: res.round, reason: res.reason, termination_report: report, counters: manifest.counters })
  }

  if (action === 'terminate') {
    const reason = typeof args.reason === 'string' ? args.reason : ''
    applyTermination(manifest, { reason, at: typeof args.at === 'string' ? args.at : null, detail: typeof args.detail === 'string' ? args.detail : '', trigger: typeof args.trigger === 'string' ? args.trigger : null })
    writeManifest(manifestPath, manifest)
    const report = writeTerminationReport(usRoot, usId)
    outJson({ ok: true, status: manifest.status, termination: manifest.termination, termination_report: report })
  }

  if (action === 'block') {
    const item = recordBlocked(manifest, {
      type: args.type,
      stage: typeof args.stage === 'string' ? args.stage : null,
      summary: args.summary,
      detail: typeof args.detail === 'string' ? args.detail : '',
      return_to: args['return-to'],
      needs: args.needs,
      at: typeof args.at === 'string' ? args.at : null,
    })
    try {
      if (manifest.status !== '阻塞') transition(manifest, { to: '阻塞', reason: item.summary, at: typeof args.at === 'string' ? args.at : null })
    } catch { /* 状态已是阻塞或终态；仍落盘阻断卡 */ }
    writeManifest(manifestPath, manifest)
    outJson({ ok: true, blocked: item, status: manifest.status })
  }

  if (action === 'human-edit') {
    const edits = asArray(manifest.human_edits)
    const edit = {
      at: typeof args.at === 'string' ? args.at : new Date().toISOString(),
      type: typeof args.type === 'string' ? args.type : null,
      path: typeof args.path === 'string' ? args.path : null,
      fields: splitList(args.fields),
    }
    manifest.human_edits = [...edits, edit]
    manifest.updated_at = edit.at
    writeManifest(manifestPath, manifest)
    outJson({ ok: true, human_edits: manifest.human_edits })
  }

  outJson({ ok: false, error: `未知 --action：${action}` }, 2)
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  try {
    main()
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ ok: false, error: error.message ?? String(error) }, null, 2)}\n`)
    process.exit(error.name === 'StateError' ? 1 : 2)
  }
}
