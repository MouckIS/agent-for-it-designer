# AWF 技术方案设计工作流插件

把 `Agent技术方案设计-最终版-V1.md` 描述的工作流做成一枚 DeepSeek Harness Host 插件：一个 17 状态机、五个阶段、二十四条一致性规则、三道人工门禁，以及一套可被阶段子代理加载的技能。

## 与 `.claude/` 版本的关系

仓库里存在两套**同一份规则**的载体：

| 载体 | 形态 | 入口 |
| --- | --- | --- |
| `.claude/` | Claude Code 资产：workflow 脚本、子代理、命令、技能 | `/etp-awf-*` 命令 + `.claude/workflows/awf.js` |
| `plugins/dsh-awf/` | DeepSeek Harness Host 插件的进程内 Node 实现 | `awf_*` 工具 + `/etp-awf-*` 命令 |

两者的规则语义**以 `.claude/skills/etp-awf-workflow/references/` 为唯一事实源**（状态集在 `orchestration-rules.md` §1，C 规则在 `gates-and-checks.md` §4，产物字段在 `artifact-protocol.md`）。`plugins/dsh-awf/skills/` 是它的**同步副本**：目录结构与文件内容逐字节一致，用 `diff -r .claude/skills plugins/dsh-awf/skills` 校验（输出必须为空），副本内的全部文件为 LF 行尾。`lib/constants.js` 的 `STATES` / `CHECKS` / `TRANSITIONS` / `ARTIFACTS` 是同一张表的代码转写。

因此**两侧编号必须一致**：状态名、C01–C24、ART-00…ART-52 的编号与语义不允许任一侧单独增删或改名，编号一致性由测试断言。副本过期就是插件加载的技能与实际流程互相矛盾。

## 它解决什么

存量 Spring Boot SaaS 系统的技术设计有两个结构性难题：**需求在图片里**，**影响在暗处**。这份插件不靠模型的自信来保证质量，而是把过程拆成可校验的阶段：

| 层 | 载体 | 只做 | 绝不做 |
| --- | --- | --- | --- |
| 决策层 | `lib/workflow.js` 的路由脚本（`lib/runner.js` 在 `node:vm` 里执行） | 状态路由、阶段派发、停点返回 | 读文件、判断产物内容 |
| 执行层 | 每阶段派发的子代理 + 校验子代理（`ctx.subagents`，provider `spawn`） | 产出双产物、复核字段与引用 | 改状态、碰其它阶段目录 |
| 门禁层 | `lib/tools.js` / `lib/commands.js` | 展示阻断项、写审批记录 | 替人签字、自动通过 |

脚本没有文件系统（K1），所以「读 manifest、算哈希、判定规则」都由插件进程里的 `lib/store.js` 与 `lib/checks.js` 完成；子代理没有记忆（K4），所以每次派发的 prompt 都自带角色、基线、输入、使命、产出、检查项与返回契约。

脚本只接受与 DSH 引擎相同的四个全局（`agent` / `phase` / `log` / `args`），所以同一份脚本既能在 `ctx.workflowEngine` 上跑，也能由 `lib/runner.js` 在进程内驱动。之所以选择进程内驱动，是因为本 profile 把 `@deepseek-ai/dsh-workflow-ptc` 放进 agent 预设的 `cordis:group` 并对 `workflowEngine` 做了 `isolate: true`——根作用域的插件拿不到它，硬注入会让插件永远 pending。

## 验证模式

三种模式（`verify_mode`），与 `change_tier`（T0/T1/T2，只决定分析深度）**正交**；两个维度都只能升级不能降级。

| 模式 | 人的介入 | 门禁 | 产物 |
| --- | --- | --- | --- |
| `quick` | 无 | 不进 G1/G2/G3，记 `approval_status: AUTO_SKIPPED`（含义是「**未评审**」） | 全 `DRAFT`，**禁交付**；缺口进 ART-49 |
| `iterative`（默认） | 只裁核心要素 CE-01…CE-09 | 进 G1/G2/G3 | `VALID`，可交付 |
| `final` | 全部模糊要素 AE-01…AE-09 | 进 G1/G2/G3，全审 | `VALID`，G3 后冻结 |

旧参数 `draft` 按 `quick` 兼容解析（`lib/constants.js` 的 `normalizeVerifyMode`），`final` 保持同名。

## 状态机

十七个状态、36 条迁移（T01–T36），每个状态都有入口、出口与失败去向：

```
CREATED → BASELINE_CONFIRMED → A1_RUNNING → A2_RUNNING → WAITING_G1 → A3_RUNNING → WAITING_G2
        → A4_RUNNING → A5_RUNNING → WAITING_G3 → COMPLETED
```

主链之外：`WAITING_RUNTIME_EVIDENCE`（**本版新增**，必需运行时通道不可用，夹在 `A3_RUNNING` 与 `WAITING_G2` 之间）、`CONDITIONAL_RESOLUTION`（**本版新增**，`CONDITIONAL_PASS` 的条件落实，夹在 `A5_RUNNING` 与 `WAITING_G3` 之间）、`DESIGN_REVISION`（评审回流）、`WAITING_DEPENDENCY`（批次等待）、`COMPLETED_AUTO`（**本版新增**，`quick` 跑完，非交付态）、`BLOCKED`。

三条 `quick` 专用迁移是 `A2_RUNNING → A3_RUNNING`（T35）、`A3_RUNNING → A4_RUNNING`（T36）、`A5_RUNNING → COMPLETED_AUTO`（T33）；`quick` 下 `A1_RUNNING` 仍先到 `A2_RUNNING`（需求澄清不吃门禁），只是 A2 通过后跳过 G1。`WAITING_G1/G2/G3`、`WAITING_RUNTIME_EVIDENCE`、`CONDITIONAL_RESOLUTION` 是停点——脚本返回、命令接手，插件永远不会自己把门禁记成通过。`quick` 下不允许出现任何 `WAITING_G*`，出现即脚本缺陷。

## 产物

`docs/awf/<US-ID>/` 下六个目录，YAML 是唯一事实来源，Markdown 只能由它渲染（ART-45/46/47/48/49 例外：SQL 与 Markdown 本身就是事实，没有 YAML 孪生）：

| 阶段 | 目录 | 产物 |
| --- | --- | --- |
| A1 需求获取 | `01-source/` | ART-10 来源包、ART-11 后端范围、`raw.md` 只读快照 |
| A2 需求澄清 | `02-requirement/` | ART-20 规则与验收、ART-21 澄清说明、ART-22 决策记录 |
| A3 影响分析 | `03-impact/` | ART-30 影响包、ART-31 影响说明、ART-32 证据清单 |
| A4 技术设计 | `04-design/` | ART-40 设计包、ART-41 设计说明、ART-42 ADR、ART-43 覆盖矩阵、ART-44 文件清单，以及 **ART-45** `schema/schema.sql`（+ `rollback.sql`）、**ART-46** `data-design.md`、**ART-47** `contracts/api-spec.md`、**ART-48** `contracts/mq-spec.md` |
| A5 独立评审 | `05-review/` | ART-50 评审报告、ART-51 评审说明、ART-52 修订指令 |

`00-workflow/` 是控制面：`workflow-manifest.yaml`（状态，唯一事实来源）、`analysis-baseline.yaml`（人工基线）、`artifact-manifest.yaml`（每个文件的 sha256）、`workflow-report.md`（审计日志）、**ART-49** `omissions.md`（`quick` 必产的未闭合要素清单）。

## 分析基线

基线由**人**提供，插件只校验、登记、判定失效——不取当前 HEAD、不切换图谱版本、不创建分支。六项加一个工作树段：

| 项 | 内容 | 硬判定（C12） |
| --- | --- | --- |
| `repository` | 仓库身份 + `base_branch` + `base_commit` | 若为模型猜测即拒绝启动 |
| `knowledge_graph` | 图谱版本与 commit + `lag_policy` | `commit == base_commit` 或在 `lag_policy` 内 |
| `platform_context` | **L0/L1**（`AGENTS.md` 的财经云系统架构 / ETP 关联交易两章的 `content_hash`） | 缺失即停在 `CREATED`，不得开始 A1 |
| `documentation` | 规范文档版本 | 引用项全为 ACTIVE 且哈希与磁盘一致 |
| `skills` | 各技能与检查项版本 | 同上 |
| `runtime_channels` | **R1–R4** 四通道，每项显式声明 `available`，为 `false` 时 `reason` 必填 | 未启用通道必须写 `evidence_gap` |
| `worktree` | 每 US 一棵独立 git 工作树：`path` / `branch` / `base_commit` / `head_commit` | `head_commit == base_commit`，且路径在 `git worktree list` 可见 |

## 检索与运行时证据

**三级检索阶梯**，语义优先，不得跳级：

| 级别 | 工具 | 覆盖 | 边界 |
| --- | --- | --- | --- |
| L1 语义 | `intellij-index` MCP（`ide_find_definition` / `ide_find_references` / `ide_find_implementations` / `ide_call_hierarchy` / `ide_type_hierarchy` …） | 符号是否存在、谁引用、谁实现、调用链、继承 | 找定义/引用/实现/调用链**必须先 L1** |
| L2 图谱 | 公司知识图谱 MCP | 跨模块跨仓库扩散、表字段读写方、契约消费方、租户上下文路径 | 结论必须复核到 `file:line`，否则只算线索 |
| L3 静态 | `rg` / `Grep` / `Glob` / `Read` | 配置、MyBatis XML/SQL、注解、字符串常量、字面量 | 降级必须登记 `retrieval_mode: static` 与 `degraded: [ide_index\|graph]` |

**运行时证据四通道**——动态配置、条件装配、反射调用、MQ 运行时拓扑一律不得靠猜：

| 通道 | 工具 | 取什么 |
| --- | --- | --- |
| R1 | `dbx` **只读**查询 | 配置表实际值、字典表、开关表、表结构真实 DDL |
| R2 | `ij-debugger` 非挂起 logpoint | 配置项实际取值、分支是否走到、调用顺序 |
| R3 | 平台查询入口（**须在 `capability-index.md` 登记 `capability_id`**） | 配置中心下发值、注册实例、MQ 订阅与堆积、Job 注册状态 |
| R4 | 可观测入口（**须登记**） | 链路追踪、SQL 审计、API 访问日志 |

未登记即视为不可用，不得即席「试试能不能查」；数据库写操作永远禁止。通道不可用时，A3 进入 `WAITING_RUNTIME_EVIDENCE` 停点，超 SLA 且无 `BLOCKER` 命中可打 `needs_runtime_confirm` 后继续。

## 用法

六条命令，其中四条各有对应的模型工具（后两条只做状态操作，不新增工具）：

| 命令 | 工具 | 作用 |
| --- | --- | --- |
| `/etp-awf-start` | `awf_start` | 登记六项人工基线与工作树，建目录与 manifest |
| `/etp-awf-run` | `awf_run` | 推进一轮，停在门禁或阻断 |
| `/etp-awf-status` | `awf_status` | 只读查看状态、规则、失效 |
| `/etp-awf-gate` | `awf_gate` | 预览或记录 G1/G2/G3 结论 |
| `/etp-awf-rerun` | — | 按 12 类变化标失效、重置门禁 |
| `/etp-awf-review` | — | 强制重跑 A5 独立评审（`CONDITIONAL_RESOLUTION` 关闭条件后也走这条） |

```text
/etp-awf-start US-2026-001 --verify iterative \
  --repo release/10.x@8f3a9c2 --graph g-20261114-001@8f3a9c2 \
  --l0l1 AGENTS.md#财经云系统架构 --docs docs-v1 --skills v1 \
  --channels R1,R2 --worktree /home/dev/wt/etp-wt-US-2026-001 --by 张工 \
  --us-ref https://internal/us/1001
/etp-awf-run US-2026-001
/etp-awf-status US-2026-001
/etp-awf-gate G1 US-2026-001                                   # 只预览，不写记录
/etp-awf-gate G1 US-2026-001 --decision APPROVED --approver 张工 --notes "范围认可"
/etp-awf-rerun a2_rules US-2026-001                            # 只失效 A2 及其下游
```

`awf_start` 工具把 `verify_mode` 列为必填，六项基线任一缺失即 `EBASELINE`；`/etp-awf-start` 命令这条路径在缺省时按 `iterative` 兜底（`lib/a0.js` 的 `normalizeVerifyMode(...) ?? 'iterative'`），但两侧都要求人显式给出——模式只影响「谁裁」，不影响检查深度，写错就是门禁形同虚设。`quick` 跑完后状态停在 `COMPLETED_AUTO`，要交付必须显式把 `verify_mode` 升级为 `iterative`/`final` 并从 G1 起补审，**不得原地改成 `COMPLETED`**。

## 二十四条一致性规则

`lib/checks.js` 把 C01–C24 实现成纯函数，输入是磁盘上的产物，输出是 `{id, result: pass|fail|not_applicable, evidence}`。编号映射固定：

| 区间 | 语义 | 来源 |
| --- | --- | --- |
| C01–C16 | 需求覆盖、推断标注、触点依据、风险门禁、设计覆盖、ADR、契约兼容、评审结论、版本一致、人工改动复核、可追溯、基线有效、内容不丢弃、来源可追溯、检查项留痕、跨 US 冲突；**语义不变** | 沿用 `gates-and-checks.md` §4 |
| C17 | 核心要素 CE-01…CE-09 在 `iterative`/`final` 下全部闭合（有处置记录且非 `pending`） | 本版新增 |
| C18 | `quick` 下 ART-49 存在，且每条未闭合的 CE/AE 都有 `reason`、`impact_if_wrong`、`suggested_owner` | 本版新增 |
| C19 | `risk` 等级与风险规则表一致；`risk_rule_hits[]` 非空时等级不得低于命中项；`BLOCKER` 不得被标为已接受 | 本版新增 |
| C20 | ART-47/48 的接口/topic 清单与 ART-40 `contracts[]` 一致；ART-45 存在时必须有 `rollback.sql`（或显式不可回滚声明） | 本版新增 |
| C21–C24 | 原 C17–C20 **让号重编，语义不变**：C21 覆盖矩阵可复算、C22 双产物三字段一致、C23 引用文档 ACTIVE、C24 迁移与回滚成对 | 让号 |

**判不了就写 `not_applicable` 并给理由**，不会被当成通过——`C15` 专门检查这一点。

## 检查项

三张专项表，逐条必须给 `pass` / `fail` / `not_applicable`，后者需理由（C15）：

| 编号 | 范围 | 编号与口径来源 |
| --- | --- | --- |
| S01–S15 | SaaS 专项：多租户、权限、计费、契约、MQ、Schema、缓存、特殊租户、配置、任务、反射、框架封装、存量兼容、迁移回滚、可观测性 | 编号在 `etp-awf-workflow/references/gates-and-checks.md` §8，判定口径在 `etp-legacy-saas-analysis/references/saas-checklist.md` |
| D01–D12 | 数据设计：命名、主键、租户维度、金额精度、时间语义、已申报不可变、索引、脚本可执行、迁移回滚、数据兼容、DML 禁止项、审计字段 | `etp-data-schema-design/references/60-checkpoints-d01-d12.md` |
| I01–I12 | 接口与 MQ：命名路径、鉴权、租户传递、向后兼容、错误码、幂等、MQ 版本顺序、消费方清单、重试死信、事务一致性、文档可用性、平台封装复用 | `etp-api-mq-design/references/50-checkpoints-i01-i12.md` |

**A4** 自检写入 ART-40 `check_results[]`；**A5** 不读 A4 结论、独立复算后比对差异；**controller** 对机械可判项做二次校验。

## 三道门禁

门禁记录拒绝以下几种情况，这是插件的核心承诺：

- 审批人为空 → `EAPPROVER`（"审批人必须是真实姓名"）。
- 当前状态不在该门禁 → `ESTATE`。
- 审批对象缺失 → `ENOARTIFACT`（人要对机器消费的那份 YAML 签字）。
- 阻断项仍有 `fail` 却要 `APPROVED` → `EBLOCKING`。
- `PARTIALLY_APPROVED` 没给待定清单 → `EPARTIAL`。

`AUTO_SKIPPED` 的含义是「未评审」，只允许出现在 `quick`；`iterative`/`final` 下出现即判 C 规则失败。`CONDITIONAL_PASS` 不直接进 G3，先落 `CONDITIONAL_RESOLUTION`，条件逐条 `closed` 且 C08 复跑通过才允许推进。

## 技能

`skills/` 是仓库 `.claude/skills/` 的**完整同步副本**（11 个技能目录），由 `diff -r` 保证逐字节一致。`lib/skills.js` 的 `SKILL_NAMES` 决定注册哪些技能，逐个读取 `SKILL.md` 与其 `references/`，把正文与参考文件清单一并注册进 `ctx.skills`：

| 技能 | 提供什么 |
| --- | --- |
| `etp-awf-workflow` | 状态机、产物协议、门禁与 C 规则、上下文装配、编排规则（五份 references） |
| `etp-requirement-fetch` | A1 取 US |
| `etp-design-doc-writing` | 双产物规范与五类文档模板（含 ART-46/47/48） |
| `etp-legacy-saas-analysis` | SaaS 检查清单与证据规则（S01–S15） |
| `etp-code-graph-query` | 三级检索阶梯与证据七型 |
| `etp-platform-capability` | HIS 能力目录：封装入口、约束、检索关键词、常见坑 |
| `etp-runtime-evidence` | 运行时四通道、授权红线、证据格式 |
| `etp-data-schema-design` | DDL/DML 规范与 D01–D12（渐进式加载） |
| `etp-api-mq-design` | 接口/MQ 规范与 I01–I12（渐进式加载） |
| `etp-design-review` | A5 八层评审标准与修订指令格式 |
| `etp-project-checklist` | 项目特有检查项（当前占位） |

注册进 `ctx.skills` 而不是放进 `skills/` 目录等 `dsh-skill-filesystem` 扫描——那个 provider 不认 `.claude/skills`。副本必须与权威源一致：两侧编号不一致，插件加载的技能就会与实际流程互相矛盾。

注册集合以 `lib/skills.js` 的 `SKILL_NAMES` 为准，与 `skills/` 下的目录集合分开管理：副本是权威源的全量镜像，注册列表决定本次加载哪些；未列入 `SKILL_NAMES` 的目录只是不加载，不会被删除或改写。

## 配置

无需配置。插件从当前会话的工作目录解析 `docs/awf/`，用 `ctx.fs` 读写（受沙箱约束），依赖 `tools`、`commands`、`skills`、`workflowEngine` 四个 Host 服务。

## 限制

- **没有 `agentType` 可用**（`dsh-workflow-ptc` 把它列为 deferred option，插件自己的 runner 也不支持），所以阶段角色写在 prompt 里，而不是靠子代理类型。这与 K4「子代理无持久记忆」的要求一致。
- 脚本没有 `budget`，所以 K6 的预算停止改为 `maxActions`（默认 8，上限 20）。
- 子代理按 `ctx.subagents` 的 `spawn` provider 拉起；如果某个 profile 没注册该 provider，`awf_run` 会得到 `null` 并在两次后按 K5 记 `BLOCKED`，而不是假装成功。
- 阶段产物的语义正确性由子代理负责；插件只判定能被机械复算的部分（机器可判定的不交给模型）。
- 没有 Web 面板：这是 Host-only 插件，界面就是命令与工具的结果。

## 自测

```bash
node plugins/dsh-awf/test/plugin.test.mjs
```

测试见 `test/plugin.test.mjs`。覆盖范围：YAML 子集 round-trip、状态数与规则表/门禁一致性、`apply` 的注册面（4 工具 / 6 命令 / 技能注册 / 提示段落）、启动拒绝伪造基线、重复启动、status 只读、门禁五种拒绝、重跑失效与门禁重置、路由脚本的四条路径（到 G1、两次空返回 `BLOCKED`、校验失败 `BLOCKED`、`maxActions` 停止）、`subagentAgent` 的三种返回映射，以及各 C 规则的正反例。
