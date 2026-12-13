---
name: etp-awf-workflow
description: AWF 多 Agent 技术方案设计工作流的状态机、产物协议、门禁与一致性校验规则。加载 etp-awf-* 操作技能或向 A1-A5 子代理派发任务前必须先读取，用于判断当前状态、允许的下一步、产物字段与校验规则。
---

# AWF Workflow

**读者与使用时机**：每个 ``etp-awf-*` 操作技能执行前、每个子代理派发前。先读本文建立全局视图，再按末节索引进入对应 reference。

## 这个 Skill 解决什么

把「需求获取 → 澄清 → 影响 → 设计 → 评审」变成可校验的工程流程，而不是一次性长文生成。核心是四件事：

1. **状态明确**：任何时刻只有一个合法状态（17 个），下一步由状态决定，不由模型发挥。
2. **产物结构化**：YAML 管机器校验与追溯，Markdown 管阅读，同 ID 同版本；例外见 ART-45/47/48/49。
3. **证据可追溯**：每条内容归属到规则/影响/设计并能指回 `file:line`、图谱节点、运行时记录或人的确认；缺证据写 `evidence_gap`。
4. **人裁范围可配置**：`verify_mode` 决定「哪些不确定要人裁」，`change_tier` 决定「分析做多深」，两者正交。

## 四层状态词汇（不得混用）

| 层 | 字段 | 枚举 | 归属 |
| --- | --- | --- | --- |
| 流程级 | `workflow_state` | 17 状态（`CREATED` … `BLOCKED`） | ART-00 |
| 产物级 | `artifact_status` | `DRAFT`/`VALID`/`STALE`/`INVALIDATED` | ART-02、各产物 |
| 评审级 | `review_conclusion` | `PASS`/`CONDITIONAL_PASS`/`FAIL` | ART-50 |
| 模式级 | `verify_mode` | `quick`/`iterative`/`final` | ART-00、ART-01 |

## 角色边界

| 角色 | 可以做 | 不可以做 |
| --- | --- | --- |
| A0 控制面 | 校验基线、派发、八步校验、状态流转、门禁停点、失效重跑、批次排序 | 写需求/影响/设计结论；自建或切换基线；建工作树 |
| A1 获取 | 调 Skill 取 US、固化快照、拆块、用 L0/L1 判前后端与子产品归属、登记缺口 | 解释业务规则、写 AC、读源码、评估技术可行性 |
| A2 澄清 | 规则、范围、AC、决策、冲突、术语校验 | 分析代码影响、给实现方案 |
| A3 影响 | 触点、影响、风险分级、九型证据、运行时取证、冲突登记 | 给实现方案、改需求 |
| A4 设计 | 设计、ADR、数据设计（ART-45/46）、契约设计（ART-47/48）、迁移兼容、文件清单 | 扩大影响范围、改需求、自算覆盖矩阵 |
| A5 评审 | 八层审查、独立复算、问题、修订指令、检查项复核 | 直接修改设计产物、复用 A3 的检索结果 |

A0 分三层：决策层 `awf.js`（路由与停点）、执行层 `etp-awf-controller`（Preflight、八步校验、C 规则、sha256、ART-43）、门禁层 ``etp-awf-*` 操作技能（审批、改状态、建工作树）。A1–A5 不能互相派发。

## 六个不可协商的点

1. 人工门禁必须等用户明确决定；不得自动填「通过」，`AUTO_SKIPPED` 是「未评审」而非「通过」。
2. 代码现状不等于产品需求；推断项标 `pending` 进决策清单。
3. 无证据不得断言「无影响」；写 `evidence_gap` 并标风险影响。
4. 原始需求快照只读；内容块不得静默丢弃，剔除必须有理由。
5. 不允许无需求依据的设计变更；每个设计能回到 IMPACT 与 R/AC。
6. 旧版本不覆盖：新版本递增，历史靠 git 与 `revision-history` 保留。

## 三种验证模式

`verify_mode ∈ {quick, iterative, final}`，`etp-awf-start` 必填，**只能升级不能降级**。

| | `quick` | `iterative`（默认） | `final` |
| --- | --- | --- | --- |
| 人裁范围 | 无 | 仅核心要素 CE-01…CE-09 | 全部模糊要素 AE-01…AE-09 |
| 门禁 | 不停，记 `AUTO_SKIPPED` | 停，只审核心要素 | 停，全审 |
| 产物 | 全 `DRAFT`、**禁交付** | `VALID` | `VALID` + `frozen_at` |
| 终态 | `COMPLETED_AUTO` | `COMPLETED` | `COMPLETED` |
| 遗漏去向 | `00-workflow/omissions.md`（ART-49） | `decision-log.yaml` 的 `deferred[]` → G3 确认 | 不允许遗漏 |

`quick` 产物必须 `DRAFT` 且带 `RISK_UNREVIEWED`（命中 CE-01/02/03 时 `HIGH_RISK_UNREVIEWED`）；不能原地升级为 `COMPLETED`，只能由人显式升模式后从 G1 补审。判定表见 `gates-and-checks.md` §5–§7。

## 三级检索阶梯

| 级 | 手段 | 何时必须用 | 何时不得使用 |
| --- | --- | --- | --- |
| L1 语义 | `intellij-index` MCP（`ide_find_definition`/`ide_find_references`/`ide_find_implementations`/`ide_call_hierarchy`/`ide_type_hierarchy`/`ide_find_symbol`/`ide_find_class`/`ide_diagnostics`） | 找定义、引用、实现、调用链、继承关系 | 索引不可用且已走完全部重试与降级登记 |
| L2 图谱 | 知识图谱 MCP（`blast_radius`/`table_field_usages`/`api_consumers`/`message_consumers`/`config_references`/`tenant_context_paths`/`jobs_touching`） | 跨模块/跨仓广度、表字段读写方、契约消费方 | 节点无法复核到 `file:line` 时只作线索 |
| L3 静态 | `Grep`/`Glob`/`Read` | 配置、MyBatis XML/SQL、注解、常量、补充核对 | **不得**替代语义检索的引用/实现集合结论 |

未调用 L1 就用 grep 回答四类问题即**检索违规**，该证据视为未证据化。降级必须登记 `retrieval_mode`、`degraded[]`、`reason`、`impact_on_confidence`；L1 结论也须落成 `path:line`（`symbolId` 会过期，不得当证据）。

## 知识层三级与运行时证据

- **知识层强制阅读**：L0 `AGENTS.md` 第 1 章（财经云架构）→ L1 第 2 章 + `docs/knowledge/etp/**` → L2 `docs/knowledge/modules/<module>.md`。缺失或哈希不一致即停 `CREATED`，不得开始 A1；每阶段产物写 `platform_context_ref`（含 `content_hash`）。
- **运行时证据四通道**：R1 `dbx` 只读、R2 `ij-debugger` logpoint、R3 `etp-platform-capability` 登记的中间件入口、R4 已登记可观测入口。**未登记即不可用**，不得即席尝试；不可用写 `needs_runtime_confirm`/`evidence_gap`，必要时进 `WAITING_RUNTIME_EVIDENCE`。
- **工作树前提**：每 US 在被测代码仓库建独立工作树（`awf/<US-ID>`），`worktree.head_commit == base_commit` 是硬前提，A3/A4/A5 首次 L1 前必须 `ide_open_project`。产物写回本仓库 `docs/awf/<US-ID>/`。
- **约定配置**：模板、知识、规范、检查项、运行时模板的路径都登记在 `.claude/awf-config.yaml`，各阶段按该表的键取路径，**不在 prompt 里硬编码文件路径**。要加一条检查项或换一版模板，改登记的文件即可，不改代码。

## 快速索引

| 需要什么 | 读哪里 |
| --- | --- |
| **某个文件/模板/检查项在哪、默认值是多少** | **`.claude/awf-config.yaml`（配置根，唯一事实源；其它位置的路径都是引用）** |
| 17 状态的语义、必备产物、退出条件、恢复方式 | `references/state-machine.md` |
| G1/G2/G3 模式分支、C01–C24、CE/AE 判定表、S/D/I 索引、DoD | `references/gates-and-checks.md` |
| 目录、ART 清单、字段、ID、版本、证据写法、失效与冻结 | `references/artifact-protocol.md` |
| 各阶段读什么、上下文预算、12 项装配清单、反模式 | `references/context-assembly.md` |
| 状态与派发、八步校验、门禁、增量重跑、批次、异常处理、完成条件、文档一致性 | `references/orchestration-rules.md`（规则主文件） |
| 需求获取的最小输出 / 项目检查项 | `../etp-requirement-fetch/SKILL.md`、`../etp-project-checklist/SKILL.md` |
| 存量 SaaS 专项 S01–S15、三级检索与证据格式 | `../etp-legacy-saas-analysis/SKILL.md`、`../etp-code-graph-query/SKILL.md` |
| HIS 平台能力目录 / 运行时四通道与授权红线 | `../etp-platform-capability/SKILL.md`、`../etp-runtime-evidence/SKILL.md` |
| 数据设计规范 D01–D12 / 接口与 MQ 规范 I01–I12 | `../etp-data-schema-design/SKILL.md`、`../etp-api-mq-design/SKILL.md` |
| 五类文档模板 / 八层评审标准 | `../etp-design-doc-writing/SKILL.md`、`../etp-design-review/SKILL.md` |

## 执行顺序（任何阶段通用）

1. 读 `workflow-manifest.yaml` 确认状态、`verify_mode`、产物版本；读 `analysis-baseline.yaml` 与 `artifact-manifest.yaml` 确认工作树、知识层哈希、通道状态、依赖与 sha256。只读本阶段白名单的输入（`context-assembly.md` §1）。
2. 产出 YAML → 渲染 MD → 自检引用闭合 → 登记检索次数与证据；返回摘要，由 A0 八步校验并决定推进，不自行改状态。

## 输出纪律

- YAML 必填字段一个不能少；缺数据写 `null` 并在 `notes` 说明，不得编造。首行信息块固定 `Artifact / Version / US / Baseline / Status / Mode`，`Status` 只能是 `DRAFT`、`VALID`、`STALE`、`INVALIDATED`。
- 证据九型：`ide_index`、`graph_proven`、`static_analysis`、`configuration_proven`、`git_history`、`runtime_proven`、`heuristic`、`needs_runtime_confirm`、`evidence_gap`；`heuristic` 不得单独支撑 `HIGH` 及以上风险。
- 检查项结论统一写 `pass` / `fail` / `not_applicable`，`not_applicable` 必须给理由。
- 不确定的结论写「待确认」或 `evidence_gap`，不写「应该」「可能没问题」；不写业务代码，只写本阶段目录。

## 失败与降级

| 情况 | 动作 |
| --- | --- |
| 输入缺失、版本不一致、八步校验不通过 | 停止并返回缺失项与具体原因，不猜、不推进 |
| 工作树缺失 / HEAD 与 `base_commit` 不一致 | 停 `CREATED`，输出确切命令，不自行换路径 |
| L0/L1 缺失或哈希不一致 | 停 `CREATED`，列出缺失章节，不得开始 A1 |
| 获取平台不可达 / 图片识读不全且影响后端范围 | 停 A1 置 `BLOCKED`（不空跑）；后者登记 gap，无法补齐不得进 A2 |
| IDE dumb mode / 工具未启用 | 轮询 → `ide_open_project` → `ide_sync_files` → 才降级，登记 `degraded`；图谱不可用则降级静态检索记 `degraded: [graph]` |
| 运行时通道被拒 / 证据引用不存在 | 前者不得换客户端绕过，记 `channel_denied` 转人工或 `BLOCKED`；后者标 `reference_unverified`，阻断进下游，`mandatory` 触点升 `BLOCKER` |
| 检查项清单不可用 / 子代理返回空（两次）/ 连续两轮 FAIL | 置 `BLOCKED`（后两轮另写 `DISPUTE.md`），不得跳过检查或按成功推进 |
| `quick` 命中 CE-01/02/03 | 标 `HIGH_RISK_UNREVIEWED`，产物禁交付，缺口写入 ART-49 |

每个降级都留三项：`degraded`、`reason`、`impact_on_confidence`；缺任一项 C15 判 `fail`。
