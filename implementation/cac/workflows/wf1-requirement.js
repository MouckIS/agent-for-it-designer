export const meta = {
  name: 'awf-wf1',
  description: 'AWF V6 WF1 · US 信息获取与需求结构化：Preflight → fetch.mjs 取数固化 → A1 识读与归属（≤4 实例，30 张/实例）→ A2 结构化并产出独立 ART-25 验收标准 → A2 机械校验 → 渲染 ART-26 问题文档 → WAITING_G1 停点。A1/A2 执行期间不停点问人，缺失与疑问一律写进结构化字段到 G1 一次性回答。返回可恢复游标，不写全局状态。',
  whenToUse: '对一个新 US 开始需求获取与结构化时。用法：Workflow({name:"awf-wf1", args:{usId:"US-2026-001", changeTier:"T1", baseline:{...}, maxActions:8}})。正文与附件由确定性取数器 fetch.mjs 按编号取回（纯 IO，不用模型），A1 只做读图与归属判断。所有疑问由适配器渲染成 ART-26，到 G1 由 A0 回收答案到 ART-00.answers[]；不得靠沉默推进。',
  phases: [
    { title: 'Preflight', detail: '确定性校验检查 base_commit、工作树 head==base、随基线推导的知识层与运行时通道' },
    { title: 'A1 需求获取', detail: 'fetch.mjs 取数固化后，A1 逐张识读图片、划分内容块判定归属、登记 gaps（不中途停点）' },
    { title: 'A1 机械校验', detail: 'C13 / C14：内容块归属、图内后端信号、来源与附件可追溯' },
    { title: 'A2 需求结构化', detail: '产出 ART-20 与独立 ART-25（TDD AC 契约）、OQ、DEC、存量行为与冲突（不中途停点）' },
    { title: 'A2 机械校验', detail: 'C01 / C02 / C19 / C26 + 迁移前 sweep' },
    { title: '问题文档与停点', detail: '渲染 ART-26 问题文档后返回 WAITING_G1；A1/A2 不停点问人' },
  ],
}

// ─────────────────────────────────────────────────────────────────────────────
// WF1 · US 信息获取与需求结构化（V6）
//
// 平台事实决定的硬约束：
//   - Workflow 无文件系统、无网络   → 文件与规则检查交给确定性适配器（verify/fetch/dispatch CLI）
//   - Workflow 不能阻塞等人         → 唯一出口是 WAITING_G1（人工门禁）；A1/A2 不得中途停点问人
//   - 子代理不能再派发               → A1/A2 互不调用，并行实例只能由本 Workflow 派发
//   - 子代理无记忆                   → 每次派发重新装配 13 项上下文（含适用项目技能清单）
//   - 子代理可能返回 null            → 同输入最多重试一次（计入派发预算），两次都空则 BLOCKED
//   - 全局状态只有一个写入口         → 本脚本只「提议」状态，不写 workflow-manifest.yaml
//   - 只有 A1–A5 可被派发             → 校验/取数/渲染/派发记录由确定性 CLI 执行，不记入专业派发
// ─────────────────────────────────────────────────────────────────────────────

const A = args && typeof args === 'object' ? args : {}
const US_ID = typeof A.usId === 'string' ? A.usId.trim() : ''
if (!US_ID) {
  return { status: 'error', error: '缺少 args.usId。用法：Workflow({name:"awf-wf1", args:{usId:"US-2026-001"}})' }
}

const CHANGE_TIERS = ['T0', 'T1', 'T2']
const CHANGE_TIER = CHANGE_TIERS.includes(A.changeTier) ? A.changeTier : 'T1'
const ROOT = typeof A.root === 'string' ? A.root : 'docs/awf'
const MAX_ACTIONS = typeof A.maxActions === 'number' && A.maxActions > 0 ? Math.min(Math.floor(A.maxActions), 20) : 8
const MIN_BUDGET_LEFT = 50000
const ANSWERS = A.answers && typeof A.answers === 'object' ? A.answers : null
const RESUME_FROM = typeof A.resumeFrom === 'string' ? A.resumeFrom : null
const DRY_RUN = A.dryRun === true
const ARTIFACT_STATUS = 'draft'

/** 派发预算（§2.11.2 / §5.3.6）：A1 ≤4，A2 =1；单 US 总预算 24，返工也计入。 */
const DISPATCH_BUDGET = { A1: 4, A2: 1 }
const A1_MAX_IMAGES = 30
const A1_SERIAL_THRESHOLD = 120
const US_ROOT = `${ROOT}/${US_ID}`
const BASELINE = A.baseline && typeof A.baseline === 'object' ? A.baseline : null
const SOURCE = typeof A.source === 'string' && A.source.trim() !== '' ? A.source.trim() : null

// ── 1. 结构化输出 schema ─────────────────────────────────────────────────────

const PREFLIGHT_SCHEMA = {
  type: 'object',
  required: ['ready', 'state', 'checks', 'failures'],
  properties: {
    ready: { type: 'boolean' },
    state: { type: 'string' },
    checks: { type: 'array', items: { type: 'object', required: ['id', 'passed'], properties: { id: { type: 'string' }, passed: { type: 'boolean' }, detail: { type: 'string' } } } },
    failures: { type: 'array', items: { type: 'string' } },
    baseline_id: { type: 'string' },
    baseline_valid: { type: 'boolean' },
    worktree: { type: 'object', properties: { path: { type: 'string' }, base_commit: { type: 'string' }, head_commit: { type: 'string' }, head_matches: { type: 'boolean' } } },
    knowledge_layers: { type: 'object', properties: { l0: { type: 'string' }, l1: { type: 'string' }, l2: { type: 'string' } } },
    runtime_channels: { type: 'string' },
    us_modules: { type: 'array', items: { type: 'string' } },
  },
}

/** STAGE_SCHEMA：专业任务执行摘要，不是质量通过证明。 */
const STAGE_SCHEMA = {
  type: 'object',
  required: ['taskId', 'stage', 'bundleId', 'version', 'status', 'files', 'counts', 'blocked', 'needHuman', 'next'],
  properties: {
    taskId: { type: 'string' },
    stage: { enum: ['A1', 'A2'] },
    bundleId: { type: 'string' },
    version: { type: 'integer' },
    status: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    counts: { type: 'object' },
    blocked: { type: 'array', items: { type: 'string' } },
    needHuman: { type: 'array', items: { type: 'string' } },
    gateSignals: { type: 'object' },
    assets_total: { type: 'integer' },
    assets_parsed: { type: 'integer' },
    open_questions: { type: 'array', items: { type: 'object', required: ['id', 'blocking', 'status'], properties: { id: { type: 'string' }, question: { type: 'string' }, blocking: { type: 'boolean' }, status: { type: 'string' } } } },
    scope_errors: { type: 'array', items: { type: 'string' } },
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
  },
}

const FETCH_SCHEMA = {
  type: 'object',
  required: ['ok', 'us_id', 'assets_total'],
  properties: {
    ok: { type: 'boolean' },
    us_id: { type: 'string' },
    provider: { type: ['string', 'null'] },
    source_url: { type: ['string', 'null'] },
    fetched_at: { type: 'string' },
    content_hash: { type: ['string', 'null'] },
    snapshot: { type: 'string' },
    assets_total: { type: 'integer' },
    assets: { type: 'array', items: { type: 'object' } },
    version: { type: ['integer', 'null'] },
    written: { type: 'array', items: { type: 'string' } },
    unchanged: { type: 'boolean' },
    preserved_judgment: { type: 'array', items: { type: 'string' } },
    errors: { type: 'array', items: { type: 'string' } },
  },
}

const DISPATCH_SCHEMA = {
  type: 'object',
  properties: {
    recorded: { type: 'boolean' },
    dispatch: { type: 'object' },
    allowed: { type: 'boolean' },
    reasons: { type: 'array', items: { type: 'string' } },
  },
}

// ── 2. 上下文装配（每次派发必须齐全的 13 项，§2.8）────────────────────────────

function assemblePrompt(spec) {
  const { stage, taskId, instance = null, writeScope, inputs, skills, checks, revision = null } = spec
  return [
    `你是 AWF V6 的 ${stage} 专业子代理。本任务 ID：${taskId}${instance ? `（实例 ${instance}）` : ''}`,
    `本 US 编号：${US_ID}`,
    '',
    '## 1. 角色与边界',
    `你只做 ${stage} 的专业工作，产出本阶段产物与结构化摘要。你不能派发其他子代理、不能改全局状态、不能决定返工路径。`,
    '**专业阶段不中途停点问人**：缺失、歧义、冲突一律落盘到 gaps[] / open_questions[] / conflicts[]，由适配器渲染进 ART-26，到 G1 一次性向人确认。',
    '',
    '## 2. 必读文件（绝对路径，缺一即停）',
    ...skills.map((s) => `- <REPO_ROOT>/.cac/skills/${s}/SKILL.md`),
    `- <REPO_ROOT>/.cac/skills/cac-workflow/references/artifact-protocol.md`,
    `- <REPO_ROOT>/.cac/skills/cac-workflow/references/context-assembly.md`,
    '',
    '## 3. 输入产物与版本',
    ...inputs.map((i) => `- ${US_ROOT}/${i}`),
    `- 基线：${US_ROOT}/00-workflow/analysis-baseline.yaml（ART-01，唯一锚点是 base_commit）`,
    '',
    '## 4. 基线、工作树与知识层',
    `- repo / graph / docs / skills / worktree 均来自登记的基线：它们是这个 base_commit 的内容投影，不得切换到别的 commit 或图谱版本`,
    `- L0 平台知识：<REPO_ROOT>/AGENTS.md 第 1 章；L1 产品边界：<REPO_ROOT>/AGENTS.md 第 2 章；L2 模块知识按 applicable_modules 命中再读`,
    `- 运行时通道可用性以基线 runtime_channels 为准：R1 默认 on，R2–R4 未登记即不可用`,
    '',
    '## 5. 本任务输出目录与写范围（越界即判校验失败）',
    ...writeScope.map((w) => `- ${US_ROOT}/${w}`),
    '只许写上面列出的路径。不得写 00-workflow/（那是 A0 操作技能的写范围），不得改其他阶段的产物。',
    '',
    '## 6. 适用项目技能清单（§3.10）',
    '- 先读 <REPO_ROOT>/.cac/skills/project-index/SKILL.md；按槽位与 US 模块/变更类型加载命中的 project-* 技能（每个任务最多 3 个，超出按 priority 截断并记 skills_skipped[]）',
    '- 缺失的 project-* 技能不是阻断项，但必须按 evidence-gap 降级留痕：不得把它当作「符合项目惯例」的证明',
    '',
    '## 7. 适用检查项',
    `机械检查（本 Workflow 的适配器会复算）：${checks.join(' / ')}`,
    '语义检查（你自己负责，需在产物里给理由）：内容真实性、归属判断是否成立、规则是否可判定',
    '',
    '## 8. 批次依赖与冲突',
    A.portfolio ? `- ART-04：${US_ROOT}/00-workflow/portfolio.yaml（含 PROVISIONAL claims）` : '- 单 US 模式，无批次依赖',
    '',
    '## 9. 本轮修订指令',
    revision
      ? `- ${revision.id}（第 ${revision.round} 轮，来自 ${revision.source}）：${revision.text}\n- 你必须逐条回应这些问题，不得缩小范围`
      : '- 无（本轮不是返工）',
    '',
    '## 10. 硬约束',
    '- 不改业务代码；不越界写文件；不派发子代理；不改全局状态',
    '- 事实源是 YAML，Markdown 是人读视图（由适配器 --render 生成，不手工写）',
    '- 无证据不得断言「无影响」；写 evidence_gap 四要素（what / why_static_insufficient / would_mislead / how_to_fill）',
    '- 需求只能来自 US 原文、明确规范或人工确认；代码现状不是需求（P1）',
    '- 返回必须含 skills_used[] / skills_skipped[]（项目技能加载留痕）',
    '',
    '## 11. 上下文预算',
    `- 图片：一次一张，单实例上限 ${A1_MAX_IMAGES} 张，读完一张立即落盘再读下一张`,
    `- 本次任务边界：只处理 ${taskId} 负责的内容；超出预算的登记 gaps[]，不得声称「下一轮再读」`,
    '',
    '## 12. 返回格式',
    '按 STAGE_SCHEMA 返回结构化摘要，≤15 行，不写散文。next 只是建议，不构成状态迁移。',
    '',
    '## 13. 本轮参数',
    `change_tier=${CHANGE_TIER}，产物 status=${ARTIFACT_STATUS}（G3 通过后才 final）`,
  ].join('\n')
}

async function runFetch({ force = false } = {}) {
  const argv = ['node', '<REPO_ROOT>/.cac/lib/fetch.mjs', '--us', US_ID, '--root', ROOT]
  if (SOURCE) argv.push('--source', SOURCE)
  if (force) argv.push('--force')
  return agent(
    [
      '你是 AWF 的确定性取数器执行者。你**不做任何判断**，只执行下面这条命令并原样返回它的 JSON 输出。',
      '',
      `命令：${argv.join(' ')}`,
      '',
      '纪律：不得修改命令、不得自己改用别的方式取数、不得补充改写或省略任何字段；ok=false 时照实返回 errors。',
      '',
      '返回 FETCH_SCHEMA。',
    ].join('\n'),
    { label: 'US 取数（确定性）', phase: 'A1 需求获取', schema: FETCH_SCHEMA },
  )
}

/** 确定性校验适配器（Workflow 不能自己读文件）。它不是第六个专业 Subagent。 */
async function runAdapter(spec) {
  const argv = ['node', '<REPO_ROOT>/.cac/lib/verify.mjs', '--us', US_ID, '--root', ROOT, '--stage', spec.stage]
  if (spec.applicable && spec.applicable.length > 0) argv.push('--applicable', spec.applicable.join(','))
  return agent(
    [
      '你是 AWF 的确定性校验适配器执行者。你**不做专业推理**，只执行下面这条命令并原样返回它的 JSON 输出。',
      '',
      `命令：${argv.join(' ')}`,
      '',
      '纪律：',
      '- 不得默认通过；命令退出码非 0 时照实返回 passed=false 与 failures',
      '- 不得用自己的判断改写、补充或省略任何 checks 条目',
      '- 不得修改任何文件',
      '- 报「无法判定」时原样返回，不要改判 PASS',
      '',
      '返回 VERIFY_SCHEMA。',
    ].join('\n'),
    { label: `校验 ${spec.stage}`, phase: spec.phase ?? '机械校验', schema: VERIFY_SCHEMA },
  )
}

/** 渲染人读视图（ART-26 等由适配器机械生成，不手工写）。 */
async function renderViews() {
  return agent(
    [
      '你是 AWF 的确定性视图渲染执行者。执行下面命令，把可从事实源生成的人读视图写入磁盘，并原样返回 JSON：',
      '',
      `命令：node <REPO_ROOT>/.cac/lib/verify.mjs --us ${US_ID} --root ${ROOT} --render-all`,
      '',
      '纪律：不得改任何业务内容；不得写事实源；只允许视图渲染器自己写视图文件。',
    ].join('\n'),
    { label: '渲染人读视图（含 ART-26）', phase: '问题文档', schema: { type: 'object', properties: { rendered: { type: 'array', items: { type: 'string' } } } } },
  )
}

/** 派发前预算断言（§2.10 / C29）：先查预算再派发。 */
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

/** 记录一次派发到 ART-00.dispatches[]（每次 agent() 调用一条，返工/重试也计入）。 */
async function recordDispatch({ stage, role, purpose, instance, round = 1, inputRefs = [], writeScope = [], result = 'produced', runId = null }) {
  const argv = [
    'node', '<REPO_ROOT>/.cac/lib/dispatch.mjs', '--us', US_ID, '--root', ROOT,
    '--record', '--stage', stage, '--role', role, '--purpose', purpose,
    '--result', result,
  ]
  if (instance) argv.push('--instance', instance)
  argv.push('--round', String(round), '--input-ref', inputRefs.join(','), '--write-scope', writeScope.join(','))
  if (runId) argv.push('--run-id', runId)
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

async function preflight() {
  return agent(
    [
      '你是 AWF 的 Preflight 执行者。检查这个 US 是否具备开始 A1 的条件，**不补齐、不猜测**。',
      '',
      `US：${US_ID}，产物根：${US_ROOT}`,
      `人工提供的基线（args 原样）：${JSON.stringify(BASELINE)}`,
      '',
      '逐项检查并给 {id, passed, detail}：',
      '1. BASE-REPO  基线 repository 存在且含 base_commit（形如 org/repo@8f3a9c2）—— 它是唯一锚点',
      '2. BASE-GRAPH knowledge_graph 已登记：unavailable（图谱未建）或 commit 等于 base_commit / 满足 lag_policy',
      '3. BASE-CTX   platform_context（L0/L1 章节标识与 content_hash）已登记 —— 缺失则不得开始 A1（C12）',
      '4. BASE-DOCS  documentation 已登记（无规范文档则 docs: []；只有 ACTIVE 可引用）',
      '5. BASE-SKILLS skills 版本已登记（读自 plugin.json）',
      '6. BASE-RT    runtime_channels 已登记（R1 默认 on，R2–R4 未登记即 off，不影响 A1；**不得即席探测**）',
      '7. WT-HEAD    工作树存在且 head_commit == base_commit（每个 US 一棵工作树）',
      '',
      `用 \`node <REPO_ROOT>/.cac/lib/verify.mjs --us ${US_ID} --root ${ROOT} --manifest\` 读取现有 manifest（如存在）。`,
      '也可以运行 `node -e` 读文件，但不得写入任何文件。',
      '',
      'L0/L1 内容由人维护，A0 不检查它是否填完，也不替人补章节。',
      'ready=true 仅当 1–7 全通过。',
      '返回 PREFLIGHT_SCHEMA。',
    ].join('\n'),
    { label: 'Preflight', phase: 'Preflight', schema: PREFLIGHT_SCHEMA },
  )
}

// ── 4. 阶段派发 ──────────────────────────────────────────────────────────────

const A1_EXTRA = `\n\n## 取数已完成（不要重做）\n正文与附件已由确定性取数器 \`fetch.mjs\` 取回并落盘：\n- \`01-source/raw.md\` —— US 原文快照（**只读**，不得改写）\n- \`01-source/assets/\` —— 附件原件（**只读**，不得改写、不得重新下载）\n- \`01-source/source-package.yaml\` —— 已含 \`source{}\`、\`assets[]\`（id/path/type/size/sha256）与空的 \`blocks[]\`\n\n**你只做判断，不做取数**：不要重新下载附件、不要重写快照、不要改 assets[] 的 id 与 path。\n你补的是这些（\`pending_agent_completion\` 里列的同一份清单）：\n1. 逐张读图，为每个 \`type=image\` 的资产写 \`kind\` / \`parse_status\` / \`text\`（逐字照录）/ \`description\`（客观描述）/ \`backend_signals\` / \`confidence\` / \`missing_parts\`\n2. 划分 \`blocks[]\` 内容块并判定每个块的 \`scope\`（backend/shared/frontend/out_of_scope/unknown）；图内后端信号必须单独成块\n3. 写 \`excluded[]\`（frontend / out_of_scope 必须给理由）\n4. 登记 \`gaps[]\`：缺什么、为什么静态不够、会导致什么误判、建议怎么补；\`blocking: true\` 表示**阻断 G1**，不是阻断 Workflow；继续落盘，不要停下来问人\n5. 全部补完后**删除 \`pending_agent_completion\` 字段**——它代表「本阶段未完成」\n\n未读到/读不出的图片：写 \`parse_status\` + \`missing_parts\` + \`GAP\`，继续，不要 BLOCKED。`

/**
 * 派发 A1。图片超过 30 张时由 WF1 拆分不重叠附件集合：并行实例数 ≤4；
 * 超过 120 张不再拆实例、改为分批串行；未覆盖图片登记 GAP。
 * A1 不能自行续派，也不能声称「下一轮再读」。
 */
async function dispatchA1({ assetsTotal, revision }) {
  const total = Number(assetsTotal ?? 0)
  let shards = Math.max(1, Math.ceil(total / A1_MAX_IMAGES))
  // 并行实例 ≤4；>120 张时不再拆新实例（改为该实例分批串行，4 次是预算上限）
  if (total > A1_SERIAL_THRESHOLD) shards = Math.min(4, shards)
  const capped = Math.min(shards, DISPATCH_BUDGET.A1)
  // 多个分片需要 1 次 A1 专业归并（计入 A1 预算），因此分片实例最多 3 个
  const maxShards = capped > 1 ? Math.min(capped, DISPATCH_BUDGET.A1 - 1) : 1
  const count = Math.max(1, maxShards)
  const tasks = []
  for (let i = 0; i < count; i += 1) {
    const taskId = `wf1-a1-${String(i + 1).padStart(3, '0')}`
    const scope = count === 1 ? ['01-source/source-package.yaml'] : [`01-source/shards/${taskId}.yaml`]
    tasks.push({ taskId, scope, shard: count === 1 ? null : `${i + 1}/${count}` })
  }

  async function callA1(t, purpose = 'produce') {
    const budget = await checkBudget({ stage: 'A1', role: 'A1', purpose })
    if (budget && budget.allowed === false) return { skipped: true, reasons: budget.reasons ?? [] }
    const prompt = assemblePrompt({
      stage: 'A1',
      taskId: t.taskId,
      instance: t.shard,
      writeScope: t.scope,
      inputs: [],
      skills: ['cac-requirement-fetch', 'cac-doc-writing'],
      checks: ['C13', 'C14'],
      revision,
    }) + A1_EXTRA +
      (t.shard
        ? `\n\n## 分片约束\n你只负责第 ${t.shard} 份附件集合。**只写** 01-source/shards/${t.taskId}.yaml（识读卡 + 你负责的那部分 blocks），\n**不得写** source-package.yaml（由 A1 归并实例统一合并），不得改 raw.md 与 assets/。\n不得读其他分片的附件，不得声称「下一轮再读」。未覆盖的附件登记 gaps[]。`
        : '') +
      (total > A1_MAX_IMAGES
        ? `\n\n## 图片预算与分批\n单实例如图超过 ${A1_MAX_IMAGES} 张时按「正文直接引用 → 流程图/原型/表格 → 装饰图」排序分批处理；超过 ${A1_SERIAL_THRESHOLD} 张时不在本实例继续新读，未读部分必须登记 gaps[]（不得因超预算整体跳过）。`
        : '')
    const r = await agent(prompt, { label: `A1 ${t.shard ?? '取回与识读'}`, phase: 'A1 需求获取', schema: STAGE_SCHEMA })
    await recordDispatch({
      stage: 'A1', role: 'A1', purpose,
      instance: t.shard ?? 'main',
      round: revision?.round ?? 1,
      inputRefs: ['ART-10'],
      writeScope: t.scope,
      result: r ? 'produced' : 'null',
    })
    return r
  }

  const results = await parallel(tasks.map((t) => () => callA1(t)))
  const retried = []
  for (let i = 0; i < results.length; i += 1) {
    const r = results[i]
    if (r && !r.skipped) { retried.push(r); continue }
    if (r && r.skipped) { retried.push(null); continue }
    const again = await callA1({ ...tasks[i], taskId: `${tasks[i].taskId}-retry` })
    retried.push(again && !again.skipped ? again : null)
  }
  // 每个分片空返回重试一次（同输入最多重试 1 次，两次都空则 BLOCKED）
  const ok = retried.filter(Boolean)
  const failedTasks = tasks.filter((_, i) => !retried[i]).map((t) => t.taskId)
  return { results: ok, failedTasks, shards: tasks.length }
}

/** 多个 A1 分片返回后：A1 做必要的专业归并（A1 预算内，不额外增派其他角色）。 */
async function mergeA1Shards(results, failedTasks) {
  if (results.length <= 1 && failedTasks.length === 0) return results[0] ?? null
  const budget = await checkBudget({ stage: 'A1', role: 'A1', purpose: 'produce' })
  if (budget && budget.allowed === false) return results[0] ?? null
  const r = await agent(
    [
      '你是 AWF 的 A1 归并实例。多个 A1 分片各自写了识读卡，现在做**专业归并**：',
      '',
      `分片返回：${JSON.stringify(results.map((x) => ({ taskId: x.taskId, files: x.files, assets_total: x.assets_total, assets_parsed: x.assets_parsed, blocked: x.blocked })))}`,
      failedTasks.length > 0 ? `未产出的分片：${failedTasks.join(', ')}（必须登记 GAP，不得当作已完成）` : '全部分片均已产出',
      '',
      `输入：${US_ROOT}/01-source/shards/*.yaml`,
      `输出（唯一写范围）：${US_ROOT}/01-source/source-package.yaml`,
      '',
      '要求：',
      '- 合并识读卡，保留每张图的 text（逐字照录）与 description（客观描述），不得改写或概括 text',
      '- 图内后端信号（接口路径/字段名/枚举值/错误码/状态机）必须单独成块并归 backend 或 shared',
      '- 内容块 ID 不得复用或改义；追加只能接续编号',
      '- 未覆盖的附件登记 gaps[]（blocking 表示阻断 G1，不是阻断 WF1）',
      '- 你不做需求解释（那是 A2），不判技术影响（那是 A3）',
      '',
      '返回 STAGE_SCHEMA。',
    ].join('\n'),
    { label: 'A1 专业归并', phase: 'A1 需求获取', schema: STAGE_SCHEMA },
  )
  await recordDispatch({
    stage: 'A1', role: 'A1', purpose: 'produce', instance: 'merge',
    inputRefs: ['ART-10'], writeScope: ['01-source/source-package.yaml'], result: r ? 'produced' : 'null',
  })
  return r ?? null
}

async function dispatchA2({ revision, answers }) {
  const budget = await checkBudget({ stage: 'A2', role: 'A2', purpose: revision ? 'revise' : 'produce' })
  if (budget && budget.allowed === false) return null
  const inputs = [
    '01-source/source-package.yaml（ART-10，冻结版本，含 backend_scope 段）',
    '01-source/raw.md（只读快照，仅作为来源核对）',
  ]
  const extra = answers
    ? [
        '',
        '## 人工答复（A0 已记录，恢复本轮；来自 G1 的 ART-26 回收）',
        JSON.stringify(answers, null, 2),
        '',
        '把答复转成规则、AC 或 DEC：确认项改 decision_status=confirmed 且 source.type=human；',
        '仍未决的保持 pending 并列入待定清单（deferred[] 必须有 owner 与 due）。你不得自行确认推断项。',
        '生成新版本 A2-00N（版本 +1），旧版本标 SUPERSEDED，不得原地覆盖；ART-20 与 ART-25 同属 A2 bundle、版本相同。',
      ].join('\n')
    : ''
  const scope = ['02-requirement/requirement-package.yaml', '02-requirement/acceptance-criteria.yaml']
  const r = await agent(
    assemblePrompt({
      stage: 'A2',
      taskId: 'wf1-a2-001',
      writeScope: scope,
      inputs,
      skills: ['cac-doc-writing', 'cac-legacy-saas'],
      checks: ['C01', 'C02', 'C19', 'C26'],
      revision,
    }) +
      '\n\n## V6 产物要求\n- 产出 ART-20 requirement-package.yaml：rules[]、decisions[]、deferred[]、open_questions[]（含 owner / consequence_if_unanswered / suggested_options）、conflicts[]、baseline_behavior[]、scope_errors[]\n- 产出独立 ART-25 acceptance-criteria.yaml：全部 AC（id / rule_ids / title / level / preconditions[] / steps[] / then[]{assertion_kind, target, expected} / automatable / test_hint{class,method,framework} / non_automatable_reason / manual_verification / uncertainty）\n- 不要写 acceptance_criteria 到 ART-20；不要写 Markdown 视图（ART-21/ART-26 由适配器渲染）\n- 不确定项一律落盘成 OQ/CONFLICT/deferred，不要停下来问人' +
      extra,
    { label: 'A2 需求结构化', phase: 'A2 需求结构化', schema: STAGE_SCHEMA },
  )
  await recordDispatch({
    stage: 'A2', role: 'A2', purpose: revision ? 'revise' : 'produce', instance: 'main',
    round: revision?.round ?? 1, inputRefs: ['ART-10'], writeScope: scope, result: r ? 'produced' : 'null',
  })
  return r ?? null
}

// ── 5. 主流程 ────────────────────────────────────────────────────────────────

const log = []
const push = (entry) => log.push(entry)

if (DRY_RUN) {
  const pre = await preflight()
  return {
    status: 'stopped',
    stop: 'dry_run',
    usId: US_ID,
    preflight: pre,
    next: pre?.ready ? '去掉 dryRun 后重新执行以开始 A1' : '按 preflight.failures 补齐人工基线',
  }
}

const pre = await preflight()
push({ stage: 'A0', phase: 'Preflight', detail: pre ? `ready=${pre.ready}，state=${pre.state}` : 'Preflight 返回空' })
if (!pre) return { status: 'error', error: 'Preflight 返回空，未做任何推进', log }
if (!pre.ready) {
  return {
    status: 'stopped',
    stop: 'BLOCKED',
    usId: US_ID,
    state: 'BLOCKED',
    reason: 'Preflight 未通过：base_commit 未定或工作树缺失。A0 不猜基线。',
    failures: pre.failures,
    stateAfterSuggested: 'BLOCKED',
    next: '由人确认 base_commit 与工作树后，用 cac-start 重新登记，再执行本 Workflow',
    log,
  }
}

// ── A1 ──
let actions = 0
let a1 = null
if (RESUME_FROM !== 'A2') {
  actions += 1
  const revision = A.revision ?? null
  const fetched = await runFetch({ force: A.forceFetch === true })
  if (!fetched) return { status: 'error', error: 'A1 取数器返回空（模型未返回结构化结果），未做任何推进', log }
  push({
    stage: 'A1',
    phase: 'A1 取数',
    detail: fetched.ok
      ? `provider=${fetched.provider}，附件 ${fetched.assets_total} 个，快照 r${fetched.version ?? '?'}${fetched.unchanged ? '（内容未变，未产生新版本）' : ''}`
      : `取数失败：${(fetched.errors ?? []).join('；')}`,
  })
  if (!fetched.ok) {
    return {
      status: 'stopped',
      stop: 'BLOCKED',
      usId: US_ID,
      state: 'BLOCKED',
      reason: 'A1 取数失败：取不到 US 正文或附件。取数是确定性步骤，失败即停，不用空快照顶替。',
      failures: fetched.errors ?? [],
      stateAfterSuggested: 'BLOCKED',
      next: '确认配置根 fetch.source 或本轮 args.source 指向正确的取数源；或开通平台权限后重跑',
      log,
    }
  }

  const first = await dispatchA1({ assetsTotal: Number(fetched.assets_total ?? 0), revision })
  if (first.failedTasks.length > 0) {
    return {
      status: 'stopped',
      stop: 'BLOCKED',
      usId: US_ID,
      state: 'BLOCKED',
      reason: `A1 分片 ${first.failedTasks.join(', ')} 连续两次返回空：按未产出处理，不按成功推进`,
      stateAfterSuggested: 'BLOCKED',
      next: 'A0 组织补料或重试；恢复点 A1_RUNNING',
      log,
    }
  }
  a1 = await mergeA1Shards(first.results, first.failedTasks)
  if (!a1) return { status: 'error', error: 'A1 归并返回空，未做任何推进', log }
  push({ stage: 'A1', phase: 'A1 需求获取', detail: `bundle=${a1.bundleId} v${a1.version}，附件 ${a1.assets_parsed ?? '?'}/${a1.assets_total ?? '?'} 已识读` })

  if (actions >= MAX_ACTIONS) {
    return { status: 'max_actions', usId: US_ID, state: 'A1_RUNNING', cursor: { stage: 'A1', done: true }, next: '再次执行本 Workflow 继续', log }
  }

  const v1 = await runAdapter({ stage: 'A1' })
  push({ stage: 'A1', phase: 'A1 机械校验', detail: v1 ? `passed=${v1.passed}；${(v1.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空' })
  if (!v1) return { status: 'error', error: 'A1 校验适配器返回空', log }
  if (!v1.passed) {
    return {
      status: 'stopped',
      stop: 'NEED_REWORK',
      usId: US_ID,
      state: 'A1_RUNNING',
      reason: 'C13/C14 未通过：内容被静默丢弃、图内后端信号丢失或来源不可追溯',
      failures: v1.failures,
      pendingHuman: v1.pendingHuman ?? [],
      stateAfterSuggested: 'A1_RUNNING',
      next: 'WF1 内部返工 A1（不跨 Workflow）；若缺料无法补齐则 A0 组织补料',
      log,
    }
  }
  // V6：A1 的 gaps（包括 blocking: true）不是停点——继续到 A2，问题由 ART-26 带到 G1
}

// ── A2 ──
actions += 1
if (actions > MAX_ACTIONS) {
  return { status: 'max_actions', usId: US_ID, state: 'A2_RUNNING', cursor: { stage: 'A2' }, next: '再次执行本 Workflow 继续', log }
}

const a2 = await dispatchA2({ revision: A.revision ?? null, answers: ANSWERS })
if (!a2) {
  return {
    status: 'stopped',
    stop: 'BLOCKED',
    usId: US_ID,
    state: 'BLOCKED',
    reason: 'A2 连续返回空：按未产出处理',
    stateAfterSuggested: 'BLOCKED',
    next: 'A0 协调恢复；恢复点 A2_RUNNING',
    log,
  }
}
push({ stage: 'A2', phase: 'A2 需求结构化', detail: `bundle=${a2.bundleId} v${a2.version}` })

const v2 = await runAdapter({ stage: 'A2' })
push({ stage: 'A2', phase: 'A2 机械校验', detail: v2 ? `passed=${v2.passed}；${(v2.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空' })
if (!v2) return { status: 'error', error: 'A2 校验适配器返回空', log }

if (!v2.passed) {
  return {
    status: 'stopped',
    stop: 'NEED_REWORK',
    usId: US_ID,
    state: 'A2_RUNNING',
    reason: 'C01/C02/C19/C26 未通过：规则无 AC 覆盖、推断被当成已确认需求或 AC 不可断言',
    failures: v2.failures,
    pendingHuman: v2.pendingHuman ?? [],
    stateAfterSuggested: 'A2_RUNNING',
    next: 'WF1 内部返工 A2；范围归属错误则回 A1_RUNNING（T5）',
    log,
  }
}

if ((a2.scope_errors ?? []).length > 0) {
  return {
    status: 'stopped',
    stop: 'NEED_REWORK',
    usId: US_ID,
    state: 'A1_RUNNING',
    reason: `A2 上报范围归属错误：${a2.scope_errors.join('；')}`,
    stateAfterSuggested: 'A1_RUNNING',
    next: 'WF1 定向重派 A1 修正归属；A2 不得自行改 01-source',
    log,
  }
}

// ── 渲染 ART-26 问题文档（机械投影），然后唯一出口 WAITING_G1 ──
const rendered = await renderViews()
push({ stage: 'A2', phase: '问题文档', detail: rendered ? `已渲染：${(rendered.rendered ?? []).join(', ')}` : '渲染器返回空' })

return {
  status: 'stopped',
  stop: 'WAITING_G1',
  usId: US_ID,
  state: 'WAITING_G1',
  reason: 'A1/A2 通过机械校验，ART-26 问题文档已渲染；需求与 AC 待 G1 人工确认（A1/A2 中途不停点）',
  artifacts: {
    a1: a1 ? { bundleId: a1.bundleId, version: a1.version } : null,
    a2: { bundleId: a2.bundleId, version: a2.version },
    art26: '02-requirement/open-questions.md',
  },
  pendingHuman: v2.pendingHuman ?? [],
  stateAfterSuggested: 'WAITING_G1',
  next: 'A0 加载 cac-gate 展示 G1 十一条阻断项、ART-26 问题文档与待决策项；回收答复到 ART-00.answers[] 并重渲染 ART-26；G1 APPROVED 后执行 B0（lib/baseline.mjs）再启动 WF2',
  log,
}
