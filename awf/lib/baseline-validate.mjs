/**
 * 环境基线有效性（C12 的单一定义，§3.3）。
 *
 * 四项条件：
 *   1. 工作树与基线同源：head_commit == base_commit，且工作树路径真实存在（git worktree list 可见）
 *   2. 图谱未失效：knowledge_graph.commit 等于 base_commit，或落后未超 lag_policy 且差异未命中已分析触点
 *   3. 被引用资料全部有效（documentation / skills / 规范文档 status=有效，必填字段齐全）
 *   4. 无未复核证据（待运行时确认 之外不得出现未复核证据）
 * 任一条不满足 → 不得进入 A1，也不得交付。
 */

import { execFileSync } from 'node:child_process'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'

import { asArray, asObject, isNonEmptyString } from './util.mjs'

const DEFAULT_SPEC_FIELDS = ['doc_id', 'title', 'version', 'status', 'effective_from', 'applicable_modules', 'path']

function resolveMaybeAbs(p) {
  if (!isNonEmptyString(p)) return null
  return isAbsolute(p) ? p : resolve(process.cwd(), p)
}

function sameCommit(a, b) {
  if (!isNonEmptyString(a) || !isNonEmptyString(b)) return false
  return a === b || a.startsWith(b) || b.startsWith(a)
}

export function baseCommitOf(manifest) {
  const m = asObject(manifest)
  const env = asObject(m.environment_baseline)
  const code = asObject(m.code_baseline)
  const repo = env.repository
  if (isNonEmptyString(code.base_commit)) return code.base_commit.trim()
  if (repo && typeof repo === 'object' && isNonEmptyString(repo.base_commit)) return repo.base_commit.trim()
  if (isNonEmptyString(repo)) {
    const m2 = /@([0-9a-f]{7,})$/i.exec(repo.trim())
    if (m2) return m2[1]
    return repo.trim()
  }
  const wt = asObject(env.worktree)
  if (isNonEmptyString(wt.base_commit)) return wt.base_commit.trim()
  return null
}

function worktreeListContains(wtPath) {
  let out
  try {
    out = execFileSync('git', ['-C', wtPath, 'worktree', 'list', '--porcelain'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch {
    return { ok: false, reason: '不是 git 工作树（git worktree list 不可用）' }
  }
  let target = resolve(wtPath)
  try { target = realpathSync(target) } catch { /* keep resolved */ }
  const listed = out
    .split(/\r?\n/)
    .filter((l) => l.startsWith('worktree '))
    .map((l) => l.slice('worktree '.length).trim())
    .map((p) => {
      try { return realpathSync(p) } catch { return resolve(p) }
    })
  return listed.includes(target)
    ? { ok: true }
    : { ok: false, reason: `工作树 ${wtPath} 不出现在 git worktree list 中` }
}

export function checkBaselineValidity(art, options = {}) {
  const failures = []
  const pendingHuman = []
  const manifest = asObject(art['ART-00'])
  const env = asObject(manifest.environment_baseline)
  const code = asObject(manifest.code_baseline)
  const specFields = asArray(options.specDocRequiredFields).length
    ? asArray(options.specDocRequiredFields)
    : DEFAULT_SPEC_FIELDS

  if (Object.keys(env).length === 0) {
    return { valid: false, failures: ['ART-00.environment_baseline 缺失：环境基线未登记（§3.3）'], pendingHuman }
  }

  // 1. 工作树与基线同源
  const baseCommit = baseCommitOf(manifest)
  const worktree = Object.keys(asObject(env.worktree)).length > 0 ? asObject(env.worktree) : asObject(code.worktree)
  const wtPath = worktree.path ?? code.worktree_path ?? null
  const headCommit = worktree.head_commit ?? code.head_commit ?? baseCommit
  if (!isNonEmptyString(baseCommit)) failures.push('基线缺 base_commit（repository/code_baseline）')
  if (!isNonEmptyString(wtPath)) {
    failures.push('基线缺工作树路径 worktree.path')
  } else {
    const abs = resolveMaybeAbs(wtPath)
    if (!existsSync(abs)) {
      failures.push(`工作树路径不存在：${wtPath}`)
    } else {
      try {
        if (!statSync(abs).isDirectory()) failures.push(`工作树路径不是目录：${wtPath}`)
      } catch { /* existsSync 已检查 */ }
      const listed = worktreeListContains(abs)
      if (!listed.ok) failures.push(listed.reason)
    }
  }
  if (baseCommit && headCommit && !sameCommit(headCommit, baseCommit)) {
    failures.push(`worktree.head_commit=${headCommit} 与 base_commit=${baseCommit} 不一致`)
  }
  if (isNonEmptyString(code.base_commit) && baseCommit && !sameCommit(code.base_commit, baseCommit)) {
    failures.push(`code_baseline.base_commit=${code.base_commit} 与基线 commit=${baseCommit} 不一致`)
  }
  if (isNonEmptyString(code.tier) && options.changeTier && code.tier !== options.changeTier) {
    failures.push(`code_baseline.tier=${code.tier} 与 change_tier=${options.changeTier} 不一致`)
  }

  // 2. 图谱未失效
  const kgRaw = env.knowledge_graph
  const kg = asObject(kgRaw)
  const kgUnavailable = kgRaw === '不可用' || kg.unavailable === true || kg.status === '不可用'
  if (kgRaw === undefined || kgRaw === null) {
    failures.push('基线缺 knowledge_graph：图谱版本无法核对')
  } else if (!kgUnavailable) {
    const kgCommit = kg.commit
    if (!isNonEmptyString(kgCommit)) {
      failures.push('knowledge_graph 缺 commit（或显式声明 unavailable: true）')
    } else if (!baseCommit || !sameCommit(kgCommit, baseCommit)) {
      const lag = Number(kg.lag_commits ?? 0)
      const policy = asObject(kg.lag_policy)
      const maxLag = Number(policy.max_lag_commits ?? policy.max_lag ?? kg.max_lag_commits ?? 0)
      const changed = asArray(kg.changed_files)
      const analyzedFiles = new Set(
        asArray(asObject(art['ART-30']).impacts)
          .map((i) => asObject(asObject(i).target).file)
          .filter(isNonEmptyString),
      )
      const hitsAnalyzed = kg.diff_hits_analyzed === true || changed.some((f) => analyzedFiles.has(String(f)))
      const superseded = asArray(env.superseded_commits ?? manifest.superseded_commits)
      if (!(lag > 0 && lag <= maxLag && !hitsAnalyzed && superseded.length > 0)) {
        failures.push(`知识图谱 commit=${kgCommit} 与 base_commit=${baseCommit} 不一致且不满足滞后豁免（lag≤lag_policy、差异未命中已分析触点、登记 superseded_commits[]）`)
      }
    }
    if (Number(kg.lag_commits ?? 0) < 0) failures.push('knowledge_graph.lag_commits 不能为负')
  }

  // 3. 被引用资料全部有效
  const docs = asArray(asObject(env.documentation).docs)
  for (const doc of docs) {
    const id = doc?.doc_id ?? doc?.path ?? '(未登记)'
    for (const field of specFields) {
      if (field === 'applicable_modules') {
        if (!Array.isArray(doc?.[field])) failures.push(`规范文档 ${id} 缺必填字段 ${field}`)
      } else if (!isNonEmptyString(doc?.[field])) {
        failures.push(`规范文档 ${id} 缺必填字段 ${field}`)
      }
    }
    if (isNonEmptyString(doc?.status) && doc.status !== '有效') {
      failures.push(`规范文档 ${id} status=${doc.status}：只有 有效 可被引用`)
    }
    if (isNonEmptyString(doc?.path)) {
      const abs = resolveMaybeAbs(doc.path)
      if (!existsSync(abs)) failures.push(`规范文档 ${id} 的 path 不存在：${doc.path}`)
    }
  }
  if (!env.skills) {
    failures.push('基线缺 skills 登记')
  } else if (typeof env.skills === 'object' && env.skills.status !== undefined && env.skills.status !== '有效') {
    failures.push(`基线 skills status=${env.skills.status}：只有 有效 可被引用`)
  } else if (typeof env.skills === 'string' && env.skills !== '有效' && env.skills.trim() === '') {
    failures.push('基线 skills 为空')
  }

  // 4. 无未复核证据；静态分析证据的 file:line 必须真实可复核
  const worktreeAbs = isNonEmptyString(wtPath) ? resolveMaybeAbs(wtPath) : null
  for (const impact of asArray(asObject(art['ART-30']).impacts)) {
    for (const ev of asArray(impact.evidence)) {
      if (ev.type === '待运行时确认') continue
      if (ev.verified === false || ev.reviewed === false) {
        failures.push(`${impact.id} 的证据（${ev.type}）未复核：不得进入基线或交付`)
      }
      if (ev.type === '静态分析' && isNonEmptyString(ev.reference) && worktreeAbs) {
        const raw = String(ev.reference).trim().replace(/^file:/i, '')
        const m = /^([^\s:#][^:#]*?):(\d+)(?::\d+)?$/.exec(raw)
        if (m) {
          const rel = m[1]
          const looksLikeFile = rel.includes('/') || rel.includes('\\') || /\.[A-Za-z0-9]+$/.test(rel)
          if (looksLikeFile) {
            const abs = isAbsolute(rel) ? rel : resolve(worktreeAbs, rel)
            let ok = false
            try { ok = existsSync(abs) && statSync(abs).isFile() } catch { ok = false }
            if (!ok) failures.push(`${impact.id} 的证据（静态分析）reference 无法复核到文件：${ev.reference}`)
          }
        }
      }
    }
  }

  return { valid: failures.length === 0, failures, pendingHuman }
}
