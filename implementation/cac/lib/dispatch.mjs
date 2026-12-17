#!/usr/bin/env node
/**
 * 派发记录与预算检查 CLI（§2.11 / C29）。
 *
 * Workflow 没有文件系统，每次 agent() 调用后通过本 CLI 把一条 DSP-NNN 写入
 * ART-00.dispatches[]；派发前可先用 --check 查预算（先查预算再派发）。
 *
 * 用法：
 *   node .cac/lib/dispatch.mjs --us US-2026-001 [--root docs/awf] \
 *     --record --stage A3 --role A3 --purpose produce --instance D1 \
 *     [--round 1] [--input-ref A2-002:v2] [--write-scope 03-impact/shards/D1.yaml] \
 *     [--result produced] [--run-id wf2-run-001] [--counted-against stage_budget]
 *
 *   node .cac/lib/dispatch.mjs --us US-2026-001 --check --stage A3 --role A3 --purpose produce
 */
import { existsSync } from 'node:fs'
import { readManifest, recordDispatch, writeYaml } from './state.mjs'
import { DISPATCH_BUDGET, DISPATCH_BUDGET_PER_US, DISPATCH_ROLES } from './constants.mjs'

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

const args = parseArgs(process.argv.slice(2))
const US_ID = typeof args.us === 'string' ? args.us.trim() : ''
if (!US_ID) {
  process.stderr.write('缺少 --us <US-ID>\n')
  process.exit(2)
}
const ROOT = typeof args.root === 'string' ? args.root : 'docs/awf'
const manifestPath = `${ROOT}/${US_ID}/00-workflow/workflow-manifest.yaml`
const manifest = readManifest(manifestPath)
if (!manifest) {
  process.stderr.write(`${manifestPath} 不存在\n`)
  process.exit(2)
}
const list = (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : [])
const stage = typeof args.stage === 'string' ? args.stage.toUpperCase() : ''
const role = typeof args.role === 'string' ? args.role.toUpperCase() : ''
const purpose = typeof args.purpose === 'string' ? args.purpose : 'produce'

if (args.check) {
  const dispatches = Array.isArray(manifest.dispatches) ? manifest.dispatches : []
  const usedStage = dispatches.filter((d) => d.stage === stage).length
  const limit = DISPATCH_BUDGET[stage]
  const total = dispatches.length
  const allowed =
    DISPATCH_ROLES.includes(role) &&
    (limit !== undefined && usedStage < limit) &&
    total < DISPATCH_BUDGET_PER_US
  const reasons = []
  if (!DISPATCH_ROLES.includes(role)) reasons.push(`role ${role || '(空)'} 不在派发白名单 {A1,A2,A3,A4,A5}：校验/门禁/渲染/归集不得派 Agent`)
  if (limit === undefined) reasons.push(`未知阶段 ${stage || '(空)'}`)
  else if (usedStage >= limit) reasons.push(`阶段 ${stage} 已派发 ${usedStage}/${limit}，超预算须按 §2.11.4 降级并留痕`)
  if (total >= DISPATCH_BUDGET_PER_US) reasons.push(`单 US 已派发 ${total}/${DISPATCH_BUDGET_PER_US}`)
  process.stdout.write(`${JSON.stringify({ allowed, stage, role, purpose, used_stage: usedStage, limit, total, per_us: DISPATCH_BUDGET_PER_US, reasons }, null, 2)}\n`)
  process.exit(allowed ? 0 : 1)
}

if (!args.record) {
  process.stderr.write('需要 --record 或 --check\n')
  process.exit(2)
}
try {
  const entry = recordDispatch(manifest, {
    stage,
    role,
    purpose,
    instanceLabel: typeof args.instance === 'string' ? args.instance : null,
    round: args.round ? Number(args.round) : 1,
    inputRefs: list(args['input-ref'] ?? args.inputRefs),
    writeScope: list(args['write-scope'] ?? args.writeScope),
    result: typeof args.result === 'string' ? args.result : 'produced',
    runId: typeof args['run-id'] === 'string' ? args['run-id'] : null,
    countedAgainst: typeof args['counted-against'] === 'string' ? args['counted-against'] : null,
  })
  writeYaml(manifestPath, manifest)
  process.stdout.write(`${JSON.stringify({ recorded: true, dispatch: entry }, null, 2)}\n`)
  process.exit(0)
} catch (error) {
  process.stderr.write(`${error.name ?? 'Error'}: ${error.message}\n`)
  process.exit(2)
}
