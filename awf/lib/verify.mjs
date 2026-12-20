#!/usr/bin/env node
/**
 * AWF 确定性校验适配器 CLI（§3.8）。
 *
 * 这是工作流的确定性校验适配器：读文件、校验 Schema/C 规则、复算覆盖矩阵、渲染人读视图。
 * 它不是 Agent，不做专业推理，不自行批准或改变全局流程。
 *
 * 用法：
 *   node awf/lib/verify.mjs --us US-2026-001 --stage A3
 *   node awf/lib/verify.mjs --us US-2026-001 --stage B0      # B0 / WF2 入口：C28 + C12 + C09
 *   node awf/lib/verify.mjs --us US-2026-001 --stage G1      # G1 前置：C27 问题清单闭环
 *   node awf/lib/verify.mjs --us US-2026-001 --coverage
 *   node awf/lib/verify.mjs --us US-2026-001 --manifest
 *   node awf/lib/verify.mjs --us US-2026-001 --gate G2
 *   node awf/lib/verify.mjs --us US-2026-001 --render ART-26 [--out <file>] [--json]
 *   node awf/lib/verify.mjs --us US-2026-001 --render ART-53
 *   node awf/lib/verify.mjs --us US-2026-001 --render-all [--out-dir <dir>]
 *   node awf/lib/verify.mjs --list-checks
 *
 * 输出 VERIFY_SCHEMA：{passed, stage, checks[], failures[], pendingHuman[], coverage, stateAfterSuggested: null}
 * 退出码：0 通过；1 有规则失败/待人工确认；2 参数或输入错误。
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from './config.mjs'
import { loadUs, verifyStage, computeCoverage } from './checks.mjs'
import { evaluateGate } from './gates.mjs'
import { readYaml } from './artifacts.mjs'
import {
  renderArt26,
  renderArt53,
  renderGenericView,
} from './questions.mjs'
import {
  ARTIFACTS,
  CHECKS,
  STATES,
  VIEWS,
} from './constants.mjs'
import { asObject, isNonEmptyString } from './util.mjs'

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

const HELP = `AWF 确定性校验适配器

  --us <US-ID>             必填（除 --list-checks）
  --root <dir>             产物根，默认 docs/awf
  --config <path>          配置根，默认 awf/awf-config.yaml
  --stage <A1..A5|B0|G1|G2|G3|ALL>   校验某阶段
  --applicable <ids>       C15 适用检查项（逗号分隔）
  --coverage               只复算覆盖矩阵（不写盘）
  --manifest               只读 manifest 摘要
  --gate <G1|G2|G3>       门禁阻断项/前置预览（不改状态）
  --render <ART-ID>        渲染人读视图（ART-26 问题清单 / ART-53 终止报告 / ART-11/21/31/41/51）
  --out <file>             配合 --render：写入文件
  --json                   配合 --render：输出 {view, markdown} JSON
  --render-all             渲染全部可按需视图（ART-53 仅在已终止时）
  --out-dir <dir>          配合 --render-all：写入目录
  --list-checks            列出 C01–C29（C18 保留编号）与阶段归属
`

const STAGE_ALIASES = { all: 'ALL' }

function fail(message, code = 2) {
  process.stderr.write(`${message}\n`)
  process.exit(code)
}

function loadAll(usId, root) {
  const usRoot = join(root, usId)
  const loaded = loadUs(usRoot)
  if (!loaded.art['ART-00']) fail(`缺失 ART-00：${usRoot}/00-workflow/workflow-manifest.yaml（输入错误）`, 2)
  return { ...loaded, usRoot, manifest: loaded.art['ART-00'] }
}

function renderViewById(id, usId, art) {
  if (id === 'ART-26') return renderArt26(usId, art)
  if (id === 'ART-53') {
    if (asObject(art['ART-00']).status !== '已终止' && !asObject(art['ART-00']).termination) {
      throw new Error('ART-53 仅在 已终止 状态下渲染：终止不是可恢复的 阻塞')
    }
    return renderArt53(usId, art)
  }
  const view = VIEWS[id]
  if (!view) throw new Error(`${id} 不是已登记的人读视图（可用：${Object.keys(VIEWS).join(', ')}）`)
  const fromId = view.from[0]
  const doc = art[fromId]
  if (!doc) throw new Error(`事实源 ${fromId} 不存在，无法渲染 ${id}`)
  return renderGenericView(id, fromId, doc)
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || process.argv.length <= 2) {
    process.stdout.write(HELP)
    process.exit(0)
  }

  if (args['list-checks']) {
    const rows = Object.entries(CHECKS).map(([id, spec]) => ({
      id,
      strength: spec.strength,
      timing: spec.timing,
      stages: spec.stages,
      name: spec.name,
      retired: spec.retired === true,
    }))
    process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`)
    process.exit(0)
  }

  const usId = typeof args.us === 'string' ? args.us.trim() : ''
  if (!usId) fail('缺少 --us <US-ID>')
  const root = typeof args.root === 'string' ? args.root : 'docs/awf'
  const configPath = typeof args.config === 'string' ? args.config : null
  let config
  try {
    config = loadConfig(configPath).config
  } catch (error) {
    fail(error.message)
  }

  // ── 视图渲染（按需、不落盘除非显式 --out / --out-dir）──────────────────────
  if (args.render !== undefined || args['render-all']) {
    const loaded = loadAll(usId, root)
    const art = loaded.art
    if (args['render-all']) {
      const terminated = asObject(art['ART-00']).status === '已终止' || Boolean(asObject(art['ART-00']).termination)
      const ids = Object.keys(VIEWS).filter((id) => id !== 'ART-53' || terminated)
      const outDir = typeof args['out-dir'] === 'string' ? args['out-dir'] : null
      if (outDir) {
        mkdirSync(outDir, { recursive: true })
        const written = []
        for (const id of ids) {
          try {
            const md = renderViewById(id, usId, art)
            const view = VIEWS[id]
            const outPath = join(outDir, `${id}.md`)
            writeFileSync(outPath, md, 'utf8')
            written.push(outPath)
          } catch { /* 缺少事实源的视图跳过 */ }
        }
        process.stdout.write(`${JSON.stringify({ rendered: written }, null, 2)}\n`)
      } else {
        const parts = []
        for (const id of ids) {
          try {
            parts.push(`<!-- ===== ${id} ===== -->\n\n${renderViewById(id, usId, art)}`)
          } catch { /* skip */ }
        }
        process.stdout.write(parts.join('\n\n'))
      }
      process.exit(0)
    }
    const target = String(args.render).trim().toUpperCase()
    if (!VIEWS[target]) fail(`${target} 不是已登记的人读视图（可用：${Object.keys(VIEWS).join(', ')}）`)
    let md
    try {
      md = renderViewById(target, usId, art)
    } catch (error) {
      fail(error.message)
    }
    if (typeof args.out === 'string') {
      const outPath = resolve(process.cwd(), args.out)
      mkdirSync(join(outPath, '..'), { recursive: true })
      writeFileSync(outPath, md, 'utf8')
      process.stdout.write(`${JSON.stringify({ rendered: target, written: outPath }, null, 2)}\n`)
    } else if (args.json) {
      process.stdout.write(`${JSON.stringify({ view: target, markdown: md }, null, 2)}\n`)
    } else {
      process.stdout.write(md)
    }
    process.exit(0)
  }

  const loaded = loadAll(usId, root)

  // ── manifest 摘要 ─────────────────────────────────────────────────────────
  if (args.manifest) {
    const m = loaded.manifest
    const approvals = {}
    for (const [gate, a] of Object.entries(asObject(m.approvals))) {
      approvals[gate] = {
        status: asObject(a).status ?? '未开始',
        decided_at: asObject(a).decided_at ?? null,
        notes: asObject(a).notes ?? null,
      }
    }
    const summary = {
      us_id: m.us_id,
      status: m.status,
      change_tier: m.change_tier,
      baseline_id: m.baseline_id ?? null,
      baseline_freeze: m.baseline_freeze
        ? {
            baseline_id: m.baseline_freeze.baseline_id,
            passed: m.baseline_freeze.passed,
            frozen_at: m.baseline_freeze.frozen_at ?? null,
          }
        : null,
      approvals,
      counters: asObject(m.counters),
      answers: Array.isArray(m.answers) ? m.answers.length : 0,
      dispatches: Array.isArray(m.dispatches) ? m.dispatches.length : 0,
      degradations: Array.isArray(m.degradations) ? m.degradations.length : 0,
      blocked_open: (Array.isArray(m.blocked_reasons) ? m.blocked_reasons : []).filter((b) => !b?.resolution),
      termination: m.termination ?? null,
      human_edits: Array.isArray(m.human_edits) ? m.human_edits.length : 0,
      stale: Array.isArray(m.stale) ? m.stale : [],
      known_states: STATES.length,
    }
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
    process.exit(0)
  }

  // ── 覆盖矩阵 ──────────────────────────────────────────────────────────────
  if (args.coverage && !args.stage) {
    const coverage = computeCoverage(loaded.art)
    process.stdout.write(`${JSON.stringify(coverage, null, 2)}\n`)
    process.exit(0)
  }

  // ── 门禁预览 ──────────────────────────────────────────────────────────────
  if (args.gate) {
    const gate = String(args.gate).toUpperCase()
    if (!['G1', 'G2', 'G3'].includes(gate)) fail('--gate 只能是 G1/G2/G3')
    const applicable = typeof args.applicable === 'string' ? args.applicable.split(',').map((s) => s.trim()).filter(Boolean) : []
    const result = evaluateGate(gate, loaded.art, loaded.manifest, {
      ctx: {
        usRoot: loaded.usRoot,
        config,
        applicableChecks: applicable,
        specDocRequiredFields: config.spec_doc_required_fields,
      },
    })
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    process.exit(result.passed ? 0 : 1)
  }

  // ── 阶段校验 ──────────────────────────────────────────────────────────────
  if (!args.stage) fail('需要 --stage <A1..A5|B0|G1|G2|G3|ALL>（或 --coverage / --manifest / --gate / --render）')
  let stage = String(args.stage).trim().toUpperCase()
  stage = STAGE_ALIASES[String(args.stage).trim().toLowerCase()] ?? stage
  if (!['A1', 'A2', 'A3', 'A4', 'A5', 'B0', 'G1', 'G2', 'G3', 'ALL'].includes(stage)) {
    fail(`未知 stage：${args.stage}`)
  }
  const applicable = typeof args.applicable === 'string' ? args.applicable.split(',').map((s) => s.trim()).filter(Boolean) : []
  const ctx = {
    usRoot: loaded.usRoot,
    config,
    applicableChecks: applicable,
    specDocRequiredFields: config.spec_doc_required_fields,
    usModules: asObject(asObject(loaded.manifest).environment_baseline).modules ?? [],
  }
  const result = verifyStage(stage, loaded, ctx)
  if (args.coverage) result.coverage = computeCoverage(loaded.art)
  const out = {
    ...result,
    note: 'VERIFY_SCHEMA 不是专业正确性证明，也不是审批结论；pendingHuman 必须由人在门禁里逐条给结论',
  }
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
  process.exit(out.passed ? 0 : 1)
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) {
  try {
    main()
  } catch (error) {
    process.stderr.write(`${error.name ?? 'Error'}: ${error.message}\n`)
    process.exit(2)
  }
}
