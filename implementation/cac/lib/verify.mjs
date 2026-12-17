#!/usr/bin/env node
/**
 * AWF 确定性校验适配器 CLI（V6）。
 *
 * 这是工作流的「确定性校验适配器」：读文件、校验 Schema/C 规则、计算 hash、渲染视图，
 * 返回结构化结果。它不是 Agent，不做专业推理，不自行批准或改变全局流程。
 *
 * 用法：
 *   node .cac/lib/verify.mjs --us US-2026-001 --stage A3 [--root docs/awf]
 *   node .cac/lib/verify.mjs --us US-2026-001 --stage B0       # B0 / WF2 入口：C28 + C12 + C09
 *   node .cac/lib/verify.mjs --us US-2026-001 --stage G1       # G1 前置：C27 问题文档闭环
 *   node .cac/lib/verify.mjs --us US-2026-001 --coverage       # 只生成/复算 ART-43
 *   node .cac/lib/verify.mjs --us US-2026-001 --manifest       # 只读 manifest 摘要
 *   node .cac/lib/verify.mjs --us US-2026-001 --stage A4 --write-coverage
 *   node .cac/lib/verify.mjs --us US-2026-001 --render ART-26  # 问题文档（视图）
 *   node .cac/lib/verify.mjs --us US-2026-001 --render ART-53  # 终止报告（仅 TERMINATED）
 *   node .cac/lib/verify.mjs --us US-2026-001 --render-all
 *   node .cac/lib/verify.mjs --list-checks
 *
 * 输出：VERIFY_SCHEMA JSON（passed / checks / failures / pendingHuman / stateAfterSuggested=null）
 * 退出码：0 = 机械校验全通过；1 = 有规则 FAIL；2 = 参数或输入错误（产物不可读）。
 *
 * 纪律：
 *   - 判不了 → 进 pendingHuman，不默认通过
 *   - 空集通过 → vacuous: true，报告里标注「空集通过」
 *   - 状态迁移不由本工具决定，stateAfterSuggested 恒为 null
 */

import { existsSync, writeFileSync } from 'node:fs'

import { dump as dumpYaml } from './yaml.mjs'
import { ARTIFACTS, RENDERS, STATES, checksForStage, CHECKS, STAGE_PRE_GATE } from './constants.mjs'
import { buildCoverage, loadUs, verifyStage } from './checks.mjs'
import { contentHashOf, readYaml } from './artifacts.mjs'
import { checkBaselineValidity } from './baseline-validate.mjs'
import { renderArt26 } from './questions.mjs'
import { asArray, asObject, isNonEmptyString } from './util.mjs'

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

const argv = process.argv.slice(2)
const args = parseArgs(argv)

if (args.help || argv.length === 0) {
  process.stdout.write(`AWF 确定性校验适配器（V6）

  --us <US-ID>          必填
  --root <dir>          产物根，默认 docs/awf
  --stage <A1..A5|B0|G1> 校验某个阶段的产物（B0=基线入口，G1=问题文档闭环）
  --coverage            只生成/复算 ART-43 覆盖矩阵（不写盘）
  --write-coverage      配合 --stage A4：把机械生成的矩阵写入 04-design/design-coverage.yaml
  --manifest            只读 manifest 摘要（状态、门禁、计数、派发、答案）
  --render <ART-ID>     由事实源渲染人读视图到 stdout（ART-26 问题文档 / ART-53 终止报告）
  --render-all          渲染全部可按需生成的人读视图（不含 ART-53）
  --baseline <path>     ART-01 路径，默认 <root>/<US>/00-workflow/analysis-baseline.yaml
  --portfolio <path>    ART-04 路径（批次模式）
  --applicable <ids>    C15 的适用检查项，逗号分隔（如 S01,S05,D01,I03）
  --list-checks         打印 C01–C29（C18 已退役，不列出）与阶段归属
`)
  process.exit(0)
}

if (args['list-checks']) {
  const rows = Object.entries(CHECKS)
    .filter(([, spec]) => !spec.retired)
    .map(([id, spec]) => ({
      id,
      strength: spec.strength,
      timing: spec.timing,
      stages: Object.entries(STAGE_PRE_GATE)
        .filter(([, ids]) => ids.includes(id))
        .map(([stage]) => stage)
        .join(','),
      name: spec.name,
    }))
  process.stdout.write(`${JSON.stringify(rows, null, 2)}\n`)
  process.exit(0)
}

const US_ID = typeof args.us === 'string' ? args.us.trim() : ''
if (!US_ID) {
  process.stderr.write('缺少 --us <US-ID>\n')
  process.exit(2)
}
const ROOT = typeof args.root === 'string' ? args.root : 'docs/awf'
const usRoot = `${ROOT}/${US_ID}`

function readArtifact(id) {
  const spec = ARTIFACTS[id]
  if (!spec) return null
  return readYaml(`${usRoot}/${spec.dir}/${spec.file}`)
}

function requiredSourcesOf(spec) {
  return Array.isArray(spec.from) ? spec.from : [spec.from]
}

function renderSpecial(vid, art) {
  if (vid === 'ART-26') return renderArt26(US_ID, art)
  if (vid === 'ART-53') return renderArt53(US_ID, art)
  return null
}

try {
  if (args.render || args['render-all']) {
    const wantAll = Boolean(args['render-all'])
    const target = typeof args.render === 'string' ? args.render.trim().toUpperCase() : null
    if (!wantAll && !target) {
      process.stderr.write('--render 需要 ART-ID（或改用 --render-all）\n')
      process.exit(2)
    }
    const pairs = Object.entries(RENDERS).filter(([vid]) => wantAll || vid === target)
    if (pairs.length === 0) {
      process.stderr.write(`${target} 不是已登记的人读视图（可用：${Object.keys(RENDERS).join(', ')}）\n`)
      process.exit(2)
    }
    const written = []
    for (const [vid, spec] of pairs) {
      if (wantAll && vid === 'ART-53') continue // 仅 TERMINATED 时显式渲染
      const sources = requiredSourcesOf(spec)
      const art = {}
      let missing = false
      for (const sid of sources) {
        const doc = readArtifact(sid)
        if (!doc) { missing = true; break }
        art[sid] = doc
      }
      if (missing) {
        if (wantAll) continue
        if (vid === 'ART-53') {
          process.stderr.write('ART-53 仅在 TERMINATED 状态下渲染（ART-00 等事实源不存在）\n')
        } else {
          process.stderr.write(`事实源 ${sources.join('/')} 不存在，无法渲染 ${vid}\n`)
        }
        process.exit(2)
      }
      if (vid === 'ART-53' && asObject(art['ART-00']).status !== 'TERMINATED' && !asObject(art['ART-00']).termination) {
        process.stderr.write('ART-53 仅在 TERMINATED 状态下渲染：终止不是可恢复的 BLOCKED\n')
        process.exit(2)
      }
      const md = renderSpecial(vid, art) ?? renderView(vid, spec, art[spec.from])
      const outPath = `${usRoot}/${spec.dir}/${spec.file}`
      if (wantAll) {
        writeFileSync(outPath, md, 'utf8')
        written.push(outPath)
      } else {
        process.stdout.write(md)
      }
    }
    if (wantAll) process.stdout.write(`${JSON.stringify({ rendered: written }, null, 2)}\n`)
    process.exit(0)
  }

  if (args.manifest) {
    const manifest = readYaml(`${usRoot}/00-workflow/workflow-manifest.yaml`)
    if (!manifest) {
      process.stderr.write(`${usRoot}/00-workflow/workflow-manifest.yaml 不存在\n`)
      process.exit(2)
    }
    const summary = {
      us_id: manifest.us_id,
      status: manifest.status,
      change_tier: manifest.change_tier,
      baseline_id: manifest.baseline_id,
      approvals: Object.fromEntries(
        Object.entries(manifest.approvals ?? {}).map(([gate, a]) => [gate, { status: a.status, approver: a.approver, decided_at: a.decided_at }]),
      ),
      counters: manifest.counters,
      stale: (manifest.stale ?? []).length,
      answers: (manifest.answers ?? []).length,
      dispatches: (manifest.dispatches ?? []).length,
      degradations: (manifest.degradations ?? []).length,
      blocked: (manifest.blocked_reasons ?? []).filter((b) => !b.resolved_at).map((b) => ({ id: b.id, type: b.type, summary: b.summary, return_to: b.return_to, needs: b.needs })),
      termination: manifest.termination ?? null,
      known_states: STATES.length,
    }
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
    process.exit(0)
  }

  // 覆盖矩阵与写矩阵只需要上游事实源，不加载 A5 报告
  const coverageLoaded = args.coverage || args['write-coverage'] ? loadUs(usRoot, 'coverage') : null
  if (coverageLoaded) {
    const { art, paths } = coverageLoaded
    const coverage = buildCoverage(art)
    if (args['write-coverage']) {
      if (!args.stage || args.stage !== 'A4') {
        process.stderr.write('--write-coverage 只允许与 --stage A4 一起使用：矩阵是 A4 事实源的机械投影\n')
        process.exit(2)
      }
      const existing = readYaml(paths['ART-43'])
      const next = {
        artifact: {
          id: 'ART-43',
          type: 'design-coverage',
          version: (existing?.artifact?.version ?? 0) + 1,
          bundle_id: existing?.artifact?.bundle_id ?? asObject(asObject(art['ART-40']).artifact).bundle_id ?? 'A4-001',
          generated_by: 'cac-verify (deterministic adapter)',
          baseline_id: existing?.artifact?.baseline_id ?? art['ART-40']?.baseline_id ?? null,
        },
        rows: coverage.rows,
      }
      next.artifact.content_hash = contentHashOf(next)
      writeFileSync(paths['ART-43'], dumpYaml(next), 'utf8')
      process.stdout.write(`${JSON.stringify({ written: paths['ART-43'], rows: coverage.rows.length }, null, 2)}\n`)
      process.exit(0)
    }
    process.stdout.write(`${JSON.stringify(coverage, null, 2)}\n`)
    process.exit(0)
  }

  const stage = typeof args.stage === 'string' ? args.stage.toUpperCase() : ''
  if (!['A1', 'A2', 'A3', 'A4', 'A5', 'B0', 'G1'].includes(stage)) {
    process.stderr.write('需要 --stage A1..A5|B0|G1（或 --coverage / --manifest / --render）\n')
    process.exit(2)
  }

  const loaded = loadUs(usRoot, stage)
  const { art } = loaded

  const computedHashes = {}
  for (const [id, doc] of Object.entries(art)) {
    if (!doc || Array.isArray(doc) || !doc.artifact) continue
    try {
      computedHashes[id] = contentHashOf(doc)
    } catch {
      // 头不完整由各规则自行报「缺 artifact 公共头」
    }
  }

  const baselinePath = typeof args.baseline === 'string' ? args.baseline : `${usRoot}/00-workflow/analysis-baseline.yaml`
  const baseline = readYaml(baselinePath)
  const portfolioPath = typeof args.portfolio === 'string' ? args.portfolio : `${usRoot}/00-workflow/portfolio.yaml`
  const portfolio = existsSync(portfolioPath) ? readYaml(portfolioPath) : null
  const manifest = readYaml(`${usRoot}/00-workflow/workflow-manifest.yaml`)
  const baselineValidity = baseline ? checkBaselineValidity(baseline, manifest) : { valid: false, failures: ['ART-01 缺失'] }
  const applicable = typeof args.applicable === 'string' ? args.applicable.split(',').map((s) => s.trim()).filter(Boolean) : []

  const result = verifyStage(stage, loaded, {
    baseline,
    portfolio,
    baselineValid: baselineValidity.valid,
    baselineFailures: baselineValidity.failures,
    applicableChecks: applicable,
    usModules: baseline?.modules ?? [],
    computedHashes,
    manifest,
    usRoot,
  })

  const out = {
    ...result,
    us_id: US_ID,
    baseline_valid: baselineValidity.valid,
    baseline_failures: baselineValidity.failures,
    expected_checks: checksForStage(stage),
    artifacts_present: Object.fromEntries(Object.entries(art).map(([id, v]) => [id, v !== null && v !== undefined])),
    note: 'VERIFY_SCHEMA 不是专业正确性证明，也不是审批结论；pendingHuman 必须由人在门禁里逐条给结论',
  }
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
  process.exit(result.passed ? 0 : 1)
} catch (error) {
  process.stderr.write(`${error.name ?? 'Error'}: ${error.message}\n`)
  process.exit(2)
}

/** 通用人读视图：把事实源 YAML 摊成 Markdown（只求可读，不求可逆）。 */
function renderView(vid, spec, doc) {
  const from = spec.from
  const srcPath = `${ARTIFACTS[from].dir}/${ARTIFACTS[from].file}`
  let hash = ''
  try {
    hash = contentHashOf(doc)
  } catch {
    hash = '(不可计算)'
  }
  const lines = []
  lines.push(`<!-- 人读视图 ${vid} · 由 ${from} 渲染 · 不是版本化产物，不参与判定 -->`)
  lines.push(`<!-- source: ${srcPath} -->`)
  lines.push(`<!-- content_hash: ${hash} -->`)
  lines.push('')
  lines.push(`# ${spec.name.replace('（视图）', '')}`)
  lines.push('')
  lines.push(...yamlToMarkdown(doc, 0))
  lines.push('')
  lines.push('---')
  lines.push('')
  lines.push(`> 本文件由 \`node .cac/lib/verify.mjs --us <US> --render ${vid}\` 从 \`${srcPath}\` 生成。`)
  lines.push('> 需要修改内容时改事实源，不要改本文件：本文件下次渲染即被覆盖。')
  return lines.join('\n')
}

function yamlToMarkdown(value, depth = 0) {
  const out = []
  const pad = '  '.repeat(Math.min(depth, 4))
  if (value === null || value === undefined || value === '') return [`${pad}_(空)_`]
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}_(空)_`]
    for (const item of value) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const label = item.id ?? item.name ?? item.path ?? item.rule_id ?? item.ref_id ?? null
        out.push('')
        out.push(`${pad}### ${label ?? '条目'}`)
        out.push('')
        out.push(...yamlToMarkdown(item, depth))
      } else {
        out.push(`${pad}- ${String(item)}`)
      }
    }
    return out
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value)
    const allScalar = entries.every(([, v]) => v === null || typeof v !== 'object')
    if (allScalar) {
      for (const [k, v] of entries) {
        out.push(`${pad}- **${k}**：${v === null || v === undefined || v === '' ? '_(空)_' : String(v)}`)
      }
      return out
    }
    for (const [k, v] of entries) {
      if (v && typeof v === 'object' && Object.keys(v).length > 0) {
        out.push('')
        out.push(`${pad}**${k}**`)
        out.push('')
        out.push(...yamlToMarkdown(v, depth + 1))
      } else {
        out.push(`${pad}- **${k}**：${v === null || v === undefined || v === '' ? '_(空)_' : String(v)}`)
      }
    }
    return out
  }
  return [`${pad}${String(value)}`]
}

/** ART-53 终止报告（视图，仅 TERMINATED 时渲染，§10.7.3 / §14.4）。四节必须有。 */
function renderArt53(usId, art) {
  const m = asObject(art['ART-00'])
  const term = asObject(m.termination)
  const review = asObject(art['ART-50'])
  const design = asObject(art['ART-40'])
  const impact = asObject(art['ART-30'])
  const rounds = asArray(m.review_rounds).length > 0 ? asArray(m.review_rounds) : asArray(m.transitions).filter((t) => t.to === 'DESIGN_REVISION')
  const openIssues = asArray(review.issues).filter((i) => i.blocking === true && i.status === 'open')
  const revs = asArray(review.revision_instructions)
  const lines = []
  lines.push(`# ${usId} 终止报告（${isNonEmptyString(term.reason) ? term.reason : '终止'}）`)
  lines.push('')
  lines.push(`> 终止时间 ${term.terminated_at ?? '(未记录)'} · 原因 ${term.reason ?? '(未记录)'}${term.detail ? ` · ${term.detail}` : ''}`)
  const versions = [
    ['ART-20', asObject(art['ART-20'])],
    ['ART-25', asObject(art['ART-25'])],
    ['ART-30', impact],
    ['ART-40', design],
    ['ART-50', review],
  ].filter(([, d]) => Object.keys(d).length > 0).map(([id, d]) => `${id}:v${asObject(d.artifact).version ?? '?'}`)
  lines.push(`> 保留产物：${versions.length > 0 ? versions.join(' / ') : '(无)'}`)
  lines.push('')
  lines.push('## 一、未决问题（按阻断性排序）')
  lines.push('')
  if (openIssues.length === 0) {
    lines.push('_(ART-50 无 status=open 的 blocking 问题；若因门禁退回/预算耗尽终止，见返工轨迹)_')
  } else {
    openIssues.forEach((issue, idx) => {
      lines.push(`### ${issue.id ?? `ISSUE-${String(idx + 1).padStart(3, '0')}`} · 阻断 · 来源 A5 ${issue.id ?? ''}`)
      lines.push(`- **问题**：${issue.description ?? '(未记录)'}`)
      if (asArray(issue.history).length > 0) {
        for (const h of asArray(issue.history)) {
          lines.push(`- **第 ${h.round ?? '?'} 轮处置**：${h.action ?? h.note ?? h.text ?? '(未记录)'}`)
        }
      } else if (isNonEmptyString(issue.round_note)) {
        lines.push(`- **三轮处置**：${issue.round_note}`)
      }
      lines.push(`- **当前状态**：${issue.status ?? 'open'}`)
      lines.push(`- **回流目标**：${issue.return_to ?? '(未记录)'}`)
      if (issue.needs || issue.owner || issue.decide_by) lines.push(`- **需要谁定**：${issue.needs ?? issue.decide_by ?? issue.owner}`)
      if (issue.why_unresolved) lines.push(`- **为什么流程内解决不了**：${issue.why_unresolved}`)
      if (issue.recommendation) lines.push(`- **建议**：${issue.recommendation}`)
      lines.push('')
    })
  }
  lines.push('## 二、三轮返工轨迹')
  lines.push('')
  lines.push('| 轮次 | 触发 | 回流目标 | 本轮改了什么 | A5 结论 |')
  lines.push('| --- | --- | --- | --- | --- |')
  if (rounds.length === 0) lines.push('| - | - | - | - | - |')
  else rounds.forEach((r, idx) => {
    const n = r.round ?? idx + 1
    lines.push(`| ${n} | ${r.reason ?? r.trigger ?? '返工'} | ${r.return_to ?? r.returnTo ?? r.to ?? '-'} | ${r.changes ?? r.changed ?? r.detail ?? '-'} | ${r.conclusion ?? '-'} |`)
  })
  lines.push('')
  lines.push('## 三、如果继续，建议怎么做')
  lines.push('')
  if (revs.length === 0) lines.push('_(ART-50 无 revision_instructions；本案例终止原因不是 A5 返工，见返工轨迹与终止原因)_')
  else {
    for (const rev of revs) {
      const text = rev.instruction ?? rev.text ?? rev.description ?? rev.note ?? JSON.stringify(rev)
      lines.push(`- ${rev.id ?? 'REV'}（来源 ${rev.issue_id ?? '-'} / 目标 ${rev.target_agent ?? rev.return_to ?? '-'} / 第 ${rev.round ?? '?'} 轮）：${text}`)
    }
  }
  lines.push('')
  lines.push('## 四、已确认可用的部分')
  lines.push('')
  const usable = []
  if (Object.keys(asObject(art['ART-20'])).length > 0) usable.push(`ART-20:v${asObject(asObject(art['ART-20']).artifact).version ?? '?'}（需求基线已确认，可直接复用，需重新过 B0）`)
  if (Object.keys(asObject(art['ART-25'])).length > 0) usable.push(`ART-25:v${asObject(asObject(art['ART-25']).artifact).version ?? '?'}（验收标准已确认，可直接复用，需重新过 B0）`)
  if (Object.keys(impact).length > 0) usable.push(`ART-30:v${asObject(impact.artifact).version ?? '?'}（按维度/可用性标注保留，见 status/usability）`)
  if (Object.keys(design).length > 0) usable.push(`ART-40:v${asObject(design.artifact).version ?? '?'}（标 draft + 失效范围，不得直接交付）`)
  if (Object.keys(review).length > 0) usable.push(`ART-50:v${asObject(review.artifact).version ?? '?'}（保留全部轮次，供追溯）`)
  if (usable.length === 0) lines.push('_(无可用产物记录)_')
  else for (const u of usable) lines.push(`- ${u}`)
  lines.push('')
  lines.push('---')
  lines.push('')
  lines.push(`> 本文件由 \`node .cac/lib/verify.mjs --us ${usId} --render ART-53\` 从 ART-00 / ART-50 / ART-30 / ART-40 机械生成。`)
  lines.push('> TERMINATED 是终态，不可恢复；重做必须新建 US 实例并在 ART-01.prior_termination_ref 引用本报告。')
  lines.push('')
  return lines.join('\n')
}

