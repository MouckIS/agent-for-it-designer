export const meta = {
  name: 'awf-wf2',
  description: 'AWF V6 WF2 · 影响分析、技术设计与评审：入口校验（C28 基线冻结/C12/C09）→ A3 影响分析（D1 屏障 → D2/D3/D4/D5 并行 → 整合者）→ G2 停点 → A4 技术设计（含 AC→测试映射；数据/契约专项可选）→ A5 独立评审（单实例 + ac_verification）→ G3 停点。返工件按 ART-50.revision_instructions[] 定向重派；需求/AC 问题置 REBASELINE 交 A0 回 WF1 并重过 B0；wf2_rework_round 达 3 且再触发即 TERMINATED + ART-53（终态，不可恢复）。',
  whenToUse: '已有 G1 APPROVED 且 B0 已冻结（ART-05）的需求基线，需要推进影响分析、技术设计与独立评审时。用法：Workflow({name:"awf-wf2", args:{usId:"US-2026-001", g1:{status:"APPROVED",approver:"张工"}, worktree:"/abs/wt", counters:{wf2_rework_round:0}, maxActions:8}})。',
  phases: [
    { title: '入口校验', detail: '确认 G1 APPROVED 与 ART-05 冻结哈希（C28/C12/C09）；不通过即 BLOCKED' },
    { title: 'A3 D1 业务影响', detail: '屏障：变更语义单 + 规则→入口映射必须先完成，D2/D3/D4/D5 不得从代码反推入口' },
    { title: 'A3 D2/D3/D4/D5 并行', detail: '代码 / 数据与接口 / 非功能 / 外部依赖四维度并行；横向七类归属唯一（external 归 D5）' },
    { title: 'A3 整合', detail: '归并五份分片、缝合接口↔表、六维度敏感性、重算风险与冲突、按 owner 汇总、写 ART-30' },
    { title: 'A3 机械校验', detail: 'C03/C21/C22/C23/C24 + 证据模型 + 检索留痕' },
    { title: 'A4 技术设计', detail: '设计、ADR、file_changes（kind/seq）、ac_test_mapping；不自行计算 ART-43' },
    { title: 'A4 机械校验', detail: 'C05/C06/C07/C11/C15/C17/C19/C20/C25 + 覆盖矩阵机械生成' },
    { title: 'A5 独立评审', detail: '恒单实例、独立检索 ≥10 次、八层评审、ac_verification、结论与修订指令' },
    { title: 'A5 机械校验', detail: 'C08/C09/C12/C15 + 独立性下限 + AC 可验证性' },
    { title: '停点', detail: 'WAITING_G2 / WAITING_G3 / CONDITIONAL_RESOLUTION / DESIGN_REVISION / REBASELINE / BLOCKED / TERMINATED' },
  ],
}

// ─────────────────────────────────────────────────────────────────────────────
// WF2 · 影响分析、技术设计与评审（V6）
//
// 平台约束同 WF1。V6 额外硬规则：
//   - 入口只消费 B0 冻结的 ART-05：C28+C12+C09 不通过立即 BLOCKED（不自行补基线）
//   - 只有 A1–A5 可被派发：校验/渲染/归并收集走确定性 CLI，不派验证类 Agent（C29）
//   - 返工统一计数器 wf2_rework_round（US 级累计，上限 3）；超限 TERMINATED + ART-53（终态）
//   - 需求/AC 问题只输出 REBASELINE 交接包，由 A0 显式恢复 WF1，完成后必须重新过 B0
//   - BLOCKER 正常进入 G2（处置权在 G2），不得因有 BLOCKER 提前返回
//   - A5 恒为单实例；不派"综合评审"第二实例
// ─────────────────────────────────────────────────────────────────────────────

const A = args && typeof args === 'object' ? args : {}
const US_ID = typeof A.usId === 'string' ? A.usId.trim() : ''
if (!US_ID) {
  return { status: 'error', error: '缺少 args.usId。用法：Workflow({name:"awf-wf2", args:{usId:"US-2026-001", g1:{status:"APPROVED",approver:"张工"}}})' }
}

const CHANGE_TIER = ['T0', 'T1', 'T2'].includes(A.changeTier) ? A.changeTier : 'T1'
const ROOT = typeof A.root === 'string' ? A.root : 'docs/awf'
const WORKTREE = typeof A.worktree === 'string' ? A.worktree : null
const MAX_ACTIONS = typeof A.maxActions === 'number' && A.maxActions > 0 ? Math.min(Math.floor(A.maxActions), 20) : 8
const MIN_BUDGET_LEFT = 50000
const G1 = A.g1 && typeof A.g1 === 'object' ? A.g1 : null
const G2 = A.g2 && typeof A.g2 === 'object' ? A.g2 : null
const G3 = A.g3 && typeof A.g3 === 'object' ? A.g3 : null
const RESUME_FROM = typeof A.resumeFrom === 'string' ? A.resumeFrom : null
const REVISION = A.revision && typeof A.revision === 'object' ? A.revision : null
const ARTIFACT_STATUS = 'draft'
const US_ROOT = `${ROOT}/${US_ID}`
const BASELINE_ID = typeof A.baselineId === 'string' ? A.baselineId : null

/** 变更分级：T0 检索预算减半（≤20 次）；T2 加严（A5 必须全量八层）。降级只能由人在 G1 确认。 */
const A3_RETRIEVAL_BUDGET = CHANGE_TIER === 'T0' ? 20 : null
const A5_FULL_LAYERS = CHANGE_TIER === 'T2'

/** 派发预算（§2.11.2）：A3 ≤6（D1+D2+D3+D4+D5+整合），A4 ≤3（主+数据+契约），A5 =1。 */
const DISPATCH_BUDGET = { A3: 6, A4: 3, A5: 1 }
const LIMITS = { wf2_rework_round: 3, agent_null_retry: 1, g2_rejection: 3, g3_rejection: 2 }
const COUNTERS = {
  wf2_rework_round: 0,
  g1_rejection_count: 0,
  g2_rejection_count: 0,
  g3_rejection_count: 0,
  evidence_retry_count: 0,
  ...(A.counters && typeof A.counters === 'object' ? A.counters : {}),
}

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
      properties: { blocker: { type: 'integer' }, high: { type: 'integer' }, mandatory: { type: 'integer' }, potential: { type: 'integer' }, evidence_gaps: { type: 'integer' }, accepted_gaps: { type: 'integer' }, unmodeled: { type: 'integer' } },
    },
    retrieval: { type: 'object', properties: { mode: { type: 'string' }, degraded: { type: 'array', items: { type: 'string' } }, static_reviewed: { type: 'boolean' }, query_count: { type: 'integer' } } },
    conflicts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, type: { type: 'string' }, us_ids: { type: 'array', items: { type: 'string' } } } } },
    conclusion: { enum: ['PASS', 'CONDITIONAL_PASS', 'FAIL', null] },
    issues: { type: 'array', items: { type: 'object', required: ['id', 'severity'], properties: { id: { type: 'string' }, severity: { type: 'string' }, blocking: { type: 'boolean' }, status: { type: 'string' }, return_to: { type: 'string' } } } },
    conditions: { type: 'array', items: { type: 'object', required: ['id', 'status'], properties: { id: { type: 'string' }, status: { type: 'string' } } } },
    ac_verification: { type: 'array', items: { type: 'object' } },
    independent_queries: { type: 'integer' },
    missed_impacts: { type: 'array', items: { type: 'string' } },
    coverage_missing: { type: 'array', items: { type: 'string' } },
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

const HANDOFF_SCHEMA = {
  type: 'object',
  required: ['handoff_id', 'us_id', 'source_run_id', 'reason', 'return_to'],
  properties: {
    handoff_id: { type: 'string' },
    us_id: { type: 'string' },
    source_run_id: { type: 'string' },
    to: { type: 'string' },
    reason: { type: 'string' },
    baseline_id: { type: 'string' },
    input_refs: { type: 'array', items: { type: 'string' } },
    input_bundle_refs: { type: 'array', items: { type: 'string' } },
    return_to: { enum: ['A1', 'A2', 'A3', 'A4'] },
    revision_refs: { type: 'array', items: { type: 'string' } },
    invalidated_artifacts: { type: 'array', items: { type: 'string' } },
    required_human_decisions: { type: 'array', items: { type: 'string' } },
  },
}

const DISPATCH_SCHEMA = {
  type: 'object',
  properties: {
    recorded: { type: 'boolean' },
    dispatch: { type: 'object' },
    allowed: { type: 'boolean' },
    reasons: { type: 'array', items: { type: 'string' } },
    written: { type: 'string' },
    rows: { type: 'integer' },
    rendered: { type: 'array', items: { type: 'string' } },
  },
}

// ── 2. 上下文装配（13 项）────────────────────────────────────────────────────

function assemblePrompt(spec) {
  const { stage, taskId, instance = null, writeScope, inputs, skills, checks, budget = null, revision = null, extra = '' } = spec
  return [
    `你是 AWF V6 的 ${stage} 专业子代理。本任务 ID：${taskId}${instance ? `（实例 ${instance}）` : ''}`,
    '',
    '## 1. 角色与边界',
    `你只做 ${stage} 的专业工作。你不能派发其他子代理、不能改全局状态、不能决定返工路径、不能自己批准。`,
    '**专业阶段不中途停点问人**：发现缺失/歧义/争议一律落盘到产物结构化字段（evidence_gap / needHuman 等），由 Workflow 路由到对应停点。',
    '',
    '## 2. 必读文件（绝对路径，缺一即停）',
    ...skills.map((s) => `- <REPO_ROOT>/.cac/skills/${s}/SKILL.md`),
    '- <REPO_ROOT>/.cac/skills/cac-workflow/references/artifact-protocol.md',
    '- <REPO_ROOT>/.cac/skills/cac-workflow/references/context-assembly.md',
    '',
    '## 3. 输入产物与版本',
    ...inputs.map((i) => `- ${US_ROOT}/${i}`),
    `- 基线：${US_ROOT}/00-workflow/analysis-baseline.yaml（ART-01）`,
    `- 冻结基线：${US_ROOT}/00-workflow/baseline-freeze.yaml（ART-05，WF2 只消费它冻结的输入）`,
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
    '## 6. 适用项目技能清单（§3.10）',
    '- 先读 <REPO_ROOT>/.cac/skills/project-index/SKILL.md；按槽位、applicable_stages 与 US 模块加载命中的 project-* 技能（每任务最多 3 个，超出按 priority 截断并记 skills_skipped[]）',
    '- project-* 缺失时按 evidence-gap 降级留痕：不得作为 static_analysis 的替代，也不得据此宣称「符合项目惯例」',
    '',
    '## 7. 适用检查项',
    `机械检查（适配器会复算）：${checks.join(' / ')}`,
    '语义检查（你自己负责）：证据是否真的支撑结论、判断是否成立、方案是否可实施',
    '',
    '## 8. 批次依赖与冲突',
    A.portfolio ? `- ART-04：${US_ROOT}/00-workflow/portfolio.yaml（含 PROVISIONAL claims 与 depends_on/conflicts_with）` : '- 单 US 模式',
    '',
    '## 9. 本轮修订指令',
    revision
      ? `- ${revision.id}（第 ${revision.round} 轮，来自 ${revision.source}）：${revision.text}\n- 必须逐条回应；不得缩小范围；不得顺手改无关内容`
      : '- 无（本轮不是返工）',
    '',
    '## 10. 硬约束',
    '- 不改业务代码；不越界写文件；不派发子代理；不改全局状态',
    '- 事实源是 YAML，Markdown 是人读视图（由适配器 --render 生成，不手工写）',
    '- 无证据不得断言「无影响」：写 evidence_gap 四要素',
    '- 风险等级一律由 RSK-NN 规则算出，risk_rule_hits 只写 RSK-NN，不写中文标签，不自评',
    '- 图谱结论未经静态代码复核只能是 heuristic，不能是 graph_proven（分析十步的第 4 步）',
    '- 返回必须含 skills_used[] / skills_skipped[]（项目技能加载留痕）',
    '',
    '## 11. 上下文预算',
    budget ? `- ${budget}` : '- 按技能规定的预算执行，超限记 truncated 并降置信度',
    '',
    '## 12. 返回格式',
    '按 STAGE_SCHEMA 返回结构化摘要，≤15 行，不写散文。next 只是建议。',
    '',
    '## 13. 本轮参数',
    `change_tier=${CHANGE_TIER}，产物 status=${ARTIFACT_STATUS}（G3 通过后才 final）`,
    extra,
  ].join('\n')
}

// ── 3. 确定性 CLI 调用 ────────────────────────────────────────────────────────

async function runAdapter(spec) {
  const argv = ['node', '<REPO_ROOT>/.cac/lib/verify.mjs', '--us', US_ID, '--root', ROOT, '--stage', spec.stage]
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

async function checkBudget({ stage, role, purpose }) {
  return agent(
    [
      '你是 AWF 的确定性派发预算检查执行者。执行下面命令并原样返回 JSON：',
      '',
      `命令：node <REPO_ROOT>/.cac/lib/dispatch.mjs --us ${US_ID} --root ${ROOT} --check --stage ${stage} --role ${role} --purpose ${purpose}`,
      '',
      '纪律：allowed=false 时照实返回 reasons；不得修改任何文件。',
    ].join('\n'),
    { label: `预算检查 ${stage}`, phase: '编排约束', schema: DISPATCH_SCHEMA },
  )
}

async function recordDispatch({ stage, role, purpose, instance, round = 1, inputRefs = [], writeScope = [], result = 'produced' }) {
  const argv = [
    'node', '<REPO_ROOT>/.cac/lib/dispatch.mjs', '--us', US_ID, '--root', ROOT,
    '--record', '--stage', stage, '--role', role, '--purpose', purpose, '--result', result,
  ]
  if (instance) argv.push('--instance', instance)
  argv.push('--round', String(round), '--input-ref', inputRefs.join(','), '--write-scope', writeScope.join(','))
  return agent(
    [
      '你是 AWF 的确定性派发记录执行者。执行下面命令并原样返回 JSON：',
      '',
      `命令：${argv.join(' ')}`,
      '',
      '纪律：不得改动命令参数；不得修改任何其他文件。',
    ].join('\n'),
    { label: `记录派发 ${stage}/${role}`, phase: '派发记录', schema: DISPATCH_SCHEMA },
  )
}

/** 派发一个专业角色：先查预算再派发，派发后写 ART-00.dispatches[]（每次调用一条）。 */
async function dispatchRole({ stage, role, purpose, instance, round = 1, inputRefs = [], writeScope = [], prompt, opts }) {
  const budget = await checkBudget({ stage, role, purpose })
  if (budget && budget.allowed === false) {
    return { blocked: true, reasons: budget.reasons ?? [], result: null }
  }
  const r = await agent(prompt, opts)
  await recordDispatch({ stage, role, purpose, instance, round, inputRefs, writeScope, result: r ? 'produced' : 'null' })
  return { blocked: false, result: r ?? null }
}

/** 空返回按未产出处理：同输入最多重试一次（重试也计入预算），两次都空则返回 null。 */
async function dispatchRoleWithRetry(spec) {
  const first = await dispatchRole(spec)
  if (first.blocked) return { blocked: true, reasons: first.reasons, result: null }
  if (first.result) return { blocked: false, result: first.result }
  if ((LIMITS.agent_null_retry ?? 1) < 1) return { blocked: false, result: null }
  const retry = await dispatchRole({ ...spec, round: (spec.round ?? 1) })
  return { blocked: retry.blocked, reasons: retry.reasons, result: retry.result }
}

/** 渲染 ART-26/ART-53 等视图（确定性）。 */
async function renderView(vid, outPath) {
  return agent(
    [
      '你是 AWF 的确定性视图渲染执行者。执行下面命令，把视图写入磁盘并原样返回 JSON：',
      '',
      `命令：node <REPO_ROOT>/.cac/lib/verify.mjs --us ${US_ID} --root ${ROOT} --render ${vid} > ${outPath}`,
      '',
      '纪律：不得修改任何事实源；只允许渲染器生成该视图文件。',
    ].join('\n'),
    { label: `渲染 ${vid}`, phase: '渲染', schema: DISPATCH_SCHEMA },
  )
}

// ── 4. 阶段派发 ──────────────────────────────────────────────────────────────

/**
 * A3 五维度：D1 业务影响（屏障）→ D2/D3/D4/D5 并行 → 整合者。
 * 维度集合、必做步骤与横向归属的权威定义在 `.cac/lib/constants.mjs` 的 `A3_DIMENSIONS`。
 */
const A3_DIMENSION_DISPATCH = [
  {
    id: 'D1',
    name: '业务影响',
    shard: '03-impact/shards/D1.yaml',
    wave: 1,
    focus: [
      '重点不是读代码，而是理解真实业务链路：',
      '- 变更语义单 change_semantics：入口 A（平台事件）/ B（人工语义单）、变/不变清单与六维度预判（若来自 G1 答复必须回指 source_ref）',
      '- 哪些页面、功能入口涉及本次修改？一个完整业务操作涉及哪些接口？',
      '- 哪些上下游业务流程会受影响？是否涉及跨角色、跨组织、跨租户操作？',
      '- 哪些历史业务行为需要保持？',
      '',
      '你必须声明 knowledge_source（business_graph / l0_l1 / code_entry_mapping / contract_registry / project_skill / unavailable）。',
      '**只有 business_graph 可给 business_chain_confidence: high**；contract_registry / project_skill 封顶 medium；其余不得给 high。',
      '你还要产出 entry_points[]（kind: rest|dubbo|job|mq|ui_action），供 D2/D3/D4/D5 起步；每条入口必须静态复核存在，不得只凭图谱边。',
    ],
  },
  {
    id: 'D2',
    name: '代码影响',
    shard: '03-impact/shards/D2.yaml',
    wave: 2,
    focus: [
      '优先用代码知识图谱与检索技能查：',
      '- 目标方法的直接和间接调用者、接口实现关系、父类子类及动态分派、跨模块依赖',
      '- Spring Bean 注入和事件监听关系、定时任务/反射/注解扫描等间接调用、可能受影响的测试代码',
      '',
      '**图谱查询结果必须结合源代码做证据核验**——图谱边存在不等于运行时调用成立。未复核的图谱结论只能记 heuristic 并写推断链。',
      'D5 独占「不在代码仓库里的外部 actor」（调度平台/平台直写表/中间平台/人工 DBA/野生脚本）；凡调用方能定位到 file:line 的归你/ D3。',
    ],
  },
  {
    id: 'D3',
    name: '数据与接口影响',
    shard: '03-impact/shards/D3.yaml',
    wave: 2,
    focus: [
      '独立分析，并独占横向四类（db / cache / mq / api）：',
      '- REST API 契约、Dubbo 接口和消费者、DTO/VO、MQ 生产与消费、Redis Key/缓存、外部存储',
      '- 数据库表结构、索引、约束；**接口↔表映射边 interface_table_edges[]**（静态解析 + 运行时 SQL 采样）',
      '- **数据契约 data_contracts[]**：table/field/semantic/contract(internal|external)/writers/readers/reconciliation/change_policy',
      '- 变更语义单变化后，被触及语义的 表.字段 必须登记 data_contracts[]；external 字段语义改变必须有 add_only 替代方案或 semantic_change_waiver',
      '',
      '**契约类触点两侧都要有证据**：生产方 + 消费方各 ≥1，否则写 evidence_gap。',
      '双中枢锚定：接口 + 表.字段两侧都要锚定（只锚接口会漏平台直写表）。',
    ],
  },
  {
    id: 'D4',
    name: '非功能及运行影响',
    shard: '03-impact/shards/D4.yaml',
    wave: 2,
    focus: [
      '独立分析，并独占横向两类（permission / tenant）：',
      '- 权限与租户隔离、事务边界、幂等和并发、性能与容量、日志/指标/Trace、历史数据兼容',
      '- **六维度敏感性裁决**：逐消费方过 value_domain / precision / timing / historical_data / performance / idempotency，全部布尔；false 必须写 insensitive_reason；verdict=unknown 必须挂 evidence_gap',
      '',
      '**运行时事实不靠猜**：动态配置、条件装配、反射调用、MQ 运行时拓扑按 cac-runtime-evidence 的通道取证；',
      '通道未登记即不可用，写 needs_runtime_confirm + evidence_gap。数据库写操作永远禁止。',
    ],
  },
  {
    id: 'D5',
    name: '外部依赖影响',
    shard: '03-impact/shards/D5.yaml',
    wave: 2,
    focus: [
      '独立分析，并独占横向类别 external：',
      '- 调度平台任务（只留被调接口，看不到调用方）、集成平台作业、平台直写表（代码零痕迹）、中间平台传输、人工 DBA、野生脚本、未登记消费方',
      '- **external_actors[]**：每条含 kind(scheduler|integration|manual_dba|low_code|external_system)/reference/owner/freq/notify_channel/evidence_type/snapshot_ref/verified/idempotent',
      '- **unmodeled[] 与 unmodeled_check 四类检查清单**（manual_dba / wild_script / unregistered_consumer / oral_agreement），盲区必须显式暴露；unmodeled[] 允许空数组但不得缺字段',
      '- 外部 actor 不是 impacts[] 触点，而是 external_actors[] 与 unmodeled[]；授权证据不得用 contract_declared 单独支撑 mandatory',
      '',
      '你没有平台台账时：external_coverage.complete=false，并在 unmodeled[] 登记对应条目；不得假装已覆盖。',
    ],
  },
]

/** 整合者是唯一写 ART-30 的角色（影响分析视图 ART-31 由 --render 生成）。 */
const A3_INTEGRATOR_SCOPE = ['03-impact/impact-package.yaml']

function a3DimensionTail(spec) {
  return [
    `## 你的角色：${spec.id} ${spec.name}`,
    ...spec.focus,
    '',
    '## 维度边界（越界即校验失败）',
    `- 你只负责 ${spec.id}（${spec.name}）这一类影响，写入 ${US_ROOT}/${spec.shard}`,
    '- 你的必做步骤与独占的横向类别**以 `.cac/skills/cac-evidence-retrieval/SKILL.md` 与 constants.mjs 的 A3_DIMENSIONS 为准**，不要凭印象',
    '- 横向七类归属唯一：db/cache/mq/api 归 D3，permission/tenant 归 D4，external 归 D5；你只能写自己独占的类别，0 也要显式写',
    '- 每个触点必须写 `horizontal_kinds`（不属任何横向类别写 `[]`）与临时 ID `temp_id`（形如 `' + spec.id + '-001`）',
    '- 你**不填** `risk` 字段，只给 `risk_rule_hits`（只允许 RSK-NN）；风险由整合者重算',
    '- 你不写 impact-package.yaml；不读兄弟分片；不替别的维度声明完成',
    '- 无法产出时 status 写 `failed` 并给 evidence_gap 四要素；能力降级但仍产出时写 `degraded` + degraded_reason + evidence_gap',
    '',
    '## 静态复核（第 4 步）不可跳过',
    '凡未经代码复核的图谱结论，`evidence.type` 只能是 `heuristic`，不能是 `graph_proven`。',
    '你自己对自己的结论做复核；不得由整合者代为声明。',
  ].join('\n')
}

async function runA3Dimension(spec, { revision, d1Shard = null }) {
  const inputs = ['02-requirement/requirement-package.yaml（ART-20，冻结版本）', '02-requirement/acceptance-criteria.yaml（ART-25，冻结版本）']
  if (d1Shard) inputs.push(`${d1Shard}（D1 的入口清单与业务归属，本波次的屏障输入）`)
  const prompt = assemblePrompt({
    stage: 'A3',
    taskId: `wf2-a3-${spec.id.toLowerCase()}`,
    instance: `${spec.id} ${spec.name}`,
    writeScope: [spec.shard],
    inputs,
    skills: ['cac-evidence-retrieval', 'cac-legacy-saas', 'cac-runtime-evidence'],
    checks: ['C03', 'C21', 'C22', 'C23', 'C24'],
    budget: A3_RETRIEVAL_BUDGET ? `检索预算 ≤${A3_RETRIEVAL_BUDGET} 次（T0 减半）` : '检索预算按技能默认值',
    revision,
    extra: [
      '',
      ...(d1Shard
        ? [
            '## 屏障（不可绕过）',
            `本波次的入口清单来自 D1：${US_ROOT}/${d1Shard}`,
            '- 你**不得**自己从代码搜索起步反推入口——第 2 步是「从需求找代码，不从代码找需求」',
            '- 你的候选触点必须能挂到 D1 入口清单里的某条入口上；挂不上就登记 dimension_gap',
            '',
          ]
        : []),
      a3DimensionTail(spec),
    ].join('\n'),
  })
  const res = await dispatchRole({
    stage: 'A3', role: 'A3', purpose: 'produce', instance: spec.id, round: revision?.round ?? 1,
    inputRefs: ['A2-001', 'A3-001'], writeScope: [spec.shard],
    prompt, opts: { label: `A3 ${spec.id} ${spec.name}`, phase: spec.wave === 1 ? 'A3 D1 业务影响' : 'A3 D2/D3/D4/D5 并行', schema: STAGE_SCHEMA },
  })
  return res
}

async function runA3DimensionWithRetry(spec, ctx) {
  const first = await runA3Dimension(spec, ctx)
  if (first.blocked) return { blocked: true, reasons: first.reasons, result: null }
  if (first.result) return { blocked: false, result: first.result }
  const retry = await runA3Dimension(spec, ctx)
  return retry
}

/** A3 单实例模式：一个主体走完十步，直接写 ART-30。 */
async function dispatchA3Single({ revision }) {
  const prompt = assemblePrompt({
    stage: 'A3',
    taskId: 'wf2-a3-single',
    instance: '单实例',
    writeScope: A3_INTEGRATOR_SCOPE,
    inputs: ['02-requirement/requirement-package.yaml（ART-20，冻结版本）', '02-requirement/acceptance-criteria.yaml（ART-25）'],
    skills: ['cac-evidence-retrieval', 'cac-legacy-saas', 'cac-runtime-evidence', 'cac-doc-writing'],
    checks: ['C03', 'C21', 'C22', 'C23', 'C24'],
    budget: A3_RETRIEVAL_BUDGET ? `检索预算 ≤${A3_RETRIEVAL_BUDGET} 次（T0 减半）` : '检索预算按技能默认值',
    revision,
    extra: [
      '',
      '## 单实例模式',
      '你一个主体走完分析十步并直接产出 ART-30（不写分片；ART-31 视图由 --render 生成）。',
      '- `retrieval.analysis_mode` 必须写 `single`，并写 `single_mode_reason`',
      '- 每个触点写 `horizontal_kinds`（不属任何横向类别写 `[]`）；单实例模式**不写** `dimensions`',
      '- `retrieval.stats.horizontal` 必须等于从触点重算的计数（含 external 类别）',
      '- 必须产出 change_semantics / biz_impact / external_actors / data_contracts / unmodeled / owner_rollup，mandatory 触点必须 owner + sensitivity 六维度',
      '- 风险等级由 RSK 规则算出，`risk_rule_hits` 只写 RSK-NN，不自评',
      '- 第 4 步静态复核不可跳过：未经代码复核的图谱结论只能记 heuristic',
    ].join('\n'),
  })
  const res = await dispatchRoleWithRetry({
    stage: 'A3', role: 'A3', purpose: 'produce', instance: 'single', round: revision?.round ?? 1,
    inputRefs: ['A2-001'], writeScope: A3_INTEGRATOR_SCOPE,
    prompt, opts: { label: 'A3 单实例', phase: 'A3 D1 业务影响', schema: STAGE_SCHEMA },
  })
  return res
}

/**
 * A3 五维度编排：屏障 → 并行 → 整合。任何维度连续两次返回空或报 failed，
 * 都不派发整合者——整合一份缺维度的结果只会诱使整合者替它补结论。
 */
async function dispatchA3({ revision, mode }) {
  if (mode === 'single') {
    const single = await dispatchA3Single({ revision })
    if (single.blocked) return { merged: null, mode, dimensionResults: [], stop: { blocked: true, reason: `A3 派发预算拒绝：${(single.reasons ?? []).join('；')}`, detail: 'budget' } }
    if (!single.result) return { merged: null, mode, dimensionResults: [], stop: { reason: 'A3 单实例连续两次返回空', detail: '单实例模式' } }
    return { merged: single.result, mode, dimensionResults: [], stop: null }
  }

  const wave1 = A3_DIMENSION_DISPATCH.filter((d) => d.wave === 1)
  const wave2 = A3_DIMENSION_DISPATCH.filter((d) => d.wave === 2)

  const barrier = []
  for (const spec of wave1) barrier.push(await runA3DimensionWithRetry(spec, { revision, mode }))
  const d1 = barrier[0]
  const d1Shard = wave1[0].shard
  if (d1?.blocked) return { merged: null, mode, dimensionResults: [], stop: { blocked: true, reason: `A3 派发预算拒绝：${(d1.reasons ?? []).join('；')}`, detail: 'budget' } }
  if (!d1?.result) {
    return {
      merged: null, mode, dimensionResults: [],
      stop: { reason: `A3 屏障维度 ${wave1[0].id}（${wave1[0].name}）连续两次返回空：规则→入口映射未完成，下游不得从代码反推入口`, detail: wave1[0].id },
    }
  }

  // 并行派发 D2/D3/D4/D5（读 D1 入口清单，互相不可读）
  const parallelResults = await parallel(
    wave2.map((spec) => () => runA3Dimension(spec, { revision, d1Shard })),
  )
  const wave2Results = []
  for (let i = 0; i < parallelResults.length; i += 1) {
    const first = parallelResults[i]
    if (first?.blocked) { wave2Results.push(null); continue }
    if (first?.result) { wave2Results.push(first.result); continue }
    const retry = await runA3Dimension(wave2[i], { revision, d1Shard })
    wave2Results.push(retry.blocked ? null : retry.result)
  }

  const allResults = [...barrier.map((x) => x.result), ...wave2Results].filter(Boolean)
  const failedTasks = []
  for (let i = 0; i < A3_DIMENSION_DISPATCH.length; i += 1) {
    const spec = A3_DIMENSION_DISPATCH[i]
    const r = i === 0 ? barrier[0]?.result : wave2Results[i - 1]
    if (!r) failedTasks.push(`${spec.id}（${spec.name}）连续两次返回空`)
    else if (r.dimensionStatus === 'failed') failedTasks.push(`${spec.id}（${spec.name}）报 status=failed`)
  }
  if (failedTasks.length > 0) {
    return {
      merged: null, mode, dimensionResults: allResults,
      stop: { reason: `A3 维度未产出：${failedTasks.join('、')}——整类影响未分析，不得按已完成推进`, detail: failedTasks.join(',') },
    }
  }

  // 整合者（purpose=merge，A3 预算内；不额外增派）
  const mergedPrompt = assemblePrompt({
    stage: 'A3',
    taskId: 'wf2-a3-integrator',
    instance: '整合者',
    writeScope: A3_INTEGRATOR_SCOPE,
    inputs: [
      '02-requirement/requirement-package.yaml（ART-20，冻结版本）',
      '02-requirement/acceptance-criteria.yaml（ART-25）',
      ...A3_DIMENSION_DISPATCH.map((d) => `${d.shard}（${d.id} ${d.name}）`),
    ],
    skills: ['cac-evidence-retrieval', 'cac-legacy-saas', 'cac-doc-writing'],
    checks: ['C03', 'C21', 'C22', 'C23', 'C24'],
    revision,
    extra: [
      '',
      '## 整合职责（专业归并，不是简单去重）',
      `分片返回：${JSON.stringify(allResults.map((r) => ({ taskId: r.taskId, dimension: r.dimension, dimensionStatus: r.dimensionStatus, counts: r.counts, retrieval: r.retrieval, blocked: r.blocked })))}`,
      '',
      '1. **去重**：同一 `path:line` 被多个维度报出时合并为一条触点，`dimensions` 记全部报出方，**证据取并集，不得丢证据**',
      '2. **分配正式 ID**：维度用临时 `temp_id`，正式 `IMPACT-NNN` 由你统一分配；不得复用或改义已有 ID',
      '3. **重算风险**：`risk` 由 `risk_rule_hits` 算出取最高等级；无命中不得低于 MEDIUM；只写 RSK-NN（含 RSK-13~16）',
      '4. **缝合**：用 interface_table_edges[] 把接口域与数据域合成一张子图；按 owner 汇总并去重（owner_rollup[]，owner 必须落到真实姓名）',
      '5. **投影留痕**：顶层 retrieval.stats.* 与 horizontal 从维度与触点投影得出，不得另行汇总；analysis_mode 写 dimensions；五维度（D1–D5）逐个转写，degraded/failed 的 degraded_reason 与 evidence_gap 必须保留',
      '6. **每个触点必须写** dimensions、horizontal_kinds、owner、business.biz_function_refs；mandatory 触点必须写完整 sensitivity 六维度与 verdict，false 写 insensitive_reason，unknown 挂 evidence_gap',
      '7. **必须产出**：change_semantics（入口 A/B、before/after/unchanged、dimension_prejudge 六布尔）、biz_functions[]、entry_points[]、biz_impact[]（每条 acceptance_note 写清要他确认什么）、external_actors[]、data_contracts[]、interface_table_edges[]、unmodeled[]（可空）与 unmodeled_check 四类留痕、owner_rollup[]',
      '8. **交叉校验** cross_checks[] 必含 requirement_code_match；按实际登记 duplicate_impact / evidence_conflict / dimension_gap / business_graph_gap',
      '9. **冲突检测**：in_flight / cross_us / contract；`external_coverage.complete=false` 时 unmodeled[] 必须有对应条目',
      '',
      '## 你不做',
      '- 不给实现方案（那是 A4）；不改需求（那是 A2）',
      '- **不替任何维度声明静态复核完成**；不替未产出的维度补结论',
      '- 不改分片文件（分片是只读输入）',
    ].join('\n'),
  })
  const res = await dispatchRole({
    stage: 'A3', role: 'A3', purpose: 'merge', instance: 'integrator', round: revision?.round ?? 1,
    inputRefs: ['A2-001', 'A3-001'], writeScope: A3_INTEGRATOR_SCOPE,
    prompt: mergedPrompt, opts: { label: 'A3 整合者', phase: 'A3 整合', schema: STAGE_SCHEMA },
  })
  if (res.blocked) return { merged: null, mode, dimensionResults: allResults, stop: { blocked: true, reason: `A3 派发预算拒绝：${(res.reasons ?? []).join('；')}`, detail: 'budget' } }
  return { merged: res.result, mode, dimensionResults: allResults, stop: null }
}

/**
 * A4：主设计实例（1）+ 数据/契约专项（各 1，仅数据契约触点数 ≥5 时经 args.specialities 启用）。
 * 任何专项写完由主实例整合（消解冲突并写 ADR），总实例数 ≤3；不自行计算 ART-43。
 */
async function dispatchA4({ revision, specialities }) {
  const requested = Array.isArray(specialities) ? specialities.filter((k) => ['data', 'contract'].includes(k)).slice(0, 2) : []
  const shardResults = []
  if (requested.length > 0) {
    const tasks = requested.map((kind, i) => ({
      taskId: `wf2-a4-${kind}-${String(i + 1).padStart(3, '0')}`,
      kind,
      scope: [`04-design/shards/${kind}.yaml`],
    }))
    const results = await parallel(
      tasks.map((t) => () => dispatchRole({
        stage: 'A4', role: 'A4', purpose: 'produce', instance: `${t.kind} 专项`, round: revision?.round ?? 1,
        inputRefs: ['A2-001', 'A3-001'], writeScope: t.scope,
        prompt: assemblePrompt({
          stage: 'A4',
          taskId: t.taskId,
          instance: `${t.kind} 专项`,
          writeScope: t.scope,
          inputs: ['02-requirement/requirement-package.yaml（ART-20）', '02-requirement/acceptance-criteria.yaml（ART-25）', '03-impact/impact-package.yaml（ART-30，已通过校验且 G2 已处置）'],
          skills: t.kind === 'data' ? ['cac-data-schema', 'cac-legacy-saas'] : ['cac-api-mq', 'cac-legacy-saas'],
          checks: ['C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C19', 'C20', 'C25'],
          revision,
          extra: `\n## 专项范围\n你只做 ${t.kind} 专项，写入 ${US_ROOT}/${t.scope[0]}。**不写 technical-design-package.yaml**，不自行计算 ART-43。`,
        }) +
          (t.kind === 'data'
            ? '\n\n## 数据专项\n- 涉及表/字段/索引/批量数据时给可直接执行的 DDL 与回滚脚本\n- 已申报数据不得 UPDATE/DELETE，只能追加冲正记录\n- 不可逆 DDL（DROP/TRUNCATE/改类型）必须标出并要求人工签署 risk_acceptance\n- 大表变更给锁与回填策略（分批、可重入）'
            : '\n\n## 契约专项\n- 接口/MQ/共享表变更给改前改后对照\n- 契约类触点必须两侧证据（生产方 + 消费方各 ≥1），否则 evidence_gap\n- 向后兼容至少保留一个申报周期\n- 公共封装优先复用；偏离必须写 ADR + deviations[]（G3 需架构师签署 waiver_ref）'),
        opts: { label: `A4 ${t.kind} 专项`, phase: 'A4 技术设计', schema: STAGE_SCHEMA },
      })),
    )
    const firstOk = []
    for (let i = 0; i < results.length; i += 1) {
      if (results[i]?.blocked) { firstOk.push(null); continue }
      if (results[i]?.result) { firstOk.push(results[i].result); continue }
      const retry = await dispatchRole({
        stage: 'A4', role: 'A4', purpose: 'revise', instance: `${tasks[i].kind} 专项`, round: revision?.round ?? 1,
        inputRefs: ['A2-001', 'A3-001'], writeScope: tasks[i].scope,
        prompt: assemblePrompt({
          stage: 'A4', taskId: `${tasks[i].taskId}-retry`, instance: `${tasks[i].kind} 专项`,
          writeScope: tasks[i].scope,
          inputs: ['02-requirement/*', '03-impact/*'],
          skills: tasks[i].kind === 'data' ? ['cac-data-schema'] : ['cac-api-mq'],
          checks: ['C05', 'C06', 'C07', 'C11', 'C25'], revision,
        }),
        opts: { label: `A4 ${tasks[i].kind} 重试`, phase: 'A4 技术设计', schema: STAGE_SCHEMA },
      })
      firstOk.push(retry.result ?? null)
    }
    shardResults.push(...firstOk.filter(Boolean))
  }

  // 主设计实例：整合专项（若有）、消解冲突并写 ADR、产出 ART-40 / ac_test_mapping
  const failed = requested.length > 0 ? requested.filter((_, i) => !shardResults[i]) : []
  const mainScope = ['04-design/technical-design-package.yaml', '04-design/design-coverage.yaml']
  const mainInputs = [
    '02-requirement/requirement-package.yaml（ART-20）',
    '02-requirement/acceptance-criteria.yaml（ART-25）',
    '03-impact/impact-package.yaml（ART-30，已通过校验且 G2 已处置）',
  ]
  if (requested.length > 0) mainInputs.push(`04-design/shards/*.yaml（${requested.join(' / ')} 专项）`)
  const mainPrompt = assemblePrompt({
    stage: 'A4',
    taskId: 'wf2-a4-main',
    instance: requested.length > 0 ? '主实例（整合专项）' : '主实例',
    writeScope: mainScope,
    inputs: mainInputs,
    skills: ['cac-doc-writing', 'cac-legacy-saas', 'cac-data-schema', 'cac-api-mq'],
    checks: ['C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C19', 'C20', 'C25'],
    revision,
    extra: [
      '',
      '## 主实例职责',
      requested.length > 0
        ? `- 专项返回：${JSON.stringify(shardResults.map((r) => ({ taskId: r.taskId, files: r.files, blocked: r.blocked })))}\n- 未产出的专项：${failed.join(', ') || '无'}（登记 evidence_gap，不得当作已完成）`
        : '- 本次未启用专项：由主实例直接完成数据与契约设计（数据契约触点数 <5 或未请求）',
      '- 同一字段/文件/契约被多个专项声明时：**由你消解并写 ADR**，不得投票或取多数',
      '- 每个 DESIGN 必须写 `id`、`impact_refs`、`ac_refs`、`approach`（具体到类/方法/校验）、`section`',
      '- 每个 mandatory 触点必须出现在某个 designs[].impact_refs **且** 某个 file_changes[].impact_refs（C05 两段）',
      '- 每个 DESIGN 至少被一条 ADR 的 references[] 覆盖；ADR 的 options ≥ 2，被否决选项必须写 rejected_because',
      '- migration / compatibility / observability / rollback 四段不能空；required=false 也要写理由',
      '- file_changes[]：`seq` 从 1 连续无重复；`kind` ∈ production|test|migration|config；每条挂 impact_refs 与 design_refs；`kind=test` 必须挂 `ac_refs`，且测试变更 seq 早于对应设计的首个 production 变更（C25 TDD 顺序）',
      '- ac_test_mapping[]：每条 `{ac_id, design_ref, test_files[{path,method,framework,seq}], coverage: full|partial|none, note, stub_requirements[], fixtures[]}`；每条 automatable=true 的 AC 都要有覆盖（partial/none 必须写 note）',
      '- 每条 automatable=true 的 AC 必须至少被一个 file_changes[kind=test].ac_refs 覆盖（C25）',
      '',
      '## ART-43 的边界',
      '- 你**不自行计算或声明**最终覆盖矩阵。',
      '- 你只提供：designs[]、impact_refs、file_changes[]，以及 `status=Missing` 行的**专业说明 note**。',
      '- 矩阵由确定性适配器机械生成/复算（`node .cac/lib/verify.mjs --us <US> --stage A4 --write-coverage`），A5 独立复核语义覆盖。',
    ].join('\n'),
  })
  const mainRes = await dispatchRoleWithRetry({
    stage: 'A4', role: 'A4', purpose: requested.length > 0 ? 'merge' : 'produce',
    instance: 'main', round: revision?.round ?? 1,
    inputRefs: ['A2-001', 'A3-001'], writeScope: mainScope,
    prompt: mainPrompt, opts: { label: 'A4 方案整合', phase: 'A4 技术设计', schema: STAGE_SCHEMA },
  })
  if (mainRes.blocked) return { merged: null, shardResults, failed, blockedReason: (mainRes.reasons ?? []).join('；') }
  return { merged: mainRes.result, shardResults, failed }
}

async function dispatchA5({ revision }) {
  const prompt = assemblePrompt({
    stage: 'A5',
    taskId: 'wf2-a5-001',
    instance: '独立评审（恒单实例）',
    writeScope: ['05-review/review-report.yaml'],
    inputs: ['01-source/source-package.yaml', '02-requirement/requirement-package.yaml', '02-requirement/acceptance-criteria.yaml', '03-impact/impact-package.yaml', '04-design/technical-design-package.yaml', '04-design/design-coverage.yaml（冻结版本）'],
    skills: ['cac-design-review', 'cac-evidence-retrieval', 'cac-legacy-saas'],
    checks: ['C08', 'C09', 'C12', 'C15'],
    revision,
    extra: [
      '',
      '## 单实例硬要求（§2.11.2 / §10.2）',
      '- **A5 恒为单实例**：八层评审在同一上下文内一次完成，不派专题实例、不派综合实例',
      '- 独立检索 ≥10 次（检索/读文件/图谱查询合计），记录检索词与范围到 independent_verification.queries[]',
      '- 每个 mandatory 触点的调用方检索 ≥1 次；契约类触点的消费方检索 ≥1 次；租户路径 ≥1 次；配置引用 ≥1 次',
      '- **不得复用 A3 的检索结果**：检索词可以相同，但必须自己执行、自己看代码（queries[].reused_from_a3 必须为 false）',
      '- 不得把 A1–A4 的结论当证据，它们只是「待验证的断言」',
      '',
      '## 八层评审',
      `L1 需求覆盖 / L2 影响覆盖 / L3 设计正确性 / L4 数据与契约 / L5 SaaS 与检查项 / L6 发布与回滚 / L7 合理性 / L8 跨 US 一致性${A5_FULL_LAYERS ? '（T2：必须全量八层，不得抽样）' : ''}`,
      '- L2 失败必须给 file:line 或 graph:<node>，仅凭命名猜测不算',
      '- L5 必须记录 `project_skill_missing`（本次缺失/未加载的 project-* 技能），作为非阻断问题进入 G3 notes',
      '',
      '## AC 可验证性复核（ac_verification[]，§10.4）',
      '- 逐条覆盖全部 automatable=true 的 AC：`{ac_id, verdict: pass|weak|wrong, assertion_check, test_mapping_check, issue}`',
      '- verdict=wrong 是阻断问题，按问题归属 return_to A2（AC 问题）或 A4（映射问题）',
      '- verdict=weak 是非阻断问题，必须进入 G3 notes',
      '',
      '## 结论与修订',
      '- 结论只能是 PASS / CONDITIONAL_PASS / FAIL',
      '- FAIL 必须写 ART-50.revision_instructions[]：target_agent（A1–A4）、round、issues[]、invalidated_artifacts[]、preserved_artifacts[]',
      '- 需求/AC 问题（return_to A1/A2）由 Workflow 置 REBASELINE 交 A0 回 WF1，修复后必须重新过 B0',
      '- CONDITIONAL_PASS 的条件写 conditions[]（status=open），由人确认关闭后 A5 复审；你不自行关闭',
      '- 轮次写 `round`；返工统一计数器为 wf2_rework_round（上限 3，超限 Workflow 会终止并渲染 ART-53）',
      '- 你不改 A4 的设计来「帮助通过」，也不决定是否豁免（那是人的事）',
    ].join('\n'),
  })
  return dispatchRoleWithRetry({
    stage: 'A5', role: 'A5', purpose: revision ? 'revise' : 'produce', instance: 'main',
    round: revision?.round ?? 1, inputRefs: ['A4-001'], writeScope: ['05-review/review-report.yaml'],
    prompt, opts: { label: 'A5 独立评审', phase: 'A5 独立评审', schema: STAGE_SCHEMA },
  })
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

/** 终止路径：TERMINATED 是终态，无出边；渲染 ART-53 并保留产物。 */
async function terminateFlow({ reason, detail }) {
  const render = await renderView('ART-53', `${US_ROOT}/05-review/termination-report.md`)
  push({ stage: 'A5', phase: '终止', detail: `TERMINATED（${reason}）；渲染 ART-53 -> ${render?.written ?? '05-review/termination-report.md'}` })
  return {
    status: 'stopped',
    stop: 'TERMINATED',
    usId: US_ID,
    state: 'TERMINATED',
    stateAfterSuggested: 'TERMINATED',
    termination: { reason, detail, report: '05-review/termination-report.md', preserve_partial: true },
    terminationReport: '05-review/termination-report.md',
    reason: `流程终止（${reason}）：继续按原路径不会收敛，不是 BLOCKED 暂停`,
    next: 'A0 写入终态 TERMINATED 并交付 ART-53；TERMINATED 不可恢复，重做必须新建 US 实例并在 ART-01.prior_termination_ref 引用本次 ART-53',
    log,
  }
}

// ── 交接校验（G1 + B0 入口）──
if (!G1 || G1.status !== 'APPROVED' || !G1.approver) {
  return {
    status: 'stopped',
    stop: 'NEED_G1',
    usId: US_ID,
    state: 'WAITING_G1',
    reason: 'V6 没有运行模式：任何情况下启动 WF2 都要求 G1 已 APPROVED 且有真实审批人姓名',
    stateAfterSuggested: 'WAITING_G1',
    next: 'A0 加载 cac-gate 记录 G1 结论；G1 APPROVED 后执行 B0（lib/baseline.mjs）再重新启动 WF2',
    log,
  }
}
push({ stage: 'A0', phase: '交接校验', detail: `G1=${G1.status}（${G1.approver}）` })

// G3 退回后的再次进入：按 rejected_to 处理，并推进 wf2_rework_round / g3_rejection_count
if (G3 && G3.status === 'REJECTED') {
  const newRound = Number(COUNTERS.wf2_rework_round ?? 0) + 1
  const newG3 = Number(COUNTERS.g3_rejection_count ?? 0) + 1
  if (newRound > LIMITS.wf2_rework_round) return terminateFlow({ reason: 'rework_limit_exceeded', detail: `G3 退回触发返工，wf2_rework_round 将达 ${newRound}（上限 ${LIMITS.wf2_rework_round}）` })
  if (newG3 > LIMITS.g3_rejection) return terminateFlow({ reason: 'g3_rejected_2_times', detail: `G3 连续退回 ${newG3} 次（上限 ${LIMITS.g3_rejection}）` })
  const rt = G3.rejected_to ?? G3.rejectedTo ?? 'A4'
  if (rt === 'A1' || rt === 'A2') {
    return {
      status: 'stopped', stop: 'REBASELINE', usId: US_ID, state: 'REBASELINE', stateAfterSuggested: 'REBASELINE',
      reason: `G3 退回且 return_to=${rt}：需求/AC 变更必须经 A0 回 WF1 修复并重新过 B0`,
      handoff: {
        handoff_id: `HO-${US_ID}-${newRound}`,
        us_id: US_ID,
        source_run_id: `wf2-run-${newRound}`,
        to: 'WF1',
        reason: 'g3_rejected',
        baseline_id: BASELINE_ID,
        input_refs: ['A2-001'],
        input_bundle_refs: ['A2-001'],
        return_to: rt,
        revision_refs: asArrayIds(G3.notes ? [G3.notes] : []),
        invalidated_artifacts: ['ART-05', 'ART-30', 'ART-40', 'ART-43', 'ART-50'],
        required_human_decisions: [],
      },
      countersSuggested: { wf2_rework_round: newRound, g3_rejection_count: newG3 },
      next: 'A0 接收交接包恢复 WF1；WF1 完成后必须重新过 B0（新 baseline_id，supersedes 旧值）再启动 WF2',
      log,
    }
  }
  return {
    status: 'stopped', stop: 'DESIGN_REVISION', usId: US_ID, state: 'DESIGN_REVISION', stateAfterSuggested: 'DESIGN_REVISION',
    reason: `G3 退回：return_to=${rt}，定向返工并重跑 A5`,
    returnTo: [rt],
    countersSuggested: { wf2_rework_round: newRound, g3_rejection_count: newG3 },
    next: 'WF2 读取 G3.notes 与 ART-50.revision_instructions[] 定向重派 A3/A4；完成后必须重跑 A5',
    log,
  }
}

// WF2 入口：C28 基线冻结一致 + C12/C09（改一个字节即 BLOCKED，由 A0 判定误改或 REBASELINE）
const v0 = await runAdapter({ stage: 'B0', phase: 'WF2 入口校验', portfolio: A.portfolio })
if (!v0 || v0.passed !== true) {
  return {
    status: 'stopped',
    stop: 'BLOCKED',
    usId: US_ID,
    state: 'BLOCKED',
    reason: 'WF2 入口校验未通过（C28 基线冻结一致 / C12 / C09）：WF2 不得消费被改动或未冻结的需求基线，也不得自行补基线',
    failures: v0?.failures ?? ['B0 入口校验适配器返回空'],
    stateAfterSuggested: 'BLOCKED',
    next: 'A0 写阻断卡（type: baseline_mismatch）并判定：误改则恢复原样重新过 B0；需求真变则置 REBASELINE 回 WF1 修复后重过 B0',
    log,
  }
}
push({ stage: 'A0', phase: 'WF2 入口校验', detail: `passed=true；checks=${(v0.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` })

function asArrayIds(v) { return Array.isArray(v) ? v.filter(Boolean) : [] }

// ── A3 ──
let a3 = null
if (RESUME_FROM !== 'A4' && RESUME_FROM !== 'A5') {
  actions += 1
  const a3Mode = CHANGE_TIER === 'T0' ? 'single' : 'dimensions'
  const a3Run = await dispatchA3({ revision: REVISION, mode: a3Mode })
  if (a3Run.stop) {
    if (a3Run.stop.blocked) {
      return {
        status: 'stopped', stop: 'BLOCKED', usId: US_ID, state: 'BLOCKED',
        reason: a3Run.stop.reason, detail: a3Run.stop.detail,
        stateAfterSuggested: 'BLOCKED',
        next: '派发预算超限：A3 应降级为 4 实例（D2+D3 合并）并在 ART-30.degradations[] 记 dimension_merged；无法降级则预算耗尽需终止 + ART-53',
        log,
      }
    }
    return {
      status: 'stopped', stop: 'BLOCKED', usId: US_ID, state: 'BLOCKED',
      reason: a3Run.stop.reason, detail: a3Run.stop.detail,
      stateAfterSuggested: 'BLOCKED',
      next: 'A0 协调恢复；恢复点 A3_RUNNING',
      log,
    }
  }
  a3 = a3Run.merged
  if (!a3) return { status: 'error', error: 'A3 整合者返回空，未做任何推进', log }
  push({
    stage: 'A3',
    phase: a3Mode === 'single' ? 'A3 单实例' : 'A3 整合',
    detail: `mode=${a3Mode}；bundle=${a3.bundleId} v${a3.version}；blocker=${a3.gateSignals?.blocker ?? 0} high=${a3.gateSignals?.high ?? 0} mandatory=${a3.gateSignals?.mandatory ?? 0}`,
  })

  if (actions >= MAX_ACTIONS || overBudget()) {
    return { status: 'max_actions', usId: US_ID, state: 'A3_RUNNING', cursor: { stage: 'A3', done: true }, next: '再次执行本 Workflow 继续', log }
  }

  const v3 = await runAdapter({ stage: 'A3', applicable: A.applicableChecks?.a3, portfolio: A.portfolio })
  push({ stage: 'A3', phase: 'A3 机械校验', detail: v3 ? `passed=${v3.passed}；${(v3.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空' })
  if (!v3) return { status: 'error', error: 'A3 校验适配器返回空', log }

  if (!v3.passed) {
    const retry = Number(COUNTERS.evidence_retry_count ?? 0)
    if (retry >= 2) {
      // 同一阶段第 3 次自环时 wf2_rework_round += 1（§10.7.1）；超限终止
      const newRound = Number(COUNTERS.wf2_rework_round ?? 0) + 1
      if (newRound > LIMITS.wf2_rework_round) {
        return terminateFlow({ reason: 'rework_limit_exceeded', detail: `A3 自环补证触发返工，wf2_rework_round 将达 ${newRound}（上限 ${LIMITS.wf2_rework_round}）` })
      }
      return {
        status: 'stopped',
        stop: 'NEED_REWORK',
        usId: US_ID,
        state: 'A3_RUNNING',
        reason: '同一阶段第 3 次补证自环：wf2_rework_round +1，定向重派 A3',
        failures: v3.failures,
        pendingHuman: v3.pendingHuman ?? [],
        countersSuggested: { wf2_rework_round: newRound, evidence_retry_count: 0 },
        stateAfterSuggested: 'A3_RUNNING',
        next: 'WF2 定向重派 A3 补证（T10）；证据存在但引用断裂则修复引用',
        log,
      }
    }
    return {
      status: 'stopped',
      stop: 'NEED_REWORK',
      usId: US_ID,
      state: 'A3_RUNNING',
      reason: 'C03/C21/C22/C23/C24 / 证据模型 / 检索留痕 / 维度留痕未通过：触点无需求依据、mandatory 缺实证据、业务/外部/数据契约/未建模未闭合，或某一维度未产出却被顶层 true 掩盖',
      failures: v3.failures,
      pendingHuman: v3.pendingHuman ?? [],
      countersSuggested: { evidence_retry_count: retry + 1 },
      stateAfterSuggested: 'A3_RUNNING',
      next: 'WF2 定向重派 A3 补证（T10）；证据存在但引用断裂则修复引用',
      log,
    }
  }

  // BLOCKER 正常进入 G2，不阻断进门禁（处置权就在 G2）
  if (!G2 || G2.status !== 'APPROVED') {
    if (G2 && G2.status === 'REJECTED') {
      const newRound = Number(COUNTERS.wf2_rework_round ?? 0) + 1
      const newG2 = Number(COUNTERS.g2_rejection_count ?? 0) + 1
      if (newRound > LIMITS.wf2_rework_round) return terminateFlow({ reason: 'rework_limit_exceeded', detail: `G2 退回触发返工，wf2_rework_round 将达 ${newRound}（上限 ${LIMITS.wf2_rework_round}）` })
      if (newG2 > LIMITS.g2_rejection) return terminateFlow({ reason: 'g2_rejected_3_times', detail: `G2 连续退回 ${newG2} 次（上限 ${LIMITS.g2_rejection}）` })
      return {
        status: 'stopped', stop: 'A3_RUNNING', usId: US_ID, state: 'A3_RUNNING', stateAfterSuggested: 'A3_RUNNING',
        reason: 'G2 REJECTED：影响分析退回 A3 重跑，wf2_rework_round +1（T12）',
        countersSuggested: { wf2_rework_round: newRound, g2_rejection_count: newG2 },
        next: 'A0 恢复 WF2 重派 A3；重跑后必须重新过 G2',
        log,
      }
    }
    return {
      status: 'stopped',
      stop: 'WAITING_G2',
      usId: US_ID,
      state: 'WAITING_G2',
      reason: 'A3 通过机械校验，等 G2 人工确认影响与风险。BLOCKER 不阻断进门禁——它的处置权就在 G2',
      gateSignals: a3.gateSignals ?? null,
      pendingHuman: v3.pendingHuman ?? [],
      stateAfterSuggested: 'WAITING_G2',
      next: 'A0 加载 cac-gate 展示 G2 九条阻断项、九项必确认与 gateSignals；BLOCKER 必须逐条 accepted/fixed/rejected；unmodeled[] 非空时审批页首屏必须显示"未建模/未确认的影响源：N 个"',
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
    reason: a4Run.blockedReason ? `A4 派发预算拒绝：${a4Run.blockedReason}` : 'A4 主实例连续返回空',
    stateAfterSuggested: 'BLOCKED',
    next: 'A0 协调恢复；恢复点 A4_RUNNING（预算超限应按 §2.11.4 降级为单实例并留痕）',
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
    reason: 'A4 机械校验未通过：必改项无落点、决策无 ADR、契约无兼容策略、迁移与回滚不成对、或 AC→测试落点/TDD 顺序不闭合（C25）',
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

const a5Res = await dispatchA5({ revision: REVISION })
if (a5Res.blocked) {
  return {
    status: 'stopped', stop: 'BLOCKED', usId: US_ID, state: 'BLOCKED',
    reason: `A5 派发预算拒绝：${(a5Res.reasons ?? []).join('；')}（A5 恒为 1 实例，预算不砍）`,
    stateAfterSuggested: 'BLOCKED', next: 'A0 升级给人：不得为 A5 增派实例',
    log,
  }
}
const a5 = a5Res.result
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

if (!v5.passed && a5.conclusion !== 'FAIL') {
  return {
    status: 'stopped',
    stop: 'NEED_REWORK',
    usId: US_ID,
    state: 'A5_RUNNING',
    reason: 'A5 结论与机械校验不自洽：C08/C09/C12/C15、独立性下限或 ac_verification 未过，但结论不是 FAIL',
    failures: v5.failures,
    stateAfterSuggested: 'A5_RUNNING',
    next: 'WF2 定向重派 A5 补齐留痕（独立检索次数、八层留痕、ac_verification、条件关闭三步）',
    log,
  }
}

// ── 停点 ──
if (a5.conclusion === 'FAIL') {
  const newRound = Number(COUNTERS.wf2_rework_round ?? 0) + 1
  const openBlocking = (a5.issues ?? []).filter((i) => i.blocking === true && i.status === 'open')
  const returnTo = [...new Set(openBlocking.map((i) => i.return_to).filter(Boolean))]

  // 超限：达到 3 且再触发返工 → TERMINATED（终态，不是第 4 轮，也不是可恢复的 BLOCKED）
  if (newRound > LIMITS.wf2_rework_round) {
    return terminateFlow({ reason: 'rework_limit_exceeded', detail: `A5 FAIL 再次触发返工，wf2_rework_round 将达 ${newRound}（上限 ${LIMITS.wf2_rework_round}）：三轮未收敛` })
  }

  // 需求/AC 问题 → REBASELINE 交接包，由 A0 显式回 WF1；完成后必须重过 B0
  if (returnTo.includes('A1') || returnTo.includes('A2')) {
    const handoff = {
      handoff_id: `HO-${US_ID}-${newRound}`,
      us_id: US_ID,
      source_run_id: `wf2-run-${newRound}`,
      to: 'WF1',
      reason: 'requirement_defect',
      baseline_id: BASELINE_ID,
      input_refs: ['A1-001', 'A2-001'],
      input_bundle_refs: ['A1-001', 'A2-001'],
      return_to: returnTo.includes('A1') ? 'A1' : 'A2',
      revision_refs: openBlocking.filter((i) => i.return_to === 'A1' || i.return_to === 'A2').map((i) => i.id),
      invalidated_artifacts: ['ART-05', 'ART-30', 'ART-40', 'ART-43', 'ART-50'],
      required_human_decisions: a5.needHuman ?? [],
    }
    return {
      status: 'stopped',
      stop: 'REBASELINE',
      usId: US_ID,
      state: 'REBASELINE',
      reason: 'A5 判定问题出在需求/范围/AC：WF2 只输出 REBASELINE 交接包，由 A0 显式恢复 WF1（禁止在 WF2 内嵌套 WF1）；修复后必须重新过 B0',
      handoff,
      countersSuggested: { wf2_rework_round: newRound },
      stateAfterSuggested: 'REBASELINE',
      next: 'A0 接收交接包并恢复 WF1；WF1 完成后必须重新执行 B0（新 baseline_id，supersedes 旧值）再启动 WF2',
      log,
    }
  }

  return {
    status: 'stopped',
    stop: 'DESIGN_REVISION',
    usId: US_ID,
    state: 'DESIGN_REVISION',
    reason: `A5 结论 FAIL：${openBlocking.map((i) => i.id).join(', ')}`,
    returnTo: returnTo.length > 0 ? returnTo : ['A4'],
    issues: openBlocking,
    countersSuggested: { wf2_rework_round: newRound },
    stateAfterSuggested: 'DESIGN_REVISION',
    next: 'WF2 读 ART-50.revision_instructions[] 定向重派 A3/A4（不做专业修订）；完成后必须重跑 A5；wf2_rework_round 达 3 且再触发即 TERMINATED + ART-53',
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
    reason: `CONDITIONAL_PASS 但 ${openConditions.length} 个条件未关闭：条件未关不得进 G3`,
    conditions: openConditions,
    stateAfterSuggested: 'CONDITIONAL_RESOLUTION',
    next: 'A0 组织落实；责任人确认后写 closed_at/closed_by/closed_note，再由 A5 生成新版本重跑 C08',
    log,
  }
}

return {
  status: 'stopped',
  stop: 'WAITING_G3',
  usId: US_ID,
  state: 'WAITING_G3',
  reason: 'A5 结论通过且条件已全部关闭，等 G3 交付确认',
  coverageMissing: a5.coverage_missing ?? [],
  pendingHuman: v5.pendingHuman ?? [],
  stateAfterSuggested: 'WAITING_G3',
  next: 'A0 加载 cac-gate 展示 G3 十条前置（含 C25/C26/C27/C28）；APPROVED 后所有 bundle 置 final、写 frozen_at 并迁 COMPLETED，再由 A0 正式交付',
  log,
}
