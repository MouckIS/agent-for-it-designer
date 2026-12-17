/**
 * 环境基线有效性（C12 的单一定义，§3.3）。
 *
 * 四项条件：
 *   1. 工作树与基线同源：head_commit == repository.base_commit
 *   2. 图谱未失效：knowledge_graph.commit 等于 base_commit，或落后未超 lag_policy 且差异未命中已分析触点
 *   3. 被引用资料（documentation/skills/规范）全部 ACTIVE 且 content_hash 完整
 *   4. 无未复核证据（由证据模型 / A5 负责，基线层只检查可机械判定的字段）
 * 任一条不满足 → 不得进入 A1，也不得交付。
 */
import { asArray, asObject, isNonEmptyString } from './util.mjs'

export function checkBaselineValidity(baseline, manifest = null) {
  const failures = []
  const b = asObject(baseline)
  for (const field of ['repository', 'knowledge_graph', 'platform_context', 'documentation', 'skills', 'runtime_channels']) {
    const value = b[field]
    if (value === undefined || value === null || value === '') failures.push(`基线缺 ${field}（可由 base_commit 推导，缺失说明登记有漏）`)
  }
  const repo = String(b.repository ?? '')
  const baseCommit = /@([0-9a-f]{7,})$/i.exec(repo)?.[1] ?? asObject(b.worktree).base_commit ?? null
  if (repo && !baseCommit) failures.push('基线 repository 必须含 base_commit（形如 org/repo@8f3a9c2）：它是唯一锚点')
  if (isNonEmptyString(b.baseline_id) && isNonEmptyString(asObject(manifest).baseline_id) && b.baseline_id !== manifest.baseline_id) {
    failures.push(`manifest.baseline_id=${manifest.baseline_id} 与基线 ${b.baseline_id} 不一致`)
  }
  const worktree = asObject(b.worktree)
  const wtBase = worktree.base_commit ?? baseCommit
  if (worktree.base_commit && worktree.head_commit && worktree.base_commit !== worktree.head_commit) {
    failures.push(`工作树 head_commit=${worktree.head_commit} 不等于 base_commit=${worktree.base_commit}`)
  }
  if (wtBase && baseCommit && wtBase !== baseCommit) failures.push(`worktree.base_commit=${wtBase} 与 repository.base_commit=${baseCommit} 不一致`)

  const kg = b.knowledge_graph
  if (kg && kg !== 'unavailable' && typeof kg === 'object') {
    const kgCommit = String(kg.commit ?? '')
    const same = !kgCommit || !baseCommit || kgCommit.startsWith(baseCommit) || baseCommit.startsWith(kgCommit)
    if (!same) {
      const lag = Number(kg.lag_commits ?? 0)
      const policy = asObject(kg.lag_policy)
      const maxLag = Number(policy.max_lag_commits ?? policy.max_lag ?? 0)
      const hit = policy.diff_hits_analyzed === true || kg.diff_hits_analyzed === true
      const hasSuperseded = asArray(manifest?.superseded_commits).length > 0
      if (!(lag > 0 && lag <= maxLag && !hit && hasSuperseded)) {
        failures.push(`知识图谱 commit=${kgCommit} 与 base_commit=${baseCommit} 不一致且不满足滞后豁免（lag≤lag_policy、差异未命中已分析触点、登记 superseded_commits[]）`)
      }
    }
    if (Number(kg.lag_commits ?? 0) < 0) failures.push('knowledge_graph.lag_commits 不能为负')
  }

  const docs = asArray(asObject(b.documentation).docs)
  for (const doc of docs) {
    const id = doc.doc_id ?? doc.path ?? '(未登记)'
    if (!isNonEmptyString(doc.doc_id) || !isNonEmptyString(doc.title) || !isNonEmptyString(doc.version) || !isNonEmptyString(doc.status) || !isNonEmptyString(doc.effective_from) || !Array.isArray(doc.applicable_modules) || !isNonEmptyString(doc.content_hash) || !isNonEmptyString(doc.path)) {
      failures.push(`规范文档 ${id} 缺必填字段：不得进入 ART-01`)
    }
    if (doc.status && doc.status !== 'ACTIVE') failures.push(`规范文档 ${id} status=${doc.status}：只有 ACTIVE 可被引用`)
  }
  return { valid: failures.length === 0, failures }
}
