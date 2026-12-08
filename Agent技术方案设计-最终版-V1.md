# 财经云 ETP 关联交易 · 存量 Spring Boot 系统技术设计多 Agent 工作流

| 项 | 内容 |
| --- | --- |
| 文档版本 | V1.0（设计基线） |
| 落地平台 | Claude Code（及其 `.claude/` 目录兼容实现）——每一条规则都以该平台的原语能力为前提 |
| 落地对象 | 财经云 · 税务子产品 **ETP 关联交易**（Jalor 框架 + HIS 平台中间件封装的微服务群） |
| 资产位置 | `.claude/`（workflows / agents / skills / commands）与 `docs/`（知识层与分析产物） |
| 扩展方式 | **约定配置**：模板、知识、规范、检查项一律由 §2 登记的路径加载，代码与脚本内不写业务内容 |

**本文档的性质：** 可交付的设计基线，实施依据。它只回答三件事：**在什么平台上跑**（§1）、**知识和规范从哪个文件来**（§2–§4）、**每个阶段产出什么、怎么判合格**（§5–§13）。§14 给落地顺序，§15 给决策理由。

三条贯穿全文的硬约束：

1. **平台事实优先于设计意图**：workflow 脚本没有文件系统、不能阻塞等人、子代理不能再派发。所有职责按真实原语分配（§1.2 的 K1–K12），不写"应该能"的规则。
2. **业务内容不进代码**：模板、术语、平台能力、检查项全部是**可编辑的数据文件**，按 §2 的路径约定加载；脚本里只放路由与判定逻辑。新增一条检查项、换一版模板，不应改任何 `.js`。
3. **证据可溯源**：任何影响点、设计决策都能回指到 `path:line`、图谱节点、配置项、运行时记录或人的确认；回指不到就写 `evidence_gap`，不许写"应该没影响"。

---

## 0. 阅读约定与优化要点闭环

### 0.1 强制词汇（不得另立同义枚举）

| 约定 | 格式 | 示例 |
| --- | --- | --- |
| 逻辑产物引用 | `ART-XX:vN` | `ART-20:v3` |
| 文件表示引用 | `ART-XX:vN#yaml` / `#markdown` | `ART-41:v3#markdown` |
| 规则 / 验收 / 待澄清 | `R-NNN` / `AC-NNN` / `OQ-NNN` | `R-007` |
| 影响 / 证据 / 冲突 | `IMPACT-NNN` / `EVIDENCE-NNN` / `CONFLICT-NNN` | `IMPACT-011` |
| 设计 / 决策 / 文件 | `DESIGN-NNN` / `ADR-NNN` / `FILE-NNN` | `DESIGN-004` |
| 检查规则 / 检查项 | `C-NN` / `S-NN` 与 `D-NN`、`I-NN` | `C07`、`D03`、`I05` |
| 基线 / 批次 / 工作树 | `BASE-NNN` / `BATCH-NNN` / `WT-NNN` | `BASE-001` |
| 版本语义 | `vN`，N 从 1 递增；`v0` 仅表示"已创建未完成" | `ART-30:v0` |

三层状态词汇分离，任何章节不得混用：

| 层 | 字段 | 枚举 | 归属 |
| --- | --- | --- | --- |
| 流程级 | `workflow_state` | §10.1 的 17 状态 | ART-00 |
| 产物级 | `artifact_status` | `DRAFT` / `VALID` / `STALE` / `INVALIDATED` | ART-02、各产物 |
| 评审级 | `review_conclusion` | `PASS` / `CONDITIONAL_PASS` / `FAIL` | ART-50 |

**第四个维度是验证模式 `verify_mode`**（§5），与 `change_tier`（§5.4）**正交**：前者决定"哪些不确定要人来裁"，后者决定"分析做多深"，二者不得互相替代。

### 0.2 写法纪律

全文只允许三类陈述：

| 类别 | 含义 | 标注方式 |
| --- | --- | --- |
| **平台事实** | 能在 Claude Code 原语清单、本仓库现有资产、已接入技能原文中核实的约束 | 给出来源（文件路径或原语名） |
| **设计决策** | 本文定下的规则，需要人批准或调整 | 进 §15，给理由与代价 |
| **待人工提供** | 只能由人给的事实（基线六项、HIS 能力清单、工作树命名等） | 写"人工提供"，并给缺失时的阻断方式 |

不允许第四类：**把未核实的能力写成既有能力**。凡"由 LLM 执行"的规则，必须显式标注执行者与不可执行时的处置（§9.4）。

### 0.3 九条优化要点 → 落点与验收

| # | 优化要点 | 落点 | 关键机制 | 可验收的检查 |
| --- | --- | --- | --- | --- |
| O1 | 财经云整体架构写入 `AGENTS.md`，ETP 只是其中一个子产品 | §3.1、§3.4 | 平台 / 子产品 / 模块三级；A1–A5 每次派发强制读取并登记 `platform_context_ref` | `AGENTS.md` 含第 1/2 章且八字段齐备；ART-01 有 `platform_context` |
| O2 | 理解各种 HIS 平台能力 | §8.3、§2.4 | `etp-platform-capability` 能力目录，按能力给"封装入口 / 约束 / 检索关键词 / 常见坑" | ART-30 有 `platform_capability_usage[]`；CE-08 闭合 |
| O3 | 检索优先 ide-index-mcp + skill，而非 grep，需改系统级 prompt | §4.1–§4.3 | 三级检索阶梯（IDE → 图谱 → 静态）；写进 `AGENTS.md` 第 3 章与子代理工具授权 | `AGENTS.md` 第 3 章存在；A3/A4/A5 的 `tools` 含 MCP；产物有 `retrieval_mode`；M12 ≥ 0.95 |
| O4 | 数据架构 skill：DDL/DML 规范、渐进式 references、可直接执行 SQL、用于 A4 独立评审 | §8.1 | `etp-data-schema-design` + ART-45/46 + `D01–D12` | `schema.sql` 可在测试库执行；A5 独立复算 |
| O5 | 接口/MQ skill：references 规范、给开发者的说明文档、用于 A4 独立评审 | §8.2 | `etp-api-mq-design` + ART-47/48 + `I01–I12` | ART-47/48 达"可直接联调"标准；A5 独立复算 |
| O6 | 三种验证模式：快速 / 迭代 / 最终 | §5 | `verify_mode: quick / iterative / final`；用"必须人裁要素"的确定性判定表替代 draft/final 二分 | 三模式各跑通一次；CE/AE 判定表可执行 |
| O7 | 多 US 并行，每个 US 跑完整流程 | §6 | `BATCH-NNN` + `portfolio.yaml` + 每 US 独立工作树 + `awf-batch` | 两 US 改同表时判 `serial`；每 US 各自达 DoD |
| O8 | 验证动态配置要调用对应 skill | §8.4、§10.1 | 运行时证据四通道：`dbx` / `ij-debugger` / 平台入口 / 可观测入口，未登记即不可用 | ART-32 有 `runtime_proven` 证据与通道记录 |
| O9 | 每个 US 在当前分支新建工作树 | §6.3 | `--worktree <path>` 显式入参；`base_commit == 工作树 HEAD` | `git worktree list` 可见；C12 通过；`ide_opened` 已置 |

---

## 1. 运行载体与约束

**本章是全文的地基。** 任何后续规则若违反 K1–K12，视为设计缺陷，不予实现。

### 1.1 三种原语

| 原语 | 载体 | 能做 | 限制（必须让步的事实） |
| --- | --- | --- | --- |
| **Workflow 脚本** | `.claude/workflows/awf.js` | 按状态路由、以 `agent(prompt, opts)` 派发子代理、收结构化结果、`phase()`/`log()` 记进度、返回停点 | 无文件系统、无网络、无定时器；**不能阻塞等人**；不能嵌套 workflow；单次调用有动作上限 |
| **子代理** | `.claude/agents/*.md` | 独立上下文执行一个阶段，可用 `Read/Grep/Glob/Bash/Write/Edit` | **不能再派发**；无跨调用记忆；单次上下文有限；可能返回 `null` |
| **技能** | `.claude/skills/*/SKILL.md` | 可复用规则、模板与操作流程；由主线程或子代理显式加载 | 是文档不是代码；不会被自动执行；渐进式加载靠"索引 + 按需读 reference"纪律 |

**命令已并入技能。** 原 `.claude/commands/etp-awf-*.md` 的七条命令现在都是 `.claude/skills/etp-awf-*/SKILL.md`，与其它技能同一形态。形态统一后，区分只剩**语义**这一层：

| 类别 | 内容 | 由谁加载 | 干什么 |
| --- | --- | --- | --- |
| **操作技能** | `etp-awf-start` / `-run` / `-status` / `-gate` / `-rerun` / `-review` / `-batch` | 主线程 | 改状态、写审批、建工作树这些"要等人、要写盘"的活 |
| **领域技能** | `etp-awf-workflow`、`etp-requirement-fetch`、`etp-code-graph-query` 等 11 个 | 主线程或 A1–A5 子代理 | 提供状态机、检索阶梯、数据/契约规范、评审标准等规则与模板 |

原先靠 `allowed-tools` 做的工具授权，现在写在操作技能正文首节（「使用前须具备的工具」）：skill 本身不约束工具，所以改为**先声明需要什么、缺了就停下告诉人**，而不是假装有约束。

补充事实：

- **MCP 服务器**（`intellij-index`、`idea`）与**外部 CLI**（`dbx`）只对持有对应工具的会话可见；子代理的 `tools` 决定能否调用。
- **Git 工作树**是文件系统层面的事实，与脚本无关：脚本只能接收路径参数，**创建与校验工作树必须由主线程加载的操作技能或 controller 子代理执行**。
- **Agent Teams** 是另一套原语，本方案不使用它跑 US 流程（理由见 §6.4）。

### 1.2 十二条架构约束

| # | 约束 | 设计后果 |
| --- | --- | --- |
| **K1** | 脚本无文件系统 | 一切"读 manifest / 算 sha256 / 校验字段 / 写登记 / 建工作树"交给 **A0 执行层子代理 `etp-awf-controller`**；脚本只读 `args` 与子代理返回的结构化结果 |
| **K2** | 脚本不能等人 | 所有等待型状态都是**停点**：返回 `{stop, gate/reason, next}` 后结束，由主线程加载操作技能接手 |
| **K3** | 子代理不能再派发 | A1–A5 **互不调用**；"让 A3 补一下"只能通过 ART-52 修订指令 + 重新路由实现 |
| **K4** | 子代理无记忆 | 每次派发必须重新装配完整上下文（§11.2 的 12 项）；缺一项子代理就会去猜 |
| **K5** | 子代理可能返回 `null` | 按"未产出"处理：重试一次，两次皆空则置 `BLOCKED`，**不得按成功推进** |
| **K6** | 单次调用有动作上限 | `maxActions` 默认 8、上限 20；预算不足主动停；返回 `status: max_actions`，再次加载 `etp-awf-run` 从原状态继续 |
| **K7** | 状态只能一处写 | `workflow-manifest.yaml.status` **只允许主线程加载的操作技能与 `etp-awf-controller` 写**；A1–A5 只写自己阶段目录 |
| **K8** | 一次调用只处理一个 US | 多 US 并行 = **批量调度器 + 每个 US 一次完整调用链**（§6）；脚本本身不并发 |
| **K9** | 状态与阶段必须一致 | `forceStage` 与 manifest 状态不一致时脚本报错退出，不改任何产物（防跳过上游） |
| **K10** | 技能不会被自动加载 | 所有"必须遵守的规范"必须在**两处**出现：`AGENTS.md`/`CLAUDE.md` 的强制阅读表 + 子代理 frontmatter 的 `description`；只写进 Skill 等于没生效 |
| **K11** | IDE 索引工具有前置条件 | 工作树必须先 `ide_open_project` 才能被索引；`isDumbMode` 期间不得降级到 grep（§4.2） |
| **K12** | 运行时证据依赖外部接入 | `dbx` 与 `ij-debugger` 可用；**分布式 Trace、MQ 拓扑、配置中心下发值**在本仓库无既定工具，只能按 §8.4 的通道登记表启用；未启用的通道必须写 `evidence_gap` |

### 1.3 A0 的三角色拆分

A0 不是"一个全能 Agent"，按 K1/K2/K7 必须拆三层：

| 层 | 载体 | 只做 | 绝不做 |
| --- | --- | --- | --- |
| **决策层** | `.claude/workflows/awf.js`（+ `awf-batch.js`） | 状态路由、阶段派发、schema 校验、停点返回、轮次与上限控制、批量 US 排序 | 读写文件、算 hash、判断业务内容 |
| **执行层** | `etp-awf-controller` 子代理 | Preflight、读 manifest、产物八步校验、C 规则机械判定、sha256 登记、写 `00-workflow/`、**校验（不创建）工作树** | 做需求/影响/设计/评审结论；写其他阶段目录 |
| **门禁层** | 主线程 `etp-awf-*` 操作技能 | 展示阻断项、收集审批人结论、写 `approvals`、改状态、跑 rerun、**创建工作树** | 替用户填审批人、把未回复记为通过、默认同意 |

```mermaid
flowchart TB
    subgraph MT["主线程 · 门禁层（人机交互，唯一能建工作树与写审批）"]
        CMD["etp-awf-start · run · batch · gate · status · rerun · review（操作技能）"]
        APV["approvals 唯一合法写入点"]
        WT["git worktree 创建与登记（O9）"]
    end
    subgraph DEC["awf.js · 决策层（无文件系统，只能停点）"]
        ROUTE["ROUTE 状态路由<br/>maxActions / budget 守卫"]
        BATCH["awf-batch.js<br/>按 portfolio 依次派发单 US 链"]
    end
    subgraph EXE["etp-awf-controller · 执行层（只写 00-workflow/）"]
        PRE["Preflight：manifest / 基线 / 工作树校验"]
        VER["八步校验 + C 规则 + sha256 登记"]
    end
    A1["A1 需求获取 01-source"]
    A2["A2 需求澄清 02-requirement"]
    A3["A3 影响分析 03-impact"]
    A4["A4 技术设计 04-design"]
    A5["A5 独立评审 05-review"]
    CMD --> WT --> ROUTE
    BATCH --> ROUTE
    ROUTE -->|agent()| EXE
    ROUTE -->|agent()| A1 & A2 & A3 & A4 & A5
    A1 --> A2 --> A3 --> A4 --> A5
    A5 -->|FAIL / ART-52| ROUTE
    EXE --> ROUTE
    A2 -->|门禁| CMD
    A3 -->|门禁| CMD
    A5 -->|门禁| CMD
```

**为什么必须这样拆**（三条硬理由，是权限问题，不是纪律问题）：

1. **门禁只能由主线程写**：若子代理能改状态，A5 想让自己通过就改一个字段。
2. **文件操作需要独立预算**：脚本读不了文件；controller 有独立上下文专做机械校验，不挤占业务阶段。
3. **门禁天然异步**：人可能第二天才看，脚本只能"停下"，主线程加载操作技能接手。

### 1.4 接受的四项代价

| 事实 | 代价 | 接受方式 |
| --- | --- | --- |
| 脚本一次只推进有派发对象的状态 | 一次 `etp-awf-run` 可能只走 1–2 个阶段 | 明确接受；一轮到底反而不利于人复核 |
| 脚本无文件系统 | controller 每轮重新读 manifest | 接受；manifest 很小，避免状态缓存不一致 |
| 子代理无记忆 | 派发 prompt 变长（12 项） | 接受；用 §11.2 模板固化，模板缺失即视为设计缺陷 |
| 不能嵌套 | 无法"A4 内部拉起 A3" | 用 ART-52 修订指令 + 路由回流替代 |

---

## 2. 约定配置：模板、知识与规范都从文件加载

**这一章回答"新增一条检查项、换一版模板、补一条平台能力，要改什么"。** 答案是：只改 §2.4 登记的那个文件，不改代码。这是本方案与"把规则都写在 prompt 和脚本里"的根本分野。

### 2.1 三条硬规则

| # | 规则 | 违反后果 |
| --- | --- | --- |
| **CF-1** | `.claude/**/*.js`、`.claude/**/*.mjs` 与命令文档中**不得出现业务内容**：具体表名、字段名、错误码、检查项判定阈值、平台类名、行业术语 | 规则散落，改一处漏三处；测试断言与实现脱节 |
| **CF-2** | 一切可变内容以**数据文件**存在，路径在 §2.4 登记；加载失败有明确定义的行为（§2.5 右列），不静默降级 | 缺文件时流程"看起来正常但判不对" |
| **CF-3** | 每个配置文件带 frontmatter 元数据（`id` / `version` / `status` / `effective_from` / `applicable_modules` / `defaults`），由八步校验第 2 步与 C12 机械校验 | 无法判断"这份规范是否适用于本 US、是否已废弃" |

CF-1 的判定方式很朴素：对脚本与命令做关键词扫描，命中业务词库即失败（词库本身也在 §2.4 登记）。这把"不准写死"从人的纪律变成 CI 断言。

### 2.2 配置根（唯一的路径事实源）

| 键 | 路径 | 装什么 | 谁读 | 缺失时 |
| --- | --- | --- | --- | --- |
| `knowledge.l0` | `AGENTS.md` 第 1 章 | 财经云平台知识 | 全部子代理 | **停 `CREATED`**（C12） |
| `knowledge.l1` | `AGENTS.md` 第 2 章 | ETP 子产品知识 | 全部子代理 | **停 `CREATED`**（C12） |
| `knowledge.l2` | `docs/knowledge/modules/<module>.md` | 模块级知识 | 命中 `applicable_modules` 的阶段 | 未命中模块不阻断；命中却缺失 → 该模块结论 `evidence_gap` |
| `knowledge.glossary` | `docs/knowledge/etp/glossary.md` | 领域术语 | A2、A4 | 术语缺失 → A2 只能提 `OQ`（AE-05） |
| `skill.<name>` | `.claude/skills/<name>/SKILL.md` + `references/` | 规范与检查项 | 对应阶段子代理 | **该阶段不可执行 → `BLOCKED`** |
| `template.source` | `.claude/skills/etp-design-doc-writing/references/source-template.md` | ART-11 模板 | A1 | 用内建最小骨架，并在 ART-03 记 `template_missing` |
| `template.requirement` | 同目录 `requirement-template.md` | ART-21 模板 | A2 | 同上 |
| `template.impact` | 同目录 `impact-template.md` | ART-31 模板 | A3 | 同上 |
| `template.design` | 同目录 `design-template.md` | ART-41 模板 | A4 | 同上 |
| `template.review` | 同目录 `review-template.md` | ART-51 模板 | A5 | 同上 |
| `template.ddl` | `.claude/skills/etp-data-schema-design/references/50-sql-template.md` | ART-45/46 模板 | A4 | **不产出 ART-45 → BLOCKED**（D 类为 BLOCKER 项） |
| `template.contract` | `.claude/skills/etp-api-mq-design/references/{40-doc-template-api,41-doc-template-mq}.md` | ART-47/48 模板 | A4 | **不产出 ART-47/48 → BLOCKED** |
| `checklist.s` | `.claude/skills/etp-legacy-saas-analysis/references/saas-checklist.md` | S01–S15 口径 | A4/A5/controller | C15 `fail` |
| `checklist.d` | `.claude/skills/etp-data-schema-design/references/60-checkpoints-d01-d12.md` | D01–D12 口径 | A4/A5/controller | C15 `fail` |
| `checklist.i` | `.claude/skills/etp-api-mq-design/references/50-checkpoints-i01-i12.md` | I01–I12 口径 | A4/A5/controller | C15 `fail` |
| `capability.catalog` | `.claude/skills/etp-platform-capability/references/capability-index.md` | HIS 能力目录 | A3/A4/A5 | 能力判定不可用 → 相关结论全为 `needs_runtime_confirm`（§8.3） |
| `runtime.channels` | `.claude/skills/etp-runtime-evidence/references/platform-query.md` | R3/R4 通道登记表 | A3/A5 | 未登记入口 = 不可用（§8.4） |
| `runtime.dbx` | `.claude/skills/etp-runtime-evidence/references/dbx-queries.md` | R1 查询模板 | A3/A5 | R1 不可用，记 `evidence_gap` |
| `runtime.debugger` | `.claude/skills/etp-runtime-evidence/references/logpoint-recipes.md` | R2 logpoint 模板 | A3/A5 | R2 不可用，记 `evidence_gap` |
| `batch.portfolio` | `docs/awf/portfolio.yaml` | 批次与冲突 | `awf-batch` | 单 US 模式不需要 |
| `batch.template` | `docs/awf/portfolio.template.yaml.md` | 批次模板 | `etp-awf-batch add` | 无法建批次 → 降为单 US 串行 |
| `defaults` | `.claude/awf-config.yaml` | 覆盖 §2.5 的默认值 | 全部 | 用 §2.5 右列的代码内建默认值 |

**为什么这是一张表而不是散落各处**：K10 说明技能不会被自动加载，所以"去哪里读"必须有一份清单被所有阶段共享。这张表就是那份清单——它同时是**扩展点索引**（加东西改哪一行）和**故障排查入口**（某个能力不对，先看对应文件是否存在、版本是否对）。

**落地状态**：已落地为 `.claude/awf-config.yaml`（`kind: awf-config`，32 个路径项 + 默认值段）。该文件是路径与默认值的唯一事实源；代码内建默认值（§2.5）只在配置根**缺键**时逐键回落，不是整体回落。`tests/awf-workflow.test.mjs` 断言三件事：登记的每个路径真实存在、技能清单与 `.claude/skills/` 目录一一对应、默认值与 `awf.js` 的内建常量一致。

### 2.3 配置文件的统一格式

所有 Markdown 配置（技能 references、模板、检查项、知识层）使用同一头结构，正文不设格式约束：

```markdown
---
id: checklist.d                  # 与 §2.4 的键一致
version: 3                       # 变更即递增；基线登记的就是它
status: ACTIVE                   # ACTIVE | DEPRECATED
effective_from: 2026-12-01
applicable_modules: [*]          # 或具体模块名；用于 C23 的模块交集判定
owner: DBA + 架构组              # 维护人，用于"找谁问"
defaults:                        # 本文件自己的默认值，可被 awf-config 覆盖
  strict_mode: false
---
正文……
```

必填四件：`id`、`version`、`status`、`owner`。缺任一 → 八步校验第 2 步失败，不推进。`applicable_modules: [*]` 表示"全模块适用"，是默认值。

### 2.4 文件清单与扩展点

这份清单取代了所有"某某能力见某目录"的散落描述。**每一行都是唯一的添加位置**：

| 我要加 / 改 | 改哪个文件 | 不需要动 |
| --- | --- | --- |
| 一条平台能力（封装入口、约束、坑） | `capability-index.md` 加一行；细节进 `references/{mq,cache,config,scheduler,gateway-auth,storage,observability}.md` | 任何 `.js` |
| 一条数据设计检查项 | `60-checkpoints-d01-d12.md` 加一节；阈值与正反例同文件 | 脚本、A4/A5 prompt |
| 一条契约检查项 | `50-checkpoints-i01-i12.md` | 同上 |
| 一条 SaaS 检查项 | `saas-checklist.md` | 同上 |
| 一个运行时查询模板 | `dbx-queries.md`（R1）或 `logpoint-recipes.md`（R2） | 同上 |
| 一个可用的平台查询入口 | `platform-query.md` 登记 `access_mode` 与权限 | 同上 |
| 产物模板的一节 | `etp-design-doc-writing/references/*-template.md` | 同上 |
| 一个业务术语 | `docs/knowledge/etp/glossary.md` | 同上 |
| 一个模块的知识 | 新建 `docs/knowledge/modules/<module>.md`（照 `_TEMPLATE.md`） | 同上（按 `applicable_modules` 自动命中） |
| 一个阶段的职责边界 | `.claude/agents/<agent>.md` 的"工具授权"与"禁止"两节 | 脚本 |
| 一条状态迁移 | `.claude/workflows/awf.js` 的 `ROUTE` + `orchestration-rules.md` §1（两处必须同改） | — |
| 一条 C 规则 | `gates-and-checks.md` §4 + `awf.js` 的 `STAGES[].checks`（两处必须同改） | — |

最后两行是**唯一需要改代码的场景**，因为它们本身就是流程逻辑而非业务内容——这是 CF-1 的边界。

**新增文件时的登记要求**：任何被流程读取的文件，必须在配置根加一行（`path` + `stores` + `readers` + `missing`）。未登记的文件等同于不存在——子代理不会去猜路径。`origin: generated` 用于每个批次由人新建的产物（如 `portfolio.yaml`），这类项缺失是常态，不按腐坏处理。

当前技能清单（11 个，共 55 个文件）：

| 技能 | 何时读 | 提供什么 |
| --- | --- | --- |
| `etp-awf-workflow` | 每次加载操作技能、每个子代理启动 | 状态机、产物协议、C01–C24、CE/AE 要素、门禁、上下文装配、编排规则 |
| `etp-code-graph-query` | A3/A4/A5 检索前后 | 三级检索阶梯、证据九型、降级登记 |
| `etp-platform-capability` | A3/A4/A5 判"是否用了/是否绕过平台封装" | HIS 能力目录（8 个能力域） |
| `etp-runtime-evidence` | A3/A5 需要运行时事实 | 四通道、授权红线、证据格式 |
| `etp-data-schema-design` | A4 数据设计、A5 数据专项 | DDL/DML 规范、可执行 SQL 模板、D01–D12 |
| `etp-api-mq-design` | A4 契约设计、A5 契约专项 | 接口/MQ 规范、开发者文档模板、I01–I12 |
| `etp-legacy-saas-analysis` | A2–A5 SaaS 判断 | 多租户、存量兼容、迁移、权限、计费、MQ、可观测；S01–S15 |
| `etp-design-doc-writing` | A1–A4 落盘前 | 五类文档模板与双产物规范 |
| `etp-design-review` | A5 评审、G3 前自查 | 八层评审标准、问题分级、修订指令格式 |
| `etp-requirement-fetch` | A1 取 US | 平台对接（当前占位，接口待接） |
| `etp-project-checklist` | A3–A5 项目特有检查项 | 在线文档加载（当前占位，来源待补） |

后两个是**空实现技能**：`SKILL.md` 里只有契约（输入、输出、失败行为），正文标注 `待补`。它们被创建成技能而不是留白，是为了让"什么时候有、缺了怎么办"在流程里就有答案，而不是等人想起来。

### 2.5 缺省与默认值

默认值分三层，优先级从低到高：**代码内建 → `.claude/awf-config.yaml` → US 级 ART-01**。任何一层缺失都取上一层，不报错；只有"抑制性默认"（如 `verify_mode`）缺失才拒绝启动。

| 键 | 内建默认 | 说明 |
| --- | --- | --- |
| `verify_mode` | **无默认，必填** | `etp-awf-start` 缺参数即拒绝。理由：默认成 `quick` 会让"未评审"变成习惯 |
| `change_tier` | `T1` | 由 §5.4 规则表判定后覆盖；模型只提命中项 |
| `maxActions` | `8` | 上限 20 |
| `budget.floor` | `50000` | 剩余预算低于此值主动停 |
| `retrieval.budget.a3` | L1 ≤ 60 / L2 ≤ 20 / R1 ≤ 10 / R2 ≤ 5 | 超限记 `truncated` 并降置信度 |
| `retrieval.budget.a5` | L1 ≥ 10 / L2 ≥ 3 / R1 ≥ 1 / R2 ≥ 1 | 下限，不得压缩 |
| `risk.default` | `MEDIUM` | 无命中项时的等级 |
| `checklist.strict_mode` | `false` | `true` 时 `not_applicable` 也必须有证据 |
| `artifact.status.quick` | `DRAFT` | `quick` 下强制，不可配置为其他值 |
| `gate.timeout` | G1 2 天 / G2 1 天 / G3 3 天 | 超时 `TIMED_OUT` → `BLOCKED`，**不自动批准** |
| `resource.ide_windows` | `2` | 批量调度限流用 |
| `template.missing` | `builtin_skeleton` | 模板缺失时用最小骨架 + 记 `template_missing`；唯一例外是 `template.ddl` / `template.contract`（直接 `BLOCKED`） |

**"保留默认选项"的含义**：所有可配置项都有确定的内建默认值，装好即可跑，不要求团队先写一堆配置。配置是**覆盖**，不是前置条件——只有 `verify_mode` 例外，因为它是"风险态度"而非"技术参数"，必须由人每次表态。

### 2.6 配置校验（并入现有校验，不新增规则号）

| 校验 | 由谁 | 失败处置 |
| --- | --- | --- |
| 路径存在性与 frontmatter 四必填 | controller 八步校验第 1、2 步 | 不推进，返回缺失清单 |
| `version` 与 ART-01 登记一致、`status=ACTIVE`、`applicable_modules` 与本 US 模块有交集 | C12 / C23 | 不推进；已废弃条目引用按 `HIGH` 风险处理 |
| `content_hash` 与磁盘一致 | C12 | 基线失效，停 `CREATED` |
| 业务词库扫描（CF-1） | 一致性测试 | CI 失败 |

不新增 C 规则编号，是因为这些检查在语义上就是 C12（基线一致）与 C23（引用活跃规范）的判定项——另起编号只会让 24 条变 27 条，而判定口径一字未变。

### 2.7 扩展一个能力的三步

```text
① 在 §2.4 对应文件里加一节（带 frontmatter，version +1）
② 若新增文件：在 .claude/awf-config.yaml 加一行键
③ 跑一致性测试（路径存在 + frontmatter 合法 + 业务词库扫描）
```

不需要改脚本、不需要改子代理 prompt、不需要重发版本号到别处——因为子代理读的是"§2.4 登记的路径"，而不是某份文档的某个章节号。

---

## 3. 知识层：财经云 · HIS 平台 · ETP

**这一章回答"Agent 凭什么理解这个系统"。** 财经云是一个微服务群的税务系统，ETP 只是其中一个子产品；不了解 Jalor 与 HIS 的平台封装，任何影响分析都会把"框架行为"当"业务行为"。

### 3.1 三级分层（O1）

| 级 | 文件 | 内容 | 谁维护 | 谁读 |
| --- | --- | --- | --- | --- |
| **L0 平台级** | `AGENTS.md` 第 1 章「财经云系统架构」 | 微服务全景、服务边界、部署形态、中间件总览、跨产品调用关系、ETP 在其中的位置 | 架构组 | 全部子代理（强制） |
| **L1 子产品级** | `AGENTS.md` 第 2 章「ETP 关联交易」+ `docs/knowledge/etp/**` | 业务边界、核心领域对象、关键流程、模块划分、与其它子产品的契约 | ETP 研发负责人 | 全部子代理（强制） |
| **L2 模块级** | `docs/knowledge/modules/<module>.md` | 单模块的包结构、对外接口、数据表归属、定时任务、配置项、已知历史包袱 | 模块 owner | 按 `applicable_modules` 命中的阶段 |

L0/L1 的必填字段（缺项视为基线无效，C12 判定）：

| 字段 | L0 要求 | L1（ETP）要求 |
| --- | --- | --- |
| `system_name` / `product_name` | 财经云 | ETP 关联交易 |
| `architecture_style` | 微服务（Spring Boot + Jalor） | 沿用 L0，注明本产品用到的服务集合 |
| `service_map` | 服务名 → 职责 → 依赖中间件 | ETP 各微服务 → 职责 → 依赖 |
| `middleware_stack` | 注册中心 / 配置中心 / MQ / 缓存 / 调度 / 网关 / 存储 | 各中间件在 ETP 的实例与命名空间 |
| `framework_conventions` | Jalor 的分层、异常、事务、日志、鉴权约定 | ETP 的定制与例外 |
| `tenant_model` | 租户维度、隔离级别、数据过滤方式 | ETP 的租户字段与特殊租户 |
| `integration_points` | 与其它产品的契约（接口/MQ/共享表） | ETP 的上下游清单 |
| `glossary` | 平台术语 | 税务与关联交易术语 |

**为什么必须进 `AGENTS.md` 而不只进 Skill**：K10——技能不会被自动加载。`AGENTS.md` 是仓库级最高优先级的常驻规范，只有放在那里，任何新起的会话（包括人手工开的）才会默认读到财经云全景。Skill 负责"怎么做"，`AGENTS.md` 负责"这是什么系统"。

### 3.2 知识的来源与时效

| 来源 | 可信度 | 用法 |
| --- | --- | --- |
| HIS 平台官方文档 | 高 | 进能力目录，每条给 `evidence_source` |
| 二方包源码（`his-starter-*`） | 高 | 用 `ide_find_definition` 读源码确认行为；只信任基线 commit 上的源码 |
| 本产品既有实现 | 中 | 视为"事实但可能过时"，引用时必须写"现状如此，非推荐做法" |
| 历史工单 / 故障复盘 | 中 | 只作 `trap` 来源，不作需求来源 |
| 人的口述、聊天记录 | 低 | 必须转成 `human:<decision-id>` 并记入 ART-03 审计 |

**时效**：所有配置文件带 `effective_from` / `status`。A0 建基线时按 `applicable_modules` 与 `status` 筛选；C23 校验"未引用已废弃条目"。已废弃条目仍可读，但引用时必须显式标注并按 `HIGH` 风险处理。

### 3.3 领域对象与术语表（最小集）

A2 的规则抽取需要领域词汇，否则会把"关联交易申报"当成"普通申报"。`docs/knowledge/etp/glossary.md` 至少覆盖：

| 类 | 条目示例 | 为什么必须给 |
| --- | --- | --- |
| 业务实体 | 关联方、关联关系、交易类型、同期资料、本地文档、国别报告 | 决定表结构与契约字段命名 |
| 状态机 | 申报状态、审核状态、归档状态 | 决定存量行为兼容点 |
| 计算口径 | 关联交易金额、占比、阈值、年度归属 | 命中 **BLOCKER**（§9.3） |
| 多租户 | 纳税主体、集团、代理机构 | 决定隔离边界（**BLOCKER**） |
| 外部口径 | 税务局报文、申报表样、政策版本 | 决定对外契约兼容策略 |

术语表缺条目时，A2 只能提 `OQ-NNN`，**不得自造译名或扩写口径**。

### 3.4 与产物的连接

每个阶段的产物必须声明它读了哪一级知识：

```yaml
platform_context_ref:
  l0: {path: AGENTS.md, section: 财经云系统架构, content_hash: sha256:...}
  l1: {path: AGENTS.md, section: ETP 关联交易, content_hash: sha256:...}
  l2: [{module: etp-declaration, path: docs/knowledge/modules/etp-declaration.md, content_hash: sha256:...}]
  capabilities_used: [HIS-MQ-01, HIS-CACHE-03]
```

八步校验第 8 步校验该字段非空；C12 校验 `content_hash` 与基线一致。缺 L0/L1 时**停在工作流创建阶段**（`CREATED`），不得开始 A1——A1 的范围判断本身就依赖 L0/L1。

---

## 4. 检索与证据体系

**这一章回答"结论从哪来、怎么证明"。** 任何影响点、设计决策都能回指到具体代码位置、IDE 符号、图谱节点、配置项、运行时记录或人的确认；回指不到就写 `evidence_gap`。

### 4.1 三级检索阶梯（O3）

`ide-index-mcp` 提供了 grep 永远替代不了的能力：语义引用、接口实现集合、调用层级、继承链、编译器诊断。所以它必须是第一级。

| 级 | 手段 | 适用问题 | 何时必须用 | 何时不得使用 |
| --- | --- | --- | --- | --- |
| **L1 语义层** | `intellij-index` MCP（`ide_find_definition` / `ide_find_references` / `ide_call_hierarchy` / `ide_find_implementations` / `ide_type_hierarchy` / `ide_find_super_methods` / `ide_find_class` / `ide_find_symbol` / `ide_symbol_info` / `ide_search_text` / `ide_diagnostics`） | 符号是否存在、谁引用、谁实现、调用链、继承关系、编译态是否成立 | 判定"改这个方法会影响谁"、"这个接口有几个实现"、"这条链是不是必经"时**必须**先用 L1 | 索引不可用且已按 §4.2 走完全部重试与降级记录之后 |
| **L2 图谱层** | 公司统一知识图谱 MCP（`blast_radius`、`table_field_usages`、`api_consumers`、`message_producers/consumers`、`config_references`、`permission_references`、`tenant_context_paths`、`jobs_touching`、`cross_module_calls`、`entities_by_capability`） | 跨模块/跨仓库扩散、表字段读写方、契约消费方、租户上下文路径 | 需要"全仓乃至跨仓"的广度时 | 图谱 node 无法复核到 `file:line` 时，只能作为线索 |
| **L3 静态层** | `Grep`/`Glob`/`Read` + `rg` | 配置文件、SQL/XML、注解、字符串常量、注释线索、全仓字面量 | L1/L2 都无覆盖（MyBatis XML、`.properties`、脚本） | **不得**用它替代语义检索得出的"引用集合/实现集合"结论 |

**硬性纪律**（写进 Skill、`AGENTS.md`、子代理 prompt 三处，K10）：

1. **先 L1 后 L3**。凡"找引用、找实现、找调用链、找定义"四类问题，未调用 L1 直接给 `Grep` 结果，判决为**检索违规**，该证据不得进入 A5 独立复核。
2. **L1 结论也必须落 `file:line`**。`ide_find_references` 返回的是符号位置，产物里仍要写 `path:line`，因为证据校验只认文件行号（§4.5）。
3. **降级必须登记**。每份产物记录 `retrieval_mode: ide_index | graph | graph_export | static`，以及降级原因与被禁用的级别。
4. **一次结论可多级并用**。例如"IMPACT-003 影响 5 个调用方"应同时给 `ide_index`（引用集合）与 `graph`（跨模块扩散）；两级一致置信度最高，冲突时以 L1 + 代码复核为准。

### 4.2 IDE 索引的使用条件（K11）

`ide-index-mcp` 不是"随时可用的 grep 替代品"，它有明确的准入与失败语义：

| 事实（来源：`Skills/ide-index-mcp/SKILL.md`、`references/tools-reference.md`） | 强制动作 |
| --- | --- |
| 多数工具要求 smart mode；`isDumbMode: true` 时失败 | 先 `ide_index_status`；为真则**轮询等待**，禁止改用 grep 顶替，禁止改用内置 `mcp__intellij__*` |
| 至少需有一个项目在 IntelliJ 打开；`ide_open_project` 默认禁用 | **每个 US 工作树在使用 L1 前，必须先 `ide_open_project {path: <worktree 绝对路径>}`**（§6.3）；失败则记 `ide_index_unavailable` 并降级 |
| 工作树没有 `.idea` 也可以打开，IntelliJ 会自建项目配置 | 不得因为"工作树没有 .idea"就跳过 L1 |
| 外部写入后索引可能陈旧 | 若检索结果稀疏，先 `ide_sync_files` 再重试同一调用 |
| 行列 1-based，列必须落在符号名上 | 定位类调用前先 `ide_file_structure` 或 `Read` 确认位置 |
| `symbolId` 会过期（重启/关闭项目/1 小时无活动/文件变更） | 遇 `SYMBOL_ID_EXPIRED` 重新发现；**不得把 symbolId 写进产物当证据**（写 `path:line`） |
| 分页 `pageSize` ≤ 500，`hasMore:true` 且无 cursor 表示缓存上限 | 收窄查询，**不得据此断言"只有这些引用"** |
| 一批工具默认禁用，直接调用被拒 | 启用清单进团队环境前置条件（§14.1），未启用时按降级处理并记录 |

### 4.3 系统级 Prompt 的三处改动（O3 的落地）

只改其中一处等于没改（K10）：

**（1）`AGENTS.md` 第 3 章「检索纪律」**：见本仓库 `AGENTS.md`，全文可直接使用。要点是四条：四类问题必须用 `intellij-index`；图谱结论必须复核到 `file:line`；`Grep`/`Glob` 只用于配置与 SQL 类；IDE 不可用时的重试顺序，降级必须登记。

**（2）子代理 frontmatter 的工具授权**：现有六个子代理的 `tools` 全是内置工具，`ide_*` 一个都没声明，这是"规定了优先级但拿不到工具"的典型断裂。

| 子代理 | `tools` | 理由 |
| --- | --- | --- |
| `etp-impact-analyst`（A3） | `mcp__intellij-index__*` 只读导航 + `dbx`（只读） | 影响分析是语义检索的主要使用者 |
| `etp-technical-designer`（A4） | `mcp__intellij-index__*` 只读导航 + `ide_diagnostics` | 需确认"改这个签名会破坏谁"、编译态是否成立 |
| `etp-design-reviewer`（A5） | `mcp__intellij-index__*` 全部只读 + `ij-debugger` 只读 logpoint | 独立性要求"用不同实现或不同数据源复核"（§7.6） |
| `etp-awf-controller` | `ide_index_status`、`ide_sync_files` | 校验环节需判断索引是否可用 |
| `etp-requirement-collector` / `etp-requirement-analyst` | 不变（不得读代码） | 职责边界：A1 不读代码、A2 不做代码评估 |

**写操作类工具一律不授予**（`ide_refactor_rename`、`ide_move_file`、`ide_edit_member`、`ide_replace_member`、`ide_structural_search_replace`、`ide_create_file`、`ide_change_signature`、`ide_build_project` 等）。本工作流不写业务代码。

**（3）`etp-code-graph-query/SKILL.md`**：§1 改为三级阶梯，§3「静态模式」开头加：`静态模式是降级路径，不是默认路径；进入静态模式必须在产物中登记降级原因。`

### 4.4 证据类型与校验责任

证据类型九型（与 `artifact-protocol.md` §18 一致）：

| 类型 | 写法 | 适用 | 谁产生 |
| --- | --- | --- | --- |
| `ide_index` | `ide:<symbol 全名>@<path>:<line>` + 关系 | 语义级引用、实现、调用链 | A3/A4/A5 |
| `graph_proven` | `graph:<node-id>` + 关系 + target | 图谱确认的关系 | A3/A5 |
| `static_analysis` | `<path>:<line>` | 代码可见事实 | A3/A4/A5 |
| `configuration_proven` | `<config-path>#<key>` | 配置项与默认值 | A3/A4 |
| `git_history` | `git:<commit>` + 文件 | 历史依据 | A3/A4 |
| `runtime_proven` | `runtime:<channel>/<id>`（§8.4 四通道） | 运行时事实 | A3/A5 |
| `heuristic` | 说明推断链 | 无法直接验证 | 任意，但**不得单独支撑 `HIGH` 及以上风险** |
| `needs_runtime_confirm` | 说明缺什么数据 | 动态/反射/租户差异 | 任意 |
| `evidence_gap` | 说明"缺什么、为什么缺、建议谁补" | 无法获取 | 任意，且必带风险影响 |

**校验责任分工**（K7 的延伸）：

| 环节 | 谁做 | 做什么 | 做不到时 |
| --- | --- | --- | --- |
| 结构校验（引用格式、必填字段、版本一致） | controller | 确定性字符串/数值校验 | 阻断，不推进 |
| 引用存在性（`file:line` 是否真实存在、`graph node` 是否在基线图谱内、`runtime id` 是否可解析） | controller（**允许 `Read`/`git show`，不调模型**） | 逐条核对 | 标 `reference_unverified`，该证据不得进下游 |
| 语义正确性（这条证据是否真的支持这个结论） | A5 独立评审 | 独立检索复核 | 记 `ISSUE`，回 `return_to` |
| 业务口径正确性 | 人（G1/G2/G3） | 门禁判定 | 门禁不通过 |

**明确不做**：不做内容哈希式证据防伪。controller 只能读文件，无法保证"Agent 读到的片段"与"controller 算的片段"是同一语义单元，做出来是伪精确。改为**行号存在性 + 代码复核 + A5 独立复检**三重保障，更弱但真实、可执行。

### 4.5 已知盲区（必须在产物中披露）

命中任一，不得给 `VERIFIED`：

| # | 盲区 | 为什么盲 | 强制动作 |
| --- | --- | --- | --- |
| B1 | 反射 / 动态代理 / AOP 织入 | 静态引用看不到运行期调用 | `needs_runtime_confirm` 或 R2 |
| B2 | MyBatis XML / 动态 SQL 的表与字段 | 表名可能拼接、`<if>` 分支 | 读 XML + R1 比对表结构 |
| B3 | 按配置条件装配的 Bean（`@ConditionalOn*`） | 实际装配由外部配置决定 | R3 取配置值 + R2 确认分支 |
| B4 | MQ 运行时订阅拓扑 | 静态只见注解，消费组与实例在平台侧 | R3；无入口则 `needs_runtime_confirm` |
| B5 | 多租户分支与租户级配置覆盖 | 代码按租户走不同分支 | R1/R3 + S01 |
| B6 | 定时任务的启用状态在数据库 | 代码有 Job，是否启用看表 | R1（调度表） |
| B7 | 外部系统回调进来 | 入口在别的系统 | 记 `evidence_gap`，不得判"无影响" |
| B8 | 已无调用但仍存在的历史接口 | 静态能找到，实际已下线 | R4（访问日志）确认是否仍有流量 |
| B9 | 跨仓库 / 跨产品契约 | 本仓库看不到对方 | L2 图谱（若覆盖）+ 人工确认 |
| B10 | 平台封装的隐式行为（Jalor 拦截器统一加租户条件） | 框架行为不写在业务代码里 | `capability-index.md` 的 `constraints[]` + R2 |

---

## 5. 验证模式：快速 / 迭代 / 最终（O6）

### 5.1 为什么需要三种模式

三个诉求互斥，一种模式满足不了：

- **快速验证**要"一次跑完、人不用介入、遗漏记在文件里"。
- **迭代验证**要"核心要素才找人，非关键的自动过"——需要"核心与非核心"的概念。
- **最终验证**要"所有模糊点都要人裁"——阻断项不能是固定 16 条规则，得覆盖"模糊要素"这一类。

同时，`draft`/`final` 这类二分混用了两个维度——"产物能不能交付"与"要不要人裁"。本方案把两者拆开：`artifact_status` 管前者，`verify_mode` 管后者。

### 5.2 模式定义与行为矩阵

| 维度 | `quick` | `iterative`（默认） | `final` |
| --- | --- | --- | --- |
| 人的介入 | 无（可无人值守跑完） | 仅**核心要素** | 全部**模糊要素** |
| 门禁 G1/G2/G3 | 不停：A0 记 `approval_status: AUTO_SKIPPED`（含义是"未评审"），并写明触发依据 | 停，只审核心要素清单内的阻断项 | 停，审全部阻断项 + 全部待定项 |
| 产物 `artifact_status` | 全部 `DRAFT` | `VALID`（可交付） | `VALID`，G3 后可 `frozen` |
| 能否作为开发交接依据 | **否**（硬性） | 是 | 是 |
| 遗漏要素去向 | `00-workflow/omissions.md`（ART-49，A0 汇总各阶段缺口） | `decision-log.yaml` 的 `deferred[]`，G3 一次性确认 | 不允许遗漏，必须裁决 |
| 终止状态 | `COMPLETED_AUTO`（非正式完成） | `COMPLETED` | `COMPLETED` + `frozen_at` |
| 适用场景 | 预研、口头评估、US 早期判可行性 | 常规交付 | 涉及资金/权限/租户/契约迁移的高风险 US |

`verify_mode` 是 `etp-awf-start` 的**必填参数**，写入 ART-00 与 ART-01；中途只能**升级**（`quick → iterative → final`），升级动作记入 ART-03 审计。降级等于把已有结论的可信度往下调，容易掩盖问题。

### 5.3 核心要素与模糊要素的确定性判定表

**这是本章最关键的部分**：把"什么算核心"交给模型判断，三种模式立刻退化成三种话术。所以两者都定义成字段组合。

**核心要素 CE-01…CE-09（命中任一即"核心"）**：

| ID | 要素 | 判定条件（字段级） | 为何是核心 |
| --- | --- | --- | --- |
| CE-01 | 资金/计费口径 | 命中 `S03`，或涉及金额字段计算 | 算错直接产生资损与对账差异 |
| CE-02 | 权限与鉴权 | 命中 `S02`，或新增/变更权限点 | 越权是安全事件 |
| CE-03 | 多租户隔离边界 | 命中 `S01`，或新增跨租户查询 | 数据串租户不可逆 |
| CE-04 | 对外契约不兼容变更 | 命中 `S04`/`S05` 且 `compatibility.required=true` 且策略为空或不兼容 | 破坏上下游 |
| CE-05 | 数据结构变更且无回滚 | 命中 `S06` 且 `migration.rollback` 为空 | 生产事故无法回退 |
| CE-06 | 存量行为被改变 | `behavior_change=true` 且无兼容策略 | 静默破坏老客户 |
| CE-07 | 必改触点缺证据 | `impact_type=mandatory` 且证据为空或全部 `needs_runtime_confirm` | 影响范围不可信 |
| CE-08 | 平台封装被绕过 | `framework_deviations[]` 非空且无 `waiver_ref` | 绕过 Jalor/HIS 会引发系统性故障 |
| CE-09 | 报表/申报数据口径 | 涉及申报表样、同期资料、国别报告字段 | 监管口径错误代价极高 |

**模糊要素 AE-01…AE-09（命中任一即"模糊"）**：

| ID | 要素 | 判定条件 |
| --- | --- | --- |
| AE-01 | 推断规则 | `source.type=inferred` 且 `confirmation_required=true` |
| AE-02 | 未裁决待定问题 | `open_questions[].blocking=true` 且 `decision_status=pending` |
| AE-03 | 低置信结论 | `confidence=LOW` 且不是 `heuristic` 唯一支撑 |
| AE-04 | 契约兼容策略未选 | `contracts[]` 中两种以上可行策略且未记 ADR |
| AE-05 | 术语/口径歧义 | 术语表无对应条目，或 US 用词与术语表冲突 |
| AE-06 | 数据迁移方案可选 | 多条可行迁移路径且未记 ADR |
| AE-07 | 运行时不可确认 | 存在未关闭的 `needs_runtime_confirm` |
| AE-08 | 设计偏差未获批 | `framework_deviations[]` 存在但 `waiver_ref` 为空 |
| AE-09 | 边界需求 | 规则落在产品边界上（是否属于 ETP 与相邻子产品的分界） |

**三种模式的处置（确定性，不由模型选择）**：

| 要素类别 | `quick` | `iterative` | `final` |
| --- | --- | --- | --- |
| 核心要素 CE-01…CE-09 | 不阻断，逐条写入 `omissions.md`，结论页顶部标 `RISK_UNREVIEWED`（命中 CE-01/02/03 时标 `HIGH_RISK_UNREVIEWED`） | **阻断**，必须由对应门禁确认 | 阻断，且必须给处置（修复/豁免/接受） |
| 模糊要素 AE-01…AE-09 | 不阻断，写入 `omissions.md` | 不阻断，但必须进 `deferred[]`，G3 一次性确认 | **全部阻断**，逐条裁决，不允许 `deferred` |
| 其它（无 CE/AE 命中） | 自动过 | 自动过 | 自动过 |

模式只影响"谁裁"，不改变检查深度：`quick` 下 C12/C13/C14/C03/C05/C18 仍强制（结构完整性）。

### 5.4 change_tier 判定（与模式正交）

| 判定条件（命中任一即升级） | 等级 |
| --- | --- |
| 涉及对外 API / MQ 契约、DB Schema 迁移、权限模型、多租户隔离、计费与申报口径、数据批量读写 | **T2** |
| 跨模块调用、涉及 Jalor/HIS 平台封装变更、存在 `HIGH` 风险触点 | **T2** |
| 单模块内部逻辑、无契约与数据变更 | **T1** |
| 仅配置值、文案、纯展示字段调整，且无契约/数据/权限变更 | **T0** |

| 等级 | A1 | A2 | A3 | A4 | A5 | 门禁 |
| --- | --- | --- | --- | --- | --- | --- |
| T0 | 精简（仅规则与 AC） | 完整 | 最小触点清单 | 精简设计 + 涉及表时必产 `schema.sql` | 仅覆盖审查 | 按模式 |
| T1 | 完整 | 完整 | 完整 | 完整 | 完整，独立检索配额减半 | 按模式 |
| T2 | 完整 | 完整 | 完整 + 四通道运行时证据 | 完整 + 数据/契约专章 | 完整 + 全量独立检索 | 按模式 |

**等级与模式都只能升不能降**：`change_tier` 命中新条件即升级并重跑受影响阶段；`verify_mode` 只能单向升级，升级时重新执行对应门禁（由 `AUTO_SKIPPED` 变为真实审批）。降级必须重开新 US。

| | `quick` | `iterative` | `final` |
| --- | --- | --- | --- |
| **T0**（配置/文案） | 允许；最小产物集 | 允许（推荐） | 允许，但 ROI 低 |
| **T1**（单模块逻辑） | 允许 | 允许（默认） | 允许 |
| **T2**（契约/DB/权限/租户） | **允许，但产物强制 `DRAFT` 且禁交付**；CE 命中必须写 `omissions.md`，命中 CE-01/02/03 时结论页标 `HIGH_RISK_UNREVIEWED` | 允许 | 允许（推荐） |

`quick` + T2 是最危险的组合，本方案不禁止，但强制打标与禁止交付，让人一眼看见风险。

---

## 6. 多 US 并行与 US 工作树（O7、O9）

### 6.1 并行的三个层次

"多 US 并行"不是把多个 US 塞进一次脚本调用（K3/K8 直接禁止），而是三层各解一件事：

| 层 | 解决什么 | 载体 | 机制 |
| --- | --- | --- | --- |
| **文件系统层** | 代码基线互不干扰；A3 检索时不会看到别的 US 的改动 | `git worktree` + 目录隔离 | 每 US 一棵工作树（§6.3） |
| **编排层** | 多个 US 的流程实例同时推进 | `awf-batch.js` + 每 US 一次 `awf.js` 调用 | §6.5 |
| **共享状态层** | 跨 US 的依赖、冲突、文件占用可见 | `docs/awf/portfolio.yaml`（ART-04） | §6.2 |

### 6.2 portfolio.yaml（ART-04）

```yaml
batch_id: BATCH-001
created_at: 2026-12-04T09:00:00+08:00
verify_mode: iterative
parallel_limit: 3
us_list:
  - us_id: US-2026-011
    title: 关联交易申报表新增同期资料校验
    worktree: {path: ../etp-wt-US-2026-011, branch: awf/US-2026-011, base_commit: 8f3a9c2}
    depends_on: []
    conflicts_with: [US-2026-013]
    priority: 1
    status: A3_RUNNING
conflict_registry:
  - conflict_id: CONFLICT-001
    us_pair: [US-2026-011, US-2026-013]
    overlap_type: table          # table | api | mq | file | config | permission | tenant_rule | report_schema
    overlap_key: ETP_RELATED_PARTY
    resolution: serial            # serial | merge_gate | ignore
    decided_by: human
    decided_at: 2026-12-04T10:00:00+08:00
resource_limits:
  ide_windows: 2
  dbx_connections: [etp_dev_readonly]
  max_concurrent_runtime_queries: 4
```

字段约束：

- `overlap_type` 比单纯的文件占用更细，因为 ETP 的真实冲突常发生在"同一张表/同一个报文"而非"同一个文件"。
- `resolution: serial` 表示两个 US **不得同时进入 A4**；`merge_gate` 表示允许并行分析但 G2 必须合并评审（同一张表被两个 US 改，分开确认必然后期互相推翻）。
- `resource_limits` 是**真实瓶颈的登记**，不是装饰：IntelliJ 每个工作树一个窗口会吃内存；`dbx` 连接数有限；模型并发有配额。

### 6.3 US 工作树的规范（O9）

**规则**：每个 US 必须在当前代码分支上创建一棵独立工作树，该工作树是该 US 的**唯一代码基线**。

| 项 | 规定 | 理由 |
| --- | --- | --- |
| 创建时机 | `etp-awf-start` 内创建，成功后才允许写 ART-00/01 | 没有基线就没有工作流 |
| 分支名 | `awf/<US-ID>`（固定前缀，便于 `git branch --list 'awf/*'` 盘点与批量清理） | 可盘点、可清理 |
| 路径 | `../etp-wt-<US-ID>` 或团队约定目录；必须写进 ART-01 `worktree.path` | 路径是配置，不是约定俗成 |
| 起点 commit | **当前分支的 HEAD**（`git rev-parse HEAD`），且 `base_commit` 必须等于工作树 HEAD | 保证"在当前分支上" |
| 仓库关系 | 工作树建在**被测代码仓库**，产物写在**本仓库**的 `docs/awf/<US-ID>/` | 分析产物不混进被测代码仓 |
| 索引准备 | A3/A4/A5 首次用 L1 前 `ide_open_project {path: worktree.path}` | K11 |
| 只读约束 | 工作树内**不得**修改任何业务代码；允许的写入仅限工具产物（IDE 索引缓存、临时文件放 `/tmp`） | 保证基线不被污染 |
| 生命周期 | US 完成后保留（供复核与复现）；清理必须人工执行 `git worktree remove`，且未提交改动先处理 | 删除不可逆 |
| 失败处理 | `git worktree add` 失败 → 停 `CREATED`，输出确切命令与错误原文，不得自行换路径重试 | 换路径会把基线搞乱 |

**ART-01 基线结构**（六项人工输入 + 工作树）：

```yaml
baseline:
  id: BASE-001
  us_id: US-2026-011
  provided_by: human
  repository:
    name: fincloud-etp
    base_branch: release/10.x
    base_commit: 8f3a9c2          # 人工确认后写入
  worktree:
    path: /home/dev/wt/etp-wt-US-2026-011
    branch: awf/US-2026-011
    head_commit: 8f3a9c2          # 必须 == base_commit，否则阻断
    created_by: etp-awf-start
    ide_opened: false             # A3 首次 L1 检索成功后置真
  knowledge_graph: {provider: mcp, version: graph-20261204-001, commit: 8f3a9c2, lag_policy: 允许落后一个发布窗口}
  platform_context:
    l0: {path: AGENTS.md, section: 财经云系统架构, content_hash: "sha256:..."}
    l1: {path: AGENTS.md, section: ETP 关联交易, content_hash: "sha256:..."}
  platform_capabilities:
    catalog: .claude/skills/etp-platform-capability/references/capability-index.md
    version: v1.2
    content_hash: "sha256:..."
  documentation: {version: docs-20261201-001, sources: [docs/knowledge/etp, docs/knowledge/modules]}
  skills: {etp-awf-workflow: 2, etp-code-graph-query: 3, etp-data-schema-design: 1, etp-api-mq-design: 1, etp-runtime-evidence: 1, etp-platform-capability: 1, etp-legacy-saas-analysis: 1, etp-design-doc-writing: 2, etp-design-review: 2, etp-project-checklist: 1, etp-requirement-fetch: 1}
  runtime_channels:
    R1_dbx: {available: true, connections: [etp_dev_readonly]}
    R2_debugger: {available: true, project: etp-wt-US-2026-011}
    R3_platform: {available: false, reason: 配置中心查询入口未登记}
    R4_observability: {available: true, entry: docs/knowledge/observability.md}
```

**基线有效性的硬判定**（C12）：

1. `worktree.head_commit == repository.base_commit`，且工作树路径真实存在（`git worktree list` 可见）；
2. `knowledge_graph.commit` 等于 `base_commit`，或落后未超 `lag_policy` 且差异未命中已分析触点（§10.3）；
3. 被引用的 `documentation` / `skills` / `platform_capabilities` 全部为 `ACTIVE`，`content_hash` 与磁盘一致；
4. 无 `reference_unverified` 证据（§4.4）。

任一条不满足 → 不得进入 A1（`quick` 也一样）。

### 6.4 为什么不用 Agent Teams 跑 US 流程

Agent Teams 提供"点对点消息、文件锁、依赖跟踪"，看起来正适合多 US 并行。不用的三条理由：

1. **状态会被绕过**：成员在各自会话里，谁都能改 `workflow-manifest.yaml`，K7 立刻失效，而"门禁不可自动通过"依赖这一条。
2. **产物一致性无法机械校验**：成员没有统一的 controller 做八步校验与 sha256 登记，本方案的产物可信度全部建立在"每阶段后有一次确定性校验"上。
3. **批次边界是文件系统，不是会话**：US 之间真正的隔离需求是"代码基线隔离"（工作树解决），不是"会话隔离"。会话隔离反而让 `portfolio.yaml` 的冲突裁决没有单一事实源。

**保留 Agent Teams 的唯一场景**：G3 前的多人评审会（人 + 多个评审 agent 各持一份视角），此时产物已冻结、无人再改状态。属于后续扩展，不在本期范围。

### 6.5 批量调度器 `awf-batch.js`

职责是**排程**，不是分析：

```javascript
export const meta = {
  name: 'awf-batch',
  description: 'AWF 多 US 批量调度：读 portfolio，按依赖与冲突排序，逐个 US 串行推进一轮',
  phases: [
    { title: 'BatchPreflight', detail: '读 portfolio、校验工作树与资源上限' },
    { title: 'Schedule', detail: '按依赖/冲突/优先级计算本轮可推进的 US 集合' },
    { title: 'Dispatch', detail: '对每个 US 派发 controller 执行一轮推进' },
    { title: 'BatchReport', detail: '汇总本轮结果与下一轮建议' },
  ],
}
// 关键约束（与 awf.js 相同）：不读文件、只通过 agent() 派发、到点就停
// 调度规则：
//   1. resolution=serial 的冲突对，同一轮只能一个进入 A4
//   2. depends_on 未 COMPLETED 的 US 不派发（置 WAITING_DEPENDENCY）
//   3. 本轮派发数 ≤ parallel_limit 且 ≤ 剩余预算允许值
//   4. 任一派发返回 BLOCKED，只影响该 US，不打断整批
```

**"并行"的真实含义**（必须说清，避免自我欺骗）：Claude Code 的 workflow 脚本本身没有并发原语。所谓多 US 并行，是**人按批次多次加载 `etp-awf-batch` 执行 `run`**，每轮对多个 US 各推进一段；或在支持多会话的环境里同时开多个会话各跑一个 US。批量调度器的价值是**保证不越序、不撞冲突、不超资源**，不是提供 CPU 式并发。

命令参数：`run | status | add <US-ID> | rel <A> <B> <serial|merge_gate|ignore>`。

### 6.6 每个 US 跑完整流程

| 风险 | 具体表现 | 处理 |
| --- | --- | --- |
| 把上游 US 的产物当自己的一部分复用 | 省事，但追溯链断掉 | 每 US 独立 `docs/awf/<US-ID>/`；跨 US 只允许**只读**上游已冻结产物，且必须写 `upstream_refs[]` 说明引用了哪个版本 |
| 上游产物新版本导致下游悄悄过期 | 下游继续用旧结论 | 上游新版本 → 下游全部阶段 `STALE`，`etp-awf-rerun` 判定失效范围 |
| 两个 US 改同一张表，分别过 G2 | 后期互相推翻 | `overlap_type: table/api/mq` + `resolution: merge_gate`：两 US 必须同一次 G2 评审 |
| 批次完成条件被稀释 | "大部分都过了"就算完成 | 批次完成 = 每 US 各自达 DoD（§9.5）且 `conflict_registry` 全部 `closed` |

---

## 7. 阶段设计：A0 与 A1–A5

### 7.1 A0 编排与校验

| 项 | 内容 |
| --- | --- |
| 载体 | 决策层 `awf.js` + `awf-batch.js`；执行层 `etp-awf-controller`；门禁层 `etp-awf-*` 操作技能 |
| 输入 | `usId`、`verify_mode`、`forceStage?`、`maxActions?`、`dryRun?` |
| 动作 | ① Preflight：读 manifest、校验基线（含工作树 HEAD）、校验知识层哈希、校验运行时通道登记；② 按 `ROUTE` 派发；③ 每阶段后派 controller 做八步校验；④ 计算并写 C 规则结论；⑤ 到门禁/阻断/上限即停 |
| 产出 | ART-00（状态、门禁、计数器、失效）、ART-01（基线）、ART-02（版本与 sha256）、ART-03（执行记录）、ART-49（`quick` 遗漏清单） |
| 典型失败 | 基线不一致（停 `CREATED`）、工作树不存在（停 `CREATED`）、controller 返回 `null` 两次（`BLOCKED`）、预算不足（`max_actions` 停点） |

**八步校验**：

| # | 校验 | 判定者 | 失败处置 |
| --- | --- | --- | --- |
| 1 | 文件齐全（按 `artifact-protocol.md` 与 §9.1 的清单） | controller | 不推进，返回缺失清单 |
| 2 | 字段齐全（必填非空、ID 前缀、bundle 内版本一致、**配置文件 frontmatter 四必填**） | controller | 同上 |
| 3 | 引用闭合（`*_ref` 指向存在的 ID 与版本） | controller | 同上 |
| 4 | 职责边界（A1 不解释需求、A2 不评代码、A3 不给方案、A4 不扩范围、A5 不改设计） | controller | 记 `SCOPE_VIOLATION`，不推进 |
| 5 | C 规则（本阶段适用子集，§9.4） | controller | 任一 `fail` 不推进 |
| 6 | 登记（sha256 → ART-02；状态与记录 → ART-00/03） | controller | 失败即 `BLOCKED` |
| 7 | 证据引用存在性（§4.4 第 2 行） | controller | 标 `reference_unverified`，该证据不得进下游 |
| 8 | 知识层与通道声明（`platform_context_ref` 非空、`runtime_channels` 与基线一致） | controller | 不推进 |

脚本的 `status` 只有三种：`stopped | max_actions | error`；"完成"与"阻断"分别由 `stopped` + `state`/`reason` 表达。

### 7.2 A1 需求获取

| 项 | 内容 |
| --- | --- |
| 子代理 | `etp-requirement-collector` |
| 输出目录 | `01-source/` |
| 产出 | ART-10、ART-11（10 章固定）、`raw.md`（只读快照）、`assets/`；`quick` 遗漏项由 A1 上报、A0 汇总写入 ART-49（A1 不直接写 `00-workflow/`） |
| 必读 | `etp-requirement-fetch`、`AGENTS.md` L0/L1（用于判断"哪些内容属于 ETP 后端"）、ART-01 |
| 禁止 | 解释业务规则、写 AC、读源码、评估可行性 |

**关键动作**：

1. 取回 US 正文、附件、图片、外部参考；图片逐张多模态识读，读一张落一张识读卡（`ASSET-NNN` 带 `parse_status` / `text` / `description` / `confidence`）。
2. 内容分块（`BLK-NNN`），每块判 `scope ∈ {backend, frontend, out_of_scope, unknown}`；`frontend`/`out_of_scope` 必须在 `excluded[]` 给理由；图片里的接口/字段/枚举/错误码**必须单独成块**，不能因整图是原型就整体归前端（C13）。
3. 用 L0/L1 判断"这份 US 是否属于 ETP 范围、是否触及相邻子产品"；跨子产品部分登记 `scope_error` 交 A2 与 G1。
4. 缺口登记（`GAP-NNN`）：平台不可达、图片不可读、外链失效、字段缺失，逐条写 `impact_on_scope`。

**退出条件**：ART-10/11 存在；每块有 `scope`；`source` 含 `source_url`/`fetched_at`/`content_hash`；C13/C14 通过。

### 7.3 A2 需求澄清

| 项 | 内容 |
| --- | --- |
| 子代理 | `etp-requirement-analyst` |
| 输出目录 | `02-requirement/` |
| 产出 | ART-20、ART-21、ART-22（草案） |
| 必读 | ART-10/11、ART-01、`docs/knowledge/etp/glossary.md`、命中的 L2 模块文档 |
| 禁止 | 评估代码影响、给实现方案、大规模读源码 |

**关键动作**：

1. 规则抽取：每条规则带 `source.type ∈ {explicit, inferred, existing, historical, human}`、`reference`、`confidence`、`behavior_change`、`confirmation_required`、`decision_status`、`risk_if_ignored`。
2. AC 生成：每条非 rejected 规则至少一条可验收 AC（C01）。
3. 待澄清问题：`OQ-NNN` 带 `blocking` 与 `target_gate`；歧义/冲突必须指向具体 US 段落或术语表条目。
4. 术语校验：规则里出现的业务名词必须在 `glossary.md` 有定义或显式登记 `OQ`（AE-05 判定依据）。
5. 范围声明：`in_scope` / `out_of_scope` 必须非空且明确；跨子产品边界写 `boundary_notes[]`。

**退出条件**：ART-20/21/22 存在；C01/C02 通过；`iterative`/`final` 下核心与模糊要素闭合或进决策清单。

### 7.4 A3 代码影响分析

| 项 | 内容 |
| --- | --- |
| 子代理 | `etp-impact-analyst`（MCP 工具授权见 §4.3） |
| 输出目录 | `03-impact/` |
| 产出 | ART-30、ART-31、ART-32 |
| 必读 | ART-20/22、ART-01（含 `worktree`）、`etp-code-graph-query`、`etp-runtime-evidence`、`etp-platform-capability`、ART-04（批次）、L2 模块文档 |
| 禁止 | 给实现方案、改需求、写业务代码 |

**关键动作**：

1. 首次检索前：`ide_index_status` 确认 smart mode；不 smart 则 `ide_open_project {path: worktree.path}` 并回写 `ide_opened: true`。
2. 需求 → 代码入口映射：先用 L1 找入口符号，再用 L2 求广度，L3 补配置/SQL/XML。
3. 调用链与数据读写路径：`ide_call_hierarchy` + `blast_radius` + `table_field_usages`；每条链必须落 `file:line`。
4. 运行时证据：按 §8.4 的确定性触发表启用 R1–R4；不可用则进 `WAITING_RUNTIME_EVIDENCE`。
5. 平台能力核查：涉及中间件的能力，必须给出 `capability_id` 与封装入口证据；发现"绕过封装"的现存代码要单独登记（它不是本次改动，但会改变风险等级）。
6. 存量行为对比：逐条给"现状 → 变更后 → 影响方"。
7. 风险分级：按 §9.3 规则表，不由模型主观判断。
8. 冲突检测：读 ART-04，输出 `in_flight_conflicts[]`。
9. 证据整理：每条影响点给 `evidence_type`、`reference`、`confidence`、`needs_human_confirmation`。

**退出条件**：每个 `mandatory` 触点有证据且至少一条非 `needs_runtime_confirm`；C03/C04/C19 通过；`risk_summary` 与 §9.3 一致；`retrieval_stats` 已写。

### 7.5 A4 技术设计

| 项 | 内容 |
| --- | --- |
| 子代理 | `etp-technical-designer`（MCP 工具授权见 §4.3） |
| 输出目录 | `04-design/` |
| 产出 | ART-40、ART-41、ART-42、ART-44，按适用性产出 ART-45/46/47/48。ART-43 覆盖矩阵**不由 A4 产出**，由 controller 在 A4 校验时确定性计算 |
| 必读 | ART-20/22/30/31/32、ART-01、`etp-data-schema-design`、`etp-api-mq-design`、`etp-platform-capability`、`etp-design-doc-writing`、`AGENTS.md` L0/L1 |
| 禁止 | 扩大影响范围、改需求、写业务代码 |

**关键动作**（顺序固定，避免"先画图后补证据"）：

1. 建 `impact → design → file` 三段映射：每个 `mandatory` 触点至少一条 `DESIGN-NNN`，每条 DESIGN 至少一条 `FILE-NNN`。
2. 平台能力复用判定：逐条比对 `constraints[]`；无法复用即产出 ADR + `framework_deviations[]`（CE-08）。
3. 数据设计（涉及表/字段/索引/迁移时）：调 `etp-data-schema-design`，产出 ART-45 可执行 SQL + ART-46 说明（§8.1）。
4. 契约设计（涉及对外接口/MQ/共享表时）：调 `etp-api-mq-design`，产出 ART-47/48 交付文档（§8.2）。
5. 兼容与回滚：逐条对应 ART-30 `affected_features`；迁移必须有顺序与回滚；无迁移要写原因。
6. 可观测性与灰度：日志、指标、告警、开关、灰度维度（ETP 语境：按租户/按申报周期/按税局报文版本）。
7. 文件清单：每个文件关联 DESIGN 与 IMPACT，标注 `change_type`（ADD/MODIFY/DELETE）与"是否触及平台封装"。

**退出条件**：C05/C06/C07/C11/C15/C20 通过；D01–D12 与 I01–I12 有结论；ADR 覆盖全部重要决策。

### 7.6 A5 独立评审

| 项 | 内容 |
| --- | --- |
| 子代理 | `etp-design-reviewer`（MCP + `ij-debugger` 只读授权） |
| 输出目录 | `05-review/` |
| 产出 | ART-50、ART-51、ART-52、`revision-history/`、`DISPUTE.md`（超轮次） |
| 必读 | 全部正式产物、ART-01、ART-04、`etp-design-review`、`etp-data-schema-design`、`etp-api-mq-design`、`etp-legacy-saas-analysis`、检查项清单 |
| 禁止 | 直接修改设计产物、把 A1–A4 的结论当证据、复用 A3 的检索结果 |

**八层审查**：

| 层 | 内容 | 必须独立做的事 |
| --- | --- | --- |
| L1 需求覆盖 | 每条规则与 AC 是否有设计 | 复算覆盖矩阵（不读 A4 的 ART-43 结论，自己算一遍再比对） |
| L2 影响覆盖 | 每个 `mandatory` 触点是否都有设计与文件 | 用 L1 独立检索抽查 ≥5 个触点的调用方，看是否漏 |
| L3 证据复核 | 抽查证据的真实性与充分性 | 独立跑 `ide_find_references`/`ide_call_hierarchy`，与 A3 结果比对差异 |
| L4 设计正确性 | 方案是否成立、边界是否处理 | 用 `ide_diagnostics` 确认改动点编译态；用 L2 确认无遗漏实现 |
| L5 数据设计专项 | ART-45 是否可执行、是否符合 D 规范 | 逐条核对 D01–D12，并对现网表结构 `dbx schema describe` 比对 |
| L6 契约专项 | ART-47/48 是否与真实调用方匹配、兼容策略是否成立 | 用 L2 找 `api_consumers` / `message_consumers`，核对清单是否漏消费方 |
| L7 SaaS 专项 | 多租户、权限、特殊租户、开关 | 按 S01–S15 逐条给结论，`not_applicable` 要理由 |
| L8 过度设计与范围蔓延 | 是否存在无需求依据的改动 | 反向核对：每个 FILE 是否都能回到 DESIGN 与 IMPACT |

**独立检索预算**（硬性，不得压缩）：L1 ≥10 次、L2 ≥3 次、`dbx` ≥1 次（若 R1 可用）、`ij-debugger` logpoint ≥1 次（若 R2 可用）。检索清单与检索词必须写进 ART-50 `independent_verification.findings[]`。

| 结论 | 条件 | 流转 |
| --- | --- | --- |
| `PASS` | 无阻断项、无未关闭条件 | `final`/`iterative` → `WAITING_G3`；`quick` → `COMPLETED_AUTO` |
| `CONDITIONAL_PASS` | 仅有非阻断条件，且可在 G3 前关闭 | `CONDITIONAL_RESOLUTION`（逐条 `closed` 后重跑 C08） |
| `FAIL` | 存在阻断项 | 按 `return_to` 定向回流，`revision_round++`（上限 2） |

---

## 8. 专项能力

四个专项能力的**规范全部在 §2.4 登记的文件里**，本章只写"何时触发、产出什么、谁判合格"。规范正文不在本文复制，避免两处维护。

### 8.1 数据设计（O4）

**为什么必须是 Skill 而不是一段 prompt**：DDL/DML 规范塞不进 prompt，塞进去也会被后续对话冲掉；规范要能演进（改 references 一处）；要能同时被 A4 写与 A5 审使用。

**触发条件**：涉及建表、加字段、改索引、数据迁移、批量修正、申报状态与冲正。

**渐进式加载**（写进 `SKILL.md` 第一节，也是 A4/A5 的读取纪律）：

| 场景 | 只读 |
| --- | --- |
| 只加一个字段 | `00-principles` + `10-ddl-norms` + `60-checkpoints` |
| 新建表 | `00` + `10` + `30` + `40` + `50` + `60` |
| 数据迁移/批量修正 | `00` + `11` + `20` + `21` + `50` + `60` |
| 涉及申报状态与冲正 | `20` + `21` + `70` |
| A5 独立评审 | `60` 全读 + 命中场景对应的其余文件 |

**禁止**一次性把所有 references 读进上下文（会稀释关键规范，且挤占 A4 的预算）。

**五条不可违反原则**（`00-principles.md` 摘要）：

| # | 原则 | 违反后果 |
| --- | --- | --- |
| P1 | **已申报数据不可 `UPDATE`/`DELETE`，只能追加冲正记录** | 审计不可追溯，税务稽查无法自证 |
| P2 | **所有业务表必须带租户/纳税主体维度，写入时强制填充** | 串租户，数据泄露 |
| P3 | **金额用定点数（`DECIMAL`），禁止 `FLOAT`/`DOUBLE`；明确精度与舍入** | 累计误差导致申报差异 |
| P4 | **时间语义必须区分"业务发生期"与"系统录入时"** | 跨期归属错误，报表错期 |
| P5 | **DDL 必须可回滚**（配 `rollback.sql` 或明确"不可回滚 + 人工预案"） | 上线事故无法回退 |

**输出契约：两份产物，一份可直接执行**

| 产物 | 路径 | 内容要求 | 谁审 |
| --- | --- | --- | --- |
| **ART-45** | `04-design/schema/schema.sql`（+ `rollback.sql`，必要时 `data-fix.sql`） | **可直接执行**：事务边界清晰、语句顺序可执行、每条语句带注释（改了什么、为什么）；建表/变更/索引/初始数据分离；不含环境硬编码（库名/schema 用占位符并在 ART-46 声明） | A5 逐条核对 D 检查项 + DBA 复核 |
| **ART-46** | `04-design/data-design.md` | 表清单（新增/变更/受影响）、字段级说明、索引与容量、迁移与回滚、数据兼容、租户与主体维度、审计字段、性能影响 | A5 + G3 |

**"可直接执行"是硬标准**，意味着：

1. 不能写"结构大致如下"的伪 SQL；
2. 不能写"根据实际情况补充字段"；
3. 不认识的库/schema 用占位符 + 在 ART-46 声明，**不许猜**；
4. 每条语句必须能被 `dbx` 在测试库上试跑（若 R1 可用），结果作为证据写入 ART-46。

`schema.sql` 形式要求（`D08`）：

```sql
-- ============================================================
-- ART-45 / US-2026-011 / DESIGN-003 / IMPACT-007
-- 目标库: ${SCHEMA}   执行顺序: 1 of 1   预计锁表: < 200ms
-- 回滚脚本: rollback.sql
-- ============================================================
ALTER TABLE ${SCHEMA}.etp_related_party
  ADD COLUMN sync_doc_required CHAR(1) DEFAULT 'N' NOT NULL COMMENT '是否需同期资料 Y/N';

CREATE INDEX idx_etp_rp_tenant_period
  ON ${SCHEMA}.etp_related_party (tenant_id, belong_period, party_code);
-- rollback.sql:
-- ALTER TABLE ${SCHEMA}.etp_related_party DROP INDEX idx_etp_rp_tenant_period;
-- ALTER TABLE ${SCHEMA}.etp_related_party DROP COLUMN sync_doc_required;
```

**D01–D12 检查项**（口径见 `60-checkpoints-d01-d12.md`，本处只列编号与风险联动）：

| ID | 检查项 | 风险联动 |
| --- | --- | --- |
| D01 | 命名规范 | MEDIUM |
| D02 | 主键与唯一约束 | HIGH |
| D03 | 租户与主体维度 | **BLOCKER** |
| D04 | 金额与精度 | **BLOCKER** |
| D05 | 时间语义 | HIGH |
| D06 | 已申报数据不可变 | **BLOCKER** |
| D07 | 索引合理性 | HIGH |
| D08 | 脚本可执行性 | **BLOCKER** |
| D09 | 迁移与回滚 | **BLOCKER** |
| D10 | 数据兼容 | HIGH |
| D11 | DML 禁止项 | **BLOCKER**（无 WHERE 的写） |
| D12 | 审计字段 | MEDIUM |

**与 A3 的衔接**：A3 不设计表，但必须给 A4 足够输入——涉及的现有表与字段真实用途（`table_field_usages` + R1 `schema describe`）、数据量级与增长、现有索引与查询模式、申报状态机现状。衔接产物是 ART-30 的 `data_touchpoints[]`，它既是 A4 的输入，也是 A5 判 D06 的依据。

### 8.2 契约设计（O5）

**三类接口，兼容策略完全不同**：对内微服务调用（Jalor 封装）可随版本同步改；对外税务/第三方报文必须向后兼容至少一个申报周期；MQ 事件必须考虑旧消费者能否解析。

**触发条件**：新增/修改对外接口、MQ topic、共享表、字段演进。

**输出契约：两份给开发人员直接用的文档**

| 产物 | 路径 | 读者 | 必须包含 |
| --- | --- | --- | --- |
| **ART-47** | `04-design/contracts/api-spec.md` | 联调的前端/相邻服务、测试 | 接口清单；每接口：URL、方法、鉴权、请求/响应字段表（类型、必填、约束、示例）、错误码表、幂等与超时、限流、兼容策略、变更影响（哪些调用方要改） |
| **ART-48** | `04-design/contracts/mq-spec.md` | 生产方与消费方开发者、运维 | Topic 清单（含环境映射）；消息体字段表（含版本）；分区键与顺序保证；生产时机与事务边界；消费幂等要求；重试与死信；消费组清单（**含跨仓库**）；灰度与回滚；监控指标 |

**"给开发人员"的硬标准**（`I11`）：一个没参与设计的开发，只看 ART-47/48 能否直接写代码与联调？判定很朴素——文档里必须出现**完整字段表 + 示例报文 + 错误码 + 幂等说明 + 联调地址/环境**。缺任一项即 `fail`。

**六条契约原则**（`00-principles.md` 摘要）：

| # | 原则 | 说明 |
| --- | --- | --- |
| C1 | 兼容优先于整洁 | 存量调用方数量决定改法；不兼容变更必须有迁移窗口与双发/双读 |
| C2 | 显式版本 | 对外报文与 MQ 必须带 `msgVersion`/`schemaVersion`，不得靠"字段有没有"推断 |
| C3 | 幂等是刚性要求 | 一切 MQ 消费与可重试接口必须有幂等键，来源要写清 |
| C4 | 错误码是契约的一部分 | 新增码必须登记；不得改既有码语义 |
| C5 | 顺序与分区必须显式声明 | 需要顺序的消息写明分区键与保证范围（单分区内有序 ≠ 全局有序） |
| C6 | 可观测性随契约交付 | 每个新接口/topic 必须给日志字段、指标、告警阈值与排障入口 |

**MQ 的 ETP 特殊要求**：

| 要求 | 内容 | 为什么必须 |
| --- | --- | --- |
| 消息必带租户与主体 | `tenantId` + `taxSubjectId` 在消息头或体首层，非空校验 | 消费侧靠它做隔离；缺失就要回查，回查可能查不到 |
| 申报状态事件不可丢 | 必须走事务消息或本地消息表，禁止"先发消息后落库" | 状态不一致会导致申报漏处理 |
| 期间归属显式 | 消息体带 `belongPeriod`（年度+期次），不能只靠时间戳 | 跨期补报、跨年调整是常态 |
| 幂等键规范化 | 业务单号 + 事件类型 + 版本 | 关联交易变更频繁，天然重复 |
| 旧消费者兼容窗口 | 至少保留一个申报周期（含报送截止日） | 消费方升级往往滞后于生产方 |

**I01–I12 检查项**（口径见 `50-checkpoints-i01-i12.md`）：

| ID | 检查项 | 风险联动 |
| --- | --- | --- |
| I01 | 接口命名与路径规范 | MEDIUM |
| I02 | 鉴权与权限点 | **BLOCKER**（缺失） |
| I03 | 租户与主体传递 | **BLOCKER** |
| I04 | 向后兼容策略 | **BLOCKER** |
| I05 | 错误码 | HIGH |
| I06 | 幂等 | **BLOCKER**（缺失） |
| I07 | MQ 版本与顺序 | HIGH |
| I08 | 消费方清单完整 | HIGH |
| I09 | 重试与死信 | HIGH |
| I10 | 事务与一致性 | **BLOCKER** |
| I11 | 文档可用性 | HIGH |
| I12 | 平台封装复用 | **BLOCKER**（绕过） |

**与 A3 的衔接**：A3 必须给 A4 契约侧的**事实**而非结论——现有接口的全部调用方（L1 `ide_find_references` + L2 `api_consumers`）、现有 MQ 的生产方与消费方（L3 注解检索 + L2 `message_consumers`）、契约的运行时真实流量（R4/R3）、现有消息体的实际字段与版本（`Read` + R3）。衔接产物是 ART-30 的 `contract_touchpoints[]`。

### 8.3 平台能力判定（O2）

HIS 平台把各类中间件做了统一封装。Agent 若不知道封装入口，会出现两类典型错误：**绕过封装直连中间件**（A4 设计违规，且评审难发现）、**把框架行为误读为业务逻辑**（A3 影响误判）。

**能力目录的每条记录必须包含**（`capability-index.md` 的表结构）：

| 列 | 说明 | 例 |
| --- | --- | --- |
| `capability_id` | `HIS-MQ-01` | 事务消息发送 |
| `name` | 能力名 | 事务消息（本地消息表） |
| `entry_point` | 封装入口（类名/注解/配置项） | `com.his.mq.HisTransactionProducer#sendInTransaction` |
| `module` | 二方/三方包坐标 | `his-starter-mq` |
| `constraints[]` | 硬性使用约束 | 必须在事务提交后发送；必须带 `tenantId` 头；不得自行 new Producer |
| `detect_keywords[]` | 检索关键词（给 `intellij-index` 与 grep 用） | `HisTransactionProducer`、`his.mq.`、`@HisMessageListener` |
| `trap` | 常见误用与其历史故障 | 绕过封装导致消息丢失、重复消费未幂等 |
| `evidence_source` | 依据（源码路径/文档/工单） | `his-starter-mq/docs/tx-message.md` |

**使用规则**：

1. A3 判定"某能力被使用"必须给出封装入口的证据（`file:line` 或 `graph:<node>`），不能只写"用了 MQ"。
2. A4 若设计绕过封装入口，必须同时产出 ADR 并在 ART-40 `framework_deviations[]` 登记，由 G3 架构师签 `waiver_ref`（§9.5）。
3. A5 用 `detect_keywords[]` 独立检索一次，核对 A3 是否漏了同能力的其它用法（独立性的具体落法之一）。
4. 能力目录纳入分析基线（`platform_capabilities`），版本变化触发定向重跑（§10.3）。

**目录为空或不可用时的行为**：不允许"凭经验判断"。所有"是否使用平台能力"的结论降级为 `needs_runtime_confirm`，并在 ART-49 / `open_confirmations[]` 登记。宁可说不知道，不说错。

### 8.4 运行时证据四通道（O8）

把"运行时证据"从一句原则变成四条有工具、有授权、有证据格式的通道：

| 通道 | 工具 | 能回答的问题 | 授权与安全约束 | 证据写法 |
| --- | --- | --- | --- | --- |
| **R1 数据库只读** | `dbx` CLI（`dbx connections list` / `dbx schema describe` / `dbx query --limit --timeout --json`） | 配置表实际值、字典表、开关表、历史数据形态、真实 DDL | **只读**；不加 `--allow-writes`；加了而未获该确切操作批准即违规；不得用别的客户端绕过拒绝；不输出密码/token；查询必须带行数上限与超时 | `runtime:dbx/<connection>/<sql_hash>@<rowcount>` + 脱敏结果摘要 |
| **R2 JVM 运行时实值** | `ij-debugger`（非挂起 logpoint、`xdebug_set_breakpoints`、`xdebug_get_stack`、`xdebug_get_frame_values`） | 某配置项实际取到什么值、某分支是否走到、某调用是否真的发生、调用顺序 | `logExpression` 只允许无副作用读取（字段/局部变量/非变更 getter/算术）；要改变状态必须人工明确授权；收尾必须删除 agent 断点、恢复 user 断点状态 | `runtime:logpoint/<类#方法>:<行>@<时间戳>` + 命中栈摘要 |
| **R3 中间件平台数据** | `capability-index.md` / `platform-query.md` 声明的平台查询入口（配置中心、注册中心、MQ 控制台、调度平台） | 配置中心实际下发值（含租户覆盖）、注册实例、MQ 订阅关系与堆积、Job 注册与启用状态 | 每个入口必须在 `platform-query.md` 登记 `access_mode`（CLI/控制台/API）与权限要求；**未登记即不可用**，不得即席"试试能不能查" | `runtime:platform/<capability_id>/<key>@<read_at>` |
| **R4 可观测数据** | 链路追踪、SQL 审计、API 访问日志（若团队提供查询入口） | 线上真实调用路径、耗时、异常、慢 SQL、访问方 | 与 R3 同：入口未登记即不可用；租户标识哈希化、不落原始 PII | `runtime:trace/<trace_id>` 或 `runtime:sql-audit/<id>` |

**通道启用的确定性判定**（不交给模型判断）：

| 触发条件 | 必须启用 | 判定者 |
| --- | --- | --- |
| 触点命中 `S09`（配置中心 / Feature Flag / 条件装配） | 至少 R3；配置值影响分支且 R3 无入口则 R2 | A0 按 `change_tier` 与检查项命中表判定 |
| 触点命中 `S06`（表结构/索引/批量数据） | R1（现网结构 + 目标结构比对） | 同上 |
| 触点命中 `S05`（MQ 契约/顺序性） | R3（订阅关系与消费组）；无法获得则 `needs_runtime_confirm` | 同上 |
| 触点命中 `S08`（特殊租户逻辑 / 历史开关） | R1 或 R2 | 同上 |
| 触点命中 `S11`（反射/动态 SQL/动态代理/AOP 盲区） | R2 或 R4 | 同上 |
| 证据只能由人给出（业务口径、历史决策） | 无工具通道 → 转 G1/G2/G3 人工确认 | 门禁 |

**通道不可用时**：

1. 进入 `WAITING_RUNTIME_EVIDENCE`，写 `blocked_reasons[]`，SLA 1 个工作日。
2. 超时后：若无 `BLOCKER` 命中，允许打 `needs_runtime_confirm` 继续，并在 ART-40 `open_confirmations[]` 登记，G3 前必须由人工关闭或显式接受。
3. 若有 `BLOCKER` 命中（资金/权限/租户隔离），转 `BLOCKED`，**不得**以"暂未确认"放过。

### 8.5 检查项的执行分工

三张专项表（S/D/I）统一分工：

| 角色 | 做什么 | 不做什么 |
| --- | --- | --- |
| **A4** | 产出后逐条自检，结论写入 ART-40 `check_results[]`（`pass/fail/not_applicable` + 理由 + 证据） | 不自评等级，不判自己的设计"通过" |
| **A5** | **不读 A4 的自检结论**，用同一份检查表独立跑一遍，再比对差异；差异即 `REVIEW-NNN` 阻断项 | 不改设计、不绕过差异 |
| **controller** | 只做机械可判项：D01 命名正则、D08 脚本可执行性、D09 是否有 rollback、D11 是否有无 WHERE 的写、I02 权限点是否存在、I11 字段表是否完整 | 不判语义正确性 |
| **人（G2/G3）** | 判业务口径是否正确 | 不代做技术判断 |

**检查项越加越多的风险**：A4/A5 的上下文会被规范挤满。缓解手段就是 §8.1 的渐进式加载 + §2.4 的分文件组织——每类检查项只在索引里出现编号，口径按需读。

---

## 9. 产物、检查规则与门禁

### 9.1 产物（按阶段分组）

产物路径的**唯一事实源**是 `artifact-protocol.md` §1（目录树）与 §2（逐文件表）；本节只给分组总览，不复制那两张表。

| 目录（阶段） | 产物 |
| --- | --- |
| `00-workflow/`（A0） | ART-00 `workflow-manifest.yaml` · ART-01 `analysis-baseline.yaml` · ART-02 `artifact-manifest.yaml` · ART-03 `workflow-report.md` · ART-49 `omissions.md` |
| `01-source/`（A1） | ART-10 `source-package.yaml` · ART-11 `backend-scope.md` · `raw.md`（只读快照）· `assets/` |
| `02-requirement/`（A2） | ART-20 `requirement-package.yaml` · ART-21 `requirement-clarification.md` · ART-22 `decision-log.yaml` |
| `03-impact/`（A3） | ART-30 `impact-package.yaml` · ART-31 `impact-analysis.md` · ART-32 `evidence-manifest.yaml` |
| `04-design/`（A4） | ART-40 `technical-design-package.yaml` · ART-41 `technical-design.md` · ART-42 `adrs/ADR-<nnn>.md` · ART-43 `design-coverage.yaml`（controller 计算）· ART-44 `expected-file-changes.yaml` · ART-45 `schema/{schema,rollback}.sql` · ART-46 `data-design.md` · ART-47 `contracts/api-spec.md` · ART-48 `contracts/mq-spec.md` |
| `05-review/`（A5） | ART-50 `review-report.yaml` · ART-51 `review-report.md` · ART-52 `revision-instructions.yaml` · `revision-history/round-<n>/` · `DISPUTE.md`（仅阻断） |
| 批次级 | ART-04 `docs/awf/portfolio.yaml` |

**三条产物纪律**：

1. **双产物**：YAML 是唯一事实源，Markdown 由 YAML 渲染；共享 `artifact_id` 与 `version`；C22 校验三字段相等；人工只能改 YAML 或提交结构化修订指令。
2. **无 YAML 事实源的例外**：ART-45（`.sql`）与 ART-47/48（`.md`）。SQL 本身就是事实；契约文档的字段表必须与 ART-40 `contracts[]` 一致，由 C20 校验不一致即失败。
3. **ART-43 由 controller 计算**：A4 自算等于自己给自己打分，A5 又必须复算，重复且不可信。改为 controller 从 ART-30/40/44 的引用关系确定性算出矩阵，A4 与 A5 都只能读它、并各自判断是否符合预期。

**`quick` 模式的最小集**：

| 阶段 | 必产 | 可省 | 省略后写入 ART-49 |
| --- | --- | --- | --- |
| A0 | ART-00/01/02/03/49 | — | — |
| A1 | ART-10（含 `source` 元信息）、ART-11 精简版 | 深度识读卡可降级 `partial` | 未识读的图片与原因 |
| A2 | ART-20、ART-22 草案 | ART-21 可省（只留 YAML） | 未生成的澄清说明 |
| A3 | ART-30 最小触点清单、ART-32 静态证据 | 运行时通道可全关（须记录"未启用"） | 所有 `needs_runtime_confirm` |
| A4 | ART-40、ART-44、ART-41 精简 | ART-42 可省（无重要决策时）；ART-45/46/47/48 按适用性 | 未做的 ADR、未覆盖的契约 |
| A5 | ART-50（`PASS` 也只能是 `COMPLETED_AUTO`） | ART-52 可省（无 FAIL） | 未做的独立复核 |

底线：`quick` 下 C12/C13/C14/C03/C05/C18 仍强制（结构完整性），C17 不强制但必须逐条写入 ART-49。

### 9.2 风险等级确定性规则

| 等级 | 命中条件（任一，由 controller 按字段组合判定） |
| --- | --- |
| **BLOCKER** | ① 涉及金额/税额/占比计算或申报口径；② 权限模型或鉴权路径变更；③ 多租户/多纳税主体隔离边界变更；④ 已申报数据被 `UPDATE`/`DELETE`；⑤ 对外报文契约不兼容且无迁移窗口；⑥ MQ 消息可能丢失（事务边界错误、无本地消息表）；⑦ 批量数据迁移无回滚；⑧ 证据 `reference_unverified` 且该触点 `mandatory` |
| **HIGH** | ① 跨模块调用链变更；② 对外接口/MQ 契约新增字段（兼容但需消费方知悉）；③ 缓存键或失效策略变更；④ 共享表结构变更；⑤ 绕过 Jalor/HIS 封装；⑥ 命中 §4.5 盲区且影响核心链路；⑦ 申报状态机迁移条件变更 |
| **MEDIUM** | 单模块内部逻辑；新增配置项；非核心链路读写路径；新增 Job |
| **LOW** | 文案、日志、纯展示字段 |
| **INFO** | 仅观察项 |

**判定纪律**：模型只能**提出**命中项（`risk_rule_hits[]`），最终等级由 controller 按上表取最高。把 `BLOCKER` 判成 `HIGH` 或反之都是规则违反，C19 失败。

### 9.3 一致性规则 C01–C24

执行者统一为 **controller**（确定性字段比对 + 引用图遍历），不采信 A4/A5 的自述。

| ID | 规则 | quick | iterative | final |
| --- | --- | --- | --- | --- |
| C01 | 每条非 rejected 规则被某个 `acceptance_criteria[].rule_ids` 覆盖 | 强制 | 强制 | 强制 |
| C02 | 不存在「inferred + confirmation_required=true + confirmed」；推断转 confirmed 必须有 DEC 或 human 来源 | 强制 | 强制 | 强制 |
| C03 | 每个 `impact_type=mandatory` 的 `rule_refs`/`acceptance_refs` 至少一个指向存在的上游条目 | 强制 | 强制 | 强制 |
| C04 | 存在 BLOCKER/HIGH 时对应门禁已完成（`quick` 下 `approval_status` 为 `AUTO_SKIPPED` 且条目已写入 ART-49） | 记 omissions | 强制 | 强制 |
| C05 | 每个 mandatory 触点出现在某个 `designs[].impact_refs` | 强制 | 强制 | 强制 |
| C06 | 每个 DESIGN 至少被一个 ADR 的 `references[]` 覆盖；有迁移时必须有 ADR | 记 omissions | 强制 | 强制 |
| C07 | 存在契约类触点时 `compatibility.required=true`、`strategy` 非空、`contracts[]` 覆盖这些触点 | 强制 | 强制 | 强制 |
| C08 | A5 结论非 FAIL 且无 `open` 阻断问题 | 强制 | 强制 | 强制 |
| C09 | A2–A5 的 `*_ref` 与当前上游版本一致（纯文字修改可豁免） | 强制 | 强制 | 强制 |
| C10 | 关键人工修改后对应门禁已重新确认（时间晚于修改） | 不适用 | 强制 | 强制 |
| C11 | 每个 DESIGN 的 impact 引用有效且能回溯到规则；每个文件变更挂 DESIGN 与 IMPACT | 强制 | 强制 | 强制 |
| C12 | 所有产物 `baseline_id` 一致；`worktree.head_commit == base_commit`；知识图谱在 `lag_policy` 内；L0/L1 与能力目录的 `content_hash` 与磁盘一致且 `status=ACTIVE` | 强制 | 强制 | 强制 |
| C13 | ART-10 每块有 `scope`；`frontend`/`out_of_scope` 有理由；图片独有信息单独成块 | 强制 | 强制 | 强制 |
| C14 | ART-10 `source` 含 `source_url`/`fetched_at`/`content_hash`；assets 存在；图片 `parse_status` 与 gap 一致 | 强制 | 强制 | 强制 |
| C15 | 适用检查项（S/D/I）全部有结论，`not_applicable` 有理由；检索预算已写进 `retrieval_stats`/`independent_verification` | 部分（必做项） | 强制 | 强制 |
| C16 | 批次模式下触点重叠的 US 已在 ART-04 登记并处理 | 强制 | 强制 | 强制 |
| C17 | 核心要素 CE-01…CE-09 在 `iterative`/`final` 下全部闭合 | 不适用 | 强制 | 强制 |
| C18 | `quick` 下 ART-49 存在，且每条未闭合的 CE/AE 都有 `reason`、`impact_if_wrong`、`suggested_owner` | 强制 | 不适用 | 不适用 |
| C19 | `risk` 与 §9.2 一致；`risk_rule_hits[]` 非空时等级不得低于命中项；`BLOCKER` 不得被标为已接受 | 强制 | 强制 | 强制 |
| C20 | ART-47/48 的接口/topic 清单与 ART-40 `contracts[]` 一致；ART-45 存在时必须有 `rollback.sql`（或显式不可回滚声明） | 强制（若产出） | 强制 | 强制 |
| C21 | 覆盖矩阵每行可复算：`ref_id` 在上游存在、`design_id` 在 `designs[]` 存在、`section` 能在 ART-41 定位、`status=Missing` 必须有 `note` | 强制 | 强制 | 强制 |
| C22 | 双产物一致：`artifact.id`、`artifact.version`、`source_hash` 三字段相等 | 强制 | 强制 | 强制 |
| C23 | 被引用的文档 `status=ACTIVE` 且 `applicable_modules` 与本 US 模块有交集 | 强制 | 强制 | 强制 |
| C24 | 迁移与回滚成对；不可逆 DDL（`DROP TABLE`/`DROP COLUMN`/`TRUNCATE`/改列类型）必须有 `risk_acceptance.signed_by` | 强制 | 强制 | 强制 |

**执行者说明**：所有规则的执行者是 controller，不是 A4/A5 的自述。controller 的判定必须是**可复算的检查清单**（每条规则给输入字段、断言、输出），并在 `tests/` 中为 C12/C13/C14/C17/C18/C19/C20 各写至少一个正例与一个反例 fixture。

### 9.4 门禁

| 门禁 | 审批对象 | 审批角色 | `quick` | `iterative` | `final` |
| --- | --- | --- | --- | --- | --- |
| G1 | ART-10/11/20/22 | 研发负责人（范围需产品参与） | 不停，记 `AUTO_SKIPPED` 并注明依据 | 停，仅审 CE-06/AE-01/AE-02/AE-05 | 停，审全部阻断项 + 全部 AE |
| G2 | ART-30/31/32、`risk_summary`、`in_flight_conflicts` | 研发负责人 | 不停 | 停，仅审 BLOCKER 与 CE-01…CE-05/CE-07 | 停，审全部 BLOCKER/HIGH + 全部 open_confirmations |
| G3 | ART-40/41/42/43/44/45/46/47/48、ART-50/51、D/I/S 结论 | 技术负责人 + 架构师 + 相关研发 | 不进，结论为 `COMPLETED_AUTO`（禁交付） | 停，审核心要素 + `deferred[]` 一次性确认 | 停，审全部 + 逐条关闭 AE |

**不可协商**：门禁不可自动通过；`quick` 下的"自动放行"不是"通过"，而是**明确的"未评审"标记**，产物强制 `DRAFT` 且禁交付。`approvals.G1.status ∈ {APPROVED, PARTIALLY_APPROVED, REJECTED, NOT_STARTED, AUTO_SKIPPED}`，`AUTO_SKIPPED` 只允许出现在 `quick`。

```yaml
approvals:
  G2:
    status: APPROVED
    mode: iterative
    approver: 张工
    decided_at: 2026-12-05T14:20:00+08:00
    notes: 关联交易金额计算口径已与产品确认；迁移脚本 DBA 已复核
    elements_reviewed: [CE-01, CE-04, CE-07]
    decisions: {DEC-003: option_b}
    accepted_gaps: [IMPACT-011]
    rejected_to: null
```

**禁止事项**：替用户填写 `approver`、把"未回复"记为通过、用"默认同意"推进。

### 9.5 DoD（`final` 模式交付标准）

| 项 | 通过条件 | 判定者 |
| --- | --- | --- |
| 知识层 | L0/L1 存在且哈希与基线一致（C12） | controller |
| 基线 | 工作树存在、HEAD 与 `base_commit` 一致 | controller |
| 需求完整性 / 准确性 / 追溯 | C01、C02 通过（AE-01/02 全裁决）；规则与 AC 均有来源引用 | controller + G1 |
| 影响完整性 | C03 通过，mandatory 均有非 `needs_runtime_confirm` 证据 | controller |
| 风险管理 | BLOCKER 已修复；HIGH 已处置；C19 通过 | controller + G2 |
| 设计完整性 / 技术决策 | C05/C11、C06 通过 | controller |
| 数据设计 | D01–D12 全通过；ART-45 可执行且有回滚 | controller + A5 + DBA |
| 契约设计 | I01–I12 全通过；ART-47/48 达"可直接联调"标准 | controller + A5 |
| 兼容性 | C07 通过 | controller |
| 平台合规 | 无未获 waiver 的 `framework_deviations[]`（CE-08 闭合） | controller + G3 |
| 检查项覆盖 | C15 通过（S/D/I 三类全有结论） | controller |
| 跨 US 一致 | C16 通过，`conflict_registry` 全部 closed | controller |
| 评审 | C08 通过；A5 独立检索预算达标 | controller |
| 人工审批 | G1/G2/G3 完整（`AUTO_SKIPPED` 不得出现在 final） | A0 |
| 版本一致性 | C09/C12/C22 通过，无 `STALE` | controller |
| 可追溯性 | C11 + 覆盖矩阵可复算 | controller |

---

## 10. 状态机、增量重跑与一致性

### 10.1 状态集（17 个）

| 状态 | 含义 |
| --- | --- |
| `CREATED` | 已登记，待人工基线 + 工作树校验 |
| `BASELINE_CONFIRMED` | 基线有效，待 A1 |
| `A1_RUNNING` … `A5_RUNNING` | 各阶段执行中 |
| `WAITING_RUNTIME_EVIDENCE` | 运行时通道不可用，SLA 等待 |
| `WAITING_G1` / `WAITING_G2` / `WAITING_G3` | 门禁停点；`quick` 下不进入 |
| `DESIGN_REVISION` | 按 ART-52 定向回流 |
| `WAITING_DEPENDENCY` | 批次等待上游或冲突串行 |
| `CONDITIONAL_RESOLUTION` | `CONDITIONAL_PASS` 的条件落实，进 G3 前的硬停点 |
| `COMPLETED_AUTO` | `quick` 跑完，禁交付 |
| `COMPLETED` | 正式完成并冻结 |
| `BLOCKED` | 阻断，等待人工 |

### 10.2 迁移表（守卫由 controller 判定，是否进入门禁由 `verify_mode` 决定）

| # | From | 事件 / 守卫 | To | 计数 |
| --- | --- | --- | --- | --- |
| 1 | `CREATED` | 基线六项 + 工作树校验通过 | `BASELINE_CONFIRMED` | — |
| 2 | `CREATED` | 校验失败 | 保持 `CREATED`，写 `blocked_reasons[]` | — |
| 3 | `BASELINE_CONFIRMED` | 启动 A1 | `A1_RUNNING` | — |
| 4 | `A1_RUNNING` | C13/C14 通过 | `A2_RUNNING` | — |
| 5 | `A2_RUNNING` | C01/C02 通过（+C17 if iterative/final） | `iterative`/`final` → `WAITING_G1`；`quick` → `A3_RUNNING` | — |
| 6 | `WAITING_G1` | G1 `APPROVED`/`PARTIALLY_APPROVED` | `A3_RUNNING` | — |
| 7 | `WAITING_G1` | G1 `REJECTED` | `A2_RUNNING` | `g1_rejection++` |
| 8 | `A3_RUNNING` | 运行时通道不可用 | `WAITING_RUNTIME_EVIDENCE` | — |
| 9 | `WAITING_RUNTIME_EVIDENCE` | 恢复，或超 SLA 且无 BLOCKER | `A3_RUNNING` | — |
| 10 | `WAITING_RUNTIME_EVIDENCE` | 超 SLA 且有 BLOCKER | `BLOCKED` | — |
| 11 | `A3_RUNNING` | C03/C04/C19 通过 | `iterative`/`final` → `WAITING_G2`；`quick` → `A4_RUNNING` | — |
| 12 | `WAITING_G2` | G2 `APPROVED` | `A4_RUNNING` | — |
| 13 | `WAITING_G2` | G2 `REJECTED` | `A3_RUNNING` | `g2_rejection++` |
| 14 | `A4_RUNNING` | C05/C06/C07/C11/C15/C20 通过（+D/I 检查项） | `A5_RUNNING` | — |
| 15 | `A5_RUNNING` | `PASS` | `final`/`iterative` → `WAITING_G3`；`quick` → `COMPLETED_AUTO` | — |
| 16 | `A5_RUNNING` | `CONDITIONAL_PASS` | `CONDITIONAL_RESOLUTION` | `revision_round++` |
| 17 | `CONDITIONAL_RESOLUTION` | 条件全 `closed` 且 C08 复跑通过 | `WAITING_G3`（`quick` 下 `COMPLETED_AUTO`） | — |
| 18 | `A5_RUNNING` | `FAIL` 且 `return_to=A1/A2` | `DESIGN_REVISION` → 对应阶段 | `baseline_rerun++`（上限 1） |
| 19 | `A5_RUNNING` | `FAIL` 且 `return_to=A3/A4` | `DESIGN_REVISION` → 对应阶段 | `revision_round++`（上限 2） |
| 20 | `DESIGN_REVISION` | 目标阶段重生成完成 | `A5_RUNNING` | — |
| 21 | `WAITING_G3` | G3 `APPROVED` | `COMPLETED`（写 `frozen_at`） | — |
| 22 | `WAITING_G3` | G3 退回且 `g3_rejection < 2` | 按 `return_to` | `g3_rejection++` |
| 23 | 任意 | 计数器超限 / 审批 `TIMED_OUT` / 人工请求 | `BLOCKED` | — |
| 24 | `COMPLETED` | 基线重定位且命中已分析触点 | `A3_RUNNING`（定向） | — |
| 25 | `COMPLETED_AUTO` | 用户显式升级为 `iterative`/`final` | `WAITING_G1`（从门禁补审） | — |

**计数器上限**：`revision_round ≤ 2`、`baseline_rerun ≤ 1`、`g3_rejection ≤ 2`、`g1_rejection ≤ 3`、`g2_rejection ≤ 3`。超限一律 `BLOCKED` + `DISPUTE.md`，不得自动继续。

**`quick` 的分支只有四处**：迁移 5、11、15、17。`quick` 下出现任何 `WAITING_G*` 都是脚本缺陷。

### 10.3 增量重跑（12 类 + 3 类补充，共 15 行）

| 变化来源 | 类别 | 失效范围 | 重跑 | 重开门禁 |
| --- | --- | --- | --- | --- |
| US 纯措辞 | 文字性 | 仅 ART-10/11 渲染件 | 重渲染（C13） | 无 |
| US 语义/结构 | 结构性 | ART-10 起全链路 | A1–A5 | G1–G3 |
| A1 范围/剔除项 | 结构性 | ART-20 起 | A2–A5 | G1–G3 |
| A2 规则/AC | 语义性 | ART-30 起 | A3–A5 | G2/G3 |
| A2 决策（含 `scope_excluded` 解禁） | 语义性 | ART-30 起 | A3–A5 | G2/G3 |
| A3 触点/证据 | 语义性 | ART-40 起 | A4/A5 | G3 |
| A3 `data_touchpoints` / `contract_touchpoints` | 语义性 | ART-45/46 或 ART-47/48 + ART-40 起 | A4/A5 | G3 |
| A4 设计 / ADR | 语义性 | ART-50 起 | A5 | G3 |
| A4 ART-45 变更 | 语义性 | ART-46 + ART-50 | A5 | G3 |
| A4 ART-47/48 变更 | 语义性 | ART-50 | A5 | G3 |
| ART-50 结论变更 | 语义性 | 按 `return_to` | 对应阶段 | G3 |
| 知识层 / 能力目录 / 技能版本或状态变更 | 结构性 | 引用该知识的产物 | 相关阶段 | 对应门禁 |
| 代码基线前移（命中触点） | 结构性 | 命中触点相关产物 | A3–A5 | G2/G3 |
| 代码基线前移（未命中） | — | 无 | 记录 `superseded_commits[]` | 无 |
| 运行时通道由不可用变可用 | 语义性 | ART-32 + ART-40 `open_confirmations` | A3/A4/A5 | G3 |

**`etp-awf-rerun` 的判定顺序**：先算 sha256 差异（哪些文件变了）→ 按上表映射类别 → 算最早受影响阶段 → 校验参数是否晚于判定结果，晚于则拒绝（防跳过上游）。

### 10.4 文档一致性（把纪律变成 CI 断言）

| 校验对象 | 唯一事实源 | 其他位置只能引用 |
| --- | --- | --- |
| 状态集与迁移 | §10.2 | `state-machine.md`、`awf.js` 的 `ROUTE`、命令文档 |
| C 规则 | §9.3 | `gates-and-checks.md`、`awf.js` 的 `STAGES[].checks`、命令文档 |
| 产物与路径 | `artifact-protocol.md` §1/§2 | 命令文档、子代理 prompt |
| 检查项 | `saas-checklist.md`（S）、`60-checkpoints`（D）、`50-checkpoints`（I） | 各阶段 prompt |
| **配置文件路径与 frontmatter** | §2.4 / `.claude/awf-config.yaml` | 无（其它位置不得硬编码路径） |

`tests/` 增加**一致性测试**：解析上述文件，断言状态集、C 规则编号与适用阶段、产物文件名清单、**配置路径清单**五处一致；不一致即测试失败。

---

## 11. 上下文装配与成本

### 11.1 模型分层（用能力档位，不绑具体型号）

| 档位 | 用于 | 理由 |
| --- | --- | --- |
| L1 轻量 | controller 的机械校验、渲染、报告生成 | 高吞吐、结构化输出稳定 |
| L2 主力 | A1、A2、A3 | 长上下文、代码阅读能力 |
| L3 强推理 | A4 设计、A5 独立评审、争议裁决辅助 | 需要跨层推理与自我反驳能力 |

**关键**：A5 必须用与 A3 不同的模型实例（如可用），或至少不同的检索路径——同模型 + 同图谱 = 同一个盲区。

### 11.2 派发 prompt 的 12 项（K4 的落地）

| # | 项 | 缺了会怎样 |
| --- | --- | --- |
| 1 | 子代理名与阶段号 | 走错阶段职责 |
| 2 | 必读文件**绝对路径**（含 Skill 与 references 的渐进式加载指令） | 读不到规范，按常识编 |
| 3 | 输入产物路径与版本（`A2-001:v2`） | 读了旧版本，产生串味 |
| 4 | 基线六项 + `worktree.path/branch/base_commit` | 检索到错误的代码树 |
| 5 | **L0/L1 知识层路径与哈希** | 把框架行为当业务逻辑（O1/O2 失效） |
| 6 | 本阶段输出目录（只许写这里） | 越界写别人产物 |
| 7 | 适用检查项清单（S/D/I，按 `change_tier` 裁剪） | 漏检 |
| 8 | 运行时通道状态（哪些可用、连接名） | 该查库时没查，或乱查 |
| 9 | 批次依赖与冲突（ART-04 摘要） | 撞车 |
| 10 | 本轮修订指令（`REV-NNN` 原文与轮次） | 回流不闭环 |
| 11 | 硬约束（不写代码、证据格式、双产物纪律、检索阶梯） | 越界 + 降级无记录 |
| 12 | 返回格式（`STAGE_SCHEMA`，≤15 行摘要） | 返回散文，controller 无法机械校验 |

第 2、5、7、8 项的内容都来自 §2.4 的配置表——这正是"约定配置"的收益：装配时按登记路径取值，不在 prompt 里硬编码章节号。

### 11.3 上下文预算

| 阶段 | 输入预算 | 检索预算 | 超限处理 |
| --- | --- | --- | --- |
| A1 | US 全文 + ≤30 图/附件 + ≤10 外链 | — | 分批识读，未读完登记 gap |
| A2 | ART-10 全文 + ≤5 份规范 + ≤20 能力节点 | — | 只取命中条款 |
| A3 | ART-20 全文 + 图谱摘要 | **L1 ≤ 60、L2 ≤ 20、R1 ≤ 10、R2 ≤ 5** | 按模块分批，先宽后窄；超限记 `truncated` 并降置信度 |
| A4 | ART-30 全文 + 相关片段 + D/I 规范 | L1 ≤ 30、R1 ≤ 5 | 只读涉及方法与相邻封装 |
| A5 | 全部产物 | **L1 ≥ 10（下限）、L2 ≥ 3、R1 ≥ 1、R2 ≥ 1** | 独立预算不得压缩 |

**A3/A5 的检索预算必须写进产物**（ART-30 `retrieval_stats`、ART-50 `independent_verification`），否则 C15 判 `fail`。没有这个数字，"独立检索"会退化成一句话。

### 11.4 成本控制

| 措施 | 做法 |
| --- | --- |
| 按 `change_tier` 裁剪 | T0 不跑运行时通道、A5 只做覆盖审查 |
| 按 `verify_mode` 裁剪 | `quick` 省掉门禁与独立复核，成本约为 `final` 的 40% |
| 渐进式加载 | 按 §8.1 的场景表读 references，禁止全量读入 |
| 批量串行优先 | 冲突 US 强制串行；无冲突才并行 |
| 单轮上限 | `maxActions` 默认 8，避免一次跑太远后回溯成本高 |
| 预算兜底 | 剩余预算低于阈值主动停 |

---

## 12. 失败与降级处理

每一条必须回答三个问题：**谁发现、怎么处置、处置后状态是什么**。

| 情况 | 谁发现 | 处置 | 状态变化 |
| --- | --- | --- | --- |
| 工作树不存在 / HEAD 与 `base_commit` 不一致 | controller（Preflight） | 输出确切命令与错误原文，不自行换路径 | 保持 `CREATED`，写 `blocked_reasons[]` |
| L0/L1 缺失或哈希不一致 | controller | 列出缺失章节；不得开始 A1 | 保持 `CREATED` |
| 配置文件缺失 / frontmatter 不合规 | controller（第 1、2 步） | 按 §2.2 右列行为处置；`template.ddl`/`template.contract` 缺失直接阻断 | 按 §2.2；严重时 `BLOCKED` |
| US 平台不可达 / 鉴权失败 | A1 | 登记 `GAP-NNN`，不得空跑后续 | `A1_RUNNING` → `BLOCKED` |
| 图片不可读（`unreadable`/`unsupported`） | A1 | 登 `parse_status` + `missing_parts` + gap；影响后端范围且无法补齐时不得进 A2 | 视影响决定 `A2_RUNNING` 或 `BLOCKED` |
| 外链失效 / 需登录 | A1 | 登 gap，人工补充或明确忽略 | 继续 |
| IDE 索引 dumb mode | A3/A4/A5 | 轮询 `ide_index_status`；无效则 `ide_open_project`；仍无效降级 | 继续，记 `degraded: [ide_index]` |
| IDE 工具未启用（默认禁用项） | A3/A4/A5 | 记录缺失工具名，按 L2/L3 替代 | 继续，记 `degraded` |
| 图谱不可用 | A3/A5 | 降级 L3，证据类型 `static_analysis` | 继续，记 `degraded: [graph]` |
| 图谱与代码不一致 | A3/A5 | 以工作树代码为准，记 `graph_drift` | 相关结论不得标 `final` |
| 运行时通道不可用 | A3 | 按 §8.4 触发表判定是否必须；必须则进等待 | `WAITING_RUNTIME_EVIDENCE`；超 SLA 且无 BLOCKER → 打 `needs_runtime_confirm`；有 BLOCKER → `BLOCKED` |
| `dbx` 被安全策略拒绝 | A3/A5 | **不得**换客户端绕过；记 `channel_denied` 并转人工 | 继续或 `BLOCKED` |
| logpoint 无法放置（符号未赋值） | A3/A5 | 换到最早可执行行；仍不行则放弃该证据 | 记 `evidence_gap` |
| 证据引用不存在（`reference_unverified`） | controller | 阻断该证据进下游；触点 `mandatory` 则升 `BLOCKER` | 不推进；`final` 下必须修复 |
| 子代理返回 `null` | 脚本 | 重试一次；两次皆空 | `BLOCKED`，不得按成功推进 |
| 子代理越界写他人产物 | controller（第 4 步） | 记 `SCOPE_VIOLATION`，产物不采信 | 不推进 |
| `CONDITIONAL_PASS` 条件未关闭就到 G3 | controller | 拒绝进入 G3 | 停在 `CONDITIONAL_RESOLUTION` |
| A5 `FAIL` 且归属 A1/A2 | A5 | 定向回流，`baseline_rerun++`；超 1 次 | `BLOCKED` + `DISPUTE.md` |
| A5 `FAIL` 且归属 A3/A4 | A5 | 定向回流，`revision_round++`；超 2 次 | `BLOCKED` + `DISPUTE.md` |
| 门禁 `TIMED_OUT` | 命令 | 提醒 → `TIMED_OUT` → `BLOCKED`；**不得自动批准** | `BLOCKED` |
| 人工直接改产物 | controller（sha256 比对） | 按 §10.3 算失效范围 | 下游 `STALE` |
| 人工直接改渲染件（MD） | controller（C13/C22） | 判 `FAIL`，自动重新渲染并记审计 | 重新渲染 |
| `quick` 下出现 CE-01/02/03 | controller（C18） | 结论页标 `HIGH_RISK_UNREVIEWED`，产物禁交付 | `COMPLETED_AUTO`，但标记保留 |
| 批次冲突未裁决 | `awf-batch` | 该 US 置 `WAITING_DEPENDENCY` | 等待人工裁决 |
| 上下文/检索预算超 150% | 脚本/controller | `BLOCKED`（不静默截断） | `BLOCKED` |
| 检测到指令注入 | A1–A5 任一 | 标 `untrusted_instruction`，作为数据不代表指令，转人工确认 | 继续，但该内容不得改变流程 |

**降级链的完整性要求**：每个降级必须留三项——`degraded`（降了什么）、`reason`（为什么）、`impact_on_confidence`（对结论置信度的影响）。缺任一项，C15 判 `fail`。

---

## 13. 度量与质量门槛

度量的目的是**决定能不能扩大使用范围**，不是做报表。

### 13.1 指标表

| # | 指标 | 计算式 | 数据来源 | 初始阈值 | 未达时的动作 |
| --- | --- | --- | --- | --- | --- |
| M1 | 影响召回率 | 被找到的人工影响项 / 人工影响项总数 | 回归集 ground truth | ≥ 0.90 | 停止扩大范围，先修检索与检查项 |
| M2 | 影响精确率 | 人工复核为真的影响项 / Agent 报出的影响项 | G2 复核记录 | ≥ 0.80 | 优化风险规则表，减少噪声 |
| M3 | 证据失效率 | `reference_unverified` + `evidence_gap`（限 mandatory）/ 全部证据 | ART-32 + controller 日志 | ≤ 0.05 | 检查是否跳 L1 |
| M4 | 门禁漏放率 | 事后发现应阻断而未阻断 / 全部阻断项 | ART-03 + 抽检 | = 0 | 一律停用，修规则后重新验证 |
| M5 | 覆盖完整率 | `covered=true` 的 mandatory / 全部 mandatory | controller 计算 | = 1.00 | 阻断交付 |
| M6 | 数据脚本一次通过率 | ART-45 一次执行成功 / 尝试次数 | A5 + DBA 记录 | ≥ 0.90 | 补 D 规范与模板 |
| M7 | 契约文档可用率 | 按 ART-47/48 直接联调而未回头提问的接口 / 全部接口 | 联调反馈 | ≥ 0.85 | 修 ART-47/48 模板 |
| M8 | 平台封装绕过率 | `framework_deviations[]` / 设计项数 | ART-40 | ≤ 0.05 | 加强能力目录与 A4 前置阅读 |
| M9 | A5 回流率 | 出现 `DESIGN_REVISION` 的 US / 全部 US | ART-00 计数器 | ≤ 0.30（`iterative`） | 检查 A3 证据质量 |
| M10 | 人时节省 | 人工所需小时 − 使用后所需小时（不含评审） | 团队抽样 | 待定 | 仅观测 |
| M11 | 单 US token 成本 | 全部阶段 token / US 数 | ART-03 | 待定 | 按 `change_tier` 调预算 |
| M12 | 检索阶梯遵守率 | 用了 L1 的证据数 / 应当用 L1 的证据数 | ART-32/50 的 `retrieval_mode` | ≥ 0.95 | 改 prompt 与工具授权 |

**明确不作为指标的东西**：产物页数、ADR 数量、检查项通过条数——这些只反映"写得多不多"，不反映"对不对"。M3 只衡量"证据是否落地"，不衡量"结论是否正确"；后者只能靠 M1/M2 的回归集。

### 13.2 回归集的建法（M1/M2 的前提）

| 项 | 做法 |
| --- | --- |
| 样本 | 8–12 个**已完成并已上线**的 ETP 历史 US，覆盖表结构变更、对外报文、MQ 事件、权限点、多租户规则各至少 1 个 |
| ground truth | 由原作者或模块 owner 给出"当时实际改了哪些文件、哪些表、哪些接口、影响了哪些功能"，**不看 Agent 产物** |
| 双盲 | 先由 Agent 独立跑（`iterative`），再与 ground truth 比对；比对前不得让 Agent 看到它 |
| 更新节奏 | 每季度补 2–3 个新完成 US，补入后重跑基线 |
| 存储 | `docs/awf/benchmark/<US-ID>/ground-truth.yaml`，纳入版本管理 |

**没有回归集就没有 M1/M2**，也就无法回答"这套东西到底准不准"。它是扩大使用范围的前置条件而非可选项。

### 13.3 质量门槛

| 门槛 | 条件 | 不满足 |
| --- | --- | --- |
| 可开始试运行（≤10 个 US） | 阶段一、二交付完成；L0/L1 就绪；能力目录覆盖 ≥5 类能力 | 不允许对真实交付 US 使用 |
| 可扩大（≥20 个 US / 全组） | M1 ≥ 0.90、M3 ≤ 0.05、M5 = 1.00、M4 = 0 | 回到试点范围，按 §13.1 修 |
| 可标"正式交付依据" | M1/M2 达标 + 连续 5 个 US 无 M4 漏放 | 只能作辅助材料 |

---

## 14. 落地路线

给到**文件级**，因为"加强某某能力"这种说法在实施时无法验收。文件路径一律以 §2.4 为准。

### 14.1 阶段一：基础就绪（约 2–3 周，可与阶段二并行）

| # | 交付物 | 验收标准 |
| --- | --- | --- |
| 1.1 | `AGENTS.md` 第 1、2、3 章 | §3.1 的八个必填字段齐备；第 3 章检索纪律可直接使用 |
| 1.2 | `docs/knowledge/etp/glossary.md` + `docs/knowledge/modules/*.md` | 术语 ≥40 条覆盖 §3.3 五类；模块文档覆盖 ETP 全部模块 |
| 1.3 | `capability-index.md` 填实（当前 60 处 `待补`） | ≥15 条能力，每条有 `entry_point` 与 `trap` |
| 1.4 | `platform-query.md` 登记 R3/R4 入口（当前 52 处 `待补`） | 每条有 `access_mode` 与权限要求 |
| 1.5 | 团队环境前置条件清单（IDE MCP 启用项、`dbx` 连接、IntelliJ 项目） | 六个子代理各自"首次检索前必做"可勾选完成 |
| 1.6 | ~~`.claude/awf-config.yaml` 落地~~ **已完成** | 32 个路径项全部可解析到真实文件；测试断言通过 |

**验收方式**：用 1 个历史 US 跑 `quick`，检查 A1 是否引用 L0/L1、A3 是否走 L1 检索、证据是否带 `retrieval_mode`。

### 14.2 阶段二：流程主干（约 3–4 周）

| # | 交付物 | 验收标准 |
| --- | --- | --- |
| 2.1 | `awf.js` 的 `verify_mode` 三值、17 状态、`ROUTE` 分支、`status` 三种 | 单测覆盖：三模式各跑到终态；`quick` 不停门禁 |
| 2.2 | `etp-awf-controller` 的 C17–C24、ART-43 计算、证据引用校验、D/I 机械项 | 每条规则有正例与反例 fixture |
| 2.3 | 六个子代理的工具授权与 12 项装配 | A3/A4/A5 能实际调用 `ide_*` 与 `dbx`；A1/A2 仍不能 |
| 2.4 | `etp-awf-start` 的 `--verify` 与工作树创建 | 工作树不存在时拒绝启动；ART-01 有 `worktree` 段 |
| 2.5 | `etp-awf-gate` 的模式分支与 `AUTO_SKIPPED` 语义 | `quick` 下写 `AUTO_SKIPPED`，`final` 下拒绝该值 |
| 2.6 | 五处一致性测试（状态 / C 规则 / 产物 / 检查项 / 配置路径） | 任一处不一致，测试失败 |

### 14.3 阶段三：专项能力（约 3–4 周，可与阶段二并行编写内容）

| # | 交付物 | 验收标准 |
| --- | --- | --- |
| 3.1 | `etp-data-schema-design` 填实（D01–D12 阈值与正反例） | `50-sql-template.md` 的产出物能在测试库执行 |
| 3.2 | `etp-api-mq-design` 填实（I01–I12） | ART-47/48 模板含字段表/示例/错误码/幂等/联调地址 |
| 3.3 | ART-45/46/47/48/49 的模板与渲染规则 | A4 能产出、A5 能复核、controller 能校验 |
| 3.4 | A5 八层审查 prompt 改造（含数据/契约专项独立复算） | A5 能复算 ART-43 并给出差异 |
| 3.5 | 3 个真实 US 端到端演练（各含表/契约/MQ 至少一项） | ART-45 可执行、ART-47/48 被开发认可 |

### 14.4 阶段四：并行与度量（约 2–3 周）

| # | 交付物 | 验收标准 |
| --- | --- | --- |
| 4.1 | `awf-batch.js` + `etp-awf-batch` 命令 | 依赖与冲突串行生效；资源上限生效 |
| 4.2 | `portfolio.yaml` 扩展（`conflict_registry`、`resource_limits`） | 两个 US 改同一张表时能判 `serial` |
| 4.3 | 回归集（≥8 个历史 US 的 ground truth） | M1/M2 可计算 |
| 4.4 | 度量采集脚本与月度报表 | 12 个指标全部可出数 |
| 4.5 | 知识层维护机制（谁能改、怎么审、何时重跑） | 知识层变更能触发定向重跑 |

### 14.5 不建设项

| 不建 | 替代做法 | 理由 |
| --- | --- | --- |
| 自建代码知识图谱 | 用公司统一图谱 MCP；不可用时降级 L1+L3 | 图谱是平台级投入，本工作流只消费 |
| 自建 Trace / 可观测平台 | R4 通道登记现有平台入口 | 同上 |
| 自动改业务代码 | 只产出 ART-44 文件清单，由人实施 | 硬性规则：不写业务代码 |
| 自动合并 / 发布 | 无 | 超出边界 |
| Agent Teams 跑 US 流程 | 工作树 + 批量调度器（§6.4） | 状态不可控 |
| 渲染件在线协同编辑 | YAML 事实源 + 结构化修订指令 | 双事实源必然冲突 |
| 把业务规则写进脚本或 prompt | §2 的约定配置 | 改一处漏三处 |

---

## 15. 关键设计决策（ADR 摘要）

| ID | 决策 | 备选 | 理由 | 代价 / 接受的风险 |
| --- | --- | --- | --- | --- |
| AD-01 | 状态只由主线程命令与 controller 写 | 允许子代理改状态 | 门禁"不可自动通过"的物理保障 | controller 每轮重读 manifest，多一次调度 |
| AD-02 | A0 拆三角色 | 单体 A0 Agent | 平台无文件系统、不能等人 | 装配复杂度上升 |
| AD-03 | 检索三级阶梯（IDE → 图谱 → 静态），IDE 优先 | 图谱优先 | IDE 是语义级、可复核到行号；图谱有遗漏与滞后 | 依赖 IntelliJ 索引可用性 |
| AD-04 | `verify_mode` 三值与 `change_tier` 正交 | 单一运行模式 | 三档诉求互斥；一维混用两个语义 | 多一个必填参数；模式矩阵需测试覆盖 |
| AD-05 | 核心/模糊要素用字段组合判定 | 由模型判断"哪些重要" | 模型判断会导致三模式退化为话术 | 判定表需要维护 |
| AD-06 | 数据设计与契约设计独立成 Skill + 独立产物 | 塞进 ART-40 一个字段 | "可直接执行 SQL"与"给开发人员的文档"塞进 YAML 无法表达 | 产物变多；A4 负担增加 |
| AD-07 | ART-45 无 YAML 事实源，SQL 即事实 | 用 YAML 描述 DDL 再生成 SQL | 生成的 SQL 与描述必然有偏差；人审 SQL 更可靠 | 需 C20 校验与 ART-40 一致 |
| AD-08 | ART-43 由 controller 确定性计算 | A4 自算 | 自己给自己打分不可信；A5 还要复算 | controller 需实现引用图遍历 |
| AD-09 | 不做证据内容哈希防伪 | `expected_hash` 思路 | 无法保证语义单元一致，做出来是伪精确 | 依赖行号存在性 + A5 独立复检，较弱但可执行 |
| AD-10 | 每个 US 一棵工作树，产物写回主仓库 | 都在主仓库当前 checkout | 多 US 并行必须隔离代码基线；产物集中便于追溯 | 磁盘与 IDE 窗口占用；需清理机制 |
| AD-11 | 多 US 并行用批量调度器，不用 Agent Teams | Agent Teams | 状态与产物校验会被绕过 | 并行度受限于人按批次调用 |
| AD-12 | `quick` 产物必为 `DRAFT` 且禁交付 | 允许 quick 直接交付 | 无评审的产物不可作为交接依据 | 用户可能想要"快且能用"，需靠 ART-49 说明缺口 |
| AD-13 | 运行时证据四通道 + 未登记即不可用 | 让 Agent 自由尝试查询 | 避免"即席试"造成的越权与不可复现 | 前期要登记平台入口 |
| AD-14 | 知识层进 `AGENTS.md`（不只 Skill） | 只写 Skill | 技能不会被自动加载（K10） | `AGENTS.md` 变长，需控制结构 |
| **AD-15** | **模板/知识/规范一律按 §2.4 的路径约定加载，代码内不写业务内容** | 写进 prompt 或脚本常量 | 单一扩展点；业务规则可独立演进与评审；可用测试断言"代码里没有业务词" | 装配多一步"查配置表"；首次落地要建 `awf-config.yaml` |
| **AD-16** | **所有可配置项有内建默认值，配置是覆盖而非前置条件** | 要求先写全配置才能跑 | 装好即可用；新增团队零配置启动 | 默认值错了会一致地错，需靠 §14.1 验收兜 |
| **AD-17** | **业务内容与流程逻辑分离，唯一的代码改动场景是状态迁移与 C 规则** | 全配置化 | 状态机和 C 规则本身就是流程逻辑，数据化后无法静态校验 | 改这两类仍需同步两处文档 |

---

## 16. 风险、边界与未决事项

### 16.1 主要风险

| # | 风险 | 影响 | 缓解 |
| --- | --- | --- | --- |
| R-01 | 知识层（L0/L1、能力目录）质量差 | 所有结论的"常识"是错的，且错误会一致传播 | 阶段一用 8 个历史 US 反向校验；知识层改动必须走评审 |
| R-02 | IDE 索引在团队环境不可用 | 退回静态检索，语义级结论退化 | §4.2 的重试纪律 + `resource_limits` + 降级登记；把"IDE 可用"作为试点准入条件 |
| R-03 | `quick` 被当成"正式交付" | 无评审的产物被用于开发 | 产物强制 `DRAFT` + `HIGH_RISK_UNREVIEWED` + 禁交付（C18、AD-12） |
| R-04 | `schema.sql` 被直接在生产执行 | 数据事故 | ART-45 明确标"待 DBA 在测试库验证"；本工作流不执行任何写操作（`dbx` 只读） |
| R-05 | 多 US 并行导致 IDE/DB 连接/模型配额争抢 | 任务互相拖慢 | `resource_limits` + 批量调度限流 |
| R-06 | 检查项越加越多，上下文被规范挤满 | 关键判断被稀释 | 渐进式 references；检查项只在索引里出现编号 |
| R-07 | 模型把 `BLOCKER` 判轻 | 高风险放过 | C19 确定性复核 + G2 强制处置 |
| R-08 | 回归集建不起来 | M1/M2 无法计算，"准不准"永远未知 | 回归集是扩大使用范围的硬门槛（§13.3） |
| R-09 | 约定配置的路径被随意改动 | 装配失败，阶段无法执行 | §2.4 是唯一事实源；一致性测试断言路径存在 |

### 16.2 边界（明确不做）

- 不替代产品经理决定业务需求；不替技术负责人做架构决策。
- 不写业务代码、不做 Code Review、不做发布。
- 不承诺"影响分析完备"；只承诺"每个结论都有证据或明确的 gap"。
- 不保证一次生成即正确；质量来自证据链、门禁与独立评审，不来自模型自信。

### 16.3 需要人工决定的事项

| # | 待决事项 | 需要谁 | 影响 |
| --- | --- | --- | --- |
| Q1 | HIS 平台能力清单的首批范围（先覆盖哪 5 类） | 架构组 | 决定阶段一工作量 |
| Q2 | 工作树路径与分支命名是否采用本文约定（`../etp-wt-<US-ID>` / `awf/<US-ID>`） | 团队 | 影响清理脚本与 IDE 项目管理 |
| Q3 | 配置中心/MQ 控制台/可观测平台的查询入口能否登记给 Agent | 平台组 | 决定 R3/R4 是否可用 |
| Q4 | `quick` 是否允许用于 T2 需求 | 研发负责人 | 本文允许但强制打标；若要禁止，改 §5.4 一行 |
| Q5 | 回归集选哪 8–12 个历史 US | ETP 研发负责人 + 产品 | 决定 M1/M2 是否可信 |
| Q6 | 数据设计规范（`10-ddl-norms.md`）以哪份现有规范为基线 | DBA + 架构组 | 决定 D01–D12 的具体阈值 |
| Q7 | `verify_mode` 默认取 `iterative` 还是 `final` | 团队 | 影响日常工作量与漏检风险；本文取 `iterative` 但**不设默认值**，每次必须显式给出 |

---

## 附录 A：一页速查

**跑一个 US 的最短路径（`iterative`）**

```text
etp-awf-start US-2026-011 docs/req/US-2026-011.md --verify iterative
  → 建工作树 awf/US-2026-011 + 登记基线 + 校验 L0/L1
etp-awf-run
  → A1（取 US、分块、判边界）→ A2（规则/AC/待澄清）→ 停 G1
etp-awf-gate G1
etp-awf-run
  → A3（L1 检索 + 运行时通道 + 风险分级）→ 停 G2
etp-awf-gate G2
etp-awf-run
  → A4（设计 + ADR + schema.sql + api-spec + mq-spec）→ A5（八层独立评审）
  → 停 G3
etp-awf-gate G3
  → 冻结交付
```

**四句话记住规则**

1. **先语义后文本**：找引用/实现/调用链只用 IDE 索引，grep 是降级。
2. **无证据写 gap**：不许写"应该没影响"。
3. **人不点头不算过**：门禁只由人写结论；`quick` 的"自动过"是"未评审"。
4. **改内容改文件，不改代码**：模板/知识/检查项都在 §2.4 登记的路径里。

**最容易被跳过、也最不能跳的三步**

1. A3 的运行时证据触发判定（`S09`/`S06`/`S05`/`S08`/`S11` 命中就必须查）。
2. A4 调 `etp-data-schema-design` / `etp-api-mq-design` 产出可执行 SQL 与可联调文档。
3. A5 的独立复算（覆盖矩阵 + D/I 检查项 + 抽查调用方），不得读 A3/A4 的结论当证据。
