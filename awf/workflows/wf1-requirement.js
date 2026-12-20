export const meta = {
  name: 'awf-wf1',
  description: 'AWF WF1 · US 信息获取与需求结构化：Preflight → fetch.mjs 取数固化 → A1 识读与归属（恒单实例，≤10 张图）→ A2 结构化并产出 ART-20（含 AC 契约）→ 机械校验 → 渲染 ART-26 → 停点 等待需求确认。A1/A2 执行期间不停点问人，缺失与疑问一律写进结构化字段，由 ART-26 到 G1 一次性回收。不写全局状态。',
  whenToUse: '对 US 开始需求获取与结构化时。用法：Workflow({name:"awf-wf1", args:{usId:"US-2026-001", changeTier:"标准", root:"docs/awf", maxActions:8}})。正文与附件由确定性取数器 fetch.mjs 取回；A1 只做识读与归属判断；所有疑问由适配器渲染成 ART-26，到 G1 由 A0 回收答案到 ART-00.answers[]。',
  phases: [
    { title: 'Preflight', detail: '确定性检查环境基线、工作树、知识层与配置根；缺失即停止，不猜测补齐' },
    { title: '取数固化', detail: 'fetch.mjs 确定性取回 US 正文与附件并固化只读快照、产出 ART-10 骨架（不是 Agent）' },
    { title: 'A1 需求获取', detail: 'A1 单实例逐张读图（≤10 张）、划分内容块判定归属、登记 gaps；不中途停点' },
    { title: 'A1 机械校验', detail: 'C13 / C14：内容块归属、图内后端信号单独成块、来源与附件可追溯' },
    { title: 'A2 需求结构化', detail: 'A2 单实例产出 ART-20（规则、AC 契约、决策、OQ、冲突、存量行为）；不中途停点' },
    { title: 'A2 机械校验', detail: 'C01 / C02 / C19 / C26 + 迁移前 sweep（C12 / C29 / C09）' },
    { title: '问题清单与停点', detail: '渲染 ART-26 后返回 等待需求确认；A1/A2 不停点问人' },
  ],
}

// ─────────────────────────────────────────────────────────────────────────────
// WF1 · US 信息获取与需求结构化
//
// 平台事实导致的硬约束：
//   - Workflow 无文件系统、无网络   → 文件与规则检查由确定性适配器执行
//   - Workflow 不能阻塞等人         → 唯一正常出口是 等待需求确认（人工门禁 G1）
//   - 子代理不能再派发               → A1/A2 互不调用，实例只能由本 Workflow 派发
//   - 子代理无记忆                   → 每次派发重新装配 13 项上下文
//   - 子代理可能返回 null            → 同输入最多重试一次（计预算），两次都空 → 阻塞
//   - 全局状态只有一个写入口         → 本脚本只提议状态，不写 workflow-manifest 的 status/approvals
//   - 只有 A1–A5 可被派发             → 校验/取数/渲染/派发记录由确定性 CLI 执行，不计入专业派发
// ─────────────────────────────────────────────────────────────────────────────

const A = args && typeof args === 'object' ? args : {}
const US_ID = typeof A.usId === 'string' ? A.usId.trim() : ''
if (!US_ID) {
  return { status: 'error', error: '缺少 args.usId。用法：Workflow({name:"awf-wf1", args:{usId:"US-2026-001"}})' }
}

const CHANGE_TIERS = ['轻量', '标准', '严格']
const CHANGE_TIER = CHANGE_TIERS.includes(A.changeTier) ? A.changeTier : '标准'
const ROOT = typeof A.root === 'string' ? A.root : 'docs/awf'
const MAX_ACTIONS = typeof A.maxActions === 'number' && A.maxActions > 0 ? Math.min(Math.floor(A.maxActions), 20) : 8
const MIN_BUDGET_LEFT = 50000
const ANSWERS = Array.isArray(A.answers) ? A.answers : null
const RESUME_FROM = typeof A.resumeFrom === 'string' ? A.resumeFrom : null
const REVISION = A.revision && typeof A.revision === 'object' ? A.revision : null
const DRY_RUN = A.dryRun === true
const FORCE_FETCH = A.forceFetch === true
const SOURCE = typeof A.source === 'string' && A.source.trim() !== '' ? A.source.trim() : null
const US_ROOT = `${ROOT}/${US_ID}`
const AWF = '<REPO_ROOT>/awf'
const ARTIFACT_STATUS = '草稿'

// 派发预算（§2.11.2）：A1 恒为 1，A2 恒为 1；单 US 总预算 20，返工/重试计入总量。
const DISPATCH_BUDGET = { A1: 1, A2: 1 }
const A1_MAX_IMAGES = 10
const LIMITS = { agent_null_retry: 1 }

// ── 1. 结构化输出 schema ─────────────────────────────────────────────────────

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
    open_questions: { type: 'array', items: { type: 'object' } },
    scope_errors: { type: 'array', items: { type: 'string' } },
    skills_used: { type: 'array', items: { type: 'string' } },
    skills_skipped: { type: 'array', items: { type: 'string' } },
    conclusion: { type: ['string', 'null'] },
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

const PREFLIGHT_SCHEMA = {
  type: 'object',
  required: ['ready', 'state', 'checks', 'failures'],
  properties: {
    ready: { type: 'boolean' },
    state: { type: 'string' },
    checks: { type: 'array', items: { type: 'object' } },
    failures: { type: 'array', items: { type: 'string' } },
    worktree: { type: ['string', 'null'] },
    modules: { type: 'array', items: { type: 'string' } },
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
    allowed: { type: 'boolean' },
    reasons: { type: 'array', items: { type: 'string' } },
    recorded: { type: 'boolean' },
    dispatch: { type: 'object' },
  },
}

const VIEW_SCHEMA = {
  type: 'object',
  required: ['view', 'markdown'],
  properties: { view: { type: 'string' }, markdown: { type: 'string' } },
}

// ── 2. 上下文装配（每次派发必须齐全的 13 项，§2.8）───────────────────────────

function assemblePrompt(spec) {
  const { stage, taskId, instance = null, writeScope, inputs, skills, checks, revision = null, extra = '' } = spec
  return [
    `你是 AWF 的 ${stage} 专业子代理。本任务 ID：${taskId}${instance ? `（实例 ${instance}）` : ''}`,
    `本 US 编号：${US_ID}`,
    '',
    '## 1. 角色与边界',
    `你只做 ${stage} 的专业工作，产出本阶段产物与结构化摘要。你不能派发其他子代理、不能改全局状态、不能决定返工路径、不能自己批准。`,
    '**专业阶段不中途停点问人**：缺失、歧义、冲突一律落盘到 gaps[] / open_questions[] / conflicts[]，由适配器渲染进 ART-26，到 G1 一次性向人确认。',
    '',
    '## 2. 必读文件（绝对路径，缺一即停）',
    ...skills.map((s) => `- ${AWF}/skills/${s}/SKILL.md`),
    `- ${AWF}/skills/awf-workflow/SKILL.md`,
    `- ${AWF}/skills/awf-doc-writing/SKILL.md`,
    '',
    '## 3. 输入产物路径与版本',
    ...(inputs.length ? inputs.map((i) => `- ${US_ROOT}/${i}`) : ['- （本阶段无上游产物；输入来自 fetch.mjs 固化产物）']),
    `- 工作流清单：${US_ROOT}/00-workflow/workflow-manifest.yaml（ART-00，含 environment_baseline）`,
    '',
    '## 4. 环境基线、工作树与知识层',
    '- repo / graph / docs / skills / worktree 均来自 ART-00.environment_baseline：它们是这个 base_commit 的内容投影，不得切换到别的 commit 或图谱版本',
    '- L0 平台知识：<REPO_ROOT>/AGENTS.md 第 1 章；L1 产品边界：<REPO_ROOT>/AGENTS.md 第 2 章；L2 模块知识按 applicable_modules 命中再读',
    '- 运行时通道以 environment_baseline.runtime_channels 为准：未登记即不可用，不得即席探测',
    '',
    '## 5. 知识层与运行时通道',
    '- L0/L1 缺失即停在创建阶段；L2 缺失按 evidence-gap 降级',
    '- 运行时通道 R1–R4 的可用性与登记入口以基线为准',
    '',
    '## 6. 适用项目技能清单（§3.12）',
    '- 先读 <REPO_ROOT>/awf/skills/project-index/SKILL.md；按槽位与 US 模块/变更类型加载命中的 project-* 技能（每个任务最多 3 个，超出按 priority 截断并记 skills_skipped[]）',
    '- 缺失的 project-* 技能不是阻断项，但必须按 evidence-gap 降级留痕：不得把它当作「符合项目惯例」的证明',
    '',
    '## 7. 本任务输出目录与写范围（越界即判校验失败）',
    ...writeScope.map((w) => `- ${US_ROOT}/${w}`),
    '只许写上面列出的路径。不得写 00-workflow/（那是 A0 的写范围），不得改其他阶段的产物。',
    '',
    '## 8. 适用检查项清单',
    `机械检查（本 Workflow 的适配器会复算）：${checks.join(' / ')}`,
    '语义检查（你自己负责）：内容真实性、归属判断是否成立、规则是否可判定；机械与语义分别留痕',
    '',
    '## 9. 批次依赖与冲突',
    A.portfolio ? `- 批次记录在 ${US_ROOT}/00-workflow/workflow-manifest.yaml#batch` : '- 单 US 模式，无批次依赖',
    '',
    '## 10. 本轮修订指令',
    revision
      ? `- ${revision.id ?? 'REV'}（第 ${revision.round ?? 1} 轮，来自 ${revision.source ?? 'A0'}）：${revision.text ?? revision.instruction ?? ''}\n- 你必须逐条回应这些问题，不得缩小范围`
      : '- 无（本轮不是返工）',
    '',
    '## 11. 硬性约束',
    '- 不改业务代码；不越界写文件；不派发子代理；不改全局状态或审批记录',
    '- 事实源是 YAML，Markdown 是人读视图（由适配器 --render 生成，不手工写）；一个阶段只有一个事实源文件',
    '- 需求只能来自 US 原文、明确规范或人工确认；代码现状不是需求（P1）',
    '- 不猜：取不到/读不出就登记缺口，不生成空内容冒充完成',
    '- 返回必须含 skills_used[] / skills_skipped[]（项目技能加载留痕）',
    '',
    '## 12. 上下文预算',
    `- 图片：一次一张；A1 单实例最多识读 ${A1_MAX_IMAGES} 张；读完一张立即落盘再读下一张`,
    `- 本次任务边界：只处理 ${taskId} 负责的内容；超出预算的登记 gaps[]，不得声称「下一轮再读」`,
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
  if (typeof A.adapter === 'function') {
    return A.adapter({ label, command, phase, schema })
  }
  return agent(
    [
      '你是 AWF 的确定性适配器执行者。你**不做任何专业判断**，只执行下面这条命令并原样返回它的 JSON 输出。',
      '',
      `命令：${command}`,
      '',
      '纪律：不得修改命令参数；不得用自己的判断改写、补充或省略任何字段；不得修改任何文件（除非命令本身是写入动作）；ok=false / passed=false 时照实返回。',
      '',
      `返回 ${schema === FETCH_SCHEMA ? 'FETCH_SCHEMA' : schema === PREFLIGHT_SCHEMA ? 'PREFLIGHT_SCHEMA' : schema === VIEW_SCHEMA ? '{view, markdown}' : schema === DISPATCH_SCHEMA ? 'DISPATCH_SCHEMA' : 'VERIFY_SCHEMA'}。`,
    ].join('\n'),
    { label: `[adapter] ${label}`, phase, schema },
  )
}

async function preflight() {
  return execAdapter(
    'preflight',
    `node ${AWF}/lib/preflight.mjs --us ${US_ID} --root ${ROOT}`,
    'Preflight',
    PREFLIGHT_SCHEMA,
  )
}

async function runFetch() {
  const argv = [`node ${AWF}/lib/fetch.mjs`, '--us', US_ID, '--root', ROOT]
  if (SOURCE) argv.push('--source', SOURCE)
  if (FORCE_FETCH) argv.push('--force')
  return execAdapter('fetch', argv.join(' '), '取数固化', FETCH_SCHEMA)
}

async function runVerify(stage, applicable = []) {
  const cmd = `node ${AWF}/lib/verify.mjs --us ${US_ID} --root ${ROOT} --stage ${stage}${applicable.length ? ` --applicable ${applicable.join(',')}` : ''}`
  return execAdapter(`verify ${stage}`, cmd, '机械校验', VERIFY_SCHEMA)
}

async function renderArt26() {
  return execAdapter(
    'render ART-26',
    `node ${AWF}/lib/verify.mjs --us ${US_ID} --root ${ROOT} --render ART-26 --json`,
    '问题清单与停点',
    VIEW_SCHEMA,
  )
}

async function checkBudget({ stage, role, purpose }) {
  return execAdapter(
    `dispatch check ${stage}`,
    `node ${AWF}/lib/dispatch.mjs --us ${US_ID} --root ${ROOT} --check --stage ${stage} --role ${role} --purpose ${purpose}`,
    '派发预算',
    DISPATCH_SCHEMA,
  )
}

async function recordDispatch({ stage, role, purpose, instance = 'main', round = 1, inputRefs = [], writeScope = [], result = '已产出', countedAgainst = null, runId = 'wf1-run-001' }) {
  const parts = [
    `node ${AWF}/lib/dispatch.mjs --us ${US_ID} --root ${ROOT} --record`,
    `--stage ${stage}`, `--role ${role}`, `--purpose ${purpose}`,
    `--instance ${instance}`, `--round ${round}`, `--run-id ${runId}`,
    `--result ${result}`,
    `--input-ref ${inputRefs.join(',')}`, `--write-scope ${writeScope.join(',')}`,
  ]
  if (countedAgainst) parts.push(`--counted-against ${countedAgainst}`)
  return execAdapter(`dispatch record ${stage}/${instance}`, parts.join(' '), '派发记录', DISPATCH_SCHEMA)
}

/** 派发一个专业角色：先查预算再派发，派发后写 dispatches[]（每次调用一条）。 */
async function dispatchRole({ stage, role, purpose, instance, round = 1, inputRefs = [], writeScope = [], prompt, label, phase, countedAgainst = null, skipCheck = false }) {
  if (!skipCheck) {
    const budget = await checkBudget({ stage, role, purpose })
    if (budget && budget.allowed === false) {
      return { blocked: true, reasons: budget.reasons ?? [], result: null, dispatch: null }
    }
  }
  const r = await agent(prompt, { label, phase, schema: STAGE_SCHEMA })
  const dispatch = await recordDispatch({
    stage, role, purpose, instance, round, inputRefs, writeScope,
    result: r ? '已产出' : '空返回', countedAgainst,
  })
  return { blocked: false, result: r ?? null, dispatch }
}

/** 空返回按未产出处理：同输入最多重试一次（重试计入总预算，不当作返工）。 */
async function dispatchRoleWithRetry(spec) {
  const first = await dispatchRole(spec)
  if (first.blocked) return first
  if (first.result) return first
  if (LIMITS.agent_null_retry < 1) return first
  const retry = await dispatchRole({ ...spec, purpose: '产出', countedAgainst: 'rework_budget', skipCheck: true, label: `${spec.label}（重试）` })
  if (retry.blocked) return retry
  return { ...retry, retries: 1 }
}

// ── 4. 阶段派发 ──────────────────────────────────────────────────────────────

const A1_EXTRA = `\n\n## 取数已完成（不要重做）\n正文与附件已由确定性取数器 \`fetch.mjs\` 取回并落盘：\n- \`01-source/raw.md\` —— US 原文快照（**只读**，不得改写）\n- \`01-source/assets/\` —— 附件原件（**只读**，不得改写、不得重新下载）\n- \`01-source/source-package.yaml\` —— 已含 \`source{}\`、\`assets[]\`（id/path/type/size/sha256）与空的 \`blocks[]\`\n\n**你只做判断，不做取数**：不要重新下载附件、不要重写快照、不要改 assets[] 的 id 与 path。\n你补的是（\`pending_agent_completion\` 里列出的同一份清单）：\n1. 逐张读图（一次一张，长图分区重读），为每个 \`type=图片\` 的资产写 \`kind\` / \`parse_status\`（已解析|部分解析|无法识别|格式不支持）/ \`text\`（逐字照录）/ \`description\`（客观描述）/ \`backend_signals\` / \`related_blocks\` / \`confidence\`（高|中|低）/ \`missing_parts\`\n2. 划分 \`blocks[]\` 内容块并判定每个块的 \`scope\`（后端|共用|前端|本期不做|未知）；图内后端信号（接口/字段/枚举/错误码/状态机）必须单独成块并归 后端 或 共用\n3. 写 \`excluded[]\`（前端 / 本期不做 必须给理由）\n4. 登记 \`gaps[]\`（id/block_id/type/impact/action/renders_to）：缺什么、为什么不走静态、会导致什么误判、建议怎么补；\`type\` ∈ 附件缺失|图片无法识别|文本有歧义|链接缺失|外部引用不可达|图片数量超限\n5. 全部补完后**删除 \`pending_agent_completion\` 字段**——它代表「本阶段未完成」\n\n**图片预算与单实例规则（§5.3.6）**：A1 恒为单实例，不拆分、不并行、不续派。单实例最多识读 ${A1_MAX_IMAGES} 张图片；图片数 > ${A1_MAX_IMAGES} 时按「正文直接引用 → 流程图/原型/表格 → 装饰图」排序识读前 ${A1_MAX_IMAGES} 张，其余逐张登记 \`GAP\`（type=图片数量超限），并在 gaps[] 生成一条待确认问题（由 G1 明确处理方式）。未完成集合必须登记 GAP，不得因超预算整体跳过。\n\n未读到/读不出的图片：写 \`parse_status\` + \`missing_parts\` + \`GAP\`，继续，不要停点问人。`

const A2_EXTRA = `\n\n## A2 产物要求（§6）\n- 唯一事实源：\`02-requirement/requirement-package.yaml\`（ART-20），把 AC 写进同一个文件的 \`acceptance_criteria[]\`（**不再有单独的 ART-25 文件**）\n- \`rules[]\`：id/description/source{type,reference}/confidence/behavior_change(是|否|未知)/confirmation_required/decision_status(已确认|待确认|已否决|假设)/category/risk/source_block/ac_refs\n- \`acceptance_criteria[]\`：id(AC-NNN)/rule_ids/title/level(单元|集成|契约)/preconditions[](给定值+setup_hint)/steps[](每步一个 action)/then[]（assertion_kind ∈ 异常|返回值|数据|调用次数|日志|HTTP状态 + target + expected）/role_scope/tenant_scope/automatable/test_hint{class,method,framework}/non_automatable_reason/manual_verification/uncertainty\n- \`decisions[]\`（status=待确认 的选项利弊）、\`open_questions[]\`（status=待答复|已答复，含 suggested_options 与 consequence_if_unanswered）、\`conflicts[]\`（含 text_a/text_b）、\`baseline_behavior[]\`（与 rules 分离）、\`scope_errors[]\`\n- **五条硬规则**：source.type=现状 只能配 behavior_change=否；推断+confirmation_required=true 不得为 已确认（除非有 DEC 或人工来源）；behavior_change=未知 强制 confirmation_required=true；confidence=低 不得为 已确认（转 OQ 或待确认决策）；规则描述必须是可判定陈述\n- **每条 AC 必须可断言**：then[] 必须有 assertion_kind 与具体 expected；automatable=false 必须给 non_automatable_reason 与 manual_verification；资金/权限/租户规则至少一条负向 AC（异常/HTTP状态/拒绝语义）\n- 有 uncertainty 的 AC 不得标 已确认，且 uncertainty.renders_to 关联一条 OQ\n- 所有不确定项落盘成 OQ/CONFLICT/待确认决策，**不要停下来问人**；A2 恒为单实例，不拆规则/AC/决策/冲突\n- 不要写 Markdown 视图（ART-21/ART-26 由适配器渲染）；不要写 A3 及之后的产物`

async function dispatchA1({ revision = null, purpose = '产出', round = 1 } = {}) {
  const prompt = assemblePrompt({
    stage: 'A1',
    taskId: 'wf1-a1-001',
    writeScope: ['01-source/source-package.yaml'],
    inputs: [],
    skills: ['awf-requirement-fetch', 'awf-doc-writing'],
    checks: ['C13', 'C14'],
    revision,
  }) + A1_EXTRA
  return dispatchRoleWithRetry({
    stage: 'A1', role: 'A1', purpose, instance: 'main', round,
    inputRefs: [], writeScope: ['01-source/source-package.yaml'],
    prompt, label: 'A1 需求获取', phase: 'A1 需求获取',
    countedAgainst: purpose === '修订' ? 'rework_budget' : null,
  })
}

async function dispatchA2({ revision = null, answers = null, purpose = '产出', round = 1 } = {}) {
  const answersHint = answers
    ? [
        '',
        '## 人工答复（A0 已记录进 ART-00.answers[]；本轮由 G1 回收恢复）',
        JSON.stringify(answers),
        '',
        '把答复转成规则、AC 或 DEC：确认项改 decision_status=已确认、source.type=人工、confirmation_required=false；',
        '更新受影响的 AC；生成新版本（artifact.version +1，旧版本标 已替代，不得原地覆盖）；仍未决的保持待确认。',
        '你不得自行确认推断项；不要停下来问人；所有反馈必须进产物。',
      ].join('\n')
    : ''
  const prompt = assemblePrompt({
    stage: 'A2',
    taskId: 'wf1-a2-001',
    writeScope: ['02-requirement/requirement-package.yaml'],
    inputs: ['01-source/source-package.yaml（ART-10，通过 C13/C14 的 A1 版本）', '01-source/raw.md（只读快照，仅作来源核对）'],
    skills: ['awf-doc-writing', 'awf-legacy-saas'],
    checks: ['C01', 'C02', 'C19', 'C26'],
    revision,
  }) + A2_EXTRA + answersHint
  return dispatchRoleWithRetry({
    stage: 'A2', role: 'A2', purpose, instance: 'main', round,
    inputRefs: ['ART-10'],
    writeScope: ['02-requirement/requirement-package.yaml'],
    prompt, label: 'A2 需求结构化', phase: 'A2 需求结构化',
    countedAgainst: purpose === '修订' ? 'rework_budget' : null,
  })
}

// ── 5. 主流程 ────────────────────────────────────────────────────────────────

const logEntries = []
const logStep = (stage, phase, detail) => logEntries.push({ stage, phase, detail })
const budgetLeft = () => (typeof budget === 'object' && budget && typeof budget.remaining === 'function' ? budget.remaining() : null)
const overBudget = () => {
  const left = budgetLeft()
  return left !== null && left < MIN_BUDGET_LEFT
}
let actions = 0

const pre = await preflight()
logStep('A0', 'Preflight', pre ? `ready=${pre.ready}，state=${pre.state}` : 'Preflight 返回空')
if (DRY_RUN) {
  return { status: 'stopped', stop: 'dry_run', usId: US_ID, preflight: pre, next: pre?.ready ? '去掉 dryRun 后重新执行以开始取数与 A1' : '按 preflight.failures 补齐人工基线', log: logEntries }
}
if (!pre) return { status: 'error', error: 'Preflight 返回空，未做任何推进', log: logEntries }
if (!pre.ready) {
  return {
    status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞',
    reason: 'Preflight 未通过：环境基线/工作树/知识层/配置根不可用。A0 不猜基线。',
    failures: pre.failures ?? [],
    next: '由人补齐 preflight.failures 后用 awf-start/awf-run 恢复；恢复点 已创建',
    log: logEntries,
  }
}

const skipA1 = RESUME_FROM === 'A2' || A.consumeAnswers === true
let fetchResult = null
let a1 = null
let a2 = null

// ── A1 ──
if (!skipA1) {
  actions += 1
  fetchResult = await runFetch()
  logStep('WF1', '取数固化', fetchResult ? `ok=${fetchResult.ok}，assets=${fetchResult.assets_total ?? '?'}，version=${fetchResult.version ?? '?'}` : 'fetch 返回空')
  if (!fetchResult) return { status: 'error', error: '取数器返回空，未做任何推进', log: logEntries }
  if (!fetchResult.ok) {
    return {
      status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞',
      reason: `取数失败：${(fetchResult.errors ?? []).join('；') || '未知错误'}`,
      failures: fetchResult.errors ?? [],
      next: 'A0 按取数器错误开通权限/修正 source 后恢复；恢复点 基线已确认',
      log: logEntries,
    }
  }
  if (actions > MAX_ACTIONS || overBudget()) {
    return { status: 'max_actions', usId: US_ID, state: '需求获取中', cursor: { stage: 'A1', fetched: true }, next: '再次执行本 Workflow 继续', log: logEntries }
  }
  a1 = await dispatchA1({ revision: REVISION, round: REVISION?.round ?? 1 })
  if (a1.blocked) {
    return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: `A1 派发预算拒绝：${(a1.reasons ?? []).join('；')}`, next: 'A0 协调恢复；恢复点 需求获取中', log: logEntries }
  }
  if (!a1.result) {
    return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A1 连续两次返回空（同输入重试一次后仍无产物）', next: 'A0 排查失败原因后恢复；恢复点 需求获取中', log: logEntries }
  }
  logStep('A1', 'A1 需求获取', `bundle=${a1.result.bundleId ?? '?'} v${a1.result.version ?? '?'}，assets=${a1.result.assets_total ?? '?'}，parsed=${a1.result.assets_parsed ?? '?'}`)
  const v1 = await runVerify('A1')
  logStep('A1', 'A1 机械校验', v1 ? `passed=${v1.passed}；${(v1.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空')
  if (!v1) return { status: 'error', error: 'A1 校验适配器返回空', log: logEntries }
  if (!v1.passed) {
    // 内部返工不停点：同一问题重试一次仍无产物/仍失败则 阻塞
    const retry = await dispatchA1({ revision: { id: 'A1-REV-001', round: 2, source: 'WF1 机械校验', text: (v1.failures ?? []).join('；') }, purpose: '修订', round: 2 })
    if (retry.blocked || !retry.result) {
      return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A1 校验未通过且重试未产出：内容块归属/来源追溯仍有缺陷', failures: v1.failures ?? [], next: 'A0 按 failures 协调恢复；恢复点 需求获取中', log: logEntries }
    }
    const v1b = await runVerify('A1')
    if (!v1b) return { status: 'error', error: 'A1 校验适配器返回空', log: logEntries }
    if (!v1b.passed) {
      return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A1 校验重试后仍未通过（C13/C14）：不得按成功推进', failures: v1b.failures ?? [], next: 'A0 按 failures 协调恢复；恢复点 需求获取中', log: logEntries }
    }
  }
}

// ── A2 ──
actions += 1
if (actions > MAX_ACTIONS || overBudget()) {
  return { status: 'max_actions', usId: US_ID, state: '需求结构化中', cursor: { stage: 'A2' }, next: '再次执行本 Workflow 继续', log: logEntries }
}
const a2Purpose = a2PurposeOf()
function a2PurposeOf() {
  return ANSWERS || RESUME_FROM === 'A2' || A.consumeAnswers === true || REVISION ? '修订' : '产出'
}
a2 = await dispatchA2({ revision: REVISION, answers: ANSWERS, purpose: a2Purpose, round: REVISION?.round ?? (a2Purpose === '修订' ? 2 : 1) })
if (a2.blocked) {
  return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: `A2 派发预算拒绝：${(a2.reasons ?? []).join('；')}`, next: 'A0 协调恢复；恢复点 需求结构化中', log: logEntries }
}
if (!a2.result) {
  return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A2 连续两次返回空（同输入重试一次后仍无产物）', next: 'A0 排查失败原因后恢复；恢复点 需求结构化中', log: logEntries }
}
logStep('A2', 'A2 需求结构化', `bundle=${a2.result.bundleId ?? '?'} v${a2.result.version ?? '?'}，open_questions=${(a2.result.open_questions ?? []).length}`)

let v2 = await runVerify('A2')
logStep('A2', 'A2 机械校验', v2 ? `passed=${v2.passed}；${(v2.checks ?? []).map((c) => `${c.id}:${c.passed ? 'ok' : 'FAIL'}`).join(' ')}` : '校验返回空')
if (!v2) return { status: 'error', error: 'A2 校验适配器返回空', log: logEntries }
if (!v2.passed) {
  const retry = await dispatchA2({ revision: { id: 'A2-REV-001', round: 2, source: 'WF1 机械校验', text: (v2.failures ?? []).join('；') }, answers: ANSWERS, purpose: '修订', round: 2 })
  if (retry.blocked || !retry.result) {
    return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A2 校验未通过且重试未产出', failures: v2.failures ?? [], next: 'A0 按 failures 协调恢复；恢复点 需求结构化中', log: logEntries }
  }
  v2 = await runVerify('A2')
  if (!v2) return { status: 'error', error: 'A2 校验适配器返回空', log: logEntries }
  if (!v2.passed) {
    return { status: 'stopped', stop: '阻塞', usId: US_ID, state: '阻塞', stateAfterSuggested: '阻塞', reason: 'A2 校验重试后仍未通过（C01/C02/C19/C26）', failures: v2.failures ?? [], next: 'A0 按 failures 协调恢复；恢复点 需求结构化中', log: logEntries }
  }
}

// 范围错误上报 → 回 A1（T5）；本 Workflow 只返回停点建议，不越权写状态
if (Array.isArray(a2.result.scope_errors) && a2.result.scope_errors.length > 0 && !REVISION) {
  return {
    status: 'stopped', stop: '需求获取中', usId: US_ID, state: '需求获取中', stateAfterSuggested: '需求获取中',
    reason: 'A2 上报 scope_errors[]：内容块范围/归属错误，回 A1 修正',
    scope_errors: a2.result.scope_errors,
    next: 'A0 以 revision.return_to=A1 恢复 WF1；A1 修正内容块归属后重跑 A1→A2',
    log: logEntries,
  }
}

// ── 渲染 ART-26（视图，不落盘）与停点 ───────────────────────────────────────
let art26 = null
try {
  const rendered = await renderArt26()
  art26 = rendered?.markdown ?? null
} catch {
  art26 = null
}
logStep('WF1', '问题清单与停点', art26 ? 'ART-26 已由适配器机械渲染（带答复状态）' : 'ART-26 渲染返回空（停点仍返回）')

const pendingHuman = v2.pendingHuman ?? []
return {
  status: 'stopped',
  stop: '等待需求确认',
  usId: US_ID,
  state: '等待需求确认',
  stateAfterSuggested: '等待需求确认',
  reason: 'WF1 完成：ART-26 已渲染，全部疑问已落盘（A1/A2 执行期间未打断人），等待 G1 一次性作答与需求审批',
  artifacts: {
    'ART-10': fetchResult ? `A1 v${fetchResult.version ?? '?'}` : '既有 A1 版本（本轮未重跑取数）',
    'ART-20': `A2 v${a2.result.version ?? '?'}`,
  },
  art26,
  pendingHuman,
  open_questions: a2.result.open_questions ?? [],
  stage_dispatches: {
    A1: (logEntries.filter((e) => e.stage === 'A1').length),
    A2: 2,
  },
  next: [
    'A0 把 ART-26 交给人，逐条回收答复并写入 ART-00.answers[]（q_id/answer/answered_at/source）',
    '答复只经 A0 录入：人直接改 Markdown 不生效；A0 不代答、不推断',
    'A0 恢复 WF1（args.consumeAnswers=true 或 resumeFrom="A2"）让 A2 消费 answers 生成新版本 ART-20',
    '重渲染 ART-26 并重跑 C01/C02/C09/C26/C27；全部答复后 A0 写 G1=通过（--action gate），再执行 B0（baseline.mjs）',
  ].join('；'),
  log: logEntries,
}
