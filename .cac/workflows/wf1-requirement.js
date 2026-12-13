export const meta = {
  name: 'awf-wf1',
  description: 'AWF WF1 · US 信息获取与澄清：Preflight → A1 取回并固化 US（可按附件集合并行分片）→ A2 澄清与结构化 → C13/C14/C01/C02 机械校验 → 澄清停点或 G1 停点。返回可恢复游标，不写全局状态。',
  whenToUse: '对一个新 US 开始需求获取与澄清时。用法：Workflow({name:"awf-wf1", args:{usId:"US-2026-001", runMode:"final", changeTier:"T1", baseline:{...}, maxActions:8}})。正文与附件由确定性取数器 fetch.mjs 按编号取回（纯 IO，不用模型），A1 只做读图与归属判断。澄清问题由 A0 向人提问后，用 args.answers 显式恢复；不得靠沉默推进。',
  phases: [
    { title: 'Preflight', detail: '确定性校验适配器检查 base_commit、工作树 head==base、随基线推导的知识层与运行时通道' },
    { title: 'A1 需求获取', detail: 'etp-requirement-collector 取回正文/附件/图片，逐张识读，按内容块判前后端归属' },
    { title: 'A1 机械校验', detail: 'C13 / C14：内容块归属、图内后端信号、来源与附件可追溯' },
    { title: 'A2 需求澄清', detail: 'etp-requirement-analyst 产出规则、AC、OQ、DEC、存量行为与冲突' },
    { title: 'A2 机械校验', detail: 'C01 / C02 + 迁移前 sweep：AC 覆盖、推断不得当需求、版本一致' },
    { title: '停点', detail: '返回 NEED_HUMAN（澄清）/ WAITING_G1 / DRAFT_READY / BLOCKED / MAX_ACTIONS' },
  ],
}

// ─────────────────────────────────────────────────────────────────────────────
// WF1 · US 信息获取与澄清
//
// 平台事实决定的硬约束：
//   - Workflow 无文件系统、无网络   → 文件与规则检查一律交给确定性校验适配器（agent）
//   - Workflow 不能阻塞等人         → 澄清与 G1 都是停点：返回事件，A0 与人沟通后显式恢复
//   - 子代理不能再派发               → A1/A2 互不调用，多个 A1 实例只能由本 Workflow 派发
//   - 子代理无记忆                   → 每次派发重新装配 12 项上下文
//   - 子代理可能返回 null            → 同输入最多重试一次，两次都空则停点交 A0
//   - 单次调用有动作上限             → maxActions 默认 8、上限 20，预算不足返回游标
//   - 全局状态只有一个写入口         → 本脚本只「提议」状态，不写 workflow-manifest.yaml
//
// 本脚本不做专业推理：不解释业务规则、不判断影响是否真实、不选技术方案。
// 机械校验由适配器完成；语义质量由 A2 自己负责，专业正确性由 A5 与人负责。
// ─────────────────────────────────────────────────────────────────────────────

// ── 0. 入参归一化 ────────────────────────────────────────────────────────────

const A = args && typeof args === 'object' ? args : {}
const US_ID = typeof A.usId === 'string' ? A.usId.trim() : ''
if (!US_ID) {
  return { status: 'error', error: '缺少 args.usId。用法：Workflow({name:"awf-wf1", args:{usId:"US-2026-001", runMode:"final"}})' }
}

const RUN_MODES = ['draft', 'final']
const RUN_MODE = RUN_MODES.includes(A.runMode) ? A.runMode : null
if (!RUN_MODE) {
  return { status: 'error', error: 'run_mode 必须显式给出：draft | final。它决定是否进入 G1，缺失不得默认。' }
}

const CHANGE_TIERS = ['T0', 'T1', 'T2']
const CHANGE_TIER = CHANGE_TIERS.includes(A.changeTier) ? A.changeTier : 'T1'
const ROOT = typeof A.root === 'string' ? A.root : 'docs/awf'
const MAX_ACTIONS = typeof A.maxActions === 'number' && A.maxActions > 0 ? Math.min(Math.floor(A.maxActions), 20) : 8
const MIN_BUDGET_LEFT = 50000
const ANSWERS = A.answers && typeof A.answers === 'object' ? A.answers : null
const RESUME_FROM = typeof A.resumeFrom === 'string' ? A.resumeFrom : null
const DRY_RUN = A.dryRun === true

/** draft 下产物全 draft 且禁交付；final 下 G1 必须通过。 */
const ARTIFACT_STATUS = RUN_MODE === 'final' ? 'final' : 'draft'

const US_ROOT = `${ROOT}/${US_ID}`
const BASELINE = A.baseline && typeof A.baseline === 'object' ? A.baseline : null
/** 取数源覆盖（本地路径或 http URL）。不传则由配置根 fetch.source 决定。 */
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
    next: { type: 'string' },
  },
}

/** VERIFY_SCHEMA：机械校验结果，不是专业正确性证明，也不是审批结论。 */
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

/**
 * FETCH_SCHEMA：确定性取数器的输出。
 * 它证明「取回」这件事已经发生且可复算，**不证明**内容被正确理解（那是 A1 的判断）。
 */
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

// ── 2. 上下文装配（每次派发必须齐全的 12 项）──────────────────────────────────

/**
 * @param {{stage:string, taskId:string, instance?:string, writeScope:string[], inputs:string[], skills:string[], checks:string[], revision?:object|null}} spec
 */
function assemblePrompt(spec) {
  const { stage, taskId, instance = null, writeScope, inputs, skills, checks, revision = null } = spec
  return [
    `你是 AWF 的 ${stage} 专业子代理。本任务 ID：${taskId}${instance ? `（实例 ${instance}）` : ''}`,
    `本 US 编号：${US_ID}`,
    '',
    '## 1. 角色与边界',
    `你只做 ${stage} 的专业工作，产出本阶段产物与结构化摘要。你不能派发其他子代理、不能改全局状态、不能决定返工路径。`,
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
    '## 6. 适用检查项',
    `机械检查（本 Workflow 的适配器会复算）：${checks.join(' / ')}`,
    '语义检查（你自己负责，需在产物里给理由）：内容真实性、归属判断是否成立、规则是否可判定',
    '',
    '## 7. 批次依赖与冲突',
    A.portfolio ? `- ART-04：${US_ROOT}/00-workflow/portfolio.yaml（含 PROVISIONAL claims）` : '- 单 US 模式，无批次依赖',
    '',
    '## 8. 本轮修订指令',
    revision
      ? `- ${revision.id}（第 ${revision.round} 轮，来自 ${revision.source}）：${revision.text}\n- 你必须逐条回应这些问题，不得缩小范围`
      : '- 无（本轮不是返工）',
    '',
    '## 9. 硬约束',
    '- 不改业务代码；不越界写文件；不派发子代理；不改全局状态',
    '- 事实源是 YAML，Markdown 是渲染件；渲染件头部必须写 source_hash = 事实源 content_hash',
    '- 无证据不得断言「无影响」；写 evidence_gap 四要素（what / why_static_insufficient / would_mislead / how_to_fill）',
    '- 需求只能来自 US 原文、明确规范或人工确认；代码现状不是需求（P1）',
    '',
    '## 10. 上下文预算',
    `- 图片：一次一张，单实例上限 30 张，读完一张立即落盘再读下一张`,
    `- 本次任务边界：只处理 ${taskId} 负责的内容；超出预算的登记 gaps[]，不得声称「下一轮再读」`,
    '',
    '## 11. 返回格式',
    '按 STAGE_SCHEMA 返回结构化摘要，≤15 行，不写散文。next 只是建议，不构成状态迁移。',
    '',
    '## 12. 运行模式',
    `run_mode=${RUN_MODE}，change_tier=${CHANGE_TIER}，产物 status=${ARTIFACT_STATUS}`,
    RUN_MODE === 'draft' ? '（draft：产物不可交付，报告首行必须带 DRAFT 横幅）' : '（final：全部阻断项必须清零）',
  ].join('\n')
}

/**
 * 派发确定性取数器。
 *
 * 「按 US 编号取回正文与附件、固化快照、算哈希」没有任何判断成分，是纯 IO，
 * 因此交给 `.cac/lib/fetch.mjs` 而不是交给模型：同样的输入必然得到同样的快照
 * 与同样的哈希，重跑幂等，asset 编号可复算。模型只做需要判断的部分（读图与归属）。
 */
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
      '纪律：',
      '- 不得修改命令，不得自己改用别的方式取数',
      '- 不得补充、改写或省略返回 JSON 的任何字段',
      '- ok=false 时照实返回 errors，不要「想办法让它成功」',
      '- 退出码 2 表示参数或基线缺失，必须原样上报交 A0 处理',
      '',
      '返回 FETCH_SCHEMA。',
    ].join('\n'),
    { label: 'US 取数（确定性）', phase: 'A1 需求获取', schema: FETCH_SCHEMA },
  )
}

// ── 3. 确定性校验适配器调用（Workflow 不能自己读文件）─────────────────────────

/**
 * 派发校验适配器。它不是第六个专业 Subagent，也不做专业推理。
 * @param {{stage:string, applicable?:string[], extra?:string}} spec
 */
async function runAdapter(spec) {
  const args_ = [
    'node', '<REPO_ROOT>/.cac/lib/verify.mjs',
    '--us', US_ID,
    '--root', ROOT,
    '--stage', spec.stage,
    '--run-mode', RUN_MODE,
  ]
  if (spec.applicable && spec.applicable.length > 0) args_.push('--applicable', spec.applicable.join(','))
  return agent(
    [
      '你是 AWF 的确定性校验适配器执行者。你**不做专业推理**，只执行下面这条命令并原样返回它的 JSON 输出。',
      '',
      `命令：${args_.join(' ')}`,
      '',
      '纪律：',
      '- 不得默认通过；命令退出码非 0 时照实返回 passed=false 与 failures',
      '- 不得用自己的判断改写、补充或省略任何 checks 条目',
      '- 不得修改任何文件',
      '- 命令报「无法判定」时原样返回，不要改判 PASS',
      '',
      '返回 VERIFY_SCHEMA。',
    ].join('\n'),
    { label: `校验 ${spec.stage}`, phase: spec.phase ?? '机械校验', schema: VERIFY_SCHEMA },
  )
}

/** Preflight：base_commit、工作树、随基线推导的知识层与通道。缺失即停，不猜测补齐（PREFLIGHT_SCHEMA）。 */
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
      '2. BASE-GRAPH knowledge_graph 已登记：unavailable（图谱未建）或 commit 等于 base_commit',
      '3. BASE-CTX   platform_context（L0/L1 章节标识与 content_hash）已登记 —— 缺失则不得开始 A1（C12）',
      '4. BASE-DOCS  documentation 已登记（无规范文档则 docs: []）',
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

/**
 * 派发 A1。
 *
 * 两段，职责分明：
 *   1. **取数与固化（代码）**：fetch.mjs 按 US 编号取回正文与附件、写快照、算哈希、
 *      分配 ASSET 编号、产出 ART-10 骨架。纯 IO、无判断、幂等可复算。
 *   2. **识读与归属（子代理）**：读图、text/description 分离、划内容块、判前后端归属、
 *      登记缺口。这些必须判断，所以留给人格化的 A1。
 *
 * 图片超过 30 张时按不重叠附件集合拆分多个并行实例。A1 不能自行续派，
 * 也不能声称「下一轮再读」。
 */
async function dispatchA1({ assetsTotal, revision }) {
  const shards = Math.max(1, Math.ceil(assetsTotal / 30))
  const tasks = []
  for (let i = 0; i < shards; i += 1) {
    const taskId = `wf1-a1-${String(i + 1).padStart(3, '0')}`
    // 取数已由 fetch.mjs 完成：分片只写自己的识读卡，绝不写快照与 assets（只读）
    const scope = shards === 1
      ? ['01-source/source-package.yaml']
      : [`01-source/shards/${taskId}.yaml`]
    tasks.push({ taskId, scope, shard: shards === 1 ? null : `${i + 1}/${shards}` })
  }

  const results = await parallel(
    tasks.map((t) => () =>
      agent(
        assemblePrompt({
          stage: 'A1',
          taskId: t.taskId,
          instance: t.shard,
          writeScope: t.scope,
          inputs: [],
          skills: ['cac-requirement-fetch', 'cac-doc-writing'],
          checks: ['C13', 'C14'],
          revision,
        }) +
          `\n\n## 取数已完成（不要重做）\n正文与附件已由确定性取数器 `fetch.mjs` 取回并落盘：\n- `01-source/raw.md` —— US 原文快照（**只读**，不得改写）\n- `01-source/assets/` —— 附件原件（**只读**，不得改写、不得重新下载）\n- `01-source/source-package.yaml` —— 已含 `source{}`、`assets[]`（id/path/type/size/sha256）与空的 `blocks[]`\n\n**你只做判断，不做取数**：不要重新下载附件、不要重写快照、不要改 assets[] 的 id 与 path。\n你补的是这些（`pending_agent_completion` 里列的同一份清单）：\n1. 逐张读图，为每个 `type=image` 的资产写 `kind` / `parse_status` / `text` / `description` / `confidence`\n2. 从图与正文中提取 `backend_signals`，并填 `related_blocks`\n3. 划分 `blocks[]` 内容块并判定每个块的 `scope` 与 `location`\n4. 写 `excluded[]`（frontend / out_of_scope 必须给理由）\n5. 登记 `gaps[]`\n6. 全部补完后**删除 `pending_agent_completion` 字段**——它代表「本阶段未完成」\n\n取不到同一份原文时不要自己找：直接上报，由 A0 处理取数源配置。` +
          (t.shard
            ? `\n\n## 分片约束\n你只负责第 ${t.shard} 份附件集合。**只写** 01-source/shards/${t.taskId}.yaml（识读卡 + 你负责的那部分 blocks），\n**不得写** source-package.yaml（由归并实例统一合并），不得改 raw.md 与 assets/。\n不得读其他分片的附件，不得声称「下一轮再读」。未覆盖的附件登记 gaps[]。`
            : ''),
        { label: `A1 ${t.shard ?? '取回与识读'}`, phase: 'A1 需求获取', schema: STAGE_SCHEMA },
      ),
    ),
  )

  // null 按未产出处理，重试一次
  const retried = []
  for (let i = 0; i < results.length; i += 1) {
    if (results[i]) {
      retried.push(results[i])
      continue
    }
    const t = tasks[i]
    const again = await agent(
      assemblePrompt({
        stage: 'A1',
        taskId: `${t.taskId}-retry`,
        instance: t.shard,
        writeScope: t.scope,
        inputs: [],
        skills: ['cac-requirement-fetch', 'cac-doc-writing'],
        checks: ['C13', 'C14'],
        revision,
      }) + `\n\n## 取数已完成（不要重做）\n正文与附件已由确定性取数器 `fetch.mjs` 取回并落盘：\n- `01-source/raw.md` —— US 原文快照（**只读**，不得改写）\n- `01-source/assets/` —— 附件原件（**只读**，不得改写、不得重新下载）\n- `01-source/source-package.yaml` —— 已含 `source{}`、`assets[]`（id/path/type/size/sha256）与空的 `blocks[]`\n\n**你只做判断，不做取数**：不要重新下载附件、不要重写快照、不要改 assets[] 的 id 与 path。\n你补的是这些（`pending_agent_completion` 里列的同一份清单）：\n1. 逐张读图，为每个 `type=image` 的资产写 `kind` / `parse_status` / `text` / `description` / `confidence`\n2. 从图与正文中提取 `backend_signals`，并填 `related_blocks`\n3. 划分 `blocks[]` 内容块并判定每个块的 `scope` 与 `location`\n4. 写 `excluded[]`（frontend / out_of_scope 必须给理由）\n5. 登记 `gaps[]`\n6. 全部补完后**删除 `pending_agent_completion` 字段**——它代表「本阶段未完成」\n\n取不到同一份原文时不要自己找：直接上报，由 A0 处理取数源配置。`,
      { label: `A1 ${t.shard ?? ''} 重试`, phase: 'A1 需求获取', schema: STAGE_SCHEMA },
    )
    retried.push(again)
  }

  const ok = retried.filter(Boolean)
  const failedTasks = tasks.filter((_, i) => !retried[i]).map((t) => t.taskId)
  return { results: ok, failedTasks, shards: tasks.length }
}

/** 多个 A1 分片返回后：检测重复与缺失，必要时派发同角色汇总实例。 */
async function mergeA1Shards(results, failedTasks) {
  if (results.length <= 1 && failedTasks.length === 0) return results[0] ?? null
  return agent(
    [
      '你是 AWF 的 A1 汇总实例（同角色）。多个 A1 分片各自写了识读卡，现在做**专业归并**：',
      '',
      `分片返回：${JSON.stringify(results.map((r) => ({ taskId: r.taskId, files: r.files, assets_total: r.assets_total, assets_parsed: r.assets_parsed, blocked: r.blocked })))}`,
      failedTasks.length > 0 ? `未产出的分片：${failedTasks.join(', ')}（必须登记 GAP，不得当作已完成）` : '全部分片均已产出',
      '',
      `输入：${US_ROOT}/01-source/shards/*.yaml`,
      `输出（唯一写范围）：${US_ROOT}/01-source/source-package.yaml`,
      '',
      '要求：',
      '- 合并识读卡，保留每张图的 text（逐字照录）与 description（客观描述），不得改写或概括 text',
      '- 图内后端信号（接口路径/字段名/枚举值/错误码/状态机）必须单独成块并归 backend 或 shared',
      '- 内容块 ID 不得复用或改义；追加只能接续编号',
      '- 未覆盖的附件登记 gaps[]，写清缺什么、影响哪些块',
      '- 你不做需求解释（那是 A2），不判技术影响（那是 A3）',
      '',
      '返回 STAGE_SCHEMA。',
    ].join('\n'),
    { label: 'A1 专业归并', phase: 'A1 需求获取', schema: STAGE_SCHEMA },
  )
}

async function dispatchA2({ revision, answers }) {
  const inputs = ['01-source/source-package.yaml（ART-10，冻结版本，含 backend_scope 段）']
  const extra = answers
    ? [
        '',
        '## 人工答复（A0 已记录，恢复本轮）',
        JSON.stringify(answers, null, 2),
        '',
        '把答复转成规则、AC 或 DEC：确认项改 decision_status=confirmed 且 source.type=human；',
        '仍未决的保持 pending 并列入待定清单。你不得自行确认推断项。',
        '生成新版本 A2-00N（版本 +1），旧版本标 SUPERSEDED，不得原地覆盖。',
      ].join('\n')
    : ''
  return agent(
    assemblePrompt({
      stage: 'A2',
      taskId: 'wf1-a2-001',
      writeScope: ['02-requirement/requirement-package.yaml', '02-requirement/requirement-clarification.md', '02-requirement/decision-log.yaml'],
      inputs,
      skills: ['cac-doc-writing', 'cac-legacy-saas'],
      checks: ['C01', 'C02'],
      revision,
    }) + extra,
    { label: 'A2 澄清与结构化', phase: 'A2 需求澄清', schema: STAGE_SCHEMA },
  )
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
    runMode: RUN_MODE,
    preflight: pre,
    next: pre?.ready ? '去掉 dryRun 后重新执行以开始 A1' : '按 preflight.failures 补齐人工基线',
  }
}

const pre = await preflight()
push({ stage: 'A0', phase: 'Preflight', detail: pre ? `ready=${pre.ready}，state=${pre.state}` : 'Preflight 返回空' })

if (!pre) {
  return { status: 'error', error: 'Preflight 返回空，未做任何推进', log }
}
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

  // ── A1 第一步：确定性取数（代码，不是模型）──
  // 取回正文/附件、写快照、算哈希、分配 ASSET 编号、产出 ART-10 骨架。
  // 这一步没有判断成分，交给代码才能保证幂等与可复算。
  const fetched = await runFetch({ force: A.forceFetch === true })
  if (!fetched) {
    return { status: 'error', error: 'A1 取数器返回空（模型未返回结构化结果），未做任何推进', log }
  }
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

  // ── A1 第二步：识读与归属（子代理，只做判断）──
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
  if (!a1) {
    return { status: 'error', error: 'A1 归并返回空，未做任何推进', log }
  }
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
  if ((a1.blocked ?? []).length > 0) {
    return {
      status: 'stopped',
      stop: 'BLOCKED',
      usId: US_ID,
      state: 'BLOCKED',
      reason: `A1 存在影响后端判断的获取缺口：${a1.blocked.join('；')}`,
      stateAfterSuggested: 'BLOCKED',
      next: 'A0 组织补料（图片/附件/权限）；恢复点 A1_RUNNING',
      log,
    }
  }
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
push({ stage: 'A2', phase: 'A2 需求澄清', detail: `bundle=${a2.bundleId} v${a2.version}` })

const v2 = await runAdapter({ stage: 'A2' })
push({ stage: 'A2', phase: 'A2 机械校验', detail: v2 ? `passed=${v2.passed}；${(v2.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空' })
if (!v2) return { status: 'error', error: 'A2 校验适配器返回空', log }

if (!v2.passed) {
  return {
    status: 'stopped',
    stop: 'NEED_REWORK',
    usId: US_ID,
    state: 'A2_RUNNING',
    reason: 'C01/C02 未通过：规则无 AC 覆盖，或推断被当成已确认需求',
    failures: v2.failures,
    pendingHuman: v2.pendingHuman ?? [],
    stateAfterSuggested: 'A2_RUNNING',
    next: 'WF1 内部返工 A2；范围归属错误则回 A1_RUNNING（T7）',
    log,
  }
}

// 范围归属错误：WF1 内部返工，不跨 Workflow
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

// ── 停点 ──
const openBlockingOq = (a2.open_questions ?? []).filter((q) => q.blocking === true && q.status === 'open')
const needHuman = [...(a2.needHuman ?? []), ...(a1?.needHuman ?? [])]

if (openBlockingOq.length > 0 || needHuman.length > 0) {
  return {
    status: 'stopped',
    stop: 'NEED_HUMAN',
    usId: US_ID,
    state: 'A2_RUNNING',
    orchestration: 'WF1_WAITING_HUMAN',
    reason: '存在阻断性待确认问题：WF1 不能阻塞等人，返回停点由 A0 向人提问',
    openQuestions: openBlockingOq,
    needHuman,
    pendingHuman: v2.pendingHuman ?? [],
    stateAfterSuggested: 'A2_RUNNING',
    next: 'A0 把 OQ 转成用户问题并记录真实答复；用 args.answers 显式恢复本 Workflow（未回复、超时、沉默均不等于通过）',
    log,
  }
}

if (RUN_MODE === 'draft') {
  return {
    status: 'stopped',
    stop: 'DRAFT_READY',
    usId: US_ID,
    state: 'A2_RUNNING',
    orchestration: 'WF1_WAITING_HUMAN',
    reason: 'draft 模式：只产生不可交付的草稿需求基线，不进 G1',
    artifacts: { a1: a1 ? { bundleId: a1.bundleId, version: a1.version } : null, a2: { bundleId: a2.bundleId, version: a2.version } },
    pendingHuman: v2.pendingHuman ?? [],
    stateAfterSuggested: 'A2_RUNNING',
    next: 'A0 启动 WF2（标记未评审）；需要可交付结果时改 runMode=final 重走 G1',
    log,
  }
}

return {
  status: 'stopped',
  stop: 'WAITING_G1',
  usId: US_ID,
  state: 'WAITING_G1',
  orchestration: 'WF1_WAITING_HUMAN',
  reason: 'A1/A2 通过机械校验，需求基线待 G1 人工确认',
  artifacts: { a1: a1 ? { bundleId: a1.bundleId, version: a1.version } : null, a2: { bundleId: a2.bundleId, version: a2.version } },
  pendingHuman: v2.pendingHuman ?? [],
  stateAfterSuggested: 'WAITING_G1',
  next: 'A0 加载 cac-gate 展示 G1 十条阻断项与待决策项；记录实名决定后由 A2 生成确认版本，再启动 WF2',
  log,
}
