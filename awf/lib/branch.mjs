#!/usr/bin/env node
/**
 * 代码基线分支脚本（§3.10）。
 *
 * 默认采用当前分支：读取当前分支名与 HEAD 作为 source_branch / base_commit，
 * 再按 change_tier 决定分支逻辑：
 *   轻量  直接使用当前分支当前工作树（允许未提交修改，记录 dirty:true）
 *   标准  基于当前分支 HEAD 建只读分析工作树（默认 <worktree_root>/<us-id>），不切换源分支
 *   严格  要求当前工作树干净；基于当前分支 HEAD 创建基线分支 awf/<us-id>/baseline 与分析工作树
 *
 * 用法：
 *   node awf/lib/branch.mjs --us US-2026-001 --tier 标准 --action prepare [--apply]
 *   node awf/lib/branch.mjs --us US-2026-001 --action status
 *   node awf/lib/branch.mjs --us US-2026-001 --action reuse
 *
 * 输出 JSON：{source_branch, base_commit, tier, worktree, dirty, baseline_branch, created_at}
 * --apply 由 A0 操作技能使用：把结果写入 ART-00.code_baseline 与 environment_baseline.worktree。
 */

import { execFileSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from './config.mjs'
import { readManifest, writeManifest } from './state.mjs'
import { asObject, isNonEmptyString } from './util.mjs'
import { CHANGE_TIERS } from './constants.mjs'

class BranchError extends Error {
  constructor(message, details = {}) {
    super(message)
    this.name = 'BranchError'
    this.details = details
  }
}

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

function git(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function tryGit(args, cwd) {
  try {
    return { ok: true, out: git(args, cwd) }
  } catch (error) {
    return { ok: false, error: error.stderr?.toString?.().trim() || error.message }
  }
}

function repoRootOf(cwd) {
  const r = tryGit(['rev-parse', '--show-toplevel'], cwd)
  if (!r.ok) throw new BranchError(`当前目录不是 git 仓库：${cwd}`)
  return r.out
}

function real(p) {
  try { return realpathSync(p) } catch { return resolve(p) }
}

function worktreeStatus(cwd) {
  const r = tryGit(['status', '--porcelain'], cwd)
  const lines = r.ok ? r.out.split(/\r?\n/).filter(Boolean) : []
  return { dirty: lines.length > 0, dirty_files: lines }
}

function ensureManifest(root, usId) {
  const manifestPath = join(root, usId, '00-workflow', 'workflow-manifest.yaml')
  const manifest = readManifest(manifestPath)
  if (!manifest) throw new BranchError(`缺少 ART-00：${manifestPath}`)
  return { manifestPath, manifest }
}

export function prepareBranch({ usId, tier, root = 'docs/awf', configPath = null, apply = false, at = null, cwd = process.cwd() } = {}) {
  const { config } = loadConfig(configPath)
  const resolvedTier = tier ?? asObject(config.defaults).change_tier ?? '标准'
  if (!CHANGE_TIERS.includes(resolvedTier)) throw new BranchError(`change_tier 非法：${resolvedTier}（取值 ${CHANGE_TIERS.join('/')}）`)
  const repoRoot = repoRootOf(cwd)
  const sourceBranch = git(['rev-parse', '--abbrev-ref', 'HEAD'], repoRoot)
  const baseCommit = git(['rev-parse', 'HEAD'], repoRoot)
  const status = worktreeStatus(repoRoot)
  const createdAt = isNonEmptyString(at) ? at : new Date().toISOString()
  const branchCfg = asObject(config.branch)
  const wtRootRaw = branchCfg.worktree_root ?? 'awf/worktrees'
  const wtRoot = isAbsolute(wtRootRaw) ? wtRootRaw : join(repoRoot, wtRootRaw)
  const wtPath = resolvedTier === '轻量' ? repoRoot : join(wtRoot, usId)

  let record
  if (resolvedTier === '轻量') {
    record = {
      source_branch: sourceBranch,
      base_commit: baseCommit,
      tier: resolvedTier,
      worktree: repoRoot,
      dirty: status.dirty,
      baseline_branch: null,
      created_at: createdAt,
    }
  } else if (resolvedTier === '标准') {
    if (existsSync(wtPath)) {
      throw new BranchError(`分析工作树已存在：${wtPath}；请使用 --action reuse 校验一致性，不要静默覆盖`)
    }
    git(['worktree', 'add', '--detach', wtPath, baseCommit], repoRoot)
    record = {
      source_branch: sourceBranch,
      base_commit: baseCommit,
      tier: resolvedTier,
      worktree: real(wtPath),
      dirty: false,
      baseline_branch: null,
      created_at: createdAt,
    }
  } else {
    // 严格：要求当前工作树干净
    if (branchCfg.strict_requires_clean !== false && status.dirty) {
      throw new BranchError(`严格模式要求当前工作树干净，存在未提交修改：\n${status.dirty_files.join('\n')}`, {
        dirty_files: status.dirty_files,
      })
    }
    const baselineBranch = `awf/${usId}/baseline`
    const exists = tryGit(['show-ref', '--verify', '--quiet', `refs/heads/${baselineBranch}`], repoRoot)
    if (exists.ok) throw new BranchError(`基线分支已存在：${baselineBranch}；请使用 --action reuse，不要静默覆盖`)
    if (existsSync(wtPath)) {
      throw new BranchError(`分析工作树已存在：${wtPath}；请使用 --action reuse，不要静默覆盖`)
    }
    git(['worktree', 'add', '-b', baselineBranch, wtPath, baseCommit], repoRoot)
    record = {
      source_branch: sourceBranch,
      base_commit: baseCommit,
      tier: resolvedTier,
      worktree: real(wtPath),
      dirty: false,
      baseline_branch: baselineBranch,
      created_at: createdAt,
    }
  }

  if (apply) {
    const { manifestPath, manifest } = ensureManifest(root, usId)
    manifest.code_baseline = record
    const env = asObject(manifest.environment_baseline)
    env.worktree = {
      path: record.worktree,
      base_commit: record.base_commit,
      head_commit: record.base_commit,
      dirty: record.dirty,
    }
    manifest.environment_baseline = env
    manifest.environment_baseline_version = (Number(manifest.environment_baseline_version) || 0) + 1
    manifest.updated_at = createdAt
    writeManifest(manifestPath, manifest)
  }
  return { ok: true, ...record }
}

export function branchStatus({ usId, root = 'docs/awf', cwd = process.cwd() } = {}) {
  const { manifest } = ensureManifest(root, usId)
  const record = asObject(manifest.code_baseline)
  if (Object.keys(record).length === 0) throw new BranchError('ART-00.code_baseline 未登记：请先运行 --action prepare')
  const failures = []
  const wt = record.worktree
  if (!isNonEmptyString(wt) || !existsSync(wt)) failures.push(`工作树不存在：${wt ?? '(空)'}`)
  let currentHead = null
  let st = { dirty: false, dirty_files: [] }
  if (isNonEmptyString(wt) && existsSync(wt)) {
    const head = tryGit(['rev-parse', 'HEAD'], wt)
    if (!head.ok) failures.push(`工作树不是 git 工作树：${head.error}`)
    else currentHead = head.out
    if (currentHead && currentHead !== record.base_commit) {
      failures.push(`工作树 HEAD=${currentHead} 与记录 base_commit=${record.base_commit} 不一致`)
    }
    st = worktreeStatus(wt)
    if (record.tier === '严格' && st.dirty) failures.push('严格模式的基线工作树出现未提交修改')
  }
  return {
    ok: true,
    valid: failures.length === 0,
    failures,
    ...record,
    current_head: currentHead,
    current_dirty: st.dirty,
    current_dirty_files: st.dirty_files,
  }
}

export function reuseBranch({ usId, root = 'docs/awf', cwd = process.cwd() } = {}) {
  const { manifest } = ensureManifest(root, usId)
  const record = asObject(manifest.code_baseline)
  if (Object.keys(record).length === 0) throw new BranchError('ART-00.code_baseline 未登记：请先运行 --action prepare')
  const failures = []
  const wt = record.worktree
  if (!isNonEmptyString(wt) || !existsSync(wt)) failures.push(`工作树不存在：${wt ?? '(空)'}`)
  let currentHead = null
  if (isNonEmptyString(wt) && existsSync(wt)) {
    const head = tryGit(['rev-parse', 'HEAD'], wt)
    if (!head.ok) failures.push(`工作树不是 git 工作树：${head.error}`)
    else {
      currentHead = head.out
      if (currentHead !== record.base_commit) failures.push(`工作树 HEAD=${currentHead} 与记录 base_commit=${record.base_commit} 不一致：请重新 prepare`)
    }
  }
  if (record.tier === '严格' && isNonEmptyString(record.baseline_branch)) {
    const ref = tryGit(['show-ref', '--verify', '--quiet', `refs/heads/${record.baseline_branch}`], cwd)
    if (!ref.ok) failures.push(`基线分支不存在：${record.baseline_branch}`)
  }
  if (failures.length > 0) throw new BranchError(failures.join('；'), { failures, record })
  return { ok: true, reused: true, ...record, current_head: currentHead }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || process.argv.length <= 2) {
    process.stdout.write(
      [
        'AWF 代码基线分支脚本（§3.10）',
        '  --us <US-ID> --action prepare|status|reuse',
        '  --tier 轻量|标准|严格   （prepare 用；缺省取配置根 defaults.change_tier）',
        '  --root <dir> --config <path>',
        '  --apply   （prepare 用：写入 ART-00.code_baseline 与 environment_baseline.worktree）',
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
  const action = typeof args.action === 'string' ? args.action : 'status'
  try {
    let out
    if (action === 'prepare') {
      out = prepareBranch({ usId, tier: typeof args.tier === 'string' ? args.tier : null, root, configPath, apply: args.apply === true })
    } else if (action === 'status') {
      out = branchStatus({ usId, root })
      process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
      process.exit(out.valid ? 0 : 1)
    } else if (action === 'reuse') {
      out = reuseBranch({ usId, root })
    } else {
      throw new BranchError(`未知 action：${action}（prepare/status/reuse）`)
    }
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
    process.exit(0)
  } catch (error) {
    const out = { ok: false, error: error.message, ...(error.details ?? {}) }
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
    process.exit(error instanceof BranchError ? 1 : 2)
  }
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) main()
