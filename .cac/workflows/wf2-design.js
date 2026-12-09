export const meta = {
  name: 'awf-wf2',
  description: 'AWF WF2 · 影响分析、技术设计与评审：A3 影响分析（可按模块/专题并行分片）→ G2 停点 → A4 技术设计（数据与契约专项可并行）→ A5 独立评审 → G2/G3/条件/返工停点。返工按 ART-52 定向重派，需求问题返回 RETURN_TO_WF1 交接包。',
  whenToUse: '已有冻结的 A1/A2 需求基线与 G1 结论，需要推进影响分析、技术设计与独立评审时。用法：Workflow({name:"awf-wf2", args:{usId:"US-2026-001", runMode:"final", g1:{status:"APPROVED",approver:"张工"}, worktree:"/abs/wt", maxActions:8}})。',
  phases: [
    { title: '交接校验', detail: '确认需求基线冻结版本与 G1 结论；draft 记未评审标记' },
    { title: 'A3 D1 业务影响', detail: '屏障：规则→入口映射必须先完成，D2/D3/D4 不得从代码反推入口' },
    { title: 'A3 D2/D3/D4 并行', detail: '代码 / 数据与接口 / 非功能三维度并行，各自做静态复核；横向六类归属唯一' },
    { title: 'A3 整合', detail: '归并四份分片、去重、分配正式触点 ID、重算风险、交叉校验、写 ART-30/31/32' },
    { title: 'A3 机械校验', detail: 'C03 + 证据模型 + 检索留痕 + 冲突登记' },
    { title: 'A4 技术设计', detail: '设计、ADR、数据/契约专项、迁移兼容回滚；不自行计算 ART-43' },
    { title: 'A4 机械校验', detail: 'C05/C06/C07/C11/C15/C17/C18/C19/C20 + 覆盖矩阵机械生成' },
    { title: 'A5 独立评审', detail: '独立检索 ≥10 次、八层评审、结论与修订指令' },
    { title: 'A5 机械校验', detail: 'C08/C09/C12/C15 + 独立性下限' },
    { title: '停点', detail: 'WAITING_G2 / WAITING_G3 / CONDITIONAL_RESOLUTION / DESIGN_REVISION / RETURN_TO_WF1 / BLOCKED' },
  ],
}

// ─────────────────────────────────────────────────────────────────────────────
// WF2 · 影响分析、技术设计与评审
//
// 与 WF1 相同的平台约束（无文件系统、不能阻塞等人、子代理不能再派发、可能返回 null、
// 有动作上限、全局状态单一写入口）。WF2 额外承担：
//   - 返工闭环：A5 FAIL 按 ART-52 定向回 A3 或 A4，轮次超限 BLOCKED + DISPUTE.md
//   - 跨 Workflow 需求返工：只输出 RETURN_TO_WF1 交接包，由 A0 显式交接，
//     绝不在 WF2 内嵌套 WF1，也绝不让 A5 直接调用 A1/A2
//   - BLOCKER 必须能进 G2：不得因「有 BLOCKER」拦住门禁（处置权就在 G2）
//   - 覆盖矩阵由适配器机械生成/复算，A4 只提供设计项与 Missing 的专业说明
// ─────────────────────────────────────────────────────────────────────────────

const A = args && typeof args === 'object' ? args : {}
const US_ID = typeof A.usId === 'string' ? A.usId.trim() : ''
if (!US_ID) {
  return { status: 'error', error: '缺少 args.usId。用法：Workflow({name:"awf-wf2", args:{usId:"US-2026-001", runMode:"final"}})' }
}

const RUN_MODE = ['draft', 'final'].includes(A.runMode) ? A.runMode : null
if (!RUN_MODE) {
  return { status: 'error', error: 'run_mode 必须显式给出：draft | final。缺失不得默认。' }
}
const CHANGE_TIER = ['T0', 'T1', 'T2'].includes(A.changeTier) ? A.changeTier : 'T1'
const ROOT = typeof A.root === 'string' ? A.root : 'docs/awf'
const WORKTREE = typeof A.worktree === 'string' ? A.worktree : null
const MAX_ACTIONS = typeof A.maxActions === 'number' && A.maxActions > 0 ? Math.min(Math.floor(A.maxActions), 20) : 8
const MIN_BUDGET_LEFT = 50000
const G1 = A.g1 && typeof A.g1 === 'object' ? A.g1 : null
const G2 = A.g2 && typeof A.g2 === 'object' ? A.g2 : null
const RESUME_FROM = typeof A.resumeFrom === 'string' ? A.resumeFrom : null
const REVISION = A.revision && typeof A.revision === 'object' ? A.revision : null
const ARTIFACT_STATUS = RUN_MODE === 'final' ? 'final' : 'draft'
const US_ROOT = `${ROOT}/${US_ID}`

/** 变更分级：T0 检索预算减半（≤20 次）；T2 加严（A5 必须全量八层）。降级只能由人在 G1 确认。 */
const A3_RETRIEVAL_BUDGET = CHANGE_TIER === 'T0' ? 20 : null
const A5_FULL_LAYERS = CHANGE_TIER === 'T2'

/** 轮次上限。 */
const LIMITS = { baseline_rerun: 1, impact_rerun: 1, revision_round: 2, evidence_retry: 2 }
const COUNTERS = A.counters && typeof A.counters === 'object' ? A.counters : { baseline_rerun_count: 0, impact_rerun_count: 0, revision_round: 0, evidence_retry_count: 0 }

// ── 1. schema ────────────────────────────────────────────────────────────────

const STAGE_SCHEMA = {
  type: 'object',
  required: ['taskId', 'stage', 'bundleId', 'version', 'status', 'files', 'counts', 'blocked', 'needHuman', 'next'],
  properties: {
    taskId: { type: 'string' },
    stage: { enum: ['A3', 'A4', 'A5'] },
    dimension: { type: 'string' },
    dimensionStatus: { type: 'string' },
    analysisMode: { type: 'string' },
    bundleId: { type: 'string' },
    version: { type: 'integer' },
    status: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    counts: { type: 'object' },
    blocked: { type: 'array', items: { type: 'string' } },
    needHuman: { type: 'array', items: { type: 'string' } },
    gateSignals: {
      type: 'object',
      properties: { blocker: { type: 'integer' }, high: { type: 'integer' }, mandatory: { type: 'integer' }, potential: { type: 'integer' }, evidence_gaps: { type: 'integer' }, accepted_gaps: { type: 'integer' } },
    },
    retrieval: { type: 'object', properties: { mode: { type: 'string' }, degraded: { type: 'array', items: { type: 'string' } }, static_reviewed: { type: 'boolean' }, query_count: { type: 'integer' } } },
    conflicts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, type: { type: 'string' }, us_ids: { type: 'array', items: { type: 'string' } } } } },
    conclusion: { enum: ['PASS', 'CONDITIONAL_PASS', 'FAIL', null] },
    issues: { type: 'array', items: { type: 'object', required: ['id', 'severity'], properties: { id: { type: 'string' }, severity: { type: 'string' }, blocking: { type: 'boolean' }, status: { type: 'string' }, return_to: { type: 'string' } } } },
    conditions: { type: 'array', items: { type: 'object', required: ['id', 'status'], properties: { id: { type: 'string' }, status: { type: 'string' } } } },
    independent_queries: { type: 'integer' },
    missed_impacts: { type: 'array', items: { type: 'string' } },
    coverage_missing: { type: 'array', items: { type: 'string' } },
    next: { type: 'string' },
  },
}

const VERIFY_SCHEMA = {
  type: 'object',
  required: ['passed', 'checks', 'failures'],
  properties: {
    passed: { type: 'boolean' },
    stage: { type: 'string' },
    checks: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'passed'],
        properties: {
          id: { type: 'string' },
          passed: { type: 'boolean' },
          strength: { type: 'string' },
          vacuous: { type: 'boolean' },
          failures: { type: 'array', items: { type: 'string' } },
          pendingHuman: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    failures: { type: 'array', items: { type: 'string' } },
    pendingHuman: { type: 'array', items: { type: 'string' } },
    coverage: { type: 'object', properties: { rows: { type: 'array', items: { type: 'object', properties: { ref_id: { type: 'string' }, status: { type: 'string' }, note: { type: 'string' } } } } } },
  },
}

/** 跨 Workflow 交接包必须包含的字段。 */
const HANDOFF_SCHEMA = {
  type: 'object',
  required: ['handoff_id', 'us_id', 'source_run_id', 'input_bundle_refs', 'reason', 'return_to'],
  properties: {
    handoff_id: { type: 'string' },
    us_id: { type: 'string' },
    source_run_id: { type: 'string' },
    input_bundle_refs: { type: 'array', items: { type: 'string' } },
    reason: { type: 'string' },
    return_to: { enum: ['A1', 'A2'] },
    revision_refs: { type: 'array', items: { type: 'string' } },
    invalidated_artifacts: { type: 'array', items: { type: 'string' } },
    required_human_decisions: { type: 'array', items: { type: 'string' } },
  },
}

// ── 2. 上下文装配（12 项）────────────────────────────────────────────────────

function assemblePrompt(spec) {
  const { stage, taskId, instance = null, writeScope, inputs, skills, checks, budget = null, revision = null, extra = '' } = spec
  return [
    `你是 AWF 的 ${stage} 专业子代理。本任务 ID：${taskId}${instance ? `（实例 ${instance}）` : ''}`,
    '',
    '## 1. 角色与边界',
    `你只做 ${stage} 的专业工作。你不能派发其他子代理、不能改全局状态、不能决定返工路径、不能自己批准。`,
    '',
    '## 2. 必读文件（绝对路径，缺一即停）',
    ...skills.map((s) => `- <REPO_ROOT>/.cac/skills/${s}/SKILL.md`),
    '- <REPO_ROOT>/.cac/skills/cac-workflow/references/artifact-protocol.md',
    '- <REPO_ROOT>/.cac/skills/cac-workflow/references/context-assembly.md',
    '',
    '## 3. 输入产物与版本',
    ...inputs.map((i) => `- ${US_ROOT}/${i}`),
    `- 基线：${US_ROOT}/00-workflow/analysis-baseline.yaml（ART-01）`,
    '',
    '## 4. 基线、工作树与知识层',
    `- 代码工作树（只读）：${WORKTREE ?? '见基线 worktree.path'}`,
    '- 不得改业务代码；不得在工作树内写入任何文件',
    '- L0：<REPO_ROOT>/AGENTS.md 第 1 章；L1：第 2 章；L2 按 applicable_modules 命中',
    '- 运行时通道以基线 runtime_channels 为准：R1 默认 on，R2–R4 未登记即不可用，写 needs_runtime_confirm + evidence_gap',
    '',
    '## 5. 本任务输出目录与写范围（越界即判校验失败）',
    ...writeScope.map((w) => `- ${US_ROOT}/${w}`),
    '只许写上面列出的路径。不得写 00-workflow/，不得改其他阶段的产物。',
    '',
    '## 6. 适用检查项',
    `机械检查（适配器会复算）：${checks.join(' / ')}`,
    '语义检查（你自己负责）：证据是否真的支撑结论、判断是否成立、方案是否可实施',
    '',
    '## 7. 批次依赖与冲突',
    A.portfolio ? `- ART-04：${US_ROOT}/00-workflow/portfolio.yaml（含 PROVISIONAL claims 与 depends_on/conflicts_with）` : '- 单 US 模式',
    '',
    '## 8. 本轮修订指令',
    revision
      ? `- ${revision.id}（第 ${revision.round} 轮，来自 ${revision.source}）：${revision.text}\n- 必须逐条回应；不得缩小范围；不得顺手改无关内容`
      : '- 无（本轮不是返工）',
    '',
    '## 9. 硬约束',
    '- 不改业务代码；不越界写文件；不派发子代理；不改全局状态',
    '- 事实源是 YAML，Markdown 是渲染件；渲染件头部 source_hash 必须等于事实源 content_hash',
    '- 无证据不得断言「无影响」：写 evidence_gap 四要素',
    '- 风险等级一律由 RSK-NN 规则算出，risk_rule_hits 只写 RSK-NN，不写中文标签，不自评',
    '- 图谱结论未经静态代码复核只能是 heuristic，不能是 graph_proven（分析七步的第 3 步）',
    '',
    '## 10. 上下文预算',
    budget ? `- ${budget}` : '- 按技能规定的预算执行，超限记 truncated 并降置信度',
    '',
    '## 11. 返回格式',
    '按 STAGE_SCHEMA 返回结构化摘要，≤15 行，不写散文。next 只是建议。',
    '',
    '## 12. 运行模式',
    `run_mode=${RUN_MODE}，change_tier=${CHANGE_TIER}，产物 status=${ARTIFACT_STATUS}`,
    extra,
  ].join('\n')
}

// ── 3. 校验适配器 ────────────────────────────────────────────────────────────

async function runAdapter(spec) {
  const argv = ['node', '<REPO_ROOT>/.cac/lib/verify.mjs', '--us', US_ID, '--root', ROOT, '--stage', spec.stage, '--run-mode', RUN_MODE]
  if (spec.applicable?.length) argv.push('--applicable', spec.applicable.join(','))
  if (spec.portfolio) argv.push('--portfolio', `${US_ROOT}/00-workflow/portfolio.yaml`)
  return agent(
    [
      '你是 AWF 的确定性校验适配器执行者。你**不做专业推理**，只执行下面这条命令并原样返回它的 JSON 输出。',
      '',
      `命令：${argv.join(' ')}`,
      '',
      '纪律：',
      '- 不得默认通过；退出码非 0 时照实返回 passed=false 与 failures',
      '- 不得用自己的判断改写、补充或省略任何 checks 条目',
      '- 不得修改任何文件（包括 ART-43：写矩阵用 --write-coverage，仅在 A4 校验通过后由本 Workflow 单独发起）',
      '- 报「无法判定」时原样返回，不要改判 PASS',
      '',
      '返回 VERIFY_SCHEMA。',
    ].join('\n'),
    { label: `校验 ${spec.stage}`, phase: spec.phase ?? '机械校验', schema: VERIFY_SCHEMA },
  )
}

// ── 4. 阶段派发 ──────────────────────────────────────────────────────────────

/**
 * A3：四维度拆分 + 整合（协调者是本 Workflow，不是任何子代理）。
 *
 * 子代理不能再派发，所以「A3 内部拆 Subagent」只能在这里实现。波次不可合并：
 *   wave 1  D1 业务影响（屏障：规则→入口映射必须先完成）
 *   wave 2  D2 / D3 / D4 并行（读 D1 的入口清单，不得各自从代码反推入口）
 *   wave 3  整合者（归并、去重、分配正式触点 ID、重算风险、交叉校验）
 *
 * 维度集合、必做步骤与横向归属的权威定义在 `.cac/lib/constants.mjs` 的 `A3_DIMENSIONS`。
 * 本脚本没有文件系统、不能 import，因此这里只登记派发所需的 ID 与分片路径，
 * 其余一律由 prompt 指向技能与 constants；两者的一致性由 `.cac/test/workflow.test.mjs` 静态比对。
 */
const A3_DIMENSION_DISPATCH = [
  {
    id: 'D1',
    name: '业务影响',
    shard: '03-impact/shards/D1.yaml',
    wave: 1,
    focus: [
      '重点不是读代码，而是理解真实业务链路：',
      '- 哪些页面、功能入口涉及本次修改？',
      '- 一个完整业务操作涉及哪些接口？',
      '- 哪些上下游业务流程会受影响？',
      '- 是否涉及跨角色、跨组织、跨租户操作？',
      '- 哪些历史业务行为需要保持？',
      '',
      '你必须声明 knowledge_source（business_graph / l0_l1 / code_entry_mapping / unavailable）。',
      '**无业务知识图谱时不得给出 business_chain_confidence: high**——业务链路与历史行为不能只靠代码检索反推。',
      '你还要产出 entry_points[]（kind: rest|dubbo|job|mq|ui_action），供 D2/D3/D4 起步；',
      '每条入口必须静态复核存在（第 3 步），不得只凭图谱边。',
    ],
  },
  {
    id: 'D2',
    name: '代码影响',
    shard: '03-impact/shards/D2.yaml',
    wave: 2,
    focus: [
      '优先用代码知识图谱与检索技能查：',
      '- 目标方法的直接和间接调用者',
      '- 接口实现关系',
      '- 父类、子类及动态分派',
      '- 跨模块依赖',
      '- Spring Bean 注入和事件监听关系',
      '- 定时任务、反射、注解扫描等间接调用',
      '- 可能受到影响的测试代码',
      '',
      '**图谱查询结果必须结合源代码做证据核验**——图谱边存在不等于运行时调用成立。',
      '未复核的图谱结论只能记 heuristic 并写推断链。',
    ],
  },
  {
    id: 'D3',
    name: '数据与接口影响',
    shard: '03-impact/shards/D3.yaml',
    wave: 2,
    focus: [
      '独立分析，并独占横向四类（db / cache / mq / api）：',
      '- REST API 契约',
      '- Dubbo 接口和消费者',
      '- DTO、VO、数据传输结构',
      '- 数据库表结构、索引、约束',
      '- MQ 消息生产和消费',
      '- Redis Key、缓存结构和失效机制',
      '- MinIO 等外部存储依赖',
      '',
      '**契约类触点两侧都要有证据**：生产方 + 消费方各 ≥1，否则写 evidence_gap。',
    ],
  },
  {
    id: 'D4',
    name: '非功能及运行影响',
    shard: '03-impact/shards/D4.yaml',
    wave: 2,
    focus: [
      '独立分析，并独占横向两类（permission / tenant）：',
      '- 权限与租户隔离',
      '- 事务边界',
      '- 幂等和并发',
      '- 性能和容量',
      '- 日志、指标、Trace',
      '- 历史数据兼容',
      '',
      '**运行时事实不靠猜**：动态配置、条件装配、反射调用、MQ 运行时拓扑按 cac-runtime-evidence 的通道取证；',
      '通道未登记即不可用，写 needs_runtime_confirm + evidence_gap。数据库写操作永远禁止。',
    ],
  },
]

/** 整合者是唯一写 ART-30/31/32 的角色。 */
const A3_INTEGRATOR_SCOPE = [
  '03-impact/impact-package.yaml',
  '03-impact/impact-analysis.md',
  '03-impact/evidence-manifest.yaml',
]

/** 维度 prompt 的公共尾部：角色边界与分片格式要求。 */
function a3DimensionTail(spec) {
  return [
    `## 你的角色：${spec.id} ${spec.name}`,
    ...spec.focus,
    '',
    '## 维度边界（越界即校验失败）',
    `- 你只负责 ${spec.id}（${spec.name}）这一类影响，写入 ${US_ROOT}/${spec.shard}`,
    '- 你的必做步骤与独占的横向类别**以 `.cac/skills/cac-evidence-retrieval/SKILL.md` 的维度表为准**，不要凭印象',
    '- 横向六类归属唯一：你只能写自己独占的类别，0 也要显式写；不得写别的维度负责的类别',
    '- 每个触点必须写 `horizontal_kinds`（不属任何横向类别写 `[]`）与临时 ID `temp_id`（形如 `' + spec.id + '-001`）',
    '- 你**不填** `risk` 字段，只给 `risk_rule_hits`（只允许 RSK-NN）；风险由整合者重算',
    '- 你不写 impact-package.yaml；不读兄弟分片；不替别的维度声明完成',
    '- 无法产出时 status 写 `failed` 并给 evidence_gap 四要素；能力降级但仍产出时写 `degraded` + degraded_reason + evidence_gap',
    '',
    '## 静态复核（第 3 步）不可跳过',
    '凡未经代码复核的图谱结论，`evidence.type` 只能是 `heuristic`，不能是 `graph_proven`。',
    '你自己对自己的结论做复核；不得由整合者代为声明。',
  ].join('\n')
}

/** 派发一个维度实例；返回 STAGE_SCHEMA 或 null。 */
async function runA3Dimension(spec, { revision, mode, d1Shard = null }) {
  const inputs = ['02-requirement/requirement-package.yaml（ART-20，冻结版本）', '02-requirement/decision-log.yaml（ART-22）']
  if (d1Shard) inputs.push(`${d1Shard}（D1 的入口清单，本波次的屏障输入）`)
  return agent(
    assemblePrompt({
      stage: 'A3',
      taskId: `wf2-a3-${spec.id.toLowerCase()}`,
      instance: `${spec.id} ${spec.name}`,
      writeScope: [spec.shard],
      inputs,
      skills: ['cac-evidence-retrieval', 'cac-legacy-saas', 'cac-runtime-evidence'],
      checks: ['C03'],
      budget: A3_RETRIEVAL_BUDGET ? `检索预算 ≤${A3_RETRIEVAL_BUDGET} 次（T0 减半）` : '检索预算按技能默认值',
      revision,
      extra: [
        '',
        ...(d1Shard
          ? [
              '## 屏障（不可绕过）',
              `本波次的入口清单来自 D1：${US_ROOT}/${d1Shard}`,
              '- 你**不得**自己从代码搜索起步反推入口——七步第 1 步是「从需求找代码，不从代码找需求」',
              '- 你的候选触点必须能挂到 D1 入口清单里的某条入口上；挂不上就登记 dimension_gap',
              '',
            ]
          : []),
        a3DimensionTail(spec),
      ].join('\n'),
    }),
    { label: `A3 ${spec.id} ${spec.name}`, phase: spec.wave === 1 ? 'A3 D1 业务影响' : 'A3 D2/D3/D4 并行', schema: STAGE_SCHEMA },
  )
}

/** 空返回按未产出处理：同输入最多重试一次，两次都空则交停点（不得按成功推进）。 */
async function runA3DimensionWithRetry(spec, ctx) {
  const first = await runA3Dimension(spec, ctx)
  if (first) return first
  const retry = await runA3Dimension(spec, ctx)
  return retry ?? null
}

/** A3 单实例模式（仅 T0）：一个主体走完七步，直接写 ART-30/31/32。 */
async function dispatchA3Single({ revision, mode }) {
  const result = await agent(
    assemblePrompt({
      stage: 'A3',
      taskId: 'wf2-a3-single',
      instance: '单实例（T0）',
      writeScope: A3_INTEGRATOR_SCOPE,
      inputs: ['02-requirement/requirement-package.yaml（ART-20，冻结版本）', '02-requirement/decision-log.yaml（ART-22）'],
      skills: ['cac-evidence-retrieval', 'cac-legacy-saas', 'cac-runtime-evidence', 'cac-doc-writing'],
      checks: ['C03'],
      budget: A3_RETRIEVAL_BUDGET ? `检索预算 ≤${A3_RETRIEVAL_BUDGET} 次（T0 减半）` : '检索预算按技能默认值',
      revision,
      extra: [
        '',
        '## 单实例模式（仅 T0）',
        '你一个主体走完七步，并直接产出 ART-30/31/32（不写分片）。',
        '- `retrieval.analysis_mode` 必须写 `single`，并写 `single_mode_reason` 说明为什么本次不拆四维度',
        '- 每个触点必须写 `horizontal_kinds`（不属任何横向类别写 `[]`）；单实例模式**不写** `dimensions`',
        '- `retrieval.stats.horizontal` 必须等于从触点 `horizontal_kinds` 重算的计数，不得另行汇总',
        '- 风险等级由 RSK 规则算出，`risk_rule_hits` 只写 RSK-NN，不自评',
        '- 第 3 步静态复核不可跳过：未经代码复核的图谱结论只能记 heuristic',
      ].join('\n'),
    }),
    { label: 'A3 单实例（T0）', phase: 'A3 D1 业务影响', schema: STAGE_SCHEMA },
  )
  return result ?? null
}

/**
 * A3 四维度编排：屏障 → 并行 → 整合。
 * 任何维度连续两次返回空或报 status=failed，都**不派发整合者**——整合一份缺维度的结果
 * 只会诱使整合者替它补结论，整类影响就被洗成「已分析」。
 */
async function dispatchA3({ revision, mode }) {
  if (mode === 'single') {
    // 空返回按未产出处理：同输入最多重试一次（与维度实例同一语义）
    const single = (await dispatchA3Single({ revision, mode })) ?? (await dispatchA3Single({ revision, mode }))
    if (!single) {
      return { merged: null, mode, dimensionResults: [], stop: { reason: 'A3 单实例连续两次返回空', detail: 'T0 单实例模式' } }
    }
    return { merged: single, mode, dimensionResults: [], stop: null }
  }

  const wave1 = A3_DIMENSION_DISPATCH.filter((d) => d.wave === 1)
  const wave2 = A3_DIMENSION_DISPATCH.filter((d) => d.wave === 2)

  // ── wave 1：屏障 ──
  const barrierResults = []
  for (const spec of wave1) {
    barrierResults.push(await runA3DimensionWithRetry(spec, { revision, mode }))
  }
  const d1 = barrierResults[0]
  const d1Shard = wave1[0].shard
  if (!d1) {
    return {
      merged: null,
      mode,
      dimensionResults: [],
      stop: { reason: `A3 屏障维度 ${wave1[0].id}（${wave1[0].name}）连续两次返回空：规则→入口映射未完成，下游不得从代码反推入口`, detail: wave1[0].id },
    }
  }

  // ── wave 2：三维度并行 ──
  const parallelResults = await parallel(
    wave2.map((spec) => () => runA3Dimension(spec, { revision, mode, d1Shard })),
  )
  const wave2Results = []
  for (let i = 0; i < parallelResults.length; i += 1) {
    if (parallelResults[i]) {
      wave2Results.push(parallelResults[i])
      continue
    }
    // 空返回重试一次（retry 语义与屏障一致）
    wave2Results.push(await runA3Dimension(wave2[i], { revision, mode, d1Shard }))
  }

  const allResults = [...barrierResults, ...wave2Results].filter(Boolean)
  const failedTasks = []
  for (let i = 0; i < A3_DIMENSION_DISPATCH.length; i += 1) {
    const spec = A3_DIMENSION_DISPATCH[i]
    const r = i === 0 ? barrierResults[0] : wave2Results[i - 1]
    if (!r) failedTasks.push(`${spec.id}（${spec.name}）连续两次返回空`)
    else if (r.dimensionStatus === 'failed') failedTasks.push(`${spec.id}（${spec.name}）报 status=failed`)
  }
  if (failedTasks.length > 0) {
    return {
      merged: null,
      mode,
      dimensionResults: allResults,
      stop: { reason: `A3 维度未产出：${failedTasks.join('、')}——整类影响未分析，不得按已完成推进`, detail: failedTasks.join(',') },
    }
  }

  // ── wave 3：整合者 ──
  const merged = await agent(
    assemblePrompt({
      stage: 'A3',
      taskId: 'wf2-a3-integrator',
      instance: '整合者',
      writeScope: A3_INTEGRATOR_SCOPE,
      inputs: [
        '02-requirement/requirement-package.yaml（ART-20，冻结版本）',
        '02-requirement/decision-log.yaml（ART-22）',
        ...A3_DIMENSION_DISPATCH.map((d) => `${d.shard}（${d.id} ${d.name}）`),
      ],
      skills: ['cac-evidence-retrieval', 'cac-legacy-saas', 'cac-doc-writing'],
      checks: ['C03'],
      revision,
      extra: [
        '',
        '## 整合职责（专业归并，不是简单去重）',
        `分片返回：${JSON.stringify(allResults.map((r) => ({ taskId: r.taskId, dimension: r.dimension, dimensionStatus: r.dimensionStatus, counts: r.counts, retrieval: r.retrieval, blocked: r.blocked })))}`,
        '',
        '1. **去重**：同一 `path:line` 被多个维度报出时合并为一条触点，`dimensions` 记全部报出方，**证据取并集，不得丢证据**',
        '2. **分配正式 ID**：维度用临时 `temp_id`，正式 `IMPACT-NNN` 由你统一分配；**不得复用或改义已有 ID**，追加只能接续编号',
        '3. **重算风险**：`risk` 由 `risk_rule_hits` 算出取最高等级；无命中不得低于 MEDIUM；`risk_rule_hits` 只写 RSK-NN',
        '4. **投影留痕**：顶层 `retrieval.stats.*` 与 `horizontal` 从维度与触点投影得出，**不得另行汇总**——适配器会从触点重算并比对',
        '   `retrieval.analysis_mode` 写 `dimensions`；四维度留痕逐个转写，degraded/failed 的 `degraded_reason` 与 `evidence_gap` 必须保留',
        '5. **每个触点必须写** `dimensions`（报出它的维度）与 `horizontal_kinds`（不属任何类别写 `[]`）',
        '6. **交叉校验** `cross_checks[]`，每条必须写 `finding`：',
        '   - `requirement_code_match`（**必做**）：逐条核对需求依据与代码证据是否匹配',
        '   - `duplicate_impact` / `evidence_conflict` / `dimension_gap` / `business_graph_gap` 按实际发生登记',
        '7. **冲突检测**：`in_flight`（近 30 天同文件改动）/ `cross_us`（portfolio 的 claims[]，含 PROVISIONAL）/ `contract`（契约双方）',
        '',
        '## 你不做',
        '- 不给实现方案（那是 A4）；不改需求（那是 A2）',
        '- **不替任何维度声明静态复核完成**；不替未产出的维度补结论',
        '- 不改分片文件（分片是只读输入）',
      ].join('\n'),
    }),
    { label: 'A3 整合者', phase: 'A3 整合', schema: STAGE_SCHEMA },
  )
  return { merged: merged ?? null, mode, dimensionResults: allResults, stop: null }
}

/** A4：数据专项与契约专项可并行，但都必须等整合完成才交 A5。 */
async function dispatchA4({ revision, specialities }) {
  const specs = Array.isArray(specialities) && specialities.length > 0 ? specialities : ['data', 'contract']
  const shardTasks = specs.map((kind, i) => ({
    taskId: `wf2-a4-${kind}-${String(i + 1).padStart(3, '0')}`,
    kind,
    scope: [`04-design/shards/${kind}.yaml`],
  }))

  const shardResults = await parallel(
    shardTasks.map((t) => () =>
      agent(
        assemblePrompt({
          stage: 'A4',
          taskId: t.taskId,
          instance: `${t.kind} 专项`,
          writeScope: t.scope,
          inputs: ['02-requirement/*（ART-20/21/22）', '03-impact/*（ART-30/31/32，已通过校验且 G2 已处置）'],
          skills: t.kind === 'data' ? ['cac-data-schema', 'cac-legacy-saas'] : ['cac-api-mq', 'cac-legacy-saas'],
          checks: ['C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C18', 'C19', 'C20'],
          revision,
          extra: `\n## 专项范围\n你只做 ${t.kind} 专项，写入 ${US_ROOT}/${t.scope[0]}。**不写 technical-design-package.yaml**，不自行计算 ART-43。`,
        }) +
          (t.kind === 'data'
            ? '\n\n## 数据专项\n- 涉及表/字段/索引/批量数据时给可直接执行的 DDL 与回滚脚本\n- 已申报数据不得 UPDATE/DELETE，只能追加冲正记录\n- 不可逆 DDL（DROP/TRUNCATE/改类型）必须标出并要求人工签署 risk_acceptance\n- 大表变更给锁与回填策略（分批、可重入）'
            : '\n\n## 契约专项\n- 接口/MQ/共享表变更给改前改后对照\n- 契约类触点必须两侧证据（生产方 + 消费方各 ≥1），否则 evidence_gap\n- 向后兼容至少保留一个申报周期\n- 公共封装优先复用；偏离必须写 ADR + deviations[]（G3 需架构师签署 waiver_ref）'),
        { label: `A4 ${t.kind} 专项`, phase: 'A4 技术设计', schema: STAGE_SCHEMA },
      ),
    ),
  )

  const retried = []
  for (let i = 0; i < shardResults.length; i += 1) {
    if (shardResults[i]) {
      retried.push(shardResults[i])
      continue
    }
    const t = shardTasks[i]
    retried.push(
      await agent(
        assemblePrompt({
          stage: 'A4',
          taskId: `${t.taskId}-retry`,
          instance: `${t.kind} 专项`,
          writeScope: t.scope,
          inputs: ['02-requirement/*', '03-impact/*'],
          skills: t.kind === 'data' ? ['cac-data-schema'] : ['cac-api-mq'],
          checks: ['C05', 'C06', 'C07', 'C11'],
          revision,
        }),
        { label: `A4 ${t.kind} 重试`, phase: 'A4 技术设计', schema: STAGE_SCHEMA },
      ),
    )
  }

  const failed = shardTasks.filter((_, i) => !retried[i]).map((t) => t.taskId)

  // 整合实例：消解专项冲突（数据与契约设计结论冲突由整合实例消解并写 ADR）、给出文件清单
  const merged = await agent(
    assemblePrompt({
      stage: 'A4',
      taskId: 'wf2-a4-merge',
      instance: '整合',
      writeScope: [
        '04-design/technical-design-package.yaml',
        '04-design/technical-design.md',
        '04-design/adrs/',
        '04-design/expected-file-changes.yaml',
        '04-design/design-coverage.yaml',
      ],
      inputs: ['02-requirement/*', '03-impact/*', `04-design/shards/*.yaml（${specs.join(' / ')} 专项）`],
      skills: ['cac-doc-writing', 'cac-legacy-saas'],
      checks: ['C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C18', 'C19', 'C20'],
      revision,
      extra: [
        '',
        '## 整合职责',
        `- 专项返回：${JSON.stringify(retried.filter(Boolean).map((r) => ({ taskId: r.taskId, files: r.files, blocked: r.blocked })))}`,
        failed.length > 0 ? `- 未产出的专项：${failed.join(', ')}（登记 evidence_gap，不得当作已完成）` : '- 全部专项均已产出',
        '- 同一字段/文件/契约被多个专项声明时：**由你消解并写 ADR**，不得投票或取多数',
        '- 每个 mandatory 触点必须出现在某个 designs[].impact_refs **且** 某个 file_changes[].impact_refs（C05 两段）',
        '- 每个 DESIGN 至少被一条 ADR 的 references[] 覆盖；ADR 的 options ≥ 2，被否决选项必须写 rejected_because',
        '- migration / compatibility / observability / rollback 四段不能空；required=false 也要写理由',
        '- 每个文件变更必须同时挂 impact_refs 与 design_refs（C11）；不允许顺手重构',
        '',
        '## ART-43 的边界',
        '- 你**不自行计算或声明**最终覆盖矩阵。',
        '- 你只提供：designs[]、impact_refs、file_changes[]，以及 `status=Missing` 行的**专业说明 note**。',
        '- 矩阵由确定性适配器机械生成/复算（`node .cac/lib/verify.mjs --us <US> --stage A4 --write-coverage`），A5 独立复核语义覆盖。',
        '- 把 Missing 的理由写进 04-design/design-coverage.yaml 的 rows[].note（只写 note 行，适配器会保留它）。',
      ].join('\n'),
    }),
    { label: 'A4 方案整合', phase: 'A4 技术设计', schema: STAGE_SCHEMA },
  )
  return { merged, shardResults: retried.filter(Boolean), failed }
}

async function dispatchA5({ revision }) {
  return agent(
    assemblePrompt({
      stage: 'A5',
      taskId: 'wf2-a5-001',
      writeScope: ['05-review/review-report.yaml', '05-review/review-report.md', '05-review/revision-instructions.yaml'],
      inputs: ['01-source/*', '02-requirement/*', '03-impact/*', '04-design/*（冻结版本）'],
      skills: ['cac-design-review', 'cac-evidence-retrieval', 'cac-legacy-saas'],
      checks: ['C08', 'C09', 'C12', 'C15'],
      revision,
      extra: [
        '',
        '## 独立性硬要求',
        '- 独立检索 ≥10 次（检索/读文件/图谱查询合计），记录检索词与范围到 independent_verification.queries[]',
        '- 每个 mandatory 触点的调用方检索 ≥1 次；契约类触点的消费方检索 ≥1 次；租户路径 ≥1 次；配置引用 ≥1 次',
        '- **不得复用 A3 的检索结果**：检索词可以相同，但必须自己执行、自己看代码（queries[].reused_from_a3 必须为 false）',
        '- 不得把 A1–A4 的结论当证据，它们只是「待验证的断言」',
        '',
        '## 八层评审',
        `L1 需求覆盖 / L2 影响覆盖 / L3 设计正确性 / L4 数据与契约 / L5 SaaS 与检查项 / L6 发布与回滚 / L7 合理性 / L8 跨 US 一致性${A5_FULL_LAYERS ? '（T2：必须全量八层，不得抽样）' : ''}`,
        '- L2 失败必须给 file:line 或 graph:<node>，仅凭命名猜测不算',
        '',
        '## 结论与修订',
        '- 结论只能是 PASS / CONDITIONAL_PASS / FAIL',
        '- FAIL 必须写 revision-instructions.yaml：target_agent（A1–A4）、round、issues[]、invalidated_artifacts[]、preserved_artifacts[]',
        '- CONDITIONAL_PASS 的条件写 conditions[]（status=open），**由人确认关闭后 A5 复审**；你不自行关闭',
        '- 你不改 A4 的设计来「帮助通过」，也不决定是否豁免（那是人的事）',
      ].join('\n'),
    }),
    { label: 'A5 独立评审', phase: 'A5 独立评审', schema: STAGE_SCHEMA },
  )
}

// ── 5. 主流程 ────────────────────────────────────────────────────────────────

const log = []
const push = (entry) => log.push(entry)
let actions = 0

const budgetLeft = () => (typeof budget === 'object' && budget !== null && budget.total !== null ? budget.remaining() : null)
const overBudget = () => {
  const left = budgetLeft()
  return left !== null && left < MIN_BUDGET_LEFT
}

// ── 交接校验（WF2 输入前置 + 跨 Workflow 交接）──
const needG1 = RUN_MODE === 'final'
if (needG1 && (!G1 || G1.status !== 'APPROVED' || !G1.approver)) {
  return {
    status: 'stopped',
    stop: 'NEED_G1',
    usId: US_ID,
    state: 'WAITING_G1',
    orchestration: 'WF1_WAITING_HUMAN',
    reason: 'final 模式要求 G1 已 APPROVED 且有真实审批人姓名；未通过不得启动 WF2',
    stateAfterSuggested: 'WAITING_G1',
    next: 'A0 加载 cac-gate 记录 G1 结论后重新启动 WF2',
    log,
  }
}
if (needG1 && G1.status === 'PARTIALLY_APPROVED') {
  return {
    status: 'stopped',
    stop: 'NEED_G1',
    usId: US_ID,
    state: 'WAITING_G1',
    reason: 'G1 为 PARTIALLY_APPROVED：下游拿到的是半份需求，不得推进',
    stateAfterSuggested: 'WAITING_G1',
    next: '待定清单补齐后重新记录 APPROVED',
    log,
  }
}
push({ stage: 'A0', phase: '交接校验', detail: needG1 ? `G1=${G1.status}（${G1.approver}）` : 'draft 模式：记未评审标记，不进 G1' })

// ── A3 ──
let a3 = null
if (RESUME_FROM !== 'A4' && RESUME_FROM !== 'A5') {
  actions += 1
  // T0 默认单实例（检索预算减半），T1/T2 拆四维度。降级只能由人在 G1 显式确认，
  // 因此模式只按 change_tier 推导，不接受 args 悄悄把 T1 降成 single。
  const a3Mode = CHANGE_TIER === 'T0' ? 'single' : 'dimensions'
  const a3Run = await dispatchA3({ revision: REVISION, mode: a3Mode })
  if (a3Run.stop) {
    return {
      status: 'stopped',
      stop: 'BLOCKED',
      usId: US_ID,
      state: 'BLOCKED',
      reason: a3Run.stop.reason,
      detail: a3Run.stop.detail,
      stateAfterSuggested: 'BLOCKED',
      next: 'A0 协调恢复；恢复点 A3_RUNNING',
      log,
    }
  }
  a3 = a3Run.merged
  if (!a3) return { status: 'error', error: 'A3 整合者返回空，未做任何推进', log }
  push({
    stage: 'A3',
    phase: a3Mode === 'single' ? 'A3 单实例（T0）' : 'A3 整合',
    detail: `mode=${a3Mode}；bundle=${a3.bundleId} v${a3.version}；blocker=${a3.gateSignals?.blocker ?? 0} high=${a3.gateSignals?.high ?? 0} mandatory=${a3.gateSignals?.mandatory ?? 0}`,
  })

  if (actions >= MAX_ACTIONS || overBudget()) {
    return { status: 'max_actions', usId: US_ID, state: 'A3_RUNNING', cursor: { stage: 'A3', done: true }, next: '再次执行本 Workflow 继续', log }
  }

  const v3 = await runAdapter({ stage: 'A3', applicable: A.applicableChecks?.a3, portfolio: A.portfolio })
  push({ stage: 'A3', phase: 'A3 机械校验', detail: v3 ? `passed=${v3.passed}；${(v3.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空' })
  if (!v3) return { status: 'error', error: 'A3 校验适配器返回空', log }

  if (!v3.passed) {
    // 有 BLOCKER 但证据缺失时停在 A3_RUNNING 回补证据（evidence_retry_count++，上限 2）
    const retry = Number(COUNTERS.evidence_retry_count ?? 0)
    if (retry >= LIMITS.evidence_retry) {
      return {
        status: 'stopped',
        stop: 'BLOCKED',
        usId: US_ID,
        state: 'BLOCKED',
        reason: `证据重取证已达上限 ${LIMITS.evidence_retry} 次：反复缺证的是同一批触点`,
        failures: v3.failures,
        stateAfterSuggested: 'BLOCKED',
        next: 'A0 升级给人：补运行时通道、授权或裁决',
        log,
      }
    }
    return {
      status: 'stopped',
      stop: 'NEED_REWORK',
      usId: US_ID,
      state: 'A3_RUNNING',
      reason: 'C03 / 证据模型 / 检索留痕 / 维度留痕未通过：触点无需求依据、mandatory 缺实证据、跳过静态复核、或某一维度未产出却被顶层 true 掩盖',
      failures: v3.failures,
      pendingHuman: v3.pendingHuman ?? [],
      countersSuggested: { evidence_retry_count: retry + 1 },
      stateAfterSuggested: 'A3_RUNNING',
      next: 'WF2 定向重派 A3 补证（T12）；证据存在但引用断裂则修复引用',
      log,
    }
  }

  // 出现 BLOCKER 仍然进入 G2，不得因为「有 BLOCKER」就不让进 G2（处置权就在 G2）
  if (RUN_MODE === 'final' && (!G2 || G2.status !== 'APPROVED')) {
    return {
      status: 'stopped',
      stop: 'WAITING_G2',
      usId: US_ID,
      state: 'WAITING_G2',
      orchestration: 'WF2_WAITING_HUMAN',
      reason: 'A3 通过机械校验，等 G2 人工确认影响与风险。BLOCKER 不阻断进门禁——它的处置权就在 G2',
      gateSignals: a3.gateSignals ?? null,
      pendingHuman: v3.pendingHuman ?? [],
      stateAfterSuggested: 'WAITING_G2',
      next: 'A0 加载 cac-gate 展示 G2 四条阻断项、六项必确认与 gateSignals；BLOCKER 必须逐条 accepted/fixed/rejected',
      log,
    }
  }
}

// ── A4 ──
actions += 1
if (actions > MAX_ACTIONS || overBudget()) {
  return { status: 'max_actions', usId: US_ID, state: 'A4_RUNNING', cursor: { stage: 'A4' }, next: '再次执行本 Workflow 继续', log }
}

const a4Run = await dispatchA4({ revision: REVISION, specialities: A.specialities })
if (!a4Run.merged) {
  return {
    status: 'stopped',
    stop: 'BLOCKED',
    usId: US_ID,
    state: 'BLOCKED',
    reason: 'A4 整合连续返回空',
    stateAfterSuggested: 'BLOCKED',
    next: 'A0 协调恢复；恢复点 A4_RUNNING',
    log,
  }
}
const a4 = a4Run.merged
push({ stage: 'A4', phase: 'A4 技术设计', detail: `bundle=${a4.bundleId} v${a4.version}${a4Run.failed.length ? `；未产出专项 ${a4Run.failed.join(',')}` : ''}` })

const v4 = await runAdapter({ stage: 'A4', applicable: A.applicableChecks?.a4, portfolio: A.portfolio })
push({ stage: 'A4', phase: 'A4 机械校验', detail: v4 ? `passed=${v4.passed}；${(v4.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空' })
if (!v4) return { status: 'error', error: 'A4 校验适配器返回空', log }
if (!v4.passed) {
  return {
    status: 'stopped',
    stop: 'NEED_REWORK',
    usId: US_ID,
    state: 'A4_RUNNING',
    reason: 'A4 机械校验未通过：必改项无落点、决策无 ADR、契约无兼容策略、或迁移与回滚不成对',
    failures: v4.failures,
    pendingHuman: v4.pendingHuman ?? [],
    stateAfterSuggested: 'A4_RUNNING',
    next: 'WF2 定向重派 A4；覆盖矩阵的 Missing 行由 A4 补专业 note，不由适配器编造',
    log,
  }
}

// 机械生成/复算 ART-43（A4 不自算）。只在 A4 校验通过后写盘。
const cov = await agent(
  [
    '你是 AWF 的确定性校验适配器执行者。执行下面这条命令，把机械生成的覆盖矩阵写入 ART-43：',
    '',
    `命令：node <REPO_ROOT>/.cac/lib/verify.mjs --us ${US_ID} --root ${ROOT} --stage A4 --write-coverage`,
    '',
    '纪律：不得修改矩阵内容，不得补写 note，不得改任何其他文件。原样返回命令的 JSON 输出。',
  ].join('\n'),
  { label: '写入 ART-43', phase: 'A4 机械校验', schema: { type: 'object', properties: { written: { type: 'string' }, rows: { type: 'integer' } } } },
)
push({ stage: 'A4', phase: 'A4 机械校验', detail: `ART-43 机械生成：${cov?.rows ?? '?'} 行` })

// ── A5 ──
actions += 1
if (actions > MAX_ACTIONS || overBudget()) {
  return { status: 'max_actions', usId: US_ID, state: 'A5_RUNNING', cursor: { stage: 'A5' }, next: '再次执行本 Workflow 继续', log }
}

const a5 = await dispatchA5({ revision: REVISION })
if (!a5) {
  return {
    status: 'stopped',
    stop: 'BLOCKED',
    usId: US_ID,
    state: 'BLOCKED',
    reason: 'A5 连续返回空',
    stateAfterSuggested: 'BLOCKED',
    next: 'A0 协调恢复；恢复点 A5_RUNNING',
    log,
  }
}
push({
  stage: 'A5',
  phase: 'A5 独立评审',
  detail: `conclusion=${a5.conclusion}；独立检索 ${a5.independent_queries ?? '?'} 次；漏报触点 ${(a5.missed_impacts ?? []).length} 个`,
})

const v5 = await runAdapter({ stage: 'A5', applicable: A.applicableChecks?.a5, portfolio: A.portfolio })
push({ stage: 'A5', phase: 'A5 机械校验', detail: v5 ? `passed=${v5.passed}；${(v5.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空' })
if (!v5) return { status: 'error', error: 'A5 校验适配器返回空', log }

// 结论与校验自洽性：FAIL 必有 blocking open；PASS 必无
if (!v5.passed && a5.conclusion !== 'FAIL') {
  return {
    status: 'stopped',
    stop: 'NEED_REWORK',
    usId: US_ID,
    state: 'A5_RUNNING',
    reason: 'A5 结论与机械校验不自洽：C08/C09/C12/C15 或独立性下限未过，但结论不是 FAIL',
    failures: v5.failures,
    stateAfterSuggested: 'A5_RUNNING',
    next: 'WF2 定向重派 A5 补齐留痕（独立检索次数、八层留痕、条件关闭三步）',
    log,
  }
}

// ── 停点 ──
if (a5.conclusion === 'FAIL') {
  const round = Number(COUNTERS.revision_round ?? 0) + 1
  const openBlocking = (a5.issues ?? []).filter((i) => i.blocking === true && i.status === 'open')
  const returnTo = [...new Set(openBlocking.map((i) => i.return_to).filter(Boolean))]

  // 需求问题（规则错/缺/多）→ RETURN_TO_WF1，由 A0 显式交接，禁止嵌套调用
  if (returnTo.includes('A1') || returnTo.includes('A2')) {
    const handoff = {
      handoff_id: `HO-${US_ID}-${round}`,
      us_id: US_ID,
      source_run_id: `wf2-run-${round}`,
      input_bundle_refs: [`A1-001:v${a1?.version ?? 1}`, `A2-001:v${a3?.version ?? 1}`],
      reason: `A5 判定需改需求：${openBlocking.filter((i) => i.return_to === 'A1' || i.return_to === 'A2').map((i) => i.id).join(', ')}`,
      return_to: returnTo.includes('A1') ? 'A1' : 'A2',
      revision_refs: (a5.issues ?? []).map((i) => i.id),
      invalidated_artifacts: ['ART-20', 'ART-21', 'ART-22', 'ART-30', 'ART-31', 'ART-32', 'ART-40', 'ART-41', 'ART-42', 'ART-43', 'ART-44'],
      required_human_decisions: a5.needHuman ?? [],
    }
    return {
      status: 'stopped',
      stop: 'RETURN_TO_WF1',
      usId: US_ID,
      state: 'DESIGN_REVISION',
      orchestration: 'RETURN_TO_WF1',
      reason: 'A5 判定问题出在需求/范围：WF2 只输出交接包，由 A0 显式恢复 WF1（禁止在 WF2 内嵌套 WF1）',
      handoff,
      countersSuggested: { baseline_rerun_count: Number(COUNTERS.baseline_rerun_count ?? 0) + 1 },
      stateAfterSuggested: 'DESIGN_REVISION',
      next: 'A0 接收交接包并恢复 WF1；WF1 完成后重新启动 WF2',
      log,
    }
  }

  if (round > LIMITS.revision_round) {
    return {
      status: 'stopped',
      stop: 'BLOCKED',
      usId: US_ID,
      state: 'BLOCKED',
      reason: `设计返工轮次用尽（上限 ${LIMITS.revision_round}）：不是「再试一次」，是升级给人`,
      disputeRequired: true,
      stateAfterSuggested: 'BLOCKED',
      next: 'A0 在 05-review/DISPUTE.md 写争议报告（分歧点、双方证据、需谁裁决）并向人展示',
      log,
    }
  }

  return {
    status: 'stopped',
    stop: 'DESIGN_REVISION',
    usId: US_ID,
    state: 'DESIGN_REVISION',
    orchestration: 'WF2_RUNNING',
    reason: `A5 结论 FAIL：${openBlocking.map((i) => i.id).join(', ')}`,
    returnTo: returnTo.length > 0 ? returnTo : ['A4'],
    issues: openBlocking,
    countersSuggested: { revision_round: round },
    stateAfterSuggested: 'DESIGN_REVISION',
    next: 'WF2 读 ART-52 定向重派 A3/A4（不做专业修订）；完成后必须重跑 A5',
    log,
  }
}

const openConditions = (a5.conditions ?? []).filter((c) => c.status !== 'closed')
if (a5.conclusion === 'CONDITIONAL_PASS' && openConditions.length > 0) {
  return {
    status: 'stopped',
    stop: 'CONDITIONAL_RESOLUTION',
    usId: US_ID,
    state: 'CONDITIONAL_RESOLUTION',
    orchestration: 'WF2_WAITING_HUMAN',
    reason: `CONDITIONAL_PASS 但 ${openConditions.length} 个条件未关闭：条件未关不得进 G3`,
    conditions: openConditions,
    stateAfterSuggested: 'CONDITIONAL_RESOLUTION',
    next: 'A0 组织落实；责任人确认后写 closed_at/closed_by/closed_note，再由 A5 生成新版本重跑 C08',
    log,
  }
}

if (RUN_MODE === 'draft') {
  return {
    status: 'stopped',
    stop: 'COMPLETED_AUTO',
    usId: US_ID,
    state: 'COMPLETED_AUTO',
    orchestration: 'DELIVERY_READY',
    reason: 'draft 模式跑完：产物全部 draft 且未评审，**禁交付**',
    coverageMissing: a5.coverage_missing ?? [],
    pendingHuman: v5.pendingHuman ?? [],
    stateAfterSuggested: 'COMPLETED_AUTO',
    next: '需要可交付结果时改 runMode=final 重走 G1/G2/G3',
    log,
  }
}

return {
  status: 'stopped',
  stop: 'WAITING_G3',
  usId: US_ID,
  state: 'WAITING_G3',
  orchestration: 'WF2_WAITING_HUMAN',
  reason: 'A5 结论通过且条件已全部关闭，等 G3 交付确认',
  coverageMissing: a5.coverage_missing ?? [],
  pendingHuman: v5.pendingHuman ?? [],
  stateAfterSuggested: 'WAITING_G3',
  next: 'A0 加载 cac-gate 展示 G3 七条前置 + 三条额外前置；APPROVED 后五个 bundle 置 final 并写 frozen_at',
  log,
}
