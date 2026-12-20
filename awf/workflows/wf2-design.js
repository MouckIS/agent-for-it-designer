export const meta = {
  name: 'awf-wf2',
  description: 'AWF WF2 · 影响分析、技术设计与评审：入口校验（C28/C12/C09）→ A3 影响分析（D1 屏障 → D2/D3/D4/D5 并行 → 整合者，≤6 实例，超预算降级为 4 并留痕）→ G2 停点 → A4 技术设计（单实例，含 AC→测试映射）→ A5 独立评审（单实例，八层 + AC 可验证性）→ G3 停点/条件关闭/定向返工/终止。wf2_rework_round 达到 2 且再次触发即 已终止 + ART-53。',
  whenToUse: '已有 G1 通过且 B0 已冻结（ART-00.baseline_freeze）的需求基线，推进影响分析、技术设计与独立评审时。用法：Workflow({name:"awf-wf2", args:{usId:"US-2026-001", changeTier:"标准", root:"docs/awf", maxActions:8}})。G2 通过后以 args.resumeFrom="A4" 恢复；A5 不通过返工以 args.revision={return_to:["A3"|"A4"],...} 恢复。',
  phases: [
    { title: '入口校验', detail: 'C28/C12/C09：只消费 B0 冻结的输入版本，不通过即 阻塞，不自行补基线' },
    { title: 'A3 D1 业务影响', detail: '屏障：变更语义单 + 双中枢 + 规则→入口映射 + 业务功能归属必须先完成' },
    { title: 'A3 D2/D3/D4/D5 并行', detail: '代码 / 数据与接口 / 非功能 / 外部依赖四维度并行；同一波次互相不可读' },
    { title: 'A3 整合', detail: '归并分片、缝合接口↔表、重算风险与冲突、写唯一事实源 ART-30' },
    { title: 'A3 机械校验', detail: 'C03/C21/C22/C23/C24 + C12/C29/C16/C09；BLOCKER 不阻断进入 G2' },
    { title: 'G2 停点', detail: '返回 等待影响确认；阻断风险由 G2 逐条处置' },
    { title: 'A4 技术设计', detail: 'DESIGN、ADR、file_changes(kind/seq)、ac_test_mapping、迁移/兼容/可观测/回滚；单实例' },
    { title: 'A4 机械校验', detail: 'C05/C06/C07/C11/C15/C17/C19/C20/C25 + C12/C29/C09' },
    { title: 'A5 独立评审', detail: '恒单实例、独立检索 ≥10 次、八层评审、ac_verification、结论与修订指令' },
    { title: 'A5 机械校验', detail: 'C08/C09/C12/C15/C29 + 独立检索下限 + AC 可验证性 + 结论自洽' },
    { title: '停点与路由', detail: '等待交付确认 / 条件关闭中 / 设计返工 / 重建基线 / 阻塞 / 已终止' },
  ],
}

// ─────────────────────────────────────────────────────────────────────────────
// WF2 · 影响分析、技术设计与评审
//
// 平台约束同 WF1。关键规则：
//   - 入口只消费 B0 冻结的输入版本：C28/C12/C09 不通过立即 阻塞（§2.6）
//   - 只有 A1–A5 可被派发：校验/渲染/归并收集走确定性 CLI，不派验证类 Agent（C29）
//   - 返工统一计数器 wf2_rework_round（US 级累计，上限 2）；达到 2 且再触发 → 已终止 + ART-53
//   - 需求/AC 问题只输出 重建基线 交接包，由 A0 显式恢复 WF1 并重新过 B0（不在 WF2 内嵌套 WF1）
//   - 阻断风险正常进入 G2（处置权在 G2），不得因有阻断风险提前返回
//   - A5 恒为单实例；独立检索下限不可削减
// ─────────────────────────────────────────────────────────────────────────────

const A = args && typeof args === 'object' ? args : {}
const US_ID = typeof A.usId === 'string' ? A.usId.trim() : ''
if (!US_ID) {
  return { status: 'error', error: '缺少 args.usId。用法：Workflow({name:"awf-wf2", args:{usId:"US-2026-001"}})' }
}

const CHANGE_TIERS = ['轻量', '标准', '严格']
const CHANGE_TIER = CHANGE_TIERS.includes(A.changeTier) ? A.changeTier : '标准'
const ROOT = typeof A.root === 'string' ? A.root : 'docs/awf'
const MAX_ACTIONS = typeof A.maxActions === 'number' && A.maxActions > 0 ? Math.min(Math.floor(A.maxActions), 20) : 8
const MIN_BUDGET_LEFT = 50000
const RESUME_FROM = typeof A.resumeFrom === 'string' ? A.resumeFrom : null
const REVISION = A.revision && typeof A.revision === 'object' ? A.revision : null
const DRY_RUN = A.dryRun === true
const US_ROOT = `${ROOT}/${US_ID}`
const AWF = '<REPO_ROOT>/awf'
const ARTIFACT_STATUS = '草稿'
const A3_INSTANCES_REQUESTED = Number.isFinite(Number(A.a3Instances)) ? Number(A.a3Instances) : 6

/** 派发预算（§2.11.2）：A3 ≤6（D1+D2+D3+D4+D5+整合），A4 = 1，A5 = 1。 */
const DISPATCH_BUDGET = { A3: 6, A4: 1, A5: 1 }
const LIMITS = { wf2_rework_round: 2, agent_null_retry: 1 }
const A1 = null // 仅为保持与 WF1 一致的阅读节奏；WF2 不派发 A1/A2

// ── 1. schema ────────────────────────────────────────────────────────────────

const STAGE_SCHEMA = {
  type: 'object',
  required: ['taskId', 'stage', 'bundleId', 'version', 'status', 'files', 'counts', 'blocked', 'needHuman', 'next'],
  properties: {
    taskId: { type: 'string' },
    stage: { enum: ['A3', 'A4', 'A5'] },
    dimension: { type: 'string' },
    dimensionStatus: { type: 'string' },
    bundleId: { type: 'string' },
    version: { type: 'integer' },
    status: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    counts: { type: 'object' },
    blocked: { type: 'array', items: { type: 'string' } },
    needHuman: { type: 'array', items: { type: 'string' } },
    gateSignals: { type: 'object' },
    conclusion: { type: ['string', 'null'] },
    conditions: { type: 'array', items: { type: 'object' } },
    return_to: { type: 'array', items: { type: 'string' } },
    issues: { type: 'array', items: { type: 'object' } },
    skills_used: { type: 'array', items: { type: 'string' } },
    skills_skipped: { type: 'array', items: { type: 'string' } },
    next: { type: 'string' },
  },
}

const VERIFY_SCHEMA = {
  type: 'object',
  required: ['passed', 'checks', 'failures'],
  properties: {
    passed: { type: 'boolean' },
    stage: { type: 'string' },
    checks: { type: 'array', items: { type: 'object' } },
    failures: { type: 'array', items: { type: 'string' } },
    pendingHuman: { type: 'array', items: { type: 'string' } },
  },
}

const DISPATCH_SCHEMA = {
  type: 'object',
  properties: {
    allowed: { type: 'boolean' },
    reasons: { type: 'array', items: { type: 'string' } },
    recorded: { type: 'boolean' },
    dispatch: { type: 'object' },
  },
}

const MANIFEST_SCHEMA = {
  type: 'object',
  required: ['us_id', 'status'],
  properties: {
    us_id: { type: 'string' },
    status: { type: 'string' },
    change_tier: { type: 'string' },
    baseline_id: { type: ['string', 'null'] },
    approvals: { type: 'object' },
    counters: { type: 'object' },
    dispatches: { type: 'number' },
    baseline_freeze: { type: ['object', 'null'] },
  },
}

const GATE_SCHEMA = { type: 'object', properties: { gate: { type: 'string' }, passed: { type: 'boolean' }, blockers: { type: 'array', items: { type: 'object' } }, pendingHuman: { type: 'array', items: { type: 'string' } } } }

// ── 2. 上下文装配（13 项，§2.8）──────────────────────────────────────────────

function assemblePrompt(spec) {
  const { stage, taskId, instance = null, writeScope, inputs, skills, checks, budgetNote = null, revision = null, extra = '' } = spec
  return [
    `你是 AWF 的 ${stage} 专业子代理。本任务 ID：${taskId}${instance ? `（实例 ${instance}）` : ''}`,
    `本 US 编号：${US_ID}`,
    '',
    '## 1. 角色与边界',
    `你只做 ${stage} 的专业工作。你不能派发其他子代理、不能改全局状态、不能决定返工路径、不能自己批准。`,
    '**专业阶段不中途停点问人**：发现缺失/歧义/争议一律落盘到产物结构化字段（evidence_gap / needHuman 等），由 Workflow 路由到对应停点。',
    '',
    '## 2. 必读文件（绝对路径，缺一即停）',
    ...skills.map((s) => `- ${AWF}/skills/${s}/SKILL.md`),
    `- ${AWF}/skills/awf-workflow/SKILL.md`,
    `- ${AWF}/skills/awf-doc-writing/SKILL.md`,
    '',
    '## 3. 输入产物路径与版本',
    ...inputs.map((i) => `- ${US_ROOT}/${i}`),
    `- 冻结基线：${US_ROOT}/00-workflow/workflow-manifest.yaml#baseline_freeze（ART-00.baseline_freeze，WF2 只消费它冻结的输入版本）`,
    '',
    '## 4. 环境基线、工作树与知识层',
    '- 代码工作树（只读）：见 ART-00.code_baseline.worktree（不得改业务代码、不得在工作树内写入任何文件）',
    '- L0：<REPO_ROOT>/AGENTS.md 第 1 章；L1：第 2 章；L2 按 applicable_modules 命中',
    '- 运行时通道以 environment_baseline.runtime_channels 为准：未登记即不可用，写 待运行时确认 + evidence_gap（四要素）',
    '',
    '## 5. 知识层与运行时通道',
    '- L3 项目通用代码知识由 project-* 技能提供（§3.12）；缺失按 evidence-gap 降级留痕，不得冒充 静态分析 证据',
    '- 外部平台能力（图谱/数据血缘/运行时/契约登记/外部 actor 观测/平台任务）一律通过 ext CLI 占位调用（§3.11）；不可用时按 §3.1 降级，不得用模型猜测替代平台事实',
    '',
    '## 6. 适用项目技能清单（§3.12）',
    '- 先读 <REPO_ROOT>/awf/skills/project-index/SKILL.md；按槽位、applicable_stages 与 US 模块加载命中的 project-* 技能（每任务最多 3 个，超出按 priority 截断并记 skills_skipped[]）',
    '- 缺失的 project-* 技能不是阻断项，但必须按 evidence-gap 降级留痕：A4 只能用通用 Spring 习惯并在 compatibility.deviations 写 project_skill_missing；A5 的 L5 增加 project_skill_missing 记录',
    '',
    '## 7. 本任务输出目录与写范围（越界即判校验失败）',
    ...writeScope.map((w) => `- ${US_ROOT}/${w}`),
    '只许写上面列出的路径。不得写 00-workflow/（那是 A0 的写范围），不得改其他阶段的产物。',
    '',
    '## 8. 适用检查项清单',
    `机械检查（适配器会复算）：${checks.join(' / ')}`,
    '语义检查（你自己负责）：证据是否真的支撑结论、判断是否成立、方案是否可实施；机械与语义分别留痕',
    '',
    '## 9. 批次依赖与冲突',
    A.portfolio ? `- 批次记录在 ${US_ROOT}/00-workflow/workflow-manifest.yaml#batch（claims / depends_on / conflicts_with）` : '- 单 US 模式',
    '',
    '## 10. 本轮修订指令',
    revision
      ? `- ${revision.id ?? 'REV'}（第 ${revision.round ?? 1} 轮，来自 ${revision.source ?? 'A5'}）：${revision.text ?? revision.instruction ?? ''}\n- 必须逐条回应；不得缩小范围；不得顺手改无关内容`
      : '- 无（本轮不是返工）',
    '',
    '## 11. 硬性约束',
    '- 不改业务代码；不越界写文件；不派发子代理；不改全局状态或审批记录',
    '- 事实源是 YAML，Markdown 是视图（由适配器 --render 生成，不手工写）；一个阶段只有一个事实源文件',
    '- 无证据不得断言「无影响」：写 evidence_gap 四要素（what / why_static_insufficient / would_mislead / how_to_fill）',
    '- 风险等级一律由 RSK-NN 规则算出，risk_rule_hits 只写 RSK-NN，不写中文标签，不自评',
    '- 图谱结论未经静态代码复核只能是 启发式，不能是 图谱证明（分析十步的第 4 步）',
    '- 返回必须含 skills_used[] / skills_skipped[]（项目技能加载留痕）',
    '',
    '## 12. 上下文预算',
    budgetNote ?? '- 按技能规定的预算执行，超限记 truncated 并降置信度',
    '',
    '## 13. 返回格式',
    '按 STAGE_SCHEMA 返回结构化摘要，≤15 行，不写散文。next 只是建议，不构成状态迁移。',
    '',
    `change_tier=${CHANGE_TIER}，产物 status=${ARTIFACT_STATUS}（G3 通过后才 定稿）。`,
    extra,
  ].join('\n')
}

// ── 3. 确定性 CLI 调用（不是专业派发）────────────────────────────────────────

async function execAdapter(label, command, phase, schema) {
  if (typeof A.adapter === 'function') return A.adapter({ label, command, phase, schema })
  return agent(
    [
      '你是 AWF 的确定性适配器执行者。你**不做专业推理**，只执行下面这条命令并原样返回它的 JSON 输出。',
      '',
      `命令：${command}`,
      '',
      '纪律：不得修改命令参数；不得用自己的判断改写、补充或省略任何 checks 字段；passed=false 时照实返回；不得修改任何文件（除非命令本身是写入动作）。',
      '',
      '返回对应的结构化输出。',
    ].join('\n'),
    { label: `[adapter] ${label}`, phase, schema },
  )
}

async function readManifestSummary() {
  return execAdapter('manifest', `node ${AWF}/lib/verify.mjs --us ${US_ID} --root ${ROOT} --manifest`, '入口校验', MANIFEST_SCHEMA)
}

async function runVerify(stage, applicable = []) {
  return execAdapter(
    `verify ${stage}`,
    `node ${AWF}/lib/verify.mjs --us ${US_ID} --root ${ROOT} --stage ${stage}${applicable.length ? ` --applicable ${applicable.join(',')}` : ''}`,
    stage === 'A3' ? 'A3 机械校验' : stage === 'A4' ? 'A4 机械校验' : stage === 'A5' ? 'A5 机械校验' : '入口校验',
    VERIFY_SCHEMA,
  )
}

async function previewGate(gate, phase) {
  return execAdapter(`gate preview ${gate}`, `node ${AWF}/lib/verify.mjs --us ${US_ID} --root ${ROOT} --gate ${gate}`, phase, GATE_SCHEMA)
}

async function checkBudget({ stage, role, purpose }) {
  return execAdapter(
    `dispatch check ${stage}`,
    `node ${AWF}/lib/dispatch.mjs --us ${US_ID} --root ${ROOT} --check --stage ${stage} --role ${role} --purpose ${purpose}`,
    '派发预算',
    DISPATCH_SCHEMA,
  )
}

async function recordDispatch({ stage, role, purpose, instance = 'main', round = 1, inputRefs = [], writeScope = [], result = '已产出', countedAgainst = null, runId = 'wf2-run-001' }) {
  const parts = [
    `node ${AWF}/lib/dispatch.mjs --us ${US_ID} --root ${ROOT} --record`,
    `--stage ${stage}`, `--role ${role}`, `--purpose ${purpose}`,
    `--instance ${instance}`, `--round ${round}`, `--run-id ${runId}`, `--result ${result}`,
    `--input-ref ${inputRefs.join(',')}`, `--write-scope ${writeScope.join(',')}`,
  ]
  if (countedAgainst) parts.push(`--counted-against ${countedAgainst}`)
  return execAdapter(`dispatch record ${stage}/${instance}`, parts.join(' '), '派发记录', DISPATCH_SCHEMA)
}

async function dispatchRole({ stage, role, purpose, instance, round = 1, inputRefs = [], writeScope = [], prompt, label, phase, countedAgainst = null, skipCheck = false }) {
  if (!skipCheck) {
    const budget = await checkBudget({ stage, role, purpose })
    if (budget && budget.allowed === false) {
      return { blocked: true, reasons: budget.reasons ?? [], result: null, dispatch: null }
    }
  }
  const r = await agent(prompt, { label, phase, schema: STAGE_SCHEMA })
  const dispatch = await recordDispatch({ stage, role, purpose, instance, round, inputRefs, writeScope, result: r ? '已产出' : '空返回', countedAgainst })
  return { blocked: false, result: r ?? null, dispatch }
}

async function dispatchRoleWithRetry(spec) {
  const first = await dispatchRole(spec)
  if (first.blocked) return first
  if (first.result) return first
  if (LIMITS.agent_null_retry < 1) return first
  const retry = await dispatchRole({ ...spec, purpose: '产出', countedAgainst: 'rework_budget', skipCheck: true, label: `${spec.label}（重试）` })
  if (retry.blocked) return retry
  return { ...retry, retries: 1 }
}

async function recordDegradation(degradation, phase) {
  if (!degradation) return null
  const parts = [
    `node ${AWF}/lib/state-cli.mjs --us ${US_ID} --root ${ROOT} --action degrade`,
    `--stage ${degradation.stage}`, `--type ${degradation.type}`,
    `--detail ${JSON.stringify(degradation.detail)}`,
    `--merged ${(degradation.merged ?? []).join(',')}`,
  ]
  if (degradation.before !== null && degradation.before !== undefined) parts.push(`--before ${degradation.before}`)
  if (degradation.after !== null && degradation.after !== undefined) parts.push(`--after ${degradation.after}`)
  return execAdapter('record degradation', parts.join(' '), phase, DISPATCH_SCHEMA)
}

// ── 4. A3 维度计划与派发 ─────────────────────────────────────────────────────

const A3_DIMENSIONS = {
  D1: {
    name: '业务影响',
    focus: [
      '- 变更语义单 change_semantics：入口 A（平台事件）/ B（人工语义单）、entity/interface/before/after/unchanged 与六维度预判（若来自 G1 答复必须回指 source_ref）',
      '- 双中枢锚定：接口 + 表.字段；产出 entry_points[]（规则→入口映射）与 biz_functions/biz_impact',
      '- 页面/功能入口、完整业务操作涉及的接口、上下游业务流程、跨角色/跨组织/跨租户操作、必须保持的历史业务行为',
      '- 必须声明业务知识来源 knowledge_source（业务图谱/知识层/代码入口映射/契约登记/项目技能/不可用）：只有 业务图谱 可给 高；契约登记/项目技能 封顶 中；非业务图谱必须登记 business_graph_gap',
      '- 静态复核入口存在性（file:line），不得只凭图谱边',
    ],
    write: '03-impact/.work/D1.yaml',
  },
  D2: {
    name: '代码影响',
    focus: [
      '- 直接与间接调用者、接口实现、父类子类与动态分派、跨模块依赖、Spring 注入与事件监听、定时任务/反射/注解扫描等间接调用、受影响的测试代码',
      '- 调用链与数据读写 blast_radius；图谱查询结果必须静态代码复核，未复核只能是 启发式（写 inference_chain）',
      '- D5 独占「不在代码仓库里的外部 actor」；凡调用方能定位到 file:line 的归 D2/D3',
    ],
    write: '03-impact/.work/D2.yaml',
  },
  D3: {
    name: '数据与接口影响',
    focus: [
      '- 独占横向四类 db / cache / mq / api：REST 契约、DTO/VO、表结构与索引约束、MQ 生产与消费、Redis Key 与失效机制、外部存储',
      '- **接口↔表映射边** interface_table_edges[]（静态解析 Mapper/JPA/SQL/ORM）',
      '- **数据契约** data_contracts[]：table/field/semantic/contract(内部|外部)/writers/readers/reconciliation/change_policy；外部字段语义改变必须有 change_policy=add_only 的替代方案或 semantic_change_waiver',
      '- 契约类触点必须两侧证据（生产方 + 消费方各 ≥1），否则写 evidence_gap',
    ],
    write: '03-impact/.work/D3.yaml',
  },
  D4: {
    name: '非功能及运行影响',
    focus: [
      '- 独占横向两类 permission / tenant：权限与租户隔离、事务边界、幂等与并发、性能与容量、日志/指标/Trace、历史数据兼容',
      '- **六维度敏感性裁决**：逐消费方过 value_domain/precision/timing/historical_data/performance/idempotency，六维度必须是布尔；false 必须写 insensitive_reason；verdict=未知 必须挂 evidence_gap 四要素',
      '- 运行时事实不靠猜：动态配置、条件装配、反射调用、MQ 运行时拓扑运行时通道未登记写 待运行时确认 + evidence_gap',
    ],
    write: '03-impact/.work/D4.yaml',
  },
  D5: {
    name: '外部依赖影响',
    focus: [
      '- 独占横向类别 外部依赖：调度平台任务、集成平台作业、平台直写表、中间平台传输、人工 DBA、野生脚本、未登记消费方',
      '- **external_actors[]**：每条含 kind(调度任务|集成作业|人工DBA|低代码平台|外部系统)/reference/platform/target/direction/freq/batch_scale/idempotent/notify_channel/evidence_type/snapshot_ref/verified',
      '- **unmodeled[] 与 unmodeled_check 四类检查清单**（manual_dba / wild_script / unregistered_consumer / oral_agreement 均须 checked:true）；unmodeled[] 允许空数组但不得缺字段',
      '- 外部 actor 不写进 impacts[] 触点，而是 external_actors[] 与 unmodeled[]；授权证据不得用 契约声明 单独支撑 必改',
      '- 没有平台台账时：external_coverage.complete=false，并在 unmodeled[] 登记对应条目',
    ],
    write: '03-impact/.work/D5.yaml',
  },
}

function planA3Instances(requested) {
  if (requested > 6) {
    return {
      degraded: true,
      requested,
      instances: [
        { id: 'D1', merge: ['D1'], shard: '03-impact/.work/D1.yaml', wave: 1 },
        { id: 'D2D3', merge: ['D2', 'D3'], shard: '03-impact/.work/D2D3.yaml', wave: 2 },
        { id: 'D4D5', merge: ['D4', 'D5'], shard: '03-impact/.work/D4D5.yaml', wave: 2 },
        { id: 'integrator', merge: [], shard: '03-impact/impact-package.yaml', wave: 3 },
      ],
      degradation: {
        stage: 'A3', type: '实例合并',
        detail: 'A3 实例请求超过预算 6：降级为 4 实例（D2+D3 合并，D4+D5 合并）',
        merged: ['D2', 'D3', 'D4', 'D5'], before: requested, after: 4,
      },
    }
  }
  return {
    degraded: false,
    requested,
    instances: [
      { id: 'D1', merge: ['D1'], shard: '03-impact/.work/D1.yaml', wave: 1 },
      { id: 'D2', merge: ['D2'], shard: '03-impact/.work/D2.yaml', wave: 2 },
      { id: 'D3', merge: ['D3'], shard: '03-impact/.work/D3.yaml', wave: 2 },
      { id: 'D4', merge: ['D4'], shard: '03-impact/.work/D4.yaml', wave: 2 },
      { id: 'D5', merge: ['D5'], shard: '03-impact/.work/D5.yaml', wave: 2 },
      { id: 'integrator', merge: [], shard: '03-impact/impact-package.yaml', wave: 3 },
    ],
    degradation: null,
  }
}

function dimensionTail(inst) {
  const parts = inst.merge.map((d) => {
    const spec = A3_DIMENSIONS[d]
    return [`## 维度 ${d} · ${spec.name}`, ...spec.focus].join('\n')
  })
  return [
    '',
    ...parts,
    '',
    '## 维度边界（越界即校验失败）',
    `- 你只负责 ${inst.merge.join(' + ')}，写入 ${US_ROOT}/${inst.shard}`,
    '- 每个触点写临时 ID（如 temp_id: D3-001）、rule_refs/acceptance_refs、target、impact_type、evidence、horizontal_kinds、dimensions、sensitivity（若 必改）与 evidence_gap',
    '- 横向七类归属唯一：db/cache/mq/api 归 D3，permission/tenant 归 D4，外部依赖 归 D5；只能写自己独占的类别，0 也要显式写',
    '- 你不填最终 risk（只给 risk_rule_hits，只允许 RSK-NN）；不写 impact-package.yaml；不读兄弟分片；不替别的维度声明完成',
    '- 无法产出时 dimensionStatus 写 失败 并给 evidence_gap 四要素；能力降级但仍产出时写 降级 + degraded_reason + evidence_gap',
    '- 第 4 步静态复核不可跳过：未经代码复核的图谱结论 evidence.type 只能是 启发式，不能是 图谱证明',
    '- 返回 dimensionStatus（已产出|降级|失败）与 dimension；未完成部分登记 evidence_gaps，不得当作已完成',
  ].join('\n')
}

async function runA3Dimension(inst, { revision, round = 1, purpose = '产出' } = {}) {
  const isD1 = inst.wave === 1
  const d1Shard = '03-impact/.work/D1.yaml'
  const inputs = ['02-requirement/requirement-package.yaml（ART-20，冻结版本）', '00-workflow/workflow-manifest.yaml#baseline_freeze']
  if (!isD1) inputs.push(`${d1Shard}（D1 的入口清单与业务归属，本波次屏障输入；不得从代码反推入口）`)
  const skills = ['awf-evidence-retrieval', 'awf-legacy-saas', 'awf-checklists']
  const prompt = assemblePrompt({
    stage: 'A3',
    taskId: `wf2-a3-${inst.id.toLowerCase()}`,
    instance: `${inst.id}${inst.merge.length > 1 ? '（维度合并：' + inst.merge.join('+') + '）' : ''}`,
    writeScope: [inst.shard],
    inputs,
    skills,
    checks: ['C03', 'C21', 'C22', 'C23', 'C24'],
    budgetNote: CHANGE_TIER === '轻量' ? '- 检索预算 ≤20 次（轻量：A3 检索预算减半）' : '- 检索预算按技能默认值',
    revision,
    extra: (isD1 ? '\n## 屏障职责\n你必须先完成规则→入口映射与业务功能归属；D2/D3/D4/D5 会读你的入口清单，不得各自从代码反推入口。\n' : '\n## 屏障（不可绕过）\n本波次的入口清单来自 D1：不得自己从代码搜索起步反推入口；候选触点必须能挂到 D1 入口清单条目上，挂不上登记 dimension_gap。\n') + dimensionTail(inst),
  })
  return dispatchRoleWithRetry({
    stage: 'A3', role: 'A3', purpose, instance: inst.id, round,
    inputRefs: ['ART-10', 'ART-20'], writeScope: [inst.shard],
    prompt, label: `A3 ${inst.id} ${inst.merge.map((d) => A3_DIMENSIONS[d].name).join(' + ')}`,
    phase: isD1 ? 'A3 D1 业务影响' : 'A3 D2/D3/D4/D5 并行',
    countedAgainst: purpose === '修订' ? 'rework_budget' : null,
  })
}

async function runA3Flow({ revision, round = 1 } = {}) {
  const plan = planA3Instances(A3_INSTANCES_REQUESTED)
  if (plan.degraded) {
    await recordDegradation(plan.degradation, 'A3 D1 业务影响')
  }
  const d1Inst = plan.instances.find((i) => i.wave === 1)
  const parallelInsts = plan.instances.filter((i) => i.wave === 2)
  const integratorInst = plan.instances.find((i) => i.wave === 3)

  // wave 1：D1 屏障
  const d1 = await runA3Dimension(d1Inst, { revision, round, purpose: revision && revision.return_to && revision.return_to.includes('A3') ? '修订' : '产出' })
  if (d1.blocked) return { stop: { blocked: true, reason: `A3 派发预算拒绝：${(d1.reasons ?? []).join('；')}` } }
  if (!d1.result || d1.result.dimensionStatus === '失败') {
    return { stop: { blocked: true, reason: 'A3 屏障维度 D1（业务影响）未产出：规则→入口映射未完成，下游不得从代码反推入口' } }
  }

  // wave 2：D2/D3/D4/D5 并行（同一波次互相不可读）
  const wave2 = await parallel(
    parallelInsts.map((inst) => () => runA3Dimension(inst, { revision, round, purpose: revision && revision.return_to && revision.return_to.includes('A3') ? '修订' : '产出' })),
  )
  const failed = []
  for (let i = 0; i < parallelInsts.length; i += 1) {
    const inst = parallelInsts[i]
    const r = wave2[i]
    if (r?.blocked) failed.push(`${inst.id}（${(r.reasons ?? []).join('；')}）`)
    else if (!r?.result) failed.push(`${inst.id}（连续两次返回空）`)
    else if (r.result.dimensionStatus === '失败') failed.push(`${inst.id}（报 dimensionStatus=失败）`)
  }
  if (failed.length > 0) {
    return { stop: { blocked: true, reason: `A3 维度未产出：${failed.join('、')}——整类影响未分析，不得按已完成推进` } }
  }

  // wave 3：整合者（读五份分片，缝合 + 归并 + 交叉校验 + 重算风险 + 写 ART-30）
  const shardInputs = plan.instances.filter((i) => i.wave < 3).map((i) => `${i.shard}（${i.merge.join('+')}）`)
  const integratorPrompt = assemblePrompt({
    stage: 'A3',
    taskId: 'wf2-a3-integrator',
    instance: '整合者',
    writeScope: ['03-impact/impact-package.yaml'],
    inputs: ['02-requirement/requirement-package.yaml（ART-20，冻结版本）', ...shardInputs, '00-workflow/workflow-manifest.yaml#baseline_freeze'],
    skills: ['awf-evidence-retrieval', 'awf-legacy-saas', 'awf-doc-writing'],
    checks: ['C03', 'C21', 'C22', 'C23', 'C24'],
    revision,
    extra: [
      '',
      '## 整合职责（专业归并，不是简单去重）',
      plan.degraded ? `- 本次 A3 降级为 4 实例（维度合并 D2+D3、D4+D5），必须在 ART-30.degradations[] 与返回中保留降级信息` : '- 正常六实例（D1 + D2/D3/D4/D5 + 整合者）',
      '1. 归并分片触点：同一 path:line 合并为一条，证据取并集不得丢证据；分配正式 IMPACT-NNN（先到先得，不复用/改义旧 ID）',
      '2. 重算风险：risk 由 risk_rule_hits 按 RSK-01~RSK-16 取最高等级，无命中不得低于 中；risk_rule_hits 只写 RSK-NN',
      '3. 缝合双中枢：用 interface_table_edges[] 把接口与表.字段合成一张影响子图；对每条 必改 触点填 business.biz_function_refs、sensitivity 六维度（布尔；false 写 insensitive_reason；verdict=未知 挂 evidence_gap）与 evidence',
      '4. 产出 ART-30 唯一事实源：impacts[]、evidence_gaps[]（四要素）、change_semantics{}、biz_functions[]、entry_points[]、biz_impact[]、external_actors[]、external_coverage、data_contracts[]、interface_table_edges[]、unmodeled[]（可空但必须存在）、unmodeled_check 四类 checked:true、conflicts[]、degradations[]',
      '5. 交叉校验 cross_checks[] 必含 requirement_code_match；按实际登记 duplicate_impact / evidence_conflict / dimension_gap / business_graph_gap',
      '6. 业务链路置信：非 业务图谱 不得给 高 置信业务链路结论，且必须登记 business_graph_gap',
      '7. **外部 actor** 不写进 impacts[]；verified=false 的 actor 只能挂 可能 触点；external_coverage.complete=false 时 unmodeled[] 必须有对应条目',
      '8. 写入 ART-30 后删除临时分片 03-impact/.work/（整合后不留中间件）',
      '9. 你不给实现方案（A4）；不改需求（A2）；不替任何维度声明静态复核完成；不替未产出的维度补结论',
    ].join('\n'),
  })
  const integratorRes = await dispatchRoleWithRetry({
    stage: 'A3', role: 'A3', purpose: '整合', instance: 'integrator', round,
    inputRefs: ['ART-10', 'ART-20'], writeScope: ['03-impact/impact-package.yaml'],
    prompt: integratorPrompt, label: 'A3 整合者', phase: 'A3 整合',
    countedAgainst: 'stage_budget',
  })
  if (integratorRes.blocked) return { stop: { blocked: true, reason: `A3 整合者派发预算拒绝：${(integratorRes.reasons ?? []).join('；')}` } }
  if (!integratorRes.result) return { stop: { blocked: true, reason: 'A3 整合者连续两次返回空' } }
  return { result: integratorRes.result, plan }
}

async function repairA3(failures, round) {
  // A3 自环补证一次（不额外超过 A3 预算：同一整合角色 修订，计入 rework_budget）
  const prompt = assemblePrompt({
    stage: 'A3',
    taskId: 'wf2-a3-integrator-repair',
    instance: '整合者（补证）',
    writeScope: ['03-impact/impact-package.yaml'],
    inputs: ['02-requirement/requirement-package.yaml（ART-20）', '03-impact/impact-package.yaml（本轮待修）'],
    skills: ['awf-evidence-retrieval', 'awf-legacy-saas', 'awf-doc-writing'],
    checks: ['C03', 'C21', 'C22', 'C23', 'C24'],
    revision: { id: 'A3-REV', round, source: 'A3 机械校验', text: failures.join('；') },
    extra: '\n## 修复要求\n只修复机械校验 failures 指出的缺口，不扩大范围；补不出的证据写 evidence_gap 四要素，不改需求、不改设计。',
  })
  return dispatchRoleWithRetry({
    stage: 'A3', role: 'A3', purpose: '修订', instance: 'integrator-repair', round,
    inputRefs: ['ART-20'], writeScope: ['03-impact/impact-package.yaml'],
    prompt, label: 'A3 整合者（补证）', phase: 'A3 机械校验', countedAgainst: 'rework_budget',
  })
}

// ── 5. A4 / A5 派发 ──────────────────────────────────────────────────────────

async function dispatchA4({ revision, round = 1, purpose = '产出' } = {}) {
  const prompt = assemblePrompt({
    stage: 'A4',
    taskId: 'wf2-a4-001',
    writeScope: ['04-design/technical-design-package.yaml'],
    inputs: [
      '02-requirement/requirement-package.yaml（ART-20，冻结版本，含 acceptance_criteria[] 与 decisions[]）',
      '03-impact/impact-package.yaml（ART-30，已通过校验且 G2 已处置）',
      '00-workflow/workflow-manifest.yaml#baseline_freeze',
    ],
    skills: ['awf-doc-writing', 'awf-legacy-saas', 'awf-evidence-retrieval', 'awf-checklists'],
    checks: ['C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C19', 'C20', 'C25'],
    revision,
    extra: [
      '',
      '## A4 产物要求（唯一事实源 04-design/technical-design-package.yaml，ART-40）',
      '- designs[]：id(DESIGN-NNN)/impact_refs/ac_refs/rules/description/status/approach（具体到「在 X 类 Y 方法增加 Z」）/alternatives/section',
      '- adrs[]：每个关键决策一条；options ≥2 且被否决选项写 rejected_because；context/consequences/references 非空；每个 DESIGN 至少被一个 ADR 的 references[] 覆盖',
      '- file_changes[]：seq 从 1 连续无重复；kind ∈ 生产|测试|迁移|配置；operation ∈ 新增|修改|删除；每条挂 impact_refs 与 design_refs；kind=测试 必须挂 ac_refs 且测试变更 seq 必须早于同一 DESIGN 的首个 生产 变更（TDD 顺序）',
      '- ac_test_mapping[]：每条 automatable=true 的 AC 必须有条目与测试落点（path/method/framework/seq）；coverage ∈ 完整|部分|无；部分/无 必须写 note；stub_requirements[]/fixtures[] 写清',
      '- 每个 必改 触点必须同时出现在某个 designs[].impact_refs 与某个 file_changes[].impact_refs（C05 两段）',
      '- 契约类触点（接口/契约/横向 api 等）：compatibility.required=true、strategy 非空、contracts[] 覆盖这些触点（覆盖串里带上 IMPACT 编号或接口/类名）',
      '- migration/compatibility/observability/rollback 四段不能空：即使 required=false 也要写理由；migration.required=true 时 migration.rollback 与 rollback.data_rollback 都不能空；DDL 含 DROP/TRUNCATE/改类型必须标出并配合人工 risk_acceptance',
      '- rollback 四段：strategy/data_rollback/release_order/gray_strategy 都要有内容',
      '- checklist[]：适用检查项逐条给结论（通过|失败|不适用，不适用写理由）',
      '- coverage_notes[]：你只提供 未覆盖/部分覆盖 行的专业说明 note；**覆盖矩阵由适配器从 ART-20/30/40 机械复算，不自行计算或声明最终矩阵**',
      '- 公共封装：优先复用 project-* 技能描述的项目约定；技能缺失或无法复用必须写 ADR 与 compatibility.deviations[]（reason、adr_ref、waiver_ref 留待 G3 架构角色签署）',
      '- 不改需求（回 A2）、不改影响范围（回 A3）；不写业务代码；不写 Markdown 视图',
    ].join('\n'),
  })
  return dispatchRoleWithRetry({
    stage: 'A4', role: 'A4', purpose, instance: 'main', round,
    inputRefs: ['ART-20', 'ART-30'], writeScope: ['04-design/technical-design-package.yaml'],
    prompt, label: 'A4 技术设计', phase: 'A4 技术设计',
    countedAgainst: purpose === '修订' ? 'rework_budget' : null,
  })
}

async function dispatchA5({ revision, round = 1, purpose = '产出' } = {}) {
  const prompt = assemblePrompt({
    stage: 'A5',
    taskId: 'wf2-a5-001',
    writeScope: ['05-review/review-report.yaml'],
    inputs: [
      '01-source/source-package.yaml（ART-10）',
      '02-requirement/requirement-package.yaml（ART-20）',
      '03-impact/impact-package.yaml（ART-30）',
      '04-design/technical-design-package.yaml（ART-40）',
      '00-workflow/workflow-manifest.yaml#baseline_freeze',
    ],
    skills: ['awf-design-review', 'awf-evidence-retrieval', 'awf-legacy-saas', 'awf-checklists'],
    checks: ['C08', 'C09', 'C12', 'C15'],
    revision,
    extra: [
      '',
      '## A5 产物要求（唯一事实源 05-review/review-report.yaml，ART-50）',
      '- 恒为单实例：八层评审在同一上下文一次完成，不派专题/综合实例',
      '- **独立性（硬性）**：自己发起检索并自己读结果，独立检索 ≥10 次，记录 independent_verification.queries[]（{query, scope, kind, impact_ref?, reused_from_a3:false}）',
      `  - 每个 必改 触点的调用方检索 ≥1 次（kind=caller 且指向该触点）；契约类触点的消费方检索 ≥1 次（kind=contract_consumer）；租户路径 ≥1 次（kind=tenant）；配置引用 ≥1 次（kind=config）`,
      '  - 不得把 A1–A4 的结论当证据，只当「待验证的断言」；检索词可相同但必须自己执行',
      '- 八层评审：L1 需求覆盖 / L2 影响覆盖 / L3 设计正确性 / L4 数据与契约 / L5 SaaS 与检查项 / L6 发布与回滚 / L7 合理性 / L8 跨 US 一致性；在 independent_verification.layers_reviewed 记录（标准/严格必须全量八层，轻量允许 L2 抽样）',
      '- L2 失败必须给 file:line 或 graph:<node>，仅凭命名猜测不算',
      '- AC 可验证性：ac_verification[] 覆盖全部 automatable=true 的 AC；verdict ∈ 通过|偏弱|错误；每项给 assertion_check 与 test_mapping_check；错误 会阻断',
      '- conclusion ∈ 通过|有条件通过|不通过；issues[] {id:REVIEW-NNN, category, description, references[], evidence[], recommendation, return_to(A1|A2|A3|A4), status(未关闭|已关闭|已接受), 级别(阻断|提示), check:L1..L8}',
      '- 通过：无 级别=阻断 且 未关闭 的问题；有条件通过：仅有 提示 问题且 conditions[] 全部有明确关闭条件（description），未关闭条件阻塞 G3；不通过：存在 级别=阻断 未关闭问题，并写 revision_instructions[]（{id:REV-NNN, return_to/target: A1|A2|A3|A4, instruction}）',
      '- 需求/AC 问题（return_to A1/A2）由 Workflow 输出 重建基线 交接包，由 A0 回 WF1 并重新过 B0',
      '- 条件关闭：status=已关闭 必须带 closed_at 与 closed_note；未关闭条件阻塞 G3；你不能替人关闭条件，也不能替人豁免',
      '- L5 必须记录 project_skill_missing（本次缺失/未加载的 project-* 技能）作为提示问题；不自行关闭问题、不改 A4 设计、不决定豁免',
      '- round 写本次评审轮次（正整数）',
    ].join('\n'),
  })
  return dispatchRoleWithRetry({
    stage: 'A5', role: 'A5', purpose, instance: 'main', round,
    inputRefs: ['ART-20', 'ART-30', 'ART-40'], writeScope: ['05-review/review-report.yaml'],
    prompt, label: 'A5 独立评审', phase: 'A5 独立评审',
    countedAgainst: purpose === '修订' ? 'rework_budget' : null,
  })
}

// ── 6. 主流程 ────────────────────────────────────────────────────────────────

const logEntries = []
const logStep = (stage, phase, detail) => logEntries.push({ stage, phase, detail })
const budgetLeft = () => (typeof budget === 'object' && budget && typeof budget.remaining === 'function' ? budget.remaining() : null)
const overBudget = () => {
  const left = budgetLeft()
  return left !== null && left < MIN_BUDGET_LEFT
}
let actions = 0

const summary = await readManifestSummary()
logStep('A0', '入口校验', summary ? `status=${summary.status}，baseline=${summary.baseline_id ?? '?'}` : 'manifest 摘要返回空')
if (!summary) return { status: 'error', error: 'manifest 摘要适配器返回空，未做任何推进', log: logEntries }

if (DRY_RUN) {
  const v0 = await runVerify('B0')
  return { status: 'stopped', stop: 'dry_run', usId: US_ID, state: summary.status, verify: v0, log: logEntries }
}

// 入口：C28 基线冻结一致 + C12 + C09（任何一项失败 → 阻塞，禁止自行补基线）
const v0 = await runVerify('B0')
logStep('A0', '入口校验', v0 ? `B0 passed=${v0.passed}；${(v0.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '入口校验返回空')
if (!v0) return { status: 'error', error: '入口校验适配器返回空', log: logEntries }
if (!v0.passed) {
  return {
    status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞',
    reason: 'WF2 入口校验未通过（C28 基线冻结一致 / C12 / C09）：不得消费被改动或未冻结的需求基线，也不得自行补基线',
    failures: v0.failures ?? [],
    next: 'A0 记录阻断卡并判定：误改则恢复原样重新过 B0；需求真变则置 重建基线 回 WF1 修复后重新过 B0',
    log: logEntries,
  }
}

const ROUND_NOW = Number(summary.counters?.wf2_rework_round ?? 0)
const G2_STATUS = summary.approvals?.G2?.status ?? '未开始'
const targets = Array.isArray(REVISION?.return_to) ? REVISION.return_to : REVISION?.return_to ? [REVISION.return_to] : []
const reworkToA3 = targets.includes('A3')
const reworkOnlyA4 = targets.length > 0 && !reworkToA3 && targets.includes('A4')
const status = summary.status

let runA3 = true
let runA4 = true
let runA5 = true
if (RESUME_FROM === 'A4' || RESUME_FROM === 'A5') runA3 = false
if (RESUME_FROM === 'A5') runA4 = false
if (reworkOnlyA4) runA3 = false
if (G2_STATUS === '通过' && !reworkToA3 && ['技术设计中', '独立评审中', '条件关闭中', '等待交付确认'].includes(status) && !RESUME_FROM) {
  runA3 = false
}
if (G2_STATUS === '通过' && !reworkToA3 && !RESUME_FROM && ['独立评审中', '条件关闭中', '等待交付确认'].includes(status)) runA4 = false
if (RESUME_FROM === 'A4' && status === '等待影响确认') runA4 = false

let a3Result = null
let a4Result = null
let a5Result = null
let lastVerify = null

// ── A3 ──
if (runA3) {
  actions += 1
  if (actions > MAX_ACTIONS || overBudget()) {
    return { status: 'max_actions', usId: US_ID, state: '影响分析中', cursor: { stage: 'A3' }, next: '再次执行本 Workflow 继续', log: logEntries }
  }
  const a3 = await runA3Flow({ revision: REVISION, round: REVISION?.round ?? ROUND_NOW + 1 })
  if (a3.stop) {
    return {
      status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞',
      reason: a3.stop.reason, next: 'A0 协调恢复；恢复点 影响分析中',
      log: logEntries,
    }
  }
  a3Result = a3.result
  logStep('A3', 'A3 整合', `bundle=${a3Result.bundleId ?? '?'} v${a3Result.version ?? '?'}；plan=${a3.plan?.degraded ? '降级4实例' : '6实例'}`)
  let v3 = await runVerify('A3')
  logStep('A3', 'A3 机械校验', v3 ? `passed=${v3.passed}；${(v3.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空')
  if (!v3) return { status: 'error', error: 'A3 校验适配器返回空', log: logEntries }
  if (!v3.passed) {
    const repair = await repairA3(v3.failures ?? [], REVISION?.round ?? ROUND_NOW + 1)
    if (repair.blocked || !repair.result) {
      return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A3 校验未通过且整合者补证未产出：不得按已完成推进', failures: v3.failures ?? [], next: 'A0 按 failures 协调恢复；恢复点 影响分析中', log: logEntries }
    }
    v3 = await runVerify('A3')
    if (!v3) return { status: 'error', error: 'A3 校验适配器返回空', log: logEntries }
    if (!v3.passed) {
      return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A3 校验补证后仍未通过（C03/C21/C22/C23/C24）', failures: v3.failures ?? [], next: 'A0 按 failures 协调恢复；恢复点 影响分析中', log: logEntries }
    }
  }
  lastVerify = v3

  // G2 未通过：A3 完成即停在 等待影响确认（阻断风险也必须进入 G2，由人处置）
  if (G2_STATUS !== '通过') {
    let gatePreview = null
    try { gatePreview = await previewGate('G2', 'G2 停点') } catch { gatePreview = null }
    logStep('A3', 'G2 停点', 'A3 通过机械校验，返回 等待影响确认；阻断风险由 G2 逐条处置')
    return {
      status: 'stopped',
      stop: '等待影响确认',
      usId: US_ID,
      state: '等待影响确认',
      stateAfterSuggested: '等待影响确认',
      reason: 'A3 通过机械校验，等 G2 人工确认影响与风险。阻断 不阻断进门禁——处置权就在 G2',
      gateSignals: a3Result.gateSignals ?? null,
      gatePreview: gatePreview ?? null,
      pendingHuman: v3.pendingHuman ?? [],
      next: 'A0 加载 awf-gate 预览并记录 G2；G2 通过后以 args.resumeFrom="A4" 重新执行 WF2；G2 驳回则回 A3（计数并 wf2_rework_round +1）',
      log: logEntries,
    }
  }
}

// G2 已通过且需要进入 A4
if (runA4 && G2_STATUS !== '通过') {
  return {
    status: 'stopped', stop: '等待影响确认', usId: US_ID, state: '等待影响确认', stateAfterSuggested: '等待影响确认',
    reason: 'G2 尚未通过：A4 必须消费通过校验且 G2 已处置的影响包',
    next: 'A0 完成 G2 审批后以 args.resumeFrom="A4" 恢复 WF2',
    log: logEntries,
  }
}

// ── A4 ──
if (runA4) {
  actions += 1
  if (actions > MAX_ACTIONS || overBudget()) {
    return { status: 'max_actions', usId: US_ID, state: '技术设计中', cursor: { stage: 'A4' }, next: '再次执行本 Workflow 继续', log: logEntries }
  }
  const round = REVISION?.round ?? ROUND_NOW + 1
  const purpose = reworkOnlyA4 || REVISION ? '修订' : '产出'
  a4Result = await dispatchA4({ revision: REVISION, round, purpose })
  if (a4Result.blocked) {
    return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: `A4 派发预算拒绝：${(a4Result.reasons ?? []).join('；')}（A4 恒为 1 实例，不增派）`, next: 'A0 协调恢复；恢复点 技术设计中', log: logEntries }
  }
  if (!a4Result.result) {
    return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A4 连续两次返回空（同输入重试一次后仍无产物）', next: 'A0 排查失败原因后恢复；恢复点 技术设计中', log: logEntries }
  }
  logStep('A4', 'A4 技术设计', `bundle=${a4Result.result.bundleId ?? '?'} v${a4Result.result.version ?? '?'}`)
  let v4 = await runVerify('A4')
  logStep('A4', 'A4 机械校验', v4 ? `passed=${v4.passed}；${(v4.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空')
  if (!v4) return { status: 'error', error: 'A4 校验适配器返回空', log: logEntries }
  if (!v4.passed) {
    const retry = await dispatchA4({
      revision: { id: 'A4-REV-001', round: round + 1, source: 'A4 机械校验', text: (v4.failures ?? []).join('；') },
      round: round + 1,
      purpose: '修订',
    })
    if (retry.blocked || !retry.result) {
      return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A4 校验未通过且重试未产出', failures: v4.failures ?? [], next: 'A0 按 failures 协调恢复；恢复点 技术设计中', log: logEntries }
    }
    v4 = await runVerify('A4')
    if (!v4) return { status: 'error', error: 'A4 校验适配器返回空', log: logEntries }
    if (!v4.passed) {
      return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A4 校验重试后仍未通过（C05/C06/C07/C11/C17/C20/C25）', failures: v4.failures ?? [], next: 'A0 按 failures 协调恢复；恢复点 技术设计中', log: logEntries }
    }
  }
  lastVerify = v4
}

// ── A5 ──
actions += 1
if (actions > MAX_ACTIONS || overBudget()) {
  return { status: 'max_actions', usId: US_ID, state: '独立评审中', cursor: { stage: 'A5' }, next: '再次执行本 Workflow 继续', log: logEntries }
}
const a5Round = REVISION?.round ?? ROUND_NOW + 1
const a5Purpose = REVISION || RESUME_FROM === 'A5' || status === '条件关闭中' ? '修订' : '产出'
a5Result = await dispatchA5({ revision: REVISION, round: a5Round, purpose: a5Purpose })
if (a5Result.blocked) {
  return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: `A5 派发预算拒绝：${(a5Result.reasons ?? []).join('；')}（A5 恒为 1 实例，预算不砍）`, next: 'A0 升级给人：不得为 A5 增派实例', log: logEntries }
}
if (!a5Result.result) {
  return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A5 连续两次返回空', next: 'A0 排查失败原因后恢复；恢复点 独立评审中', log: logEntries }
}
logStep('A5', 'A5 独立评审', `conclusion=${a5Result.result.conclusion ?? '?'}，round=${a5Round}`)
let v5 = await runVerify('A5')
logStep('A5', 'A5 机械校验', v5 ? `passed=${v5.passed}；${(v5.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空')
if (!v5) return { status: 'error', error: 'A5 校验适配器返回空', log: logEntries }
if (!v5.passed && a5Result.result.conclusion !== '不通过') {
  const retry = await dispatchA5({
    revision: { id: 'A5-REV-001', round: a5Round + 1, source: 'A5 机械校验', text: (v5.failures ?? []).join('；') },
    round: a5Round + 1,
    purpose: '修订',
  })
  if (!retry.blocked && retry.result) {
    a5Result = retry
    v5 = await runVerify('A5')
  }
  if (!v5) return { status: 'error', error: 'A5 校验适配器返回空', log: logEntries }
  if (!v5.passed && a5Result.result.conclusion !== '不通过') {
    return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A5 结论与机械校验不自洽或独立性/ac_verification 未过，重试后仍不通过', failures: v5.failures ?? [], next: 'A0 按 failures 协调恢复；恢复点 独立评审中', log: logEntries }
  }
}
lastVerify = v5

const a5 = a5Result.result
const conclusion = a5.conclusion

// ── 停点与路由 ───────────────────────────────────────────────────────────────
const stopWithLog = (obj) => ({ ...obj, log: logEntries })

if (conclusion === '有条件通过') {
  const conditions = Array.isArray(a5.conditions) ? a5.conditions : []
  const openConditions = conditions.filter((c) => c?.status !== '已关闭')
  // 从实际产物取条件可能比摘要更准确，但摘要已足够：没有则视为无条件
  if (openConditions.length > 0) {
    return stopWithLog({
      status: 'stopped', stop: '条件关闭中', usId: US_ID, state: '条件关闭中', stateAfterSuggested: '条件关闭中',
      reason: `A5 结论 有条件通过，但 ${openConditions.length} 个条件未关闭：条件未关不得进 G3`,
      conditions: openConditions,
      next: 'A0 组织落实；责任人提交关闭证据后写 closed_at/closed_note，再由 A5 生成新版本重跑 C08/C09/C12/C15；以 args.resumeFrom="A5" 恢复 WF2',
    })
  }
  return stopWithLog({
    status: 'stopped', stop: '等待交付确认', usId: US_ID, state: '等待交付确认', stateAfterSuggested: '等待交付确认',
    reason: 'A5 结论 有条件通过 且条件已全部关闭，等 G3 交付确认',
    conclusion, pendingHuman: v5.pendingHuman ?? [],
    next: 'A0 加载 awf-gate 展示 G3 十条前置并记录结果；G3 通过后所有 bundle 置 定稿、写 frozen_at、迁 已完成 并正式交付',
  })
}

if (conclusion === '通过') {
  return stopWithLog({
    status: 'stopped', stop: '等待交付确认', usId: US_ID, state: '等待交付确认', stateAfterSuggested: '等待交付确认',
    reason: 'A5 结论 通过，等 G3 交付确认',
    conclusion, pendingHuman: v5.pendingHuman ?? [],
    next: 'A0 加载 awf-gate 展示 G3 十条前置（含 C25/C26/C27/C28）并记录结果；G3 通过后所有 bundle 置 定稿、写 frozen_at、迁 已完成 并正式交付',
  })
}

// 不通过：按 ART-50.revision_instructions / issues.return_to 定向路由
if (conclusion === '不通过') {
  const returnTo = [...new Set([...(Array.isArray(a5.return_to) ? a5.return_to : []), ...(Array.isArray(a5.issues) ? a5.issues.filter((i) => i?.status !== '已关闭' && i?.return_to).map((i) => i.return_to) : [])])]
  const toRequirement = returnTo.includes('A1') || returnTo.includes('A2')
  const nextRound = ROUND_NOW + 1

  // 达到上限 2 且再次触发返工 → 已终止（不是第 3 轮）
  if (ROUND_NOW >= LIMITS.wf2_rework_round) {
    return stopWithLog({
      status: 'stopped', stop: '已终止', usId: US_ID, state: '已终止', stateAfterSuggested: '已终止',
      reason: `wf2_rework_round=${ROUND_NOW} 且 A5 再次判 不通过：达到上限 ${LIMITS.wf2_rework_round} 后再触发返工，进入终态`,
      termination: { reason: '返工超限', report: '05-review/termination-report.md', preserve_partial: true },
      reworkRequired: false,
      next: 'A0 用 awf-gate/state-cli 写入终态 已终止（--action rework 或 terminate）并渲染 ART-53；保留全部产物并标注可用性；重做必须新建实例并引用 ART-53',
    })
  }

  if (toRequirement) {
    const returnToReq = returnTo.includes('A1') ? 'A1' : 'A2'
    const handoff = {
      handoff_id: `HO-${US_ID}-${String(nextRound).padStart(3, '0')}`,
      us_id: US_ID,
      source_run_id: 'wf2-run-001',
      to: 'WF1',
      reason: '需求缺陷',
      baseline_id: summary.baseline_id ?? null,
      input_refs: targets.length ? targets : ['ART-20'],
      return_to: returnToReq,
      revision_refs: (Array.isArray(a5.issues) ? a5.issues : []).filter((i) => i?.return_to === 'A1' || i?.return_to === 'A2').map((i) => i.id).filter(Boolean),
      invalidated_artifacts: ['ART-30', 'ART-40', 'ART-50'],
      required_human_decisions: a5.needHuman ?? [],
    }
    return stopWithLog({
      status: 'stopped', stop: '重建基线', usId: US_ID, state: '重建基线', stateAfterSuggested: '重建基线',
      reason: 'A5 判定问题出在需求/范围/AC：WF2 只输出 重建基线 交接包，由 A0 显式恢复 WF1（禁止在 WF2 内嵌套 WF1）；修复后必须重新过 B0',
      handoff,
      countersSuggested: { wf2_rework_round: nextRound },
      reworkRequired: { current: ROUND_NOW, next: nextRound },
      next: 'A0 应用返工计数（--action rework）、保存交接包并置 重建基线 → 恢复 WF1（revision.return_to=' + returnToReq + '）→ 完成后重新执行 B0（新 baseline_id，supersedes 旧值）→ 再启动 WF2',
    })
  }

  return stopWithLog({
    status: 'stopped', stop: '设计返工', usId: US_ID, state: '设计返工', stateAfterSuggested: '设计返工',
    reason: `A5 结论 不通过：${(Array.isArray(a5.issues) ? a5.issues.filter((i) => i?.级别 === '阻断' && i?.status === '未关闭').map((i) => i.id) : []).join(', ') || '存在阻断问题'}`,
    returnTo: returnTo.length > 0 ? returnTo : ['A4'],
    issues: a5.issues ?? [],
    countersSuggested: { wf2_rework_round: nextRound },
    reworkRequired: { current: ROUND_NOW, next: nextRound },
    next: 'A0 应用返工计数（--action rework，达 2 且再触发则已终止+ART-53）并迁到 设计返工；以 args.revision={return_to,round,text} 恢复 WF2，定向重派 A3/A4 后必须重跑 A5',
  })
}

return stopWithLog({
  status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞',
  reason: `A5 结论非法或缺失：${JSON.stringify(conclusion ?? null)}（取值 通过/有条件通过/不通过）`,
  failures: v5.failures ?? [],
  next: 'A0 协调恢复；恢复点 独立评审中',
})
