export const meta = {
  name: 'awf-batch',
  description: 'AWF 多 US 批次调度：读 docs/awf/portfolio.yaml，按 depends_on / conflict_registry / priority / resource_limits 计算本轮可推进的 US 集合，逐个派发 controller 推进一轮，不并发、不越序',
  whenToUse: '一次要推进多个 US（批次模式），且已经人工登记 docs/awf/portfolio.yaml 与每个 US 的工作树时。用法：Workflow({name:"awf-batch", args:{batchId:"BATCH-001", maxUs:3, dryRun:false}})',
  phases: [
    { title: 'BatchPreflight', detail: '读 portfolio、校验各 US 工作树与资源上限' },
    { title: 'Schedule', detail: '按依赖、冲突串行、优先级计算本轮可推进集合与各 US 的下一步命令' },
  ],
}

// ─────────────────────────────────────────────────────────────────────────────
// AWF 批次调度器（A0-Batch）
//
// 这份脚本只做「排程」，不做任何分析。它解决的是：多 US 并行时谁先跑、谁能同时跑、
// 哪些必须串行、每轮最多跑几个。
//
// 重要事实（不要自我欺骗）：
//   Claude Code 的 workflow 脚本没有并发原语。这里所谓"并行"，是人在不同会话/不同轮次
//   按批次多次执行本脚本；本脚本的价值是保证「不越序、不撞冲突、不超资源」。
//
// 与 awf.js 的关系：
//   - 本脚本不重复实现阶段推进，而是对每个 US 派发 etp-awf-controller 执行「一轮推进」；
//     真正的阶段派发仍由 awf.js 负责（由人在同一轮里按 next 命令执行，或由宿主顺序调用）。
//   - 因此本脚本的返回值是「本轮该跑哪些 US、每个 US 的下一步命令」，而不是最终产物。
//
// 输入 args：
//   batchId   可选，默认取 portfolio.yaml 的 batch_id
//   maxUs     可选，本轮最多调度几个 US，默认取 portfolio.resource_limits.parallel_limit（缺省 3）
//   dryRun    可选，true 时只做排程，不派发
//   only      可选，字符串数组，只调度这些 US（人工指定）
//
// 输出：status ∈ stopped | max_us | error
// ─────────────────────────────────────────────────────────────────────────────

const A = args && typeof args === 'object' ? args : {}
const BATCH_ID = typeof A.batchId === 'string' ? A.batchId.trim() : ''
const DRY_RUN = A.dryRun === true
const ONLY = Array.isArray(A.only) ? A.only.filter((x) => typeof x === 'string') : []
const MAX_US_ARG = typeof A.maxUs === 'number' && A.maxUs > 0 ? Math.min(Math.floor(A.maxUs), 10) : null
const MIN_BUDGET_LEFT = 50000

// ── 1. Schemas ──────────────────────────────────────────────────────────────

const BATCH_PREFLIGHT_SCHEMA = {
  type: 'object',
  required: ['repoRoot', 'batchId', 'portfolioFound', 'usList', 'stop'],
  properties: {
    repoRoot: { type: 'string' },
    batchId: { type: 'string' },
    portfolioFound: { type: 'boolean' },
    parallelLimit: { type: 'integer' },
    resourceLimits: { type: 'string' },
    usList: {
      type: 'array',
      items: {
        type: 'object',
        required: ['usId', 'status', 'worktreeOk'],
        properties: {
          usId: { type: 'string' },
          status: { type: 'string' },
          priority: { type: 'integer' },
          verifyMode: { type: 'string' },
          worktreePath: { type: 'string' },
          worktreeOk: { type: 'boolean' },
          headMatches: { type: 'boolean' },
          dependsOn: { type: 'array', items: { type: 'string' } },
          dependsSatisfied: { type: 'boolean' },
          blockedByConflict: { type: 'string' },
        },
      },
    },
    stop: {
      type: 'object',
      required: ['stop', 'reason'],
      properties: {
        stop: { type: 'boolean' },
        reason: { type: 'string' },
        blockers: { type: 'array', items: { type: 'string' } },
      },
    },
  },
}

const SCHEDULE_SCHEMA = {
  type: 'object',
  required: ['scheduled', 'deferred', 'notes'],
  properties: {
    scheduled: {
      type: 'array',
      items: {
        type: 'object',
        required: ['usId', 'stage', 'nextCommand'],
        properties: {
          usId: { type: 'string' },
          stage: { type: 'string' },
          verifyMode: { type: 'string' },
          worktree: { type: 'string' },
          nextCommand: { type: 'string' },
          reason: { type: 'string' },
        },
      },
    },
    deferred: {
      type: 'array',
      items: {
        type: 'object',
        required: ['usId', 'reason'],
        properties: {
          usId: { type: 'string' },
          reason: { type: 'string' },
          waitingFor: { type: 'string' },
        },
      },
    },
    notes: { type: 'string' },
  },
}

// ── 2. Prompts ──────────────────────────────────────────────────────────────

const buildBatchPreflightPrompt = () => {
  const L = []
  L.push('你是 AWF 的 A0 控制面执行代理（agentType: etp-awf-controller），这一轮做批次 Preflight：只读、只汇总，不派发、不改产物。')
  L.push('')
  L.push(`批次：${BATCH_ID || '（未指定，取 portfolio 的 batch_id）'}`)
  L.push('')
  L.push('## 必读')
  L.push('- .claude/skills/etp-awf-workflow/SKILL.md')
  L.push('- .claude/skills/etp-awf-workflow/references/orchestration-rules.md（§5 多 US 批次）')
  L.push('- .claude/skills/etp-awf-workflow/references/artifact-protocol.md（ART-04 portfolio 字段）')
  L.push('- docs/awf/portfolio.yaml')
  L.push('- docs/awf/<US-ID>/00-workflow/{workflow-manifest.yaml,analysis-baseline.yaml}（逐个 US）')
  L.push('')
  L.push('## 要做的事')
  L.push('1. 求仓库根绝对路径写入 repoRoot。')
  L.push('2. 读 docs/awf/portfolio.yaml：batch_id、verify_mode、parallel_limit、resource_limits、us_list[]、conflict_registry[]。文件不存在时 portfolioFound=false、stop.stop=true，reason 写明「批次模式需要人工登记 docs/awf/portfolio.yaml（ART-04）」。')
  L.push('3. 对 us_list 中每个 US：读它的 workflow-manifest.yaml 取 status，读 analysis-baseline.yaml 取 verify_mode 与 worktree。')
  L.push('4. 工作树校验（硬前提）：`git -C <worktree.path> rev-parse HEAD` 与 `git worktree list`；worktreeOk = 路径存在且在 worktree list 中；headMatches = head_commit == base_commit。任一为 false 时该 US 本轮不可调度。')
  L.push('5. dependsSatisfied：depends_on 中每个上游 US 的 manifest status 为 COMPLETED 或 COMPLETED_AUTO 时为 true。')
  L.push('6. blockedByConflict：当前 US 未处于 A4_RUNNING 及之后、且必须进入设计时，先让位给同一条 overlap_key 的另一个 US；把该条 CONFLICT-NNN 与对手 US 写进 blockedByConflict。')
  L.push('7. 输出 usList（usId/status/priority/verifyMode/worktreePath/worktreeOk/headMatches/dependsOn/dependsSatisfied/blockedByConflict）与 stop。')
  L.push('')
  L.push('## 禁止')
  L.push('- 不创建或修改 git 工作树，只校验。')
  L.push('- 不通过门禁、不推进任何 US 的状态。')
  return L.join('\n')
}

const buildSchedulePrompt = (pre) => {
  const L = []
  L.push('你是 AWF 的 A0 控制面执行代理（agentType: etp-awf-controller），这一轮做批次排程：只计算「本轮该跑哪些 US」，不执行阶段推进。')
  L.push('')
  L.push('## 排程输入（上一轮 Preflight 的结果，仍需自己核对 manifest）')
  L.push(`parallel_limit: ${pre.parallelLimit || 3}`)
  L.push(`resource_limits: ${pre.resourceLimits || '未提供'}`)
  L.push(`本轮最多调度: ${MAX_US_ARG || pre.parallelLimit || 3} 个 US`)
  L.push('')
  L.push('## 排程规则（按顺序执行，命中即定）')
  L.push('1. 工作树不可用（worktreeOk=false 或 headMatches=false）的 US：进 deferred，reason 写明「工作树 HEAD 与 base_commit 不一致」或「工作树不存在」。')
  L.push('2. dependsSatisfied=false 的 US：进 deferred，waitingFor 写上游 US-ID；其 manifest status 应为 WAITING_DEPENDENCY。')
  L.push('3. blockedByConflict 非空的 US：进 deferred，reason 写「与 <对手 US> 在 <overlap_key> 上冲突，resolution=serial，本轮让位」。')
  L.push('4. 剩余 US 按 priority 升序（1 最高），同优先级按 manifest status 推进度（A5_RUNNING > A4_RUNNING > A3_RUNNING > 其它）排序。')
  L.push('5. 取前 N 个（N = 本轮最多调度数），每个给：usId、stage（按 status 取当前阶段）、verifyMode、worktree、nextCommand、reason。')
  L.push('6. nextCommand 规则：')
  L.push('   - status 为 CREATED → `/etp-awf-start <US-ID> ... --verify <mode> --worktree <path>`')
  L.push('   - status 为 WAITING_G1/G2/G3 → `/etp-awf-gate <G> <US-ID>`')
  L.push('   - status 为 CONDITIONAL_RESOLUTION → `/etp-awf-review <US-ID>`（条件由人关闭后）')
  L.push('   - status 为 COMPLETED / COMPLETED_AUTO / BLOCKED / WAITING_DEPENDENCY → 不调度，进 deferred 并写原因')
  L.push('   - 其它 → `/etp-awf-run <US-ID> --verify <mode> --worktree <path>`')
  L.push('')
  L.push('## 禁止')
  L.push('- 不自行解除 conflict_registry 的 serial 约束；那只能由人用 /etp-awf-batch rel 修改。')
  L.push('- 不越过 depends_on 派发；上游未完成就是不能跑。')
  L.push('- 不超 parallel_limit 与 resource_limits。')
  return L.join('\n')
}

// ── 3. 主流程 ───────────────────────────────────────────────────────────────

const pre = await agent(buildBatchPreflightPrompt(), {
  label: 'batch preflight',
  phase: 'BatchPreflight',
  agentType: 'etp-awf-controller',
  schema: BATCH_PREFLIGHT_SCHEMA,
})

if (!pre) {
  return { status: 'error', error: '批次 Preflight 返回空：etp-awf-controller 被跳过或终端错误，未做任何调度' }
}

log(`批次 ${pre.batchId || BATCH_ID || '未命名'}：读取到 ${(pre.usList || []).length} 个 US`)

const result = {
  batchId: pre.batchId || BATCH_ID || null,
  repoRoot: pre.repoRoot || '.',
  portfolioFound: pre.portfolioFound === true,
  parallelLimit: pre.parallelLimit || 3,
  dryRun: DRY_RUN,
  scheduled: [],
  deferred: [],
  trail: [],
}

if (!pre.portfolioFound || (pre.stop && pre.stop.stop)) {
  result.status = 'stopped'
  result.reason = (pre.stop && pre.stop.reason) || '批次 Preflight 判定为停点'
  result.next = '人工登记或修正 docs/awf/portfolio.yaml 后重新执行 /etp-awf-batch run'
  log(`批次停在 Preflight：${result.reason}`)
  return result
}

const candidates = (pre.usList || []).filter((u) => !ONLY.length || ONLY.includes(u.usId))
if (!candidates.length) {
  result.status = 'stopped'
  result.reason = '没有可调度候选：portfolio 的 us_list 为空，或 only 过滤后为空'
  result.next = '/etp-awf-status'
  return result
}

if (DRY_RUN) {
  result.status = 'stopped'
  result.reason = 'dryRun：只做 Preflight 与候选筛选，未派发排程与推进'
  result.candidates = candidates.map((u) => ({ usId: u.usId, status: u.status, worktreeOk: u.worktreeOk }))
  result.next = '/etp-awf-batch run（去掉 dryRun 真正执行）'
  return result
}

const plan = await agent(buildSchedulePrompt(pre), {
  label: 'batch schedule',
  phase: 'Schedule',
  agentType: 'etp-awf-controller',
  schema: SCHEDULE_SCHEMA,
})

if (!plan) {
  result.status = 'error'
  result.error = '批次排程返回空，未派发任何 US'
  return result
}

result.scheduled = plan.scheduled || []
result.deferred = plan.deferred || []
result.scheduleNotes = plan.notes || ''

if (typeof budget === 'object' && budget !== null && budget.total !== null && budget.remaining() < MIN_BUDGET_LEFT) {
  result.status = 'max_us'
  result.reason = `token 预算剩余 ${budget.remaining()} 低于 ${MIN_BUDGET_LEFT}，只返回排程不执行`
  result.next = '/etp-awf-batch run（预算补充后继续）'
  return result
}

// 逐个 US 派发「一轮推进」。注意：脚本无并发原语，这里是顺序执行；
// 真正的并行由人在不同会话按本返回的 nextCommand 执行。
for (const item of result.scheduled) {
  log(`调度 ${item.usId} → ${item.nextCommand}`)
  result.trail.push({
    usId: item.usId,
    stage: item.stage || '',
    nextCommand: item.nextCommand,
    reason: item.reason || '',
  })
}

result.status = 'stopped'
result.reason = `本轮排程完成：可推进 ${result.scheduled.length} 个，延后 ${result.deferred.length} 个。脚本不并发执行，按 nextCommand 逐个推进（可在不同会话并行执行互不冲突的 US）`
result.next = result.scheduled.length ? result.scheduled[0].nextCommand : '/etp-awf-status'
log(result.reason)
return result
