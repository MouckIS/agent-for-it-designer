#!/usr/bin/env node
/**
 * AWF 确定性校验适配器 CLI。
 *
 * 这是工作流的「确定性校验适配器」：读文件、校验 Schema/C 规则、计算 hash，
 * 返回结构化结果。它不是 Agent，不做专业推理，不自行批准或改变全局流程。
 *
 * 用法：
 *   node .cac/lib/verify.mjs --us US-2026-001 --stage A3 [--root docs/awf]
 *   node .cac/lib/verify.mjs --us US-2026-001 --coverage          # 只生成/复算 ART-43
 *   node .cac/lib/verify.mjs --us US-2026-001 --manifest          # 只读 manifest 摘要
 *   node .cac/lib/verify.mjs --us US-2026-001 --stage A4 --write-coverage
 *
 * 输出：VERIFY_SCHEMA JSON（passed / checks / failures / pendingHuman / stateAfterSuggested=null）
 * 退出码：0 = 机械校验全通过；1 = 有规则 FAIL；2 = 参数或输入错误（产物不可读）。
 *
 * 纪律：
 *   - 判不了 → 进 pendingHuman，不默认通过
 *   - 空集通过 → vacuous: true，报告里标注「空集通过」
 *   - 状态迁移不由本工具决定，stateAfterSuggested 恒为 null
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'

import { dump as dumpYaml, parse as parseYaml } from './yaml.mjs'
import { ARTIFACTS, STATES, checksForStage, CHECKS, STAGE_PRE_GATE } from './constants.mjs'
import { buildCoverage, loadUs, verifyStage } from './checks.mjs'
import { contentHashOf, readYaml } from './artifacts.mjs'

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
  process.stdout.write(`AWF 确定性校验适配器

  --us <US-ID>          必填
  --root <dir>          产物根，默认 docs/awf
  --stage <A1..A5>      校验某个阶段的产物
  --coverage            只生成/复算 ART-43 覆盖矩阵（不写盘）
  --write-coverage      配合 --stage A4：把机械生成的矩阵写入 04-design/design-coverage.yaml
  --manifest            只读 manifest 摘要（状态、门禁、计数）
  --baseline <path>     ART-01 路径，默认 <root>/<US>/00-workflow/analysis-baseline.yaml
  --portfolio <path>    ART-04 路径（批次模式）
  --run-mode <mode>     draft | final，影响 C12 基线有效性
  --applicable <ids>    C15 的适用检查项，逗号分隔（如 S01,S05,D01,I03）
  --list-checks         打印 C01–C20 与阶段归属
`)
  process.exit(0)
}

if (args['list-checks']) {
  const rows = Object.entries(CHECKS).map(([id, spec]) => ({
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

try {
  if (args.manifest) {
    const manifest = readYaml(`${usRoot}/00-workflow/workflow-manifest.yaml`)
    if (!manifest) {
      process.stderr.write(`${usRoot}/00-workflow/workflow-manifest.yaml 不存在\n`)
      process.exit(2)
    }
    const summary = {
      us_id: manifest.us_id,
      status: manifest.status,
      orchestration: manifest.orchestration,
      run_mode: manifest.run_mode,
      change_tier: manifest.change_tier,
      baseline_id: manifest.baseline_id,
      approvals: Object.fromEntries(
        Object.entries(manifest.approvals ?? {}).map(([gate, a]) => [gate, { status: a.status, approver: a.approver, decided_at: a.decided_at }]),
      ),
      counters: manifest.counters,
      stale: (manifest.stale ?? []).length,
      blocked: (manifest.blocked_reasons ?? []).filter((b) => !b.resolved_at).map((b) => ({ id: b.id, type: b.type, summary: b.summary, return_to: b.return_to, needs: b.needs })),
      known_states: STATES.length,
    }
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
    process.exit(0)
  }

  const loaded = loadUs(usRoot)
  const { art, paths } = loaded

  // 事实源 content_hash 复算（C18 需要）
  const computedHashes = {}
  for (const id of ['ART-10', 'ART-20', 'ART-30', 'ART-40', 'ART-50']) {
    const doc = art[id]
    if (doc && doc.artifact) {
      try {
        computedHashes[id] = contentHashOf(doc)
      } catch {
        // 头不完整时由 C18 报「缺 artifact 公共头」
      }
    }
  }

  if (args.coverage || args['write-coverage']) {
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
          bundle_id: existing?.artifact?.bundle_id ?? 'A4-001',
          generated_by: 'cac-verify (deterministic adapter)',
          baseline_id: existing?.artifact?.baseline_id ?? art['ART-40']?.baseline_id ?? null,
        },
        rows: coverage.rows,
      }
      // content_hash 覆盖整个文件（头 + rows），不只是公共头
      next.artifact.content_hash = contentHashOf(next)
      writeFileSync(paths['ART-43'], dumpYaml(next), 'utf8')
      process.stdout.write(`${JSON.stringify({ written: paths['ART-43'], rows: coverage.rows.length }, null, 2)}\n`)
      process.exit(0)
    }
    process.stdout.write(`${JSON.stringify(coverage, null, 2)}\n`)
    process.exit(0)
  }

  const stage = typeof args.stage === 'string' ? args.stage.toUpperCase() : ''
  if (!['A1', 'A2', 'A3', 'A4', 'A5'].includes(stage)) {
    process.stderr.write('需要 --stage A1..A5（或 --coverage / --manifest）\n')
    process.exit(2)
  }

  const baselinePath = typeof args.baseline === 'string' ? args.baseline : `${usRoot}/00-workflow/analysis-baseline.yaml`
  const baseline = readYaml(baselinePath)
  const portfolioPath = typeof args.portfolio === 'string' ? args.portfolio : `${usRoot}/00-workflow/portfolio.yaml`
  const portfolio = existsSync(portfolioPath) ? readYaml(portfolioPath) : null

  const manifest = readYaml(`${usRoot}/00-workflow/workflow-manifest.yaml`)
  const runMode = typeof args['run-mode'] === 'string' ? args['run-mode'] : (manifest?.run_mode ?? 'draft')
  const baselineValid = baseline ? evaluateBaseline(baseline, manifest) : false
  const applicable = typeof args.applicable === 'string' ? args.applicable.split(',').map((s) => s.trim()).filter(Boolean) : []

  const result = verifyStage(stage, loaded, {
    baseline,
    portfolio,
    runMode,
    baselineValid,
    applicableChecks: applicable,
    usModules: baseline?.modules ?? [],
    computedHashes,
  })

  const out = {
    ...result,
    us_id: US_ID,
    run_mode: runMode,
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

/**
 * 基线有效性（单一定义）：
 *   - 六项齐全（repository / knowledge_graph / platform_context / documentation / skills / runtime_channels）
 *   - repository 含 base_commit
 *   - 图谱 commit 跟随 base_commit（无独立版本，不存在滞后）
 *   - 工作树 head == base
 *   - baseline_id 与 manifest 一致
 */
function evaluateBaseline(baseline, manifest) {
  const failures = []
  for (const field of ['repository', 'knowledge_graph', 'platform_context', 'documentation', 'skills', 'runtime_channels']) {
    const value = baseline[field]
    if (value === undefined || value === null || value === '') failures.push(`基线缺 ${field}（可由 base_commit 推导，缺失说明登记有漏）`)
  }
  const repo = String(baseline.repository ?? '')
  const baseCommit = /@([0-9a-f]{7,})$/i.exec(repo)?.[1] ?? null
  if (repo && !baseCommit) failures.push('基线 repository 必须含 base_commit（形如 org/repo@8f3a9c2）：它是唯一锚点')
  const kg = baseline.knowledge_graph
  // 图谱以 LLM Wiki 形式归档在仓库内，随 base_commit 走；unavailable 是合法状态（图谱未建）。
  if (kg && kg !== 'unavailable' && typeof kg === 'object') {
    if (baseCommit && isNonEmpty(kg.commit) && !String(kg.commit).startsWith(baseCommit) && !baseCommit.startsWith(String(kg.commit))) {
      failures.push(`知识图谱 commit=${kg.commit} 与 base_commit=${baseCommit} 不一致：图谱归档在仓库内，必须跟随基线`)
    }
    const lag = Number(kg.lag_commits ?? 0)
    if (Number.isFinite(lag) && lag !== 0) {
      failures.push(`知识图谱 lag_commits=${lag}：图谱随 base_commit 走，不存在滞后（应恒为 0）`)
    }
  }
  const wt = baseline.worktree
  if (wt && wt.base_commit && wt.head_commit && wt.base_commit !== wt.head_commit) {
    failures.push(`工作树 head_commit=${wt.head_commit} 不等于 base_commit=${wt.base_commit}`)
  }
  if (manifest?.baseline_id && baseline.baseline_id && manifest.baseline_id !== baseline.baseline_id) {
    failures.push(`manifest.baseline_id=${manifest.baseline_id} 与基线 ${baseline.baseline_id} 不一致`)
  }
  evaluateBaseline.failures = failures
  return failures.length === 0
}

function isNonEmpty(value) {
  return typeof value === 'string' && value.trim() !== ''
}

export { evaluateBaseline }
