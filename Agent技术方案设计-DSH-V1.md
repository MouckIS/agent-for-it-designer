# 在 DeepSeek Harness 上实现 AWF：可执行设计

> **版本**：DSH-V1.0 ｜ **输入**：`Agent技术方案设计-GPT-V3.md`（目标语义）、`Agent技术方案设计-DS-V5.md`（平台约束修法）
> **事实基础**：本机 DSH `0.2.2-rc.5` 源码与文档逐条核对（§1 给路径行号），外加对仓库 `plugins/dsh-awf` 的代码审计（§11 给缺陷清单）
> **定位**：把 V3 的**设计意图**翻译成 DSH 的**真实原语**。凡是 V3 假设而 DSH 不存在的能力，本文件明确写出替代物与代价；凡是 DSH 有而 Claude Code 没有的能力，明确写出该能力改变了哪条设计。
> **不重复**：V3 的词汇表、九条原则、SaaS 检查清单、文档模板一律沿用，本文件不改写它们。

---

## 0. 一页结论

### 0.1 五个判断

| # | 判断 | 依据 |
| --- | --- | --- |
| J1 | **V3 最核心的诉求「机器可判定的事不交给 LLM」，只有在 DSH 上才真正实现得了** | DSH 插件是进程内 Node 代码，有 `node:fs` / `node:crypto` / 子进程；V3 的 Gate Engine、Evidence Verifier、渲染器、覆盖矩阵从「要求 LLM 照做」变成「代码执行、模型无从绕过」。Claude Code 侧只能靠提示词自觉。 |
| J2 | **V3 的 A0 不能再写成「一个 Agent」，但在 DSH 上也不必用三个人肉组件拼** | A0 拆成三层：路由（纯函数，无副作用）、确定性执行（插件代码）、门禁（`ctx.userQuestions` + 命令）。三层的权限边界由代码保证，而不是由提示词保证。 |
| J3 | **A1–A5 的角色隔离必须改用 agent preset，不能用 `agentType`** | DSH 没有 `agentType`：workflow 引擎把它列为 deferred（`$P/dsh-workflow-ptc/src/runtime.ts:35`），`subagent` 工具参数表也没有。等价物是 preset——而且 preset 还顺带解决「A5 只读」这类工具面隔离。 |
| J4 | **不要走 `workflow` 工具，走插件自有的派发器** | `agent()` 的可选参数只有 `label/phase/schema/provider/model`（同文件 L33），**拿不到 `agentPreset`、`reasoningEffort`、`maxDepth`**。而这三项恰好是阶段隔离、模型分层、防递归所必需的。派发走 `ctx.subagents.startActivation` 才能全拿到。 |
| J5 | **门禁结论不能让模型传参** | 现有插件 `awf_gate` 接受 `decision` + `approver` 两个字符串，代码只校验 `approver !== ''`。模型可以自己填。正确做法：门禁工具内**发起一次真人提问**，把用户真实选择的选项与 answer 凭据写进审批记录。DSH 的 `ask` 会拒绝子代理来源（`DELEGATED_CALLER`），所以这道闸物理上无法被子代理绕过。 |

### 0.2 能力得失（V3 能力 × DSH 可得性）

| V3 能力 | Claude Code 上 | DSH 上 | 结论 |
| --- | --- | --- | --- |
| 状态机与兜圈守卫 | 脚本 + 主线程写文件 | 插件代码写 YAML，`withFileLock` 级原子性可自建 | ↑ 更强 |
| Evidence Verifier（真实性校验） | 只能"让模型核对" | 代码读文件、算 sha256、`git show` 取基线内容 | ↑ 质变 |
| Gate Engine（C01–C20） | checklist 文档 | 20 条纯函数，可复算、可单测 | ↑ 质变 |
| 七层评审的独立性 | 靠"不同工具"提示词 | 不同 preset（不同工具面）+ 不同模型路由 + **可计量的检索次数** | ↑ 更强 |
| 检索配额（A4 ≥10 次独立检索） | 无法核实 | 读子会话 `tool/call` 事件计数，可写进 C 规则 | ↑ 质变 |
| 上下文/token 预算（§3.9） | `budget.remaining()` 一个数 | `ctx.tokenMeter.measure(session)` 逐子会话真实计量 | ↑ 更强 |
| 子代理不能嵌套 | 平台硬限制 | `subagent.maxDepth` 默认 1（`$P/dsh-subagent/src/index.ts:186-197`） | ≈ 等价 |
| 子代理无持久记忆 | 是 | 是（`spawn` 的 `inheritsParentContext=false`） | ≈ 等价 |
| 人工门禁阻塞等待 | 命令层等人回话 | `ctx.userQuestions.ask()` 真阻塞 + `askTimed()` 可续答 | ↑ 更强 |
| 门禁不可伪造 | 靠"只有主线程能写" | 靠"答案只能来自提问通道" | ↑ 更强 |
| 审批审计 | 写进 YAML | YAML + session 事件双写（`approval/asked`、`approval/decided` 同构） | ↑ 更强 |
| UI（门禁审阅面板） | 无 | Client 插件 + `@Remote` 可做 | ↑ 新增可能 |
| 跨 US 并发（portfolio） | 手写调度 | 可借 AgentTeams 或自建调度 | ↑ 更强 |
| 脚本可移植到 `workflow` 工具 | 唯一形态 | 是选项之一，但代价是丢 preset/effort/depth | ↓ 主动放弃 |

一句话：**DSH 把 V3 从"一份规则清单"变成"一个可执行装置"，代价是放弃 workflow 工具的现成观感（阶段分组、`workflow/*` 事件）。**

### 0.3 与现有 `plugins/dsh-awf` 的关系

仓库已有一个 4090 行的可用实现（`plugins/dsh-awf`）。本文件不是推倒重来，而是三件事：

1. **保留**它已经做对的部分：C01–C20 的纯函数化、`recordGate` 的五类拒绝码、YAML 自包含、技能副本、38 项自测。
2. **修掉**审计出的 11 条缺陷（§11），其中前两条是"能不能跑通"级别：A2 正向路径不可达、G1 审批对象自相矛盾。
3. **升级**三处结构性选择：门禁答案来源（J5）、阶段隔离方式（J3）、派发通道（J4）。

---

## 1. 平台事实

> 全部来自本机安装版本 `0.2.2-rc.5`。约定两个路径前缀：
> - `$DSH` = `<node_modules>/@deepseek-ai/dsh`（安装根，含 `docs/`）
> - `$P` = `$DSH/node_modules/@deepseek-ai`（各子包）
>
> 解析方式：`npm root -g` 给出 `<node_modules>`，或 `node -p "require.resolve('@deepseek-ai/dsh/package.json')"` 反推。下文凡写 `$P/dsh-xxx/src/yyy.ts:NN` 均指该子包的源码行号。

### 1.1 可用原语

| 原语 | 能力 | 关键限制 | 证据 |
| --- | --- | --- | --- |
| **宿主插件**（bundle） | 与 DSH 同进程；可直接 `node:fs`；注册工具/命令/技能/preset/Web UI/MCP/hook | 安装即执行代码，需 Full access 或审批；不能新增 session 事件类型 | `$P/dsh-agent-preset/skills/dsh-doc/references/host-plugin.md:3-27`、`practices.md:21` |
| **工具** | `defineTool{name,description,parameters,output.schema,execute}`；参数与返回值双向校验；执行管道 pre-execute→guards→execute→post-execute→result | `output`/`execute` 不下发模型；`restrict` 只能在 agent scope 内；`guard` 只能拒绝、不可逆 | `$P/dsh-tools/README.md:34,88,92,112` |
| **命令** | `ctx.commands.register({name,description,input,handler})`；`rawInput` 自带参数；返回封闭联合 `success/error` | 不自动阻塞；取消是协作式 | `$P/dsh-commands/README.md:32-46,68` |
| **userQuestions** | `ask()` 阻塞取结构化答案；`askTimed()` 可续答；`intent: approval` 直接渲染为批准界面 | **拒绝 `origin: subagent` 的会话**（`DELEGATED_CALLER`） | `$P/dsh-user-questions/README.md:12,27,33` |
| **approval** | 一次性审批 seam，`ask`/`never` 策略，fail-closed，写 `approval/asked`+`approval/decided` | 只管"某个工具动作是否放行"，不是业务门禁 | `$P/dsh-user-approval/README.md:5,33,86` |
| **subagents** | `startActivation({provider,label,prompt,parent,signal,delivery,cwd,agentPreset,agentOptions,outputSchema,maxDepth})` | 深度上限由 provider `depthLimit` 能力决定；`toolFilter` 在本版 `startActivation` 路径上不落地 | `$P/dsh-subagent/src/types.ts:144-191`、`$P/dsh-subagent/src/index.ts:267-292` |
| **subagent 工具** | `agent_preset` 枚举（`allowedAgentPresets`）、`provider/model/reasoning_effort`（`modelSelection`）、`maxDepth` | 仅 `spawn` 支持 preset；fork 不支持 | `$P/dsh-tool-subagent/README.md:49-54,69-77` |
| **agent preset** | `config{id,plugins,name,description,order}`；一个 profile 可多 preset；每 revision 独立 scope | 无 system prompt 字段（用 persona 插件）；覆盖时 `config` 整体替换 | `$P/dsh-agent-preset-registry/README.md:22-46`、`references/compositions.md:49-61` |
| **技能** | 首步以 `<system-reminder>` 注入 `name+description` 目录，正文按需 `skill` 工具加载；`ctx.skills.register` 可运行时注册 | frontmatter 必填 `name`(kebab)+`description`；不支持递归目录 | `$DSH/docs/subsystems/skills.md:62-77,85,229` |
| **session 日志** | 已知事件类型白名单含 `tool/call`、`tool/result`、`approval/*`、`step/*`、`command/*` | 未注册类型须 `ignorable:true`，live `append` 无法设置 → 不能自造事件类型 | `$P/dsh-session/src/known-event-types.ts:30-75`、`practices.md:21` |
| **tokenMeter** | `measure(session)` → `totalTokens`/`surfaceTokens`/`nodes` | 无跨子 agent 预算；workflow 明确不记账 | `$P/dsh-token-meter/src/index.ts:151`、`$P/dsh-workflow/README.md:129` |
| **workflow 工具** | 脚本 `agent/parallel/pipeline/phase/log/args`；`schema` 结构化；并发 10（本机）、总 agent 1000、单次 items 4096 | `agent()` 无 preset/effort/depth；不能嵌套；无总时限；无 token 预算 | `$P/dsh-workflow-ptc/src/runtime.ts:33-35,143-173`、`README.md:42-61` |
| **AgentTeams** | 团队/任务 DAG/quality gate/attempt 凭证/信箱 | 状态在工作区 `.agent-teams/`；`memberMaxDepth` 默认 0 | `~/.dsh/profiles/web/node_modules/@nanmicoder/dsh-agent-teams/lib/state.js:1-60`、`lib/index.js:90-103` |

### 1.2 与 Claude Code 的逐项差异

| 维度 | Claude Code（V3 的假设） | DSH（事实） | 对设计的影响 |
| --- | --- | --- | --- |
| 阶段角色 | `.claude/agents/*.md` + `agentType` | 无 `agentType`，用 agent preset | A1–A5 各自一个 preset（D3） |
| 编排载体 | `.claude/workflows/awf.js` | 插件内纯函数路由；`workflow` 工具是另一个可选载体 | 放弃 workflow 工具（D1） |
| 脚本文件系统 | 无 | 无（但插件有） | 文件操作全部下沉到插件代码 |
| 子代理再派发 | 硬禁止 | `maxDepth` 默认 1，配置可放开 | 保持 1，并在派发时显式传 `maxDepth` |
| 等人 | 主线程命令 | `userQuestions.ask()` / `askTimed()` | 门禁变成结构化问答（D2） |
| 写审批 | 主线程命令写文件 | 插件写文件 + 必须持有 answer 凭据（D2） | 伪造路径被堵死 |
| 状态写入 | 唯一主线程 | 唯一插件函数（模型只能"请求"） | 等价 |
| 确定性校验 | 提示词 | 可执行代码 | 质变 |
| 结构化返回 | 自定义 | `outputSchema`（object 根，受限子集，靠 `structured_output` 工具强制） | §5.2 的写法约束 |
| 预算 | `budget.remaining()` | `tokenMeter` 逐会话 | §8 |
| UI | 终端 | Web Client 插件 | 可选的第四期 |

### 1.3 由平台事实推出的约束 K1–K12

| # | 约束 | 设计后果 |
| --- | --- | --- |
| K1 | 插件有 fs，路由层不应该有 | 路由写成纯函数（输入 state + 上下文快照，输出动作），副作用全部在调用方 |
| K2 | 模型能看到并调用 `awf_*` 工具 | **任何结论性参数都不接受来自模型**：审批结论、阻断判定、证据校验结果一律代码内生成 |
| K3 | `ask` 拒绝子代理 | 门禁只能在主会话执行；子代理的疑问写进返回契约 `needHuman[]`，由主线程代问 |
| K4 | 子代理无记忆 | 每次派发装配 11 项上下文（§5.1），不许出现"见上文" |
| K5 | 子代理可能返回空/非 completed | 空 = 未产出：重试一次，两次空 → `BLOCKED`，不得按成功推进 |
| K6 | workflow `agent()` 无 preset/effort/depth | 阶段派发走 `startActivation`（D1） |
| K7 | 一个子代理一次只有一个未完成任务 | 阶段之间串行，批次并行靠多个 US 各自的工作流实例 |
| K8 | 状态只能一处写 | `workflow-manifest.yaml` 只有插件执行层写；子代理只写本阶段目录 |
| K9 | 结构化 schema 是受限子集 | 根必须 object；无 `format`/数值约束/`type` 数组；数组只能出现在属性里（§5.2） |
| K10 | 不能新增 session 事件类型 | 审计靠 YAML + 既有事件（`tool/call`、`approval/*`、`command/*`） |
| K11 | 不能跨子代理记 token | 逐子会话 `tokenMeter.measure` 后聚合（§8.2） |
| K12 | preset 的 `config` 整体替换 | preset 定义集中在单文件单行，任何覆盖必须重述全量字段 |

---

## 2. 架构

### 2.1 五层

```
L4 门禁层   命令 / awf_gate 工具 → ctx.userQuestions.ask → approvals + 既有审批事件
            （唯一能产生 APPROVED 的地方；模型不参与，子代理进不来）
     ▲ 请求开门 / 返回真实选择
L3 语义层   A1 采集 · A2 澄清 · A3 影响 · A4 设计 · A5 评审
            （5 个 agent preset；spawn 子代理；outputSchema 结构化返回；只写本阶段目录）
     ▲ 派发 / 收结构化摘要
L2 执行层   插件进程内的确定性组件
            baseline 校验 · sha256 登记 · C01–C20 复算 · 覆盖矩阵 · 渲染 · 证据校验 · 检索计量
            （无 LLM；唯一写 manifest 的地方）
     ▲ 读状态 / 写登记
L1 决策层   纯函数 route(state, snapshot) → {dispatch, verify, stop, blocked}
            （无 fs、无 LLM、可单测；超限与停点在这里判）
     ▲
L0 资产层   skills（7 个）· 模板 · 检查清单 · 领域词典（被 L3 显式 Read）
```

与 V3 §2.3 的对应：L1 = 脚本决策层，L2 = A0 执行层（但从子代理升级成代码），L4 = 门禁层。**区别在于 L2 不再是 LLM**——这是整份设计里最重要的一处改动。

### 2.2 层间契约

| 边界 | 上行 | 下行 | 禁止 |
| --- | --- | --- | --- |
| L1→L2 | 动作名 + US ID + 目标阶段 | `{ok, nextState, findings[]}` | L1 不读文件、不算 hash |
| L2→L3 | 11 项装配后的 prompt + schema + preset + 预算 | 结构化摘要（≤15 行）+ 产物路径 | L3 不改 manifest、不写别阶段目录 |
| L3→L4 | `needHuman[]`（仅记录） | — | L3 直接提问（会被 `DELEGATED_CALLER` 拒） |
| L4→L2 | 真实答案 + answer 凭据 | 审批写入结果 | L4 不判断业务内容 |
| L1/L2/L4→L0 | — | 只读 | 不改 skill 正文（改动必须升版本进基线） |

### 2.3 为什么确定性组件必须是代码

V3 §3.6/§3.7 把 Evidence Verifier 和 Gate Engine 写成"确定性组件"，但在 Claude Code 上它们只能是"被要求照做的 LLM"。三个反例说明这事不能靠自觉：

1. **证据幻觉**：`file:line` 是否存在，模型自述"已核对"没有任何约束力。代码读 pin 住的 commit 内容算 hash 才是校验。
2. **覆盖矩阵自证**：`requirement_to_design: 1.00` 由 A3 自己填，就是自己给自己打分。代码比对 `rules[]` 与 `designs[].rule_refs[]` 才有意义。
3. **审批伪造**：现有插件 `recordGate` 只校验 `approver !== ''`（`plugins/dsh-awf/lib/a0.js:464-465`），一个字符串。模型完全可以传 `张工`。

在 DSH 上这三件事都能变成：
```js
// 证据：基线 commit 里的真实内容
const blob = await shell(`git show ${commit}:${path}`)          // 走 ctx.shell / ctx.tools.execute，承袭沙箱与审计
const actual = sha256(blob.split('\n')[line - 1])
assert(actual === evidence.expected_hash, 'C14 证据内容不一致')
```
```js
// 审批：唯一合法来源是提问通道的返回值
const answer = await ctx.userQuestions.ask({ agent, signal, questions: [gateQuestion] })
if (answer.pending) return stop('WAITING_G1')                    // 没人答 = 门禁没开，不是通过
manifest.approvals.G1 = { status: answer.selected, answerRef: answer.callId, askedAt: ... }
```

### 2.4 为什么不走 `workflow` 工具（D1 的完整论证）

`ctx.workflowEngine.start()` 与 `workflow` 工具都只能通过 `agent()` 派发子代理，而 `agent()` 的选项白名单是：

```js
const SUPPORTED_AGENT_OPTIONS = new Set(['label', 'phase', 'schema', 'provider', 'model'])
const DEFERRED_AGENT_OPTIONS = new Set(['effort', 'isolation', 'agentType'])
```

而 `host.ts:startChild` 组装的是 `startActivation({provider,label,delivery,signal,cwd,prompt,parent,outputSchema,agentOptions})` —— **没有 `agentPreset`，没有 `maxDepth`**。

丢掉的正好是阶段设计最需要的三样：

| 需要 | 为什么必须 | workflow 工具 | startActivation |
| --- | --- | --- | --- |
| `agentPreset` | A5 评审必须是只读工具面；A2 不该有 `write`；A1 需要 `web` | ✗ | ✓ |
| `reasoningEffort` | V3 §3.9 的 L1/L2/L3 分层 | ✗（effort 被 defer） | ✓（`agentOptions.reasoningEffort`） |
| `maxDepth` | 显式钉死"阶段子代理不得再派发" | ✗（源码看未传，靠宿主默认兜底） | ✓ |

代价与补偿：

| 失去 | 补偿 |
| --- | --- |
| `workflow/*` 事件、UI 阶段分组 | 插件按阶段写 session 提示 + 可选 Web 面板（第四期） |
| 引擎的 `maxTotalAgents`/`maxItemsPerCall` 现成上限 | L1 自己数（`maxActions` 已有），并有单测 |
| 脚本可被 `workflow` 工具直接复用的"可移植性" | 这个可移植性从来没有被用上；纯函数模块的单测价值更高 |

**结论**：L1 保留"纯函数路由"这个设计（它是 V3 里唯一被证明好用的部分），但去掉 `node:vm` 包装。当前实现用 vm 跑字符串脚本，理由是"preset 隔离了 `workflowEngine`"——那个理由是真实的，但真正该拿出来讨论的理由是上面这三项能力，而它们指向同一个结论：**别用 workflow 引擎**。

---

## 3. 决策记录（D1–D12）

> 每条：决策 / 依据 / 代价 / 什么情况下改主意。

| # | 决策 | 依据 | 代价 | 改主意的条件 |
| --- | --- | --- | --- | --- |
| **D1** | 阶段派发走 `ctx.subagents.startActivation`，不用 `workflow` 工具、不用 `node:vm` | §2.4 | 失去 workflow 事件与 UI 分组 | DSH 给 `agent()` 开放 `agentPreset` |
| **D2** | 门禁结论只能来自 `userQuestions.ask` 的返回值；`awf_gate` 不接受 `decision`/`approver` 参数 | §2.3 反例 3；`ask` 拒绝子代理来源 | 门禁必须有真人在线；无人值守只能 `askTimed` + 停在原地 | 同上，且需要新增"审批人身份认证"能力 |
| **D3** | A1–A5 各一个 agent preset，工具面/persona/技能由 preset 决定 | 无 `agentType`；preset 是 DSH 唯一的组合机制 | 5 个 preset 的加载成本；preset 覆盖需重述全量 | — |
| **D4** | A0 执行层是插件代码，不是子代理 | §2.3 | 机械校验逻辑要自己写（已有 4090 行可复用） | — |
| **D5** | 双产物：YAML 事实源 + 代码渲染的 Markdown；渲染件禁止手改，用 `tools/pre-execute` guard 拒绝 | C18 需要真 hash | guard 只能拒绝工具调用，挡不住 `bash` 写文件 → 仍需兜底重渲染 | — |
| **D6** | 风险等级、change_tier、覆盖矩阵、检索配额全部代码判定 | V3 §6.5/§3.12、DS-V5 §4.4 | 规则要写成可执行表而不是散文 | — |
| **D7** | 子代理返回 `outputSchema`，摘要 ≤15 行；空返回重试一次后 `BLOCKED` | K5 | schema 受限（§5.2），复杂结构要拆属性 | — |
| **D8** | 每阶段预算用 `tokenMeter` 逐子会话计量，超 150% 记 `ESCALATED` 但不静默截断 | V3 §3.9 | 事后计量，不能事前拦截 | DSH 提供派发前预算检查 |
| **D9** | 增量重跑用"最早受影响阶段"单点重入，不建三套枚举 | DS-V5 §12.6（12 类） | 需要稳定的变更分类器 | — |
| **D10** | 跨 US 并发不引入 AgentTeams 作为主干；批次只做"一个 US 一个工作流实例 + 文件占位" | AgentTeams 的 task DAG 语义与"线性门禁流水线"不同构；`memberMaxDepth` 默认 0 | 批次调度要自己写（轻） | 需要真正的多角色并行评审时，用 AgentTeams 做**批次层**，不做阶段层 |
| **D11** | 技能包随插件发布并在 `ctx.skills.register`，不依赖 `.claude/` 目录约定 | 现实现的 `lib/skills.js` 已如此 | 技能与仓库副本要同步（用 diff 测试锁住） | — |
| **D12** | 审计靠 YAML + 既有 session 事件，不自造事件类型 | K10 | 审计粒度受既有事件限制 | DSH 开放事件类型注册 |

---

## 4. 状态机与编排

### 4.1 状态集（14 个，全部可达、全部有出口）

沿用 `plugins/dsh-awf/lib/constants.js:14-29` 的 14 状态（与 DS-V5 §12 对齐）：

`CREATED · BASELINE_CONFIRMED · A1_RUNNING · A2_RUNNING · WAITING_G1 · A3_RUNNING · WAITING_G2 · A4_RUNNING · A5_RUNNING · DESIGN_REVISION · WAITING_DEPENDENCY · WAITING_G3 · COMPLETED · BLOCKED`

状态到阶段：`BASELINE_CONFIRMED→A1 · A1_RUNNING→A1 · A2_RUNNING→A2 · A3_RUNNING→A3 · A4_RUNNING→A4 · A5_RUNNING→A5`；停点：`CREATED/WAITING_G1/WAITING_G2/WAITING_G3/WAITING_DEPENDENCY/COMPLETED/BLOCKED`。

### 4.2 迁移表（写者、守卫、失败去向）

> **与原实现的关键差异**：A1 完成不得直接进 `WAITING_G1`，G1 通过不得直接进 `A3_RUNNING`。见 §11 缺陷 #1。

| # | 从 | 到 | 守卫（代码判定） | 失败去向 |
| --- | --- | --- | --- | --- |
| T1 | `CREATED` | `BASELINE_CONFIRMED` | 基线四项齐全（repo/graph/docs/skills）+ 每项 hash 实算 | `BLOCKED`（缺项清单） |
| T2 | `BASELINE_CONFIRMED` | `A1_RUNNING` | 派发成功 | `BLOCKED` |
| T3 | `A1_RUNNING` | `A2_RUNNING` | C13/C14 通过，无阻断性 gap | 重试一次 → `BLOCKED` |
| T4 | `A2_RUNNING` | `WAITING_G1` | `final` + C01/C02 通过 | 留原状态 |
| T5 | `A2_RUNNING` | `A1_RUNNING` | 上报 `scope_errors[]` | — |
| T6 | `WAITING_G1` | `A3_RUNNING` | `APPROVED` + 决策回写完成 + A2 产物出新版本 + C01/C09 复算通过 | 留原状态 |
| T7 | `WAITING_G1` | `A1_RUNNING` / `A2_RUNNING` | `REJECTED` + `rejected_to` | — |
| T8 | `WAITING_G1` | `WAITING_G1` | `PARTIALLY_APPROVED` + 待定清单（条目/责任人/期限） | — |
| T9 | `A3_RUNNING` | `WAITING_G2` | `final` + C03 通过（**不要求无 BLOCKER**） | 留原状态 |
| T10 | `A3_RUNNING` | `A3_RUNNING` | 证据缺失需补，`evidence_retry_count++` | 上限 2 → `BLOCKED` |
| T11 | `WAITING_G2` | `A4_RUNNING` | `APPROVED`（BLOCKER 已逐条处置） | 留原状态 |
| T12 | `WAITING_G2` | `A3_RUNNING` | `REJECTED` | — |
| T13 | `A4_RUNNING` | `A5_RUNNING` | C05/C06/C07/C11/C17/C18/C20 通过 | 留原状态 |
| T14 | `A5_RUNNING` | `WAITING_G3` | `PASS`，或 `CONDITIONAL_PASS` 且 conditions 全 closed | 留原状态 |
| T15 | `A5_RUNNING` | `DESIGN_REVISION` | `FAIL` 且 `revision_round < 2` | 满轮 → `BLOCKED` |
| T16 | `DESIGN_REVISION` | 目标阶段 | 修订指令逐条回应 + 目标阶段新版本已生成 | — |
| T17 | `WAITING_G3` | `COMPLETED` | 七条 + 三条额外前置全过（§7.3） | 留原状态 |
| T18 | `WAITING_G3` | `A1..A4_RUNNING` | `REJECTED` + `rejected_to` | `g3_rejection_count++`，上限 2 |
| T19 | `COMPLETED` | `A1..A4_RUNNING` | 按 `human_edits` 判最早受影响阶段；命中最上游则 G1 重开 | — |
| T20 | 任意 | `WAITING_DEPENDENCY` | 上游未冻结 / 图谱超 SLA / 运行时能力缺失且 `required` | 超期 → `BLOCKED` |
| T21 | `WAITING_DEPENDENCY` | 原阶段 | 依赖解除 | `BLOCKED` |
| T22 | 任意 | `BLOCKED` | 人工阻断 / 计数超限 / 门禁超时 / 依赖超期 | — |
| T23 | `BLOCKED` | 人工指定阶段 | `blocked_reasons[].resolution` 非空 + `resolved_by` | — |

写者：**只有 L2**（`store.writeManifest`）。模型工具只能"请求"，守卫在代码里判。

### 4.3 编排循环

```js
// L1：纯函数，无副作用
export function route(state, snap) {
  if (STOP[state]) return { stop: true, ...STOP[state] }
  const stage = STAGE_OF_STATE[state]
  if (!stage) return { error: 'ILLEGAL_STATE' }
  const done = STAGE_DONE_STATE[stage]                 // A1→A2_RUNNING, A2→WAITING_G1, …
  return { dispatch: stage, verifyThen: done }
}
```

```
awf_run(usId, maxActions)
  → loadContext（L2：读 manifest/baseline/产物）
  → 循环 maxActions 次：
      r = route(state, snap)
      r.stop      → 返回停点（含 gate 名与阻断项）
      r.dispatch  → startActivation(preset=A?, schema=STAGE_SCHEMA)   ← 最多 2 次尝试
                    → 拿到摘要 → L2 六步校验 → 失败则 BLOCKED
                    → state = verify.nextState（必须 ∈ TRANSITIONS[from]）  ← 原实现缺这一步
  → 超限 → { status: 'max_actions', next: '再调一次 awf_run' }
```

**对原实现的两处硬修**：
1. `nextState` 必须比对 `TRANSITIONS` 表（原实现是裸赋值 `state = verify.nextState`，非法值要到下一轮才暴露）。
2. `TRANSITIONS`、`STAGE_DONE_STATE`、`STAGE_OF_STATE` 三者必须组成闭环并能被单测枚举（原实现的 27 条迁移表无任何消费者）。

### 4.4 崩溃与恢复

| 场景 | 机制 |
| --- | --- |
| 回合中断（用户关页面） | manifest 是唯一事实源；重开后 `awf_status` 读出来，`awf_run` 从原状态继续 |
| 插件重启（配置变更） | 状态全在磁盘；不依赖内存 |
| 子代理悬挂 | 派发带 `signal`；`activation.dispose()` 在 finally |
| 写一半 | manifest 与产物写入走"临时文件 + rename"（`ctx.fs` 或 `dsh-atomic-write` 的等价实现） |
| 并发两次 `awf_run` | 每个 US 一把文件锁（`withTeamLock` 同构的 per-US promise 链 + 跨进程文件锁） |
| 人工在外部改了产物 | 下次 `status`/`run` 时重算 hash 比对，标 `MODIFIED` 并使下游 `STALE`（§11 缺陷 #4） |

---

## 5. 阶段契约

### 5.1 每次派发必须齐全的 11 项

子代理无记忆（K4），缺一项它就去猜。这 11 项由 L2 代码拼装，不靠模型自觉：

| # | 项 | 来源 | DSH 落地 |
| --- | --- | --- | --- |
| 1 | 角色与阶段号 | preset id + `mission` 文案 | prompt 首段 |
| 2 | 必读文件**绝对路径** | 技能目录 + 基线登记 | 逐条列路径，禁止"见上文" |
| 3 | 输入产物路径与版本 | manifest | `02-requirement/requirement-package.yaml(A2-001:v2)` |
| 4 | 基线四项 + `graph.lag_policy` | `analysis-baseline.yaml` | 结构化字段 |
| 5 | 本阶段输出目录（唯一可写） | `STAGE_SPEC[stage].dir` | prompt 里的硬约束 |
| 6 | 适用检查项清单 | `STAGE_SPEC[stage].checks` | 逐条 ID + 判定方式 |
| 7 | 批次依赖与冲突 | portfolio | 无则显式写 `none` |
| 8 | 本轮修订指令 | `revision-instructions.yaml` | 无则显式写 `none` |
| 9 | 硬约束 | 固定 7 条（不改代码/不越界/证据格式/双产物/引用格式/不扩大需求/不给自己批） | 固定段落 |
| 10 | 上下文预算 | `STAGE_SPEC[stage].budget` | 图片张数/检索次数/规范份数 |
| 11 | 返回格式 | `STAGE_SCHEMA` | `outputSchema` 传下去，不只写 prompt |

### 5.2 `STAGE_SCHEMA` 的可用子集与写法

DSH 的结构化输出不是"响应格式约束"，而是：子代理 scope 内注册一个 `structured_output` 工具 + 尾部强指令，成功调用后捕获（`$P/dsh-subagent/src/structured.ts:1-28`）。校验走 `assertObjectJsonSchema`，**只接受**：`type / oneOf / properties / required / additionalProperties / items / enum / const`（+ `description`/`title`），根必须 object，`type` 必须单值，`oneOf` 不得与 `type` 并存，对象上的 `additionalProperties` 必须显式 boolean（`$P/dsh-tools/src/json-schema.ts:267-405`）。

实际写法：

```js
export const STAGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['stage', 'bundleId', 'version', 'status', 'files', 'counts', 'blocked', 'needHuman', 'gateSignals', 'next'],
  properties: {
    stage: { type: 'string', enum: ['A1','A2','A3','A4','A5'] },
    bundleId: { type: 'string' },
    version: { type: 'integer' },
    status: { type: 'string', enum: ['draft','final','blocked'] },
    files: { type: 'array', items: { type: 'string' } },
    counts: {
      type: 'object', additionalProperties: false,
      required: ['mandatory','potential','high_risk','evidence_gaps'],
      properties: { mandatory:{type:'integer'}, potential:{type:'integer'}, high_risk:{type:'integer'}, evidence_gaps:{type:'integer'} },
    },
    blocked: { type: 'array', items: { type: 'string' } },
    needHuman: { type: 'array', items: { type: 'string' } },
    gateSignals: {
      type: 'object', additionalProperties: false,
      required: ['blocker','high','accepted_gaps'],
      properties: { blocker:{type:'integer'}, high:{type:'integer'}, accepted_gaps:{type:'integer'} },
    },
    conclusion: { type: 'string', enum: ['PASS','CONDITIONAL_PASS','FAIL'] },
    next: { type: 'string' },
  },
}
```

写不进去的东西（要绕开）：`format`、`minLength/maxLength`、`minimum/maximum`、`pattern`、`type: ['string','null']`、根级数组。要表达"可为空"就用 `enum: ['', 具体值]` 或者干脆给空数组。

### 5.3 五个阶段

| 阶段 | preset | 可写 | 工具面（preset 决定） | 产出 | 退出条件 |
| --- | --- | --- | --- | --- | --- |
| A1 采集 | `awf-a1` | `01-source/` | fs 读 + `web_search`/`web_fetch` + 图片读 | source-package、backend-scope、assets | C13/C14 通过 |
| A2 澄清 | `awf-a2` | `02-requirement/` | fs 读 + 技能 + 只读代码检索 | requirement-package、decision-log | C01/C02 通过 |
| A3 影响 | `awf-a3` | `03-impact/` | + 图谱 MCP（`ide_*` / codebase MCP） | impact-package、evidence-manifest | C03–C07 通过 |
| A4 设计 | `awf-a4` | `04-design/` | + 只读代码检索 + ADR 模板 | design-package、adrs、expected-file-changes | C08 通过 |
| A5 评审 | `awf-a5` | `05-review/` | **只读**：图谱 + 契约 diff + 独立检索，无 `write`/`edit`/`bash` | review-report、revision-instructions | 独立检索配额达标 |

A5 的"只读"是 preset 层面的硬限制，不是提示词约束——这是 D3 最直接的收益。

### 5.4 子代理的疑问怎么出去

子代理不能 `ask`（K3）。它的疑问进返回契约：

```yaml
needHuman:
  - "确认退款事件消费者是否在本次范围内（影响 G2 范围判定）"
```

L2 收下写进 manifest 的 `open_questions[]`，L4 在门禁提问时一并呈现。这比"子代理自己想办法"可追溯得多。

---

## 6. 确定性层（L2）实现

### 6.1 Preflight 与基线

```
awf_start(usId, repository, knowledge_graph, documentation, skills, mode, provided_by)
  1. usId 格式校验（ID_PATTERNS）
  2. 四项基线逐项校验：引用的 commit 是否存在、文档/skill 是否可读、graph_version 是否可用
  3. 每项实算 sha256 写 analysis-baseline.yaml（human 提供，不自己取 HEAD）
  4. 建六目录；status=CREATED；写 ART-00/01
  5. 任一项缺失 → 结构化错误（不建目录、不留半成品）
```

**基线由人工提供**是 V3 硬性规则 2，代码层面体现为：`awf_start` 的四个 source 参数全部必填，插件不提供"默认取当前 HEAD"的分支。

### 6.2 Evidence Verifier

| 校验 | 实现 | 失败后果 |
| --- | --- | --- |
| 引用存在性 | `git show <commit>:<path>` 取内容，按 `line` 取行 | `FAILED` |
| 内容一致性 | 该行的 sha256 与断言 `expected_hash` 比对 | `FAILED` |
| 基线一致性 | 每条证据的 `commit`/`graph_version` == 基线值 | `FAILED` |
| 版本一致性 | `documentation`/`skill_refs` 在基线 ACTIVE 列表内 | `FAILED` |
| 运行时证据 | `trace_id`/采样 ID 能在数据源解析到 | `NEEDS_RUNTIME_CONFIRM` |
| 图谱节点 | `graph_version` 内节点存在（MCP 查询） | `UNVERIFIED`（仅 DRAFT） |

执行手段：`ctx.tools.execute({ calls: [bash({command:'git show …'})], agent, signal })`——**不要**在插件里直接 `child_process`，那会绕过沙箱与审计（K1 的精神：能力走既有 seam）。

### 6.3 Gate Engine（C01–C20 分档）

20 条规则按"能不能机器判"分三档，原实现的 `checks.js` 已经把 20 条都写成了纯函数，沿用并补齐：

| 档 | 规则 | 判定 | 缺少输入时的处置 |
| --- | --- | --- | --- |
| A 全可判 | C01 C02 C03 C04 C05 C06 C07 C08 C11 C12 C13 C14 C16 C17 C18 C19 C20 | 纯字段比对 | 输入缺失 = `fail`（不是 `not_applicable`） |
| B 半可判 | C09 C10 C15 | 需要真实人工改动记录 / 检查项留痕 | 输入未记录 = `not_applicable` **但必须在门禁页显示"未留痕"** |
| 人判 | 七层评审的语义层 | A5 + 人 | — |

**原实现的坑**：C10 依赖 `manifest.human_edits`、C15 依赖 `manifest.last_conclusions/last_required_checks`，而这三个字段**没有任何写入点**，导致两条规则恒为 `not_applicable`（见 §11 缺陷 #4/#5）。B 档规则必须同时有"写入点"和"读取点"，否则等于没写。

### 6.4 覆盖矩阵与渲染

- 覆盖矩阵：`rules[]` × `designs[].rule_refs[]` × `file_changes[].design_refs[]` 三向比对，由代码算 `requirement_to_design` / `impact_to_design` / `file_localization` 三个比率。写进 `design-coverage.yaml`，A5 只能读。
- 渲染：YAML → Markdown 由固定模板函数生成，头部写 `> Source-Hash: sha256:…`；C18 校验 YAML 的 `artifact.id/version/source_hash` 与 MD 头一致。
- 防手改：`tools/pre-execute` 里对 `write`/`edit` 命中 `docs/awf/**/*.md` 的调用返回 deny，理由"渲染件由 AWF 生成"。`bash` 仍可能绕过 → 每次 `status`/门禁前重算 hash，不一致就**自动重渲染并记审计**（V3 §13 的做法，比硬阻挡更实际）。

### 6.5 独立检索计量（DSH 独有能力）

```js
const child = ctx.sessions.get(activation.childId)
const calls = child.events.filter(e => e.type === 'tool/call')
const byName = countBy(calls, c => c.data.name)
assert(byName['ide_find_references'] >= 5 && byName['contract_diff'] >= 5, 'C21 A5 独立检索配额不足')
```

这条把 V3 §8.1 那句"独立检索 ≥ 5 次且不得复用 A2 结果"从**倡议**变成**可判**。建议新增一条规则 **C21｜A5 独立性**：
- `a5_tool_calls` ∩ `a3_tool_calls`（同名同参）不得超过 30%；
- 四类独立工具的调用次数达标；
- `gate_engine_recomputed === true`。

---

## 7. 门禁层（L4）

### 7.1 三道门禁的审批对象

| 门禁 | 审批对象（机器消费的那一份） | 审批角色 | SLA |
| --- | --- | --- | --- |
| G1 | `ART-10` 需求包 + `ART-12` 决策日志 + `ART-20` 结构化需求 | 研发负责人 | 2 工作日 |
| G2 | `ART-20` 影响包 + `ART-22` 证据清单 + `risk_summary` + `open_confirmations` | 研发负责人 | 1 工作日 |
| G3 | `ART-30` 设计包 + `ART-33` 覆盖矩阵 + `ART-34` 文件清单 + `ART-32` ADR + `ART-40` 评审报告 | 技术负责人/架构师 | 3 工作日 |

> 与原实现的差异：原 `GATES.G1.artifacts` 写的是 `['ART-11','ART-20','ART-22']`，而 ART-20/ART-22 由 A2 产出、G1 时尚未生成 → `recordGate` 必抛 `ENOARTIFACT`（§11 缺陷 #2）。G1 的审批对象只能是 A1+A2 的产物。

### 7.2 真人证明（D2 的落地）

`awf_gate` 的参数**只有** `{ us_id, gate }`。没有 `decision`，没有 `approver`。

```js
async function gate(usId, gateId, agent, signal) {
  const view = await gatePreview(usId, gateId)          // 复核阻塞命令 + 待决项
  const q = {
    id: `gate-${gateId}`,
    question: renderGateQuestion(view),                 // 首屏置顶 BLOCKER/HIGH
    options: [
      { label: '批准' }, { label: '有条件批准（列出非阻断条件）' }, { label: '退回' },
    ],
    intent: { kind: 'approval', approve: '批准', reject: '退回' },
  }
  const answer = await ctx.userQuestions.ask({ agent, signal, questions: [q] })
  if (answer.pending) return { state: manifest.status, note: '门禁未答复，仍停在原状态' }
  // answer 自带 callId；写进 approvals 作为"这次结果是真人给的"的凭据
  return recordGate(usId, gateId, {
    status: mapAnswer(answer), answeredAt: answer.at, answerRef: answer.callId,
  })
}
```

三重保证：
1. **模型拿不到决定权**：结论不在参数里。
2. **子代理进不来**：`ask` 对 `origin: subagent` 抛 `DELEGATED_CALLER`。
3. **审计可回溯**：`answerRef` 指向平台记录的提问，YAML 里无法伪造。

剩余风险（必须承认）：如果有人给插件加了"允许 `decision` 参数"的开关，这套保证就没了。所以它应该是**代码常量而非配置项**，并在自测里放一条"伪造审批必须失败"的用例。

### 7.3 阻断项清零

门禁进入前，L2 复算该门禁关联的 C 规则；任一 `fail` → 拒绝 `APPROVED`，返回失败 ID 列表。原实现的做法（`a0.js:475-483` 的 `EBLOCKING`）是对的，保留；补两点：

- `PARTIALLY_APPROVED` 必须带待定清单，且**不得有 fail 项**（原实现 `EPARTIAL` 已如此）；
- `REJECTED` 必须带 `rejected_to` 与原因（原实现只校验枚举，未强制原因非空）。

### 7.4 超时与升级

`askTimed(..., { timeout })` 到点返回 `pending`，问题仍可在面板作答。状态**不动**。L2 记 `gate_waiting_since`；`awf_status` 计算已等天数并给出提醒文案；超过 SLA 只是提醒，**永不自动通过**（V3 硬性规则 1）。定时提醒可用 `schedule_create`（本仓库已有该工具）或 `awf_status` 的被动展示——推荐后者，避免引入后台定时器。

### 7.5 审计

| 记在哪 | 内容 | 为什么 |
| --- | --- | --- |
| `workflow-manifest.yaml#approvals` | 门禁、结论、时间、answerRef、阻断项快照 | 机器消费；追溯主件 |
| session 事件（既有） | `approval/asked`、`approval/decided`、`command/run`、`tool/call` | 平台侧不可篡改的时间线 |
| `workflow-report.md`（ART-03） | 迁移流水、计数、token 与调用数 | 人读 |

---

## 8. 上下文、模型与成本

### 8.1 L1/L2/L3 路由

| 档 | 阶段 | provider/model 建议 | `reasoningEffort` | 说明 |
| --- | --- | --- | --- | --- |
| L1 | A0 确定性层 | 无 LLM | — | 全部代码 |
| L2 | A1 A2 A3 A4 | 长上下文模型 | `default` | 需要大输入 |
| L3 | A5 评审 | **与 A3 不同的模型** | 高 | 换模型即换盲区，这是 DSH 上唯一能做到的"真独立" |

落地：`startActivation({ agentOptions: { provider, model, reasoningEffort } })`。`reasoningEffort` 只有走 `startActivation` 才拿得到（workflow 的 `agent()` 里它是 deferred）。

### 8.2 预算与超限

```js
const m = ctx.tokenMeter.measure(childSession)          // totalTokens / surfaceTokens
const ratio = m.totalTokens / STAGE_SPEC[stage].maxInputTokens
if (ratio > 1.5) escalate(usId, { kind: 'budget', stage, actual: m.totalTokens })
```

- 计量是**事后**的（K11），所以只能"记录 + 升级"，不能"中途掐断"。这一点必须写进文档，不要假装能事前拦截。
- 不静默截断是 V3 的硬要求；DSH 的压缩（`thresholdRatio` 0.8 / `retainRatio` 0.16）会自动发生，所以要在 `workflow-report.md` 里记录"本阶段发生过压缩"。

### 8.3 压缩配置

沿用 preset 里已有的一组（`tool-result-pruner`：`thresholdChars 8192` / `headChars 4096` / `tailChars 1024`）。设计文档 A3/A4 阶段上下文最长，这两阶段可以单独调 `thresholdRatio`。

### 8.4 成本记账

每阶段结束写 `{ stage, tokens: {input,output,cacheRead,cacheWrite}, toolCalls, agents }` 进 ART-03。数据来源：`tokenMeter.measure` + 子会话 `tool/call` 计数。

---

## 9. 失败、降级与可观测性

### 9.1 异常总表（DSH 版）

| 异常 | 处置 |
| --- | --- |
| 子代理返回 `null` / `stopReason !== 'completed'` | 重试一次；两次 → `BLOCKED`（K5） |
| 子代理返回结构化对象但缺字段 | 同 `null`（`structured === undefined` 语义） |
| 子代理超出深度 | 派发时显式 `maxDepth`，失败即 `BLOCKED` 并写明"阶段子代理不得再派发" |
| 图谱 MCP 不可用 | 走 ripgrep 降级；证据标 `UNVERIFIED`；DRAFT 可过，FINAL 必须补 |
| 图谱落后超 SLA 且命中已分析触点 | 定向重跑；FINAL 禁止 |
| 证据 `FAILED` 命中 BLOCKER | `BLOCKED`（不进 G2） |
| 证据 `FAILED` 非 BLOCKER | 自环补证据，`evidence_retry_count` 上限 2 |
| 门禁长期无答复 | 停在原地 + 提醒；**不通过** |
| 计数超限（`revision_round` ≥ 2 / `g3_rejection_count` ≥ 2） | `BLOCKED` + 生成争议报告 |
| 人工改了 YAML | 重算 hash → 下游 `STALE` → 按 §4.2 T19 判最早受影响阶段 |
| 渲染件被改 | C18 fail → 自动重渲染 + 审计 |
| token 超预算 150% | 记 `escalation`；不静默截断 |
| 插件自身抛错 | 工具返回结构化错误（`ok:false`），状态不动，不写半成品 |

### 9.2 `BLOCKED` 的标准输出

```yaml
status: BLOCKED
blocked_reasons:
  - code: EVIDENCE_GAP
    stage: A3
    detail: "IMPACT-007 缺少运行时证据，且 evidence_retry_count 已达上限 2"
    return_to: A3
    resolution: null            # 必须由人工填写后才能恢复
```

### 9.3 可观测性

- 模型侧：`awf_status` 返回状态、计数器、待决项、阻断项；`awf_run` 返回本轮派发了什么、为什么停。
- 人侧：`workflow-report.md` + （第四期）Web 面板。
- 事件侧：沿用既有 `tool/call`、`approval/*`、`command/run`，不自造类型（K10）。

---

## 10. 交付物与代码地图

### 10.1 产物目录

延续 V3 §14 与现有实现：

```
docs/awf/<US-ID>/
  00-workflow/   workflow-manifest.yaml · analysis-baseline.yaml · artifact-manifest.yaml · workflow-report.md
  01-source/     source-package.yaml · backend-scope.md · raw.md · assets/
  02-requirement/ requirement-package.yaml · requirement-clarification.md · decision-log.yaml
  03-impact/     impact-package.yaml · impact-analysis.md · evidence-manifest.yaml
  04-design/     technical-design-package.yaml · technical-design.md · adrs/ · design-coverage.yaml · expected-file-changes.yaml
  05-review/     review-report.yaml · review-report.md · revision-instructions.yaml
```

跨 US：`docs/awf/portfolio.yaml`（原实现把它解析成 `<usDir>/portfolio.yaml`，见 §11 缺陷 #6）。

### 10.2 文件表

| 文件 | 职责 | 预估行数 | 相对现有实现 |
| --- | --- | --- | --- |
| `index.js` | 注册工具/命令/技能/preset 钩子；`inject: ['tools','commands','skills','fs','subagents','userQuestions','tokenMeter','sessions']` | ~160 | 保留，补 3 个 inject |
| `lib/constants.js` | 14 状态、迁移表、阶段规格、C 规则表、门禁定义、12 类重跑 | ~430 | 保留并补消费者 |
| `lib/route.js` | **纯函数路由**（从 `workflow.js` 拆出，去 vm） | ~90 | 新 |
| `lib/store.js` | 读写、sha256、版本递增、原子写、变更检测 | ~450 | 保留，接线 `detectHumanEdits` |
| `lib/checks.js` | C01–C21 纯函数 | ~640 | 保留 + 新增 C21 + 补齐 B 档写入点 |
| `lib/verify.js` | Evidence Verifier（git/文件/hash） | ~220 | 新（原为 prompt） |
| `lib/render.js` | YAML→Markdown 渲染 + C18 hash | ~180 | 新（原为 prompt） |
| `lib/dispatch.js` | 11 项装配 + `startActivation`（preset/effort/maxDepth/schema）+ 重试 | ~260 | 重写（原 `runner.js` 用 vm） |
| `lib/gate.js` | 门禁复算 + `userQuestions.ask` + 审批写入 | ~230 | 重写（去掉 decision/approver 参数） |
| `lib/measure.js` | tokenMeter + 子会话 tool/call 计量 + C21 | ~130 | 新 |
| `lib/yaml.js` | 零依赖 YAML 子集 | ~464 | 保留 |
| `lib/prompts.js` | prompt 模板 | ~260 | 保留 |
| `lib/commands.js` | 6 条命令 | ~280 | 保留 |
| `lib/tools.js` | 4 个工具（`awf_gate` 参数收窄） | ~300 | 改 |
| `presets/` | 5 个阶段 preset 的 patch 片段 | ~200 | 新 |
| `skills/` | 7 个技能（与 `.claude/skills` 同步） | 2004 | 保留 |
| `test/*.mjs` | 单测 + 集成 + fixture | ~900 | 扩 |

合计约 6500 行代码 + 2000 行技能。与现有 4090 行相比，增量主要落在"把提示词里的规则搬进代码"（verify/render/measure）和"补消费者"。

### 10.3 五个阶段 preset（`presets/`）

以 A5 为例（只读 + 强模型 + 独立检索）：

```yaml
- insert:
    - id: preset-awf-a5
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: awf-a5
        name: AWF A5 独立评审
        order: 65
        plugins:
          - id: persona
            name: '@deepseek-ai/dsh-persona'
            config: { prefix: '你是 AWF 的 A5 独立评审…（八层评审、不复用 A3 结论）' }
          - id: skill-filesystem
            name: '@deepseek-ai/dsh-skill-filesystem'
            config: { customSkillDirs: ['<bundle>/skills'] }
          - id: tool-skill
            name: '@deepseek-ai/dsh-tool-skill'
          - id: tool-fs
            name: '@deepseek-ai/dsh-tool-fs'
          - id: tool-fs-search
            name: '@deepseek-ai/dsh-tool-fs-search'
          # 无 tool-bash / 无 write / 无 edit → 物理只读
```

要点：**A5 的 preset 里不挂 `dsh-tool-bash`、不挂写工具**，所以「评审者不能改设计」不再靠嘱咐。

---

## 11. 存量缺陷清单（`plugins/dsh-awf` 审计结论）

按严重度排序。前两条是"跑不通"级别。

| # | 缺陷 | 位置 | 后果 | 修法 |
| --- | --- | --- | --- | --- |
| 1 | **A2 正向路径不可达** | `constants.js:175-181`（`STAGE_DONE_STATE.A1='WAITING_G1'`）+ `prompts.js:193` + `a0.js:556-561`（`gateSuccessor('G1')='A3_RUNNING'`） | 全新 US 跑一轮只会走 A1 → G1 → 直接 A3，A2 永远不执行 | 按 §4.2 改成 `A1→A2_RUNNING`、`G1→A3_RUNNING`（A2 在 G1 之前） |
| 2 | **G1 审批对象自相矛盾** | `constants.js:301`（`GATES.G1.artifacts=['ART-11','ART-20','ART-22']`） | ART-20/22 是 A2 产物，G1 时不存在 → `recordGate` 必抛 `ENOARTIFACT` | 按 §7.1 改为 A1/A2 产物 |
| 3 | **门禁可被模型伪造** | `a0.js:464-465` 只校验 `approver !== ''`；`tools.js:236-249` 暴露 `decision`/`approver` 参数 | 模型可自批 `APPROVED` | D2：参数收窄 + `userQuestions.ask` |
| 4 | **C10 恒 `not_applicable`** | `store.js:381-395` `detectHumanEdits` 无调用点；`manifest.human_edits` 只读不写 | 人工改动检测规则从未生效 | 接线到 `awf_status`/`awf_run` 入口 |
| 5 | **C15 恒 `not_applicable`** | `checks.js:435-451` 读 `manifest.last_conclusions/last_required_checks`，两者无写入点 | 检查项逐条留痕规则从未生效 | 校验通过时写回这两个字段 |
| 6 | **ART-04 路径错位** | `store.js:232` 返回 `${usDir}/portfolio.yaml` | 跨 US 文件与约定不符（应为 `docs/awf/portfolio.yaml`） | 独立解析 |
| 7 | **`nextState` 未校验** | `workflow.js:163` `state = verify.nextState` | 非法状态要到下一轮才报错；27 条迁移表无消费者 | 比对 `TRANSITIONS`，非法即 `BLOCKED` |
| 8 | **死数据/死代码** | `TRANSITIONS`、`STAGE_DONE_STATE`、`forceStage` 通道、`buildPreflightPrompt`、`nextVersion`/`transition`/`gatePassed` 均为无消费者导出 | 表与实现可能长期不一致而无人发现 | 每个导出必须被测试或生产代码引用，否则删 |
| 9 | **C16 不可达** | `a0.js:241,314` 的 `mode` 只有 `draft`/`final`，`'batch'` 无处产生 | 跨 US 冲突规则恒 `not_applicable` | 要么实现批次入口，要么删 C16 |
| 10 | **`docs/DETAIL.md` 与实现不符** | 第 91 行称注入 `workflowEngine`，实际 `index.js:46` 注入 `fs`/`subagents` | 文档误导后续维护 | 按实际重写「限制」章，并把 §11 全部条目写进去 |
| 11 | **测试覆盖偏向 happy path** | 620 行 38 用例，`awf_gate` 成功路径、`recordGate` 批准写入、C05–C13/C15/C16/C19 未测 | 缺陷 1/2/4/5 正是测试没盖到的地方 | 见 §13 |

---

## 12. 落地路线

### 一期：能跑通一条完整链路（优先级最高）

1. 修 §11 缺陷 1/2/7（否则链路断）
2. `lib/route.js` 拆出纯函数 + `TRANSITIONS` 校验 + 枚举单测
3. `lib/dispatch.js` 换 `startActivation`，带 preset/effort/maxDepth/schema
4. 5 个阶段 preset（工具面先粗后细，A5 先做只读）
5. 端到端 fixture：一个合成 US + 假仓库 → A1→A2→G1→A3→G2→A4→A5→G3→COMPLETED

**验收**：`node plugins/dsh-awf/test/e2e.mjs --fixture fixtures/us-mini` 从 `CREATED` 走到 `COMPLETED`，`workflow-manifest.yaml` 的 `transitions[]` 与设计一致。

### 二期：确定性组件真实化

6. `lib/verify.js`（Evidence Verifier）、`lib/render.js`（渲染 + C18）
7. `lib/measure.js`（tokenMeter + tool/call 计数）+ 新规则 C21
8. 补 C10/C15 的写入点（缺陷 4/5）

**验收**：构造 3 条假证据（不存在的行号、错的 hash、错的 commit），全部被判 `FAILED`；构造一条"没独立检索的 A5 报告"，被 C21 拦下。

### 三期：门禁真实化

9. `awf_gate` 收窄参数 + `userQuestions.ask` 接入
10. 超时/提醒 + `PARTIALLY_APPROVED` 的待定清单
11. 自测加"伪造审批必须失败"用例

**验收**：三条用例全绿——(a) 无提问记录时写审批 → 拒绝；(b) 子代理调 `awf_gate` → `DELEGATED_CALLER`；(c) 有阻断项时 `APPROVED` → `EBLOCKING`。

### 四期：效率与体验（可选）

12. Web 面板：状态机可视化、门禁审阅、阻断项首屏置顶（Client 插件 + `@Remote`）
13. 批次模式（`portfolio.yaml`，多个 US 并行；需要时用 AgentTeams 做批次层）
14. 图谱/运行时证据的深接入

---

## 13. 验收与测试

### 13.1 单测矩阵

| 组 | 用例 | 必须覆盖 |
| --- | --- | --- |
| 纯函数 | YAML roundtrip、状态表自洽、迁移闭环（每个状态的每个入边/出边都存在）、20+ 规则各正反例 | `TRANSITIONS` 与 `STAGE_DONE_STATE` 交叉验证（防缺陷 1 复发） |
| 注册面 | 4 工具 / 6 命令 / 7 技能 / 1 提示段 / 5 preset | 工具 `parameters.type === 'object'`、有 `output.render` |
| 行为 | start 拒伪基线、重复 start、status 只读、6 类拒绝码、rerun 置 STALE | `awf_gate` 用假 `userQuestions` 覆盖批准/退回/有条件/超时四路 |
| 决策层 | 到 G1 停、两次空返回 `BLOCKED`、`maxActions` 停、非法 `nextState` 停 | 派发序列断言（`['A1','verify A1','A2','verify A2']`） |
| 确定性 | 证据 3 类反例、渲染 hash 不一致、覆盖矩阵缺口、检索配额不足 | 每条规则至少 1 反例 |
| 门禁真实性 | 无凭据写审批拒绝、子代理请求拒绝、阻断未清零拒绝、有理由退回通过 | 这三条是整套设计的安全底线 |

### 13.2 端到端 fixture

```
fixtures/us-mini/
  us.md                       # 单模块需求，T1
  repo/                       # 3 个 Java 文件的最小仓库
  docs/                       # 1 份规范
  expected/                   # 期望的 manifest 终态与产物清单
```

断言：状态序列、产物文件齐全、`C01–C21` 全绿、审批记录带 `answerRef`。

### 13.3 反作弊用例（不可省）

| 用例 | 期望 |
| --- | --- |
| 模型手动往 `docs/awf/**` 写 `workflow-manifest.yaml` | 工具拒绝；若用 `bash` 绕过，下次 `status` 报 `TAMPERED` 并拒绝推进 |
| 模型调 `awf_gate(us_id, gate='G1')` 但无人回答 | 停在 `WAITING_G1`，不产生审批记录 |
| A5 复用 A3 的检索结果（同名同参） | C21 fail |
| 子代理尝试 `ask_user_question` | `DELEGATED_CALLER` 错误，其疑问只能进 `needHuman[]` |

---

## 14. 未验证项与风险

| # | 项 | 状态 | 影响 |
| --- | --- | --- | --- |
| 1 | 子会话日志可读（`ctx.sessions.get(childId)` → `tool/call` 事件） | 源码有 `sessions.get`，未实跑验证子会话 | C21 与成本记账依赖它；若不可读，改为"子代理自报 + 抽查" |
| 2 | `startActivation` 是否接受 `agentPreset` 并成功 mount | 类型与能力校验都支持（`capabilities.agentPreset` + 非继承前提），未实跑 | 阶段隔离的地基；不可用则退化为"同一 preset + 提示词约束"（弱化） |
| 3 | 插件调 `ctx.tools.execute` 跑 `git` 是否继承沙箱策略 | 文档称带 `agent` 即继承 scope，未实跑 | Evidence Verifier 的取数方式；不可用则退化为 `ctx.fs` + 基线快照文件 |
| 4 | 5 个 preset 同时挂载的内存与加载时间 | 未测 | 若过重，改为 3 个（A1+A2 合并、A4+A5 合并） |
| 5 | `intent: approval` 的 Web 渲染在无人值守场景的表现 | 文档称 `askTimed` 可续答 | 门禁体验 |
| 6 | policy guard 能否只作用在某个 agent scope | `restrict` 明确要求 scope；`guard` 语义未细读 | 渲染件防手改的强度 |

**已知的、无法在 DSH 上消除的三个限制**（必须写进用户文档，不要假装解决）：

1. **门禁无法离人**。没有真人在线就无法通过；`askTimed` 只是把"等"变成"可续答"。
2. **token 预算是事后计量**。V3 §3.9 的"超 150% 转人工"只能在阶段结束后触发。
3. **模型的自主调用仍然存在**。`awf_run` 是模型可调工具，模型可以"不调"。防线是：状态机只由它推进，不推进就没有产物；而不是靠模型自觉。

---

## 15. 与 V3 / DS-V5 的章节对照

| V3 章节 | 本文件 | 变化 |
| --- | --- | --- |
| §2.1 角色 | §2.1、§3 D3 | A1–A5 由 preset 承载；A0 拆三层且执行层是代码 |
| §2.2 工作流 | §4.2 | 状态机修掉 A2 断链、G1 走向 |
| §3.6 Evidence Verifier | §6.2 | 从"组件要求"变成可执行代码 |
| §3.7 Gate Engine | §6.3 | C01–C20 分档 + 补 C21 |
| §3.9 模型分层与预算 | §8 | effort 可达性差异；预算事后化 |
| §4.4 状态机 | §4.2 | 14 状态 + 23 条迁移，全部有守卫与失败去向 |
| §8.1 评审独立性 | §6.5、§8.1 | 从倡议变成可计量 |
| §9 门禁 | §7 | 结论来源从"人传参"改为"提问通道" |
| §10 产物版本 | §6.4 | 渲染与 hash 校验代码化 |
| §13 失败与降级 | §9.1 | 按 DSH 的真实失败模式重写 |
| — | §11 | 新增：存量实现缺陷清单 |
| — | §12、§13 | 新增：可执行的分期与验收 |

---

## 16. 如果只给一周

按这个顺序做，能拿到一个"能跑、能证明、能审计"的最小闭环：

1. **第 1–2 天**：修缺陷 1/2/7，把路由拆成纯函数并补迁移表校验。这是"流程能不能走通"的前提。
2. **第 3 天**：`dispatch.js` 换 `startActivation`，先只用 2 个 preset（`awf-writer` 普通、`awf-reader` 只读）——工具面隔离先粗后细。
3. **第 4 天**：`awf_gate` 收窄参数 + `userQuestions.ask`。这一天的产出是整套设计最有说服力的部分。
4. **第 5 天**：Evidence Verifier 的最小版本（只管 `file:line` 存在性与 hash）。
5. **第 6–7 天**：端到端 fixture + 反作弊四条用例。

其余（渲染器、覆盖矩阵、C21、面板、批次）按 §12 往后排。
