# ETP 技术方案设计工作流（AWF）使用说明

面向存量 Spring Boot SaaS 仓库：把「US 获取 → 需求澄清 → 代码影响分析 → 技术设计 → 独立评审 → 交付」做成一条可追溯、可中断、可回流的流程。

- 入口约定：`CLAUDE.md`（何时启用、角色边界、硬性规则）
- 可执行脚本：`.claude/workflows/awf.js`（Workflow 工具编排 A1–A5）
- 流程规则：`.claude/skills/etp-awf-workflow/references/orchestration-rules.md`（状态与派发、派发协议、门禁、回流、增量重跑、多 US 批次、异常处理、完成条件）
- 本套资产统一以 `etp-` 为前缀，可直接放入仓库 `.claude/`，也可按目录结构上传到公司平台

## 1. 前置条件

| 项 | 要求 |
| --- | --- |
| 运行环境 | 支持 subagent / skill / slash command 的 Claude Code 或兼容客户端 |
| 代码仓库 | 存量 Spring Boot 仓库，主线程可执行 `git` 与只读检索命令 |
| 人工基线 | 启动前需由人提供四项：repository（仓库+分支+commit）、knowledge_graph（图谱版本+commit+lag_policy）、documentation（文档版本）、skills（各技能版本） |
| 需求输入 | US 标识 + 平台链接，或本地 US 文件（`.md`） |

基线必须由人给出：A0 可以用只读命令给出建议值，但必须经人确认后才写入，不会自行确定 HEAD 或猜版本。

## 2. 资产清单

### 2.1 子代理（`.claude/agents/`）

| 名称 | 阶段 | 职责 |
| --- | --- | --- |
| `etp-awf-controller` | A0（执行层） | Preflight 读 manifest/基线/工作树/运行时通道判定下一步；产物**八步**校验与 **C01–C24**；确定性计算 ART-43 覆盖矩阵；汇总 ART-49；算 sha256 并更新 manifest 与 workflow-report；读修订指令 |
| `etp-requirement-collector` | A1 | 调 `etp-requirement-fetch` 取回 US 原始内容，多模态逐张识图，按 `AGENTS.md` L0/L1 判子产品边界，过滤后端范围，登记缺口 |
| `etp-requirement-analyst` | A2 | 需求澄清：规则与来源、范围、角色、验收标准、待确认决策、术语表校验、边界承接 |
| `etp-impact-analyst` | A3 | 三级检索阶梯 + 运行时四通道 → 代码触点、功能影响、数据/契约/租户风险、证据、平台能力用法、跨 US 冲突 |
| `etp-technical-designer` | A4 | 详细设计、ADR、`schema.sql`+回滚、接口/MQ 说明书、兼容迁移、发布回滚、检查项回应、文件清单 |
| `etp-design-reviewer` | A5 | 八层独立复核（含数据专项、契约专项、独立复算覆盖矩阵），硬性检索预算，输出 PASS / CONDITIONAL_PASS / FAIL 与修订指令 |

A0 控制面不派发为子代理：编排由 `.claude/workflows/awf.js` 脚本 + 主线程加载的 `etp-awf-*` 操作技能承担。A0 执行层（Preflight、产物校验、登记）由 `etp-awf-controller` 子代理承担，只写 `00-workflow/`。脚本通过 `agent(prompt, opts)` 调用各子代理，`opts.agentType` 指定 `.claude/agents/` 里的代理；子代理之间不能互相派发，也不能在阶段内嵌套 workflow，阶段衔接由 `etp-awf-run` 完成。

### 2.2 技能（`.claude/skills/<name>/SKILL.md`）

| 名称 | 何时读 | 内容 |
| --- | --- | --- |
| `etp-awf-workflow` | 每次加载操作技能、每个子代理启动 | 17 状态机、产物协议、C01–C24 与 CE/AE 要素、门禁、上下文装配、编排规则 |
| `etp-requirement-fetch` | A1 获取 US 前 | 需求平台对接（当前占位） |
| `etp-project-checklist` | A3/A4/A5 执行检查项前 | 项目特有检查项（当前占位） |
| `etp-code-graph-query` | A3/A4/A5 检索代码前后 | **三级阶梯**：L1 `intellij-index` 语义检索（找引用/实现/调用链必须先用）→ L2 图谱 → L3 grep 降级（须登记 `degraded`）；证据九型含 `ide_index` |
| `etp-legacy-saas-analysis` | A2–A5 做 SaaS 判断 | 多租户、存量兼容、迁移、权限、计费、MQ、可观测性；S01–S15 |
| `etp-platform-capability` | A3/A4/A5 判断平台封装使用与绕过 | HIS 能力目录：封装入口、约束、检索关键词、常见坑（**当前为骨架，入口待补**） |
| `etp-runtime-evidence` | A3/A5 需要运行时事实 | 四通道（`dbx`/`ij-debugger`/平台/可观测）、授权红线、证据格式 |
| `etp-data-schema-design` | A4 数据设计、A5 数据专项 | DDL/DML 规范（渐进式）、可执行 SQL 模板、D01–D12 |
| `etp-api-mq-design` | A4 契约设计、A5 契约专项 | 接口/MQ 规范（渐进式）、给开发者的文档模板、I01–I12 |
| `etp-design-doc-writing` | A1–A4 落盘文档前 | 双产物规范与文档模板（含 ART-46/47/48） |
| `etp-design-review` | A5 评审、G3 前自查 | 八层评审标准、问题分级、修订指令格式 |
| `etp-requirement-fetch` | A1 获取 US 前 | 需求平台对接（当前占位） |

技能的 `name` 字段必须与目录名一致。

### 2.3 操作技能（`.claude/skills/etp-awf-*/`）

命令原语已并入技能：原 `/etp-awf-*` 斜杠命令不再存在，改为主线程**显式加载**下列技能。加载方式与其它技能相同（读 `SKILL.md`），参数以文字形式给出。

| 技能 | 参数 | 作用 | 是否改文件 |
| --- | --- | --- | --- |
| `etp-awf-start` | `<US-ID> [链接或文件路径] --verify <mode> [--tier <T0\|T1\|T2>] --worktree <路径>` | 创建 US 工作树、建产物目录、登记人工基线（含 L0/L1 哈希与运行时通道）、写三个 manifest | 是 |
| `etp-awf-run` | `[US-ID] [--verify <mode>] [--worktree <路径>]` | 按当前状态派发 A1–A5，直到人工门禁、阻断或完成；内部调用 Workflow 执行 `{name:"awf", args:{usId, usRef?, verifyMode?, changeTier?, worktree?, maxActions?, dryRun?, forceStage?}}` | 是 |
| `etp-awf-batch` | `run \| status \| add <US-ID> \| rel <A> <B> <serial\|merge_gate\|ignore>` | 多 US 批次调度：算本轮可推进集合与下一步；不并发、不越序、不替人解冲突 | 是 |
| `etp-awf-gate` | `<G1/G2/G3> [US-ID]` | 计算并展示阻断项与待决策项，记录人的结论后推进状态 | 是 |
| `etp-awf-status` | `[US-ID]` | 查看阶段、版本、门禁、**C01–C24**、`verify_mode`、工作树、运行时通道、ART-45–49、失效与下一步 | 否（只读） |
| `etp-awf-rerun` | `<A1/A2/A3/A4/A5> [US-ID]` | 检测产物/快照/基线变化，标记失效，重置门禁，定位最早受影响阶段 | 是 |
| `etp-awf-review` | `[US-ID]` | 强制重跑 A5（也用于 `CONDITIONAL_RESOLUTION` 关条件后复核、`COMPLETED_AUTO` 升级后补审） | 是 |

**工具要求**：技能本身不约束可用工具，工具需求写在各自正文首节「使用前须具备的工具」里。`etp-awf-start`/`-gate`/`-rerun`/`-review`/`-batch` 需要写文件；`etp-awf-run`/`-review`/`-batch` 还需要 `Workflow`；`etp-awf-status` 只读。缺工具时按正文要求停下告知用户，不要用 `Bash` 拼命令绕过。

省略 US-ID 时，技能会扫描 `docs/awf/*/00-workflow/workflow-manifest.yaml`：只有一个就自动使用，多个则让你选。

## 3. 安装

### 3.1 放入仓库

把以下内容复制到目标仓库根目录：

```text
.claude/agents/etp-*.md
.claude/skills/etp-*/          # 18 个：11 个领域技能 + 7 个操作技能
.claude/workflows/awf.js
.claude/workflows/awf-batch.js
.claude/awf-config.yaml        # 配置根，缺失即无法定位模板与检查项
CLAUDE.md
AGENTS.md                      # L0/L1 知识层，缺失则流程停在 CREATED
```

`examples/US-2026-001.md` 只作输入样例，可不带。

### 3.2 上传到公司平台

保持目录层级不变，注意命名契约：

| 资产 | 命名来源 | 规则 |
| --- | --- | --- |
| 子代理 | frontmatter `name` | 与文件名一致，如 `etp-impact-analyst` |
| 技能 | frontmatter `name` + 目录名 | 两者一致，如 `etp-code-graph-query/SKILL.md` |
| 工作流 | 文件名去 `.js` | 如 `awf.js` → workflow 名 `{name: "awf"}`；也可用 `{scriptPath: ".claude/workflows/awf.js"}` 直接指定路径 |

全部使用小写字母 + 连字符。新增资产继续加 `etp-` 前缀，避免与其他项目组资产重名。

## 4. 快速开始

```text
# 1. 加载 etp-awf-start（会追问基线），参数：
#    US-2026-001 docs/requirements/US-2026-001.md --verify iterative

# 2. 加载 etp-awf-run 推进到 G1

# 3. 看状态、确认需求
#    加载 etp-awf-status
#    加载 etp-awf-gate，参数 G1

# 4. 继续 A3 → G2 → A4 → A5 → G3
#    加载 etp-awf-run → etp-awf-gate G2 → etp-awf-run → etp-awf-gate G3
```

`etp-awf-run` 一次最多执行 8 个阶段动作，遇到门禁或阻断就停；需要继续时再加载一次。

## 5. 流程与状态

```text
iterative / final：
CREATED → BASELINE_CONFIRMED → A1 → A2 → WAITING_G1（人工）
      → A3 →（WAITING_RUNTIME_EVIDENCE）→ WAITING_G2（人工） → A4 → A5
      → WAITING_G3（人工） → COMPLETED
A5 CONDITIONAL_PASS → CONDITIONAL_RESOLUTION（人关闭条件）→ etp-awf-review 重跑 A5 → G3
A5 FAIL → DESIGN_REVISION → 定向回流 A1/A2/A3/A4 → A5 复审

quick：
CREATED → BASELINE_CONFIRMED → A1 → A2 → A3 → A4 → A5 → COMPLETED_AUTO（禁交付）
```

状态机全量迁移表与派发对象见 `.claude/skills/etp-awf-workflow/references/orchestration-rules.md` §1 状态与派发，可执行编排见 `.claude/workflows/awf.js`。

| 状态 | 含义 |
| --- | --- |
| `CREATED` | 工作流已创建，等待人工基线 |
| `BASELINE_CONFIRMED` | 基线已登记，等待 A1 |
| `A1_RUNNING` / `A2_RUNNING` / `A3_RUNNING` / `A4_RUNNING` / `A5_RUNNING` | 对应阶段执行中 |
| `WAITING_G1` / `WAITING_G2` / `WAITING_G3` | 停在人工门禁 |
| `DESIGN_REVISION` | 按修订指令定向回流 |
| `WAITING_RUNTIME_EVIDENCE` | 必需的运行时通道不可用，等人工开通道或超时处置 |
| `CONDITIONAL_RESOLUTION` | `CONDITIONAL_PASS` 的条件落实，门禁前硬停点 |
| `WAITING_DEPENDENCY` | 批次模式下等待上游 US 冻结或冲突串行解除 |
| `COMPLETED_AUTO` | `quick` 跑完，非正式完成、禁交付 |
| `COMPLETED` | 已冻结并交付 |
| `BLOCKED` | 阻断，等待人工处理 |

三个门禁都是人工的：

| 门禁 | 确认什么 | 通过后 |
| --- | --- | --- |
| G1 | 后端范围、规则来源、验收标准、推断项、待决策 | `A3_RUNNING` |
| G2 | 高风险数据写路径、权限、多租户、对外契约、证据缺口 | `A4_RUNNING` |
| G3 | A5 结论、条件关闭、检查项（S/D/I）与覆盖矩阵完整、数据脚本与契约文档完整、发布回滚完整 | `COMPLETED` |

命令只列出阻断项和待决策项，不会「默认同意」，也不会代你选。

三种验证模式（`--verify`，必填）：

| 模式 | 人工介入 | 门禁 | 产物 |
| --- | --- | --- | --- |
| `quick` | 无 | 不进 G1/G2/G3，记 `AUTO_SKIPPED`（含义是未评审） | 全 `DRAFT`，**禁交付**；缺口进 ART-49 |
| `iterative`（默认） | 只裁核心要素 CE-01…CE-09 | 进 G1/G2/G3 | 可交付 |
| `final` | 全部模糊要素 AE-01…AE-09 | 进 G1/G2/G3，全审 | G3 后冻结 |

旧的 `draft|final` 已废弃；`draft` 参数按 `quick` 语义处理。**模式与 `change_tier` 都只能升级不能降级。**

## 6. 产物

每个 US 的产物都在 `docs/awf/<US-ID>/`：

```text
00-workflow/     workflow-manifest、analysis-baseline、artifact-manifest、workflow-report、omissions.md(ART-49，quick 必产)
01-source/       source-package.yaml、backend-scope.md、raw.md、assets/
02-requirement/  requirement-package.yaml、requirement-clarification.md、decision-log.yaml
03-impact/       impact-package.yaml、impact-analysis.md、evidence-manifest.yaml
04-design/       technical-design-package.yaml、technical-design.md、adrs/、design-coverage.yaml、
                 expected-file-changes.yaml、schema/{schema.sql,rollback.sql}(ART-45)、
                 data-design.md(ART-46)、contracts/{api-spec.md,mq-spec.md}(ART-47/48)
05-review/       review-report.yaml、review-report.md、revision-instructions.yaml、revision-history/、DISPUTE.md
```

| 阶段 | 主要产物（ART） |
| --- | --- |
| A1 | ART-10 快照、ART-11 后端范围 |
| A2 | ART-20 结构化需求、ART-21 需求澄清、ART-22 决策 |
| A3 | ART-30 结构化影响、ART-31 影响报告、ART-32 证据 |
| A4 | ART-40 结构化设计、ART-41 设计方案、ART-42 ADR、ART-44 文件清单、**ART-45 可执行 SQL(+回滚)**、**ART-46 数据设计说明**、**ART-47 接口说明书**、**ART-48 MQ 说明书**；ART-43 覆盖矩阵由 A0 计算 |
| A5 | ART-50 结构化评审、ART-51 评审报告、ART-52 修订指令；`quick` 模式另有 ART-49 遗漏清单 |

每个阶段同时产出 YAML 与 Markdown：YAML 用于校验与追溯，Markdown 由 YAML 渲染。改 YAML 后必须重新渲染 Markdown，否则视为版本不一致。

## 7. 常见场景

| 场景 | 做法 |
| --- | --- |
| 只想看进度 | `etp-awf-status`（只读，不改任何文件） |
| US 内容变更 | 重新获取并生成 `01-source` 新版本，再 `etp-awf-rerun`，失效会自动向下游传播 |
| 只改了措辞 | `etp-awf-rerun` 判定为 `*_text`：生成新版本、重渲染、不重跑、不重置门禁 |
| 改了业务规则 | 判定为 `a2_rules`：A2 起重跑，G1/G2/G3 全部重置 |
| 代码基线前移 | 先求触点交集；命中则 A3 起重跑，未命中只记录 |
| A5 结论 FAIL | 读 `revision-instructions.yaml` 的 `return_to`，只重跑最早受影响阶段，最多两轮；超限写 `DISPUTE.md` 并 `BLOCKED` |
| A5 条件通过 | 逐条关闭 `conditions[]`（用户确认 → 写 closed_at 与 note → 生成 A5 新版本 → 重跑 C08）后才可走 G3 |
| 人工直接改产物 | 改完执行 `etp-awf-rerun` 让系统判断失效范围，不要手工改 manifest |
| 多 US 批次 | 人工维护 `docs/awf/portfolio.yaml`（从 `docs/awf/portfolio.template.yaml.md` 复制）；用 `etp-awf-batch run` 算本轮可推进集合。`serial` 冲突对不得同时进 A4，`merge_gate` 必须合并过 G2。**脚本不并发**：并行 = 人按批次多次执行 |
| IDE 索引不可用 | 先 `ide_index_status` 轮询、再 `ide_open_project` 指向本 US 工作树、再 `ide_sync_files`；仍不可用才降级 L2/L3，并登记 `retrieval_mode: static` + `degraded` |
| 没有代码图谱 | 走 `etp-code-graph-query` 的三级阶梯降级，证据类型记 `static_analysis` 并标注 `degraded: [graph]` |
| 需要验证动态配置 | 按 `etp-runtime-evidence` 四通道取：`dbx` 只读查表 / `ij-debugger` logpoint 看实值 / 已登记的平台入口 / 已登记的可观测入口；不可用就写 `needs_runtime_confirm` |
| 工作树 HEAD 与基线不一致 | 流程会拒绝推进（C12）。确认是基线错了还是工作树被改动，对齐后再 `etp-awf-run` |
| 需要可交付结果但跑了 quick | `COMPLETED_AUTO` 不是交付态；把 `verify_mode` 升级到 `iterative`/`final`，从 G1 起补审（`etp-awf-review`） |
| 被 BLOCKED | 读 `00-workflow/workflow-report.md` 的阻断原因，人工处理后用 `etp-awf-rerun` 或 `etp-awf-run` 恢复；异常分类见 `orchestration-rules.md` §6 异常处理 |

## 8. 按团队定制

| 要改什么 | 改哪里 | 注意 |
| --- | --- | --- |
| SaaS 检查项 | `.claude/skills/etp-legacy-saas-analysis/references/saas-checklist.md` | 输出需带 `pass/fail/not_applicable`，后者要理由 |
| 项目特有检查项 | `.claude/skills/etp-project-checklist/SKILL.md` | 当前占位，接入在线文档来源后补解析规则 |
| 文档模板 | `.claude/skills/etp-design-doc-writing/references/*.md` | 章节号需与产物协议一致，否则校验对不上 |
| 评审标准 | `.claude/skills/etp-design-review/SKILL.md` | 改判定口径前同步 `gates-and-checks.md` |
| 知识层 L0/L1 | `AGENTS.md` 第 1、2 章 | 缺失或哈希不一致时流程停在 `CREATED`；由架构组/产品维护 |
| 模块知识 L2 | `docs/knowledge/modules/`（从 `_TEMPLATE.md` 复制） | `applicable_modules` 命中时才读；模块 owner 维护 |
| 业务术语 | `docs/knowledge/etp/glossary.md` | A2 术语校验的依据，缺条目只能提 OQ（AE-05） |
| 数据设计规范 | `.claude/skills/etp-data-schema-design/references/` | D01–D12 判定口径在 `60-checkpoints-d01-d12.md` |
| 契约设计规范 | `.claude/skills/etp-api-mq-design/references/` | I01–I12 判定口径在 `50-checkpoints-i01-i12.md` |
| HIS 平台能力 | `.claude/skills/etp-platform-capability/references/capability-index.md` | **当前为骨架，入口全部待补**；未登记的能力视为不可用 |
| 运行时通道入口 | `.claude/skills/etp-runtime-evidence/references/platform-query.md` | 未登记即不可用，不得即席尝试 |
| 代码检索 | 接入 `intellij-index` MCP（并启用所需 `ide_*` 只读工具）与知识图谱 MCP | 未接入时降级 L3，但必须登记 `degraded`，且 L1 相关结论置信度下降 |
| 框架约定 | `CLAUDE.md` / `AGENTS.md` | Controller/Service/Repository/异常/事务/缓存/MQ/权限/租户规范；A3/A4 必须遵循，绕过需 ADR + G3 waiver |

新增或重命名资产时，至少同步这三处引用：命令与工作流里的路径、`CLAUDE.md` 的角色/技能表、`AGENTS.md` 的清单。

## 9. 边界

- 只产出文档与结构化产物，不写业务代码、不做 Code Review、不负责发布。
- 不替代人的需求判断与架构决策；它负责把决策过程结构化、把证据摆出来。
- 不保证一次生成即正确。质量来自门禁、证据链和独立评审，而不是模型自信。
- 没有证据就写 `evidence_gap`，不允许输出「无影响」这类无依据结论。
