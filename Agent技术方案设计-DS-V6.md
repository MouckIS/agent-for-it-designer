# 基于多 Agent 的存量 Spring Boot SaaS 系统需求分析与技术设计工作流（V6）

> **版本与实现对应关系**
>
> | 项 | 内容 |
> | --- | --- |
> | 本文定位 | **唯一保留的设计基线**（V5 留在 Git 与同目录仅作 diff 对照，不再维护） |
> | 实现目录 | `.cac/`（插件 `cac-awf`，命令命名空间 `/cac-awf:*`） |
> | 配置根 | `.cac/cac-config.yaml`（路径与默认值的唯一事实源，见 §3.7） |
> | 校验适配器 | `.cac/lib/verify.mjs` + `.cac/lib/*.mjs`（零依赖 Node，见 §3.8） |
> | 取数器 | `.cac/lib/fetch.mjs`（A1 第一步，纯 IO，见 §3.9） |
> | 基线初始化器 | `.cac/lib/baseline.mjs`（B0，纯 IO + 校验，见 §7） |
> | 自测 | `node .cac/test/run-all.mjs` |
>
> **V6 的八项变更**（本版全部结构差异都在这一张表里，其余为压缩与措辞）。第 1–6 项为相对 V5 的结构差异；**第 7、8 项为 V6 编排收紧修订**，两处都直接砍掉了"看起来更灵活、实际不可控"的自由度。
>
> | # | 变更 | 影响面 |
> | --- | --- | --- |
> | 1 | **取消运行模式**（`run_mode: draft/final` 整个概念删除） | 门禁恒为必需；`quick`/`COMPLETED_AUTO`/`DRAFT` 横幅/`PARTIALLY_APPROVED` 全部消失；快慢只由 §1.5 的 T0 深度裁剪表达 |
> | 2 | **A1/A2 不再中途停点** | 缺失与疑问一律写进结构化字段，由适配器渲染成一份问题文档 `ART-26`；人只在 G1 一次性回答 |
> | 3 | **新增 B0 需求基线初始化** | 编排变为 `WF1 → B0 → WF2`；产出 `ART-05`；"冻结"从约定变成哈希机械事实（C28） |
> | 4 | **AC 独立成文件 `ART-25`** | 按 TDD 生成 UT 的输入契约；新增 C25/C26/C27，A4 产出 `ac_test_mapping[]`，A5 增 `ac_verification[]` |
> | 5 | **预留项目通用代码技能位** | `.cac/skills/project-*/` 八个槽位 + 索引 + 配置根登记 + 缺失降级规则（§3.10） |
> | 6 | **移除多余步骤** | 架构状态层（`orchestration`）、`WAITING_RUNTIME_EVIDENCE`、`COMPLETED_AUTO`、`RETURN_TO_WF1`（改 `REBASELINE`）、变更语义单的 A2 承载、落地周计划；关键迁移 27→25 条（第 8 项再加 1 条终止边）、异常 20→14 类（第 8 项再加 1 类派发超预算）、门禁指标 16→6 个 |
> | **7** | **派发预算：只有 A1–A5 可被派发** | 校验、门禁、渲染、归并、汇总一律**不派 Subagent**（它们本来就是适配器与 Workflow 的确定性代码）；新增 §2.11 白名单与预算表、C29、`ART-00.dispatches[]`；删除"同角色汇总实例"这条无限派发入口；**A5 由多实例改为单实例** |
> | **8** | **WF2 返工统一 3 轮，超限终止** | 六个分散计数器收敛为 `wf2_rework_round`（US 级累计，含门禁退回）；超限不再 `BLOCKED` 等恢复，而是**渲染问题文档 `ART-53` 并终止**（新状态 `TERMINATED`）；`limits` 由 8 个键减到 5 个；异常表 +1 类（派发超预算）、迁移表 +1 条（T26） |
>
> **关于文中出现的 "V3" / "V5"**：多处引用历史方案的缺陷编号（如 `V3 F-02`、`V5` 的落地周计划）作为论证依据。那些内容已归档到 Git 历史，读到按"历史评审结论"理解即可。

## 0. 阅读约定与全局词汇表

### 0.1 引用与版本格式

| 形式 | 含义 |
| --- | --- |
| `ART-XX:vN` | 产物编号 + bundle 版本，如 `ART-25:v2` |
| `A3-001:v2` / `B0-001:v1` | bundle ID + 版本，跨阶段引用一律用这种写法 |
| `BASE-<us>-<seq>` | 需求基线 ID，由 B0 分配，如 `BASE-US-2026-001-01` |
| `ART-XX`（事实源） | 11 个版本化 YAML，机器判定只读它们（§12.1） |
| `ART-XX`（视图） | 7 份按需渲染的 Markdown，**不版本化、不参与判定**（§12.1.2） |
| `R-NNN` / `AC-NNN` | 业务规则 / 验收标准 |
| `IMPACT-NNN` / `EVIDENCE-NNN` / `CONFLICT-NNN` | 影响触点 / 证据 / 冲突 |
| `DESIGN-NNN` / `ADR-NNN` | 设计项 / 架构决策 |
| `REVIEW-NNN` / `REV-NNN` / `COND-NNN` | 评审问题 / 修订指令 / 条件 |
| `SRC-NNN` / `BLK-NNN` / `ASSET-NNN` / `GAP-NNN` / `OQ-NNN` | 需求源 / 内容块 / 附件 / 获取缺口 / 待确认问题 |
| `DSP-NNN` | 派发记录（每次 `agent()` 调用一条，见 §2.11） |

**编号纪律**：编号一旦发布不得复用、不得改义。新增产物只能追加段号（A1 段 1x、A2 段 2x……），不得插号。被精简的编号（ART-02/03/11/21/22/31/32/41/42/44/51/52）**继续保留其历史含义**，只是不再作为独立产物存在——其中 11/21/31/41/51 降级为视图，02/03/22/32/42/44/52 并入上游事实源。

### 0.2 三层状态（不得混用）

V6 删掉了 V5 的"架构状态层"（`orchestration`）。双 Workflow 的归属由**流程状态本身**表达，不需要第二套并列枚举。

| 层 | 字段 | 取值 | 写入者 |
| --- | --- | --- | --- |
| 流程状态 | `workflow-manifest.yaml.status` | 18 状态（§13.2） | **只有 A0 通过操作技能写入；Workflow 只提议迁移** |
| 产物状态 | `artifact.status` | `draft` / `final` / `SUPERSEDED` / `STALE` | 专业 Subagent 产出，适配器核验与登记 |
| 评审结论 | `review-report.yaml.conclusion` | `PASS` / `CONDITIONAL_PASS` / `FAIL` | A5，不能替代 G3 人工审批 |

**没有"运行模式"这一层**：V5 的 `run_mode: draft|final` 已整体删除（见 §1.5 的替代设计）。`draft`/`final` 只作为产物生命周期状态存在，不表达"这次跑得松一点"。

### 0.3 统一枚举

| 枚举 | 取值 |
| --- | --- |
| `change_tier` | `T0` / `T1` / `T2`（只影响深度，不影响门禁） |
| `risk` | `BLOCKER` / `HIGH` / `MEDIUM` / `LOW` / `INFO` |
| `impact_type` | `mandatory` / `potential` / `read_only` |
| `evidence.type` | `graph_proven` / `static_analysis` / `runtime_proven` / `configuration_proven` / `contract_declared` / `git_history` / `heuristic` / `needs_runtime_confirm` |
| `contract`（数据契约归属） | `internal` / `external` |
| `external_actor.kind` | `scheduler` / `integration` / `manual_dba` / `low_code` / `external_system` |
| `sensitivity.verdict` | `sensitive` / `insensitive` / `unknown` |
| `knowledge_source` | `business_graph` / `l0_l1` / `code_entry_mapping` / `contract_registry` / `project_skill` / `unavailable` |
| `unmodeled.kind` | `unregistered_writer` / `unregistered_consumer` / `manual_dba` / `wild_script` / `oral_agreement` / `unmodeled_business` |
| `confidence` | `high` / `medium` / `low` |
| `rule.source.type` | `explicit` / `specification` / `existing` / `inferred` / `unknown` / `human` |
| `decision_status` | `confirmed` / `pending` / `rejected` / `assumption` |
| `approval_status` | `not_started` / `APPROVED` / `REJECTED` |
| `parse_status` | `parsed` / `partial` / `unreadable` / `unsupported` |
| `scope`（内容块归属） | `backend` / `shared` / `frontend` / `out_of_scope` / `unknown` |
| `checklist.result` | `pass` / `fail` / `not_applicable` |
| `conclusion` | `PASS` / `CONDITIONAL_PASS` / `FAIL` |
| `ac.level` | `unit` / `integration` / `contract` |
| `ac.assertion_kind` | `exception` / `return` / `data` / `call_count` / `log` / `http_status` |
| `file_change.kind` | `production` / `test` / `migration` / `config` |
| `dispatch_role` | `A1` / `A2` / `A3` / `A4` / `A5`（**全部取值，没有第六个**，见 §2.11） |
| `dispatch.purpose` | `produce` / `revise` / `merge`（`merge` 仅 A3 整合者与 A4 整合实例可用） |
| `termination.reason` | `rework_limit_exceeded` / `unrecoverable_defect`（见 §14.4） |

### 0.4 术语

- **事实源（Source of Truth）**：YAML 文件。Markdown 是渲染件，不是事实源。
- **人读视图**：由事实源按需渲染的 Markdown，**不是版本化产物**，不参与判定（§12.1.2）。
- **bundle**：一个阶段的全部产物集合，如 `A3-001`。bundle 内所有文件版本相同。
- **停点（stop point）**：Workflow 暂停并返回可恢复游标的状态。V6 的停点只有三类：**人工门禁**（G1/G2/G3）、**依赖等待**、**不可恢复异常**。A1/A2 的疑问**不是停点**（§2.5）。
- **机械可判定**：能用字段存在性、集合包含、相等比较、ID 引用闭合算出来的判断。凡是需要"理解语义"的判断都不属于此类。
- **证据缺口（evidence_gap）**：无法获得证据时的显式登记，含缺什么、为什么静态分析不够、会导致什么误判、建议怎么补。
- **可测性（testability）**：一条 AC 的 `then[]` 能否被翻译成断言。`assertion_kind` 的引入就是把它从形容词变成字段。

---

## 1. 项目背景、目标与度量

### 1.1 背景

存量 Spring Boot SaaS 系统的技术设计有两个结构性难题：

1. **需求在图片里**。产品 US 大量以原型图、截图、流程图承载，接口、字段、枚举、错误码只画在图上。文字描述经常与图不一致，且图里独有的信息一旦漏读，后续所有设计都建立在残缺需求上。
2. **影响在暗处**。一个字段改动会牵动 Controller、Service、Mapper、MQ 消费者、定时任务、权限点、租户上下文、特殊租户分支、前端契约。人靠经验检索，覆盖率不稳定；模型靠"看起来相关"检索，幻觉率高。

本工作流把这两个难题拆成五个专业阶段、**一个确定性基线冻结步**和三道人工门禁，用**证据**和**门禁**而不是模型自信来保证质量。

整体采用 **"一个 Main Agent + 两个固定 Workflow + 多个专业 Subagent + 一组确定性适配器"** 的架构：A0 负责与人协同和跨 Workflow 衔接，Workflow 负责确定性的阶段编排，A1–A5 负责各自的专业工作，适配器负责一切机器可判定的读写与校验。四者不是同一职责的四种叫法，而是四个互相约束的责任层。

### 1.2 架构目标

| 目标 | 设计要求 | 验收口径 |
| --- | --- | --- |
| 单一协同入口 | 用户只与 Main Agent（A0）交互 | 用户不需要直接调用 Subagent 或处理内部调度 |
| 固定流程 | 仅设 WF1、B0、WF2 三个固定环节，不由模型临时生成流程 | 阶段顺序、依赖、停点、返工路径可静态审查 |
| 少打扰 | **A1/A2 执行期间不打断用户**；疑问集中到 G1 一次问完 | 单次 US 的人工交互轮次 = 门禁次数，不随问题数增长 |
| 专业自治 | 专业结论由对应 Subagent 在授权上下文内产出 | A0 与 Workflow 不代写规则、影响、设计或评审结论 |
| 并行可控 | 并行只发生在同一 Workflow 内、输入版本一致且写入范围不冲突的任务间 | 不越过上游依赖，不并行写同一产物，不跳过门禁 |
| 基线不可变 | WF2 只消费 B0 冻结的输入；哈希不符即拒绝启动 | 篡改一个字节会被 C28 拦下，不靠约定 |
| TDD 就绪 | 验收标准是独立、可断言、可映射到测试的文件 | 每条可自动化 AC 都有测试落点（C25） |
| 人机闭环 | A0 把问题、证据摘要和审批项交给人，把明确结论传回 Workflow | 未回复、超时、沉默均不等于通过 |
| 异常可恢复 | 异常有类型、责任人、恢复点和重试上限 | 不无限返工，不因重试绕过校验或门禁 |

### 1.3 责任边界总表

| 责任层 | 负责 | 不负责 |
| --- | --- | --- |
| **Main Agent（A0）** | 用户沟通、Workflow 启动与恢复、问题文档的转述与回收、人机协同、异常协调、最终交付 | 代替 A1–A5 做专业分析；决定 Subagent 内部步骤；在 Workflow 内并发调度；替人审批 |
| **Workflow（WF1/WF2）** | 阶段调度、Subagent 并行、阶段依赖、结果收集、机械质量检查、返工循环 | 专业推理；解释业务规则；判断影响是否真实；选择技术方案；作出人工审批决定 |
| **确定性适配器**（取数 / 校验 / 基线） | 取数固化、哈希计算、字段与引用校验、基线冻结、视图渲染 | 任何语义判断；不生成专业结论；不提议状态迁移 |
| **专业 Subagent（A1–A5）** | 在限定上下文和目录内完成专业任务，给出产物、证据、问题和结构化摘要 | 决定全局流程；调用其他 Subagent；跨阶段派工；修改流程状态或审批记录 |
| **人（产品/研发/架构师等）** | 确认需求口径、影响与风险、设计交付，裁决争议和例外，**回答 G1 问题文档** | 替代系统留痕；用口头默认代替审批记录 |

> **边界判准**：A0 的"需求澄清"是组织问答并取得人的明确结论，不是代替 A2 编写专业需求包；Workflow 的"质量检查"是字段、引用、版本、状态和目录等机械校验，不是代替 A5 做语义评审；Subagent 的 `next` 只是建议，只有 Workflow 能决定本次局部调度，只有 A0 能衔接全局 Workflow 和人工停点。

### 1.4 主链

```text
A0 启动
 └─ WF1  取数(代码) → A1 识读归属 → A2 结构化 → AC 独立成包 → 问题文档
      └─ G1  人一次性回答全部问题 + 审批需求
           └─ B0  冻结：入口校验 → 分配 baseline_id → 哈希 → ART-05 → WF2 启动清单
                └─ WF2  A3 影响 → G2 → A4 设计(含 AC→测试映射) → A5 评审 → G3 → 交付
```

**这条链只有一个"人可以说话的地方"，就是三道门禁。** 除此之外，任何环节都不得停下来等人——缺失、歧义、争议一律落盘成结构化字段，到门禁一起说。

### 1.5 变更分级（只裁剪深度，不裁剪门禁）

V5 用 `run_mode=quick` 提供"快速通道"。V6 删除该概念，**快慢改由变更分级表达**：分级只减少检索与抽样深度，门禁一条不少。

| 层级 | 判定条件（满足其一） | 深度裁剪 | 门禁 |
| --- | --- | --- | --- |
| **T0** | 单文件、单方法、无 DB/契约/权限/租户变更、无新增外部依赖 | A3 检索预算减半（≤20 次）；A5 第二层可抽样；A4 文件变更数预期 ≤3 | **完整 G1/G2/G3**，允许单人审批、SLA 减半 |
| **T1** | 涉及 2–5 个模块，或含 DB 变更（非破坏性），或含非契约类配置 | 不裁剪 | 完整 |
| **T2** | 含 BLOCKER/HIGH 风险、契约变更、权限点变更、多租户路径、跨 US 冲突、迁移 | **加严**：A5 必须全量八层；G3 必须架构师参与 | 完整 |

**升级规则**：任何层级在分析中命中 `BLOCKER` 或 `HIGH`，立即按 T2 执行，已产出的浅层分析标记 `STALE` 并重跑。**降级只能由人工在 G1 显式确认，Agent 不得自行降级。**

### 1.6 十三条核心原则

当规则之间出现解释分歧时，以下原则优先。

| # | 原则 | 含义 | 反例 |
| --- | --- | --- | --- |
| P1 | **需求真实性** | 需求只能来自 US 原文、明确规范或人工确认；代码现状不是需求 | 因为"现有实现就是这样"就把它写成规则 |
| P2 | **证据优先** | 每个影响判断都指向可复核的位置；无证据写 `evidence_gap`，不得断言"无影响" | "看了下没有别的地方调用" |
| P3 | **存量行为保护** | 改动不得无意改变既有行为；行为变化必须显式声明 | 顺手把默认值改了 |
| P4 | **决策可解释** | 每个关键选择有 ADR，含被否决的选项与否决理由 | 只写"采用方案 A" |
| P5 | **审查独立性** | 评审者自己检索、自己取证，不复用被评审者的结论 | A5 直接引用 A3 的 EVIDENCE |
| P6 | **人工最终决策** | 门禁、豁免、接受缺口都只能由人做；A0 只组织沟通并记录真实结论 | A0 或子代理代写 `APPROVED` |
| P7 | **全流程可追溯** | 从 US 块到文件变更的链路可查；版本不覆盖 | 直接改上一版文件 |
| P8 | **自动化不等于无门禁** | 能自动判定的自动判，不能的转人工；自动化率提升不改变门禁存在 | "都自动跑了就不用人看了" |
| P9 | **机器可判定的事不交给 LLM** | 存在性、包含、相等、闭合一律脚本判定；语义判断才交模型/人 | 让模型"感觉一下覆盖够不够" |
| **P10** | **双中枢而非单中枢** | 接口与数据表是两个独立中枢；只建接口契约必然漏掉调度平台、平台直写表、中间平台传输三类场景 | "影响面都从接口出发就能覆盖" |
| **P11** | **双入口而非单入口** | 平台能自动触发的影响分析**检测不到"字段获取逻辑变更"**（DDL 没变、契约没变、配置没变）；必须有人工语义变更单入口 | 只等 DDL/契约事件，逻辑类变更全裸奔 |
| **P12** | **登记即卡点** | 靠人补的台账三个月内必然腐烂，比没有更糟——它会让评审误以为已覆盖；登记必须成为发布卡点，且分母必须来自平台 | 门禁的分母用"代码里的注解"，于是登记率 20% 也能全部通过 |
| **P13** | **派发即成本，专业才派发** | 每一次 `agent()` 调用都是一个新的上下文、一次不可复现的推理、一笔可观的成本。**只有需要专业判断的工作才派 Subagent**；校验、门禁、渲染、归并都是确定性代码，派 Agent 去做等于把可判定的事重新变成不可判定 | 派一个"校验 Agent"检查字段是否非空——它既做不到机械可靠，又让 M1 通过率失去意义（§2.11） |

**P2 与 P7 冲突时以 P2 为准**——有位置但追溯不上的证据，比没有证据更危险，因为它看起来可信。

**P9 与 P13 是同一件事的两面**：P9 说"机器可判定的不交给 LLM"，P13 说"所以也不要为它派一个 Agent"。一个字段是否非空、一条引用是否闭合、一个哈希是否相等，适配器一行代码就能答，**派 Agent 去答只会得到一个看起来像答案的自然语言**。V5 的 `agent()` 里混着"校验一个阶段""汇总五份分片""确认门禁条件"这类任务，它们共同的特征是：输出可以被代码复算，所以用模型算它没有任何增益，只有风险和延迟。

**P10–P12 的取材口径**：代码侧关联分析**可推导**（代码即事实源），业务侧关联分析**必须采集**（意图在代码之外）。`OrderService.calcAmount()` 的方法体里不存在"这是下单流程的一部分"这个事实——那是人赋予的。所以业务侧不是"分析"问题，是"建模 + 采集"问题。

### 1.7 成功度量

| 指标 | 定义式 | 数据来源 | 阈值 |
| --- | --- | --- | --- |
| **M1 C 规则通过率** | 通过项数 ÷ 适用项数（按阶段统计） | `workflow-report.md` 的 `{id,passed}` | 闸门：100%（不通过不得推进） |
| **M2 引用失效率** | 无效引用数 ÷ 引用总数 | 适配器引用闭合校验 | ≤ 0.02 |
| **M4 事实源哈希自洽率** | `content_hash` 与实际内容一致的事实源数 ÷ 声明了哈希的事实源数 | `SRC-HASH` + C28 | = 1.00 |
| **M16 owner 触达率** | 有 `owner` 的影响点 ÷ 全部影响点 | `ART-30.impacts[]` 复算 | ≥ 0.95 |
| **M17 AC 可自动化率** | `automatable=true` 的 AC 数 ÷ AC 总数 | `ART-25` 复算 | 观察值，一期不设闸门 |
| **M18 AC→测试落点覆盖率** | 有 `ac_test_mapping[]` 落点的可自动化 AC 数 ÷ 可自动化 AC 数 | C25 | 闸门：1.00 |
| **M19 单 US 派发次数** | `ART-00.dispatches[]` 条目数（按 `purpose` 分组统计） | C29 复算 | 闸门：≤24（`budgets.dispatch.per_us`） |
| **M20 返工收敛率** | `wf2_rework_round ≤ 1` 就完成的 US 数 ÷ 全部完成 US 数 | `ART-00.transitions[]` | 观察值，一期不设闸门；**`TERMINATED` 的 US 单独统计，不进此分母** |

**观察指标（不进闸门）**：M3 覆盖缺口数、M5 独立评审有效性（≥0.15）、M6 门禁一次通过率（≥0.60）、M7 回流率（≤0.30）、M8 人工修改未复核数（=0）、M9/M10 影响召回/精确率（二期，需回归集）、M11 语义幻觉率（三期）、M12 交付周期、M13 接口↔表映射覆盖率（二期）、M14 外部 actor 登记率（二期）、M15 未建模影响源可见性、**M20 返工收敛率**。

**四条纪律**：

1. **没有采集点的指标不得进闸门**。M9/M10/M11 需要回归集与语义校验器，本版不设闸门。
2. **每个指标必须有分母与采集点**，没有分母的指标不进本表。
3. **指标不得反向驱动产物**。禁止为了压低 M7 而把 `FAIL` 改判 `CONDITIONAL_PASS`。
4. **M15 的分母是"抽检确认的真实总数"，不是"已知总数"**。它度量盲区是否**可见**，不是盲区是否消失——盲区不可消灭，只能显式暴露（§8.10）。


---

## 2. 运行载体与编排约束

### 2.1 平台事实

本工作流运行在 **Claude Code 类 coding agent** 上（兼容 CodeBuddy 等把 `.claude/` 目录约定同步过去的实现）。可用的原语只有五种：

> **实现目录**：本方案的落地实现位于 `.cac/`（插件名 `cac-awf`，命令命名空间 `/cac-awf:*`），由 `.cac/cac-config.yaml` 作为路径与默认值的唯一事实源。文中出现的 `.claude/` 指平台目录约定本身，不是本实现的路径。

| 原语 | 能力 | 限制 |
| --- | --- | --- |
| **Main Agent（A0）** | 主线程对话、调用 Workflow、读写工作区、通过操作技能等待并记录人的决定 | 不嵌在 Workflow 内等待人；不替专业 Subagent 产出业务结论 |
| **Workflow 脚本**（`wf1-requirement.js`、`wf2-design.js`） | 按固定 DAG 调度 `agent()`，并行独立任务，收集结构化结果，执行返工计数，返回停点 | 没有文件系统、网络、定时器；不能阻塞等人；不能嵌套 Workflow；不能凭语义改 DAG |
| **专业 Subagent**（`.cac/agents/a1…a5-*.md`） | 独立上下文执行一个专业任务，可读写授权的工作区文件 | 不能再派发 Subagent；无持久记忆；单次上下文有限；可能返回 `null` |
| **技能**（`.cac/skills/*/SKILL.md`） | 提供领域规则、模板与**项目通用代码知识**（§3.10） | 技能不是代码，不能自动执行；只能被模型按 description 加载 |
| **确定性适配器**（`.cac/lib/*.mjs`） | 取数、哈希、Schema/C 规则校验、基线冻结、视图渲染，返回结构化结果 | 不是 Agent，不做专业推理，不自行批准或改变全局流程 |

**校验能力的归属**：Workflow 负责"发起检查、消费结果、据此路由"，文件读写与哈希由适配器完成。适配器不是 A0 的执行层，也不是第六个专业 Subagent。

### 2.2 由平台事实推出的十二条架构约束

| # | 约束 | 设计后果 |
| --- | --- | --- |
| K1 | 一个 US 只有一个 A0 协同实例 | A0 持有用户意图、人工答复与跨 Workflow 交接，不出现多个"主 Agent"争抢会话 |
| K2 | 业务编排只有 WF1、B0、WF2 三个固定环节 | 不由 A0 临时增删阶段；专业步骤变化只调整对应 Subagent 的任务模板 |
| K3 | Workflow 无文件系统、无网络 | 文件与规则检查由确定性适配器执行；Workflow 只读取其结构化检查结果 |
| K4 | Workflow 不能阻塞等人 | **只有门禁、依赖等待、不可恢复异常**是停点。专业阶段的疑问一律落盘，不得中途返回等人 |
| K5 | 子代理不能再派发 | A1–A5 互不调用；同一阶段的多个实例只能由所属 Workflow 派发 |
| K6 | 子代理无持久记忆 | 每次派发重新装配完整上下文（§2.8），不能依赖"上次说过" |
| K7 | 子代理可能返回 `null` | 空返回按未产出处理：同输入最多重试一次，两次都空则停点交 A0，不得按成功推进 |
| K8 | 单次调用有动作上限 | `maxActions` 默认 8、上限 20；预算不足时返回可恢复的执行游标，不丢弃已完成结果 |
| K9 | 全局状态只有一个写入口 | `workflow-manifest.yaml.status` 与 `approvals` 只由 A0 通过操作技能写入；专业 Subagent 无权修改；Workflow 只提交状态迁移建议 |
| K10 | 一次执行只处理一个 US，阶段内可并行 | 并行限于输入已就绪、写入不重叠的 Subagent 实例；跨 US 由 A0 分别启动独立 Workflow 实例 |
| **K11** | **Workflow 能调用的只有 `agent()`，没有第六种原语** | 所以"校验"与"派发"在实现上是两件事：校验走适配器（K3），派发只用于专业工作。**Workflow 不得为了"检查得更仔细"而多派一个 Agent** |
| **K12** | **每次派发都是独立上下文，成本随派发次数线性增长** | 单次 US 的派发总量必须可预算、可审计、可复算。预算超限的处置是**降级为单实例**，不是"再派一个来确认"（§2.11） |

**K4 是 V6 的核心变化**。V5 让 A1/A2 在遇到 `blocking OQ` 或"影响后端判断的缺口"时返回 `NEED_HUMAN`，实际效果是：一个 30 张图的 US 会在识图阶段被打断 4 次，每次人回答一句，恢复后继续。V6 把这条路彻底切断——**专业阶段没有"返回等人"这个出口**（§2.5）。

**K11/K12 是本次编排收紧的依据**。它们不是新发现，而是把"平台只有五种原语"这条事实推到底：既然校验只能由适配器做（K3），那么**派一个 Agent 去做校验，它产出的东西就不是校验结果，而是一段自然语言**——它既不能被 C 规则采信，又消耗了一次完整上下文。V5 中"派发同角色汇总实例""派 A5 专题评审"这类写法，在没有预算约束时会随产物规模自然膨胀：五份分片要一个汇总，汇总发现冲突再派一个消解，消解后又要复核。**约束不是不信任模型，是不信任"再多派一个就好了"这个直觉。**

### 2.3 总体架构

```mermaid
flowchart TB
    U["用户 / 产品 / 研发 / 架构师"]
    A0["Main Agent · A0<br/>沟通 · 启动/恢复 · 问题文档转述<br/>门禁组织 · 异常协调 · 最终交付"]
    GATE["人工门禁<br/>G1 / G2 / G3<br/>仅 A0 通过操作技能记录"]
    subgraph WF1["固定 Workflow 1 · US 信息获取与需求结构化"]
      FETCH["fetch.mjs · 取数固化<br/>（代码，非 Agent）"]
      A1["A1 · 识读与归属<br/>图片 · 内容块 · 后端范围"]
      A2["A2 · 需求结构化<br/>规则 · AC · 决策 · 冲突"]
      FETCH --> A1 --> A2
    end
    subgraph B0["B0 · 需求基线初始化（确定性，无 Agent）"]
      FREEZE["入口校验 → baseline_id → 哈希<br/>ART-05 → WF2 启动清单"]
    end
    subgraph WF2["固定 Workflow 2 · 影响分析、技术设计与评审"]
      A3["A3 · 影响分析<br/>五维度分片 + 整合"]
      A4["A4 · 技术设计<br/>设计 + AC→测试映射"]
      A5["A5 · 独立评审<br/>八层 + AC 可验证性"]
      A3 --> A4 --> A5
      A5 -. "FAIL：定向返工（wf2_rework_round +1）" .-> A3
      A5 -. "设计返工（wf2_rework_round +1）" .-> A4
    end
    TERM["TERMINATED<br/>返工 3 轮 / 门禁退回超限 / 预算耗尽<br/>产出 ART-53 终止报告"]
    U <--> A0
    A0 <--> GATE
    A0 -->|"启动"| WF1
    WF1 -->|"G1 停点（问题文档 + 需求审批）"| A0
    A0 -->|"G1 APPROVED"| B0
    B0 -->|"需求基线冻结（ART-05）"| WF2
    WF2 -->|"G2 / G3 / 异常停点"| A0
    WF2 -->|"需改需求：return_to ∈ {A1,A2}"| A0
    A0 -->|"REBASELINE：恢复 WF1，完成后重新过 B0"| WF1
    WF2 -->|"交付包 + 追溯摘要"| A0
    A0 -->|"正式交付"| U
    WF2 ==>|"超限：终止（终态，无出边）"| TERM
    TERM -->|"ART-53 终止报告 + 保留产物"| A0
```

**图里有两条容易看漏的边**：`WF2 ==> TERM` 是**唯一的终止入口**（G1 超限也走 WF2 之外的同一条路，图上省略），它是终态、没有出边；`A5 -.-> A3/A4` 两条返工边**每次都推进 `wf2_rework_round`**，第 3 轮之后再触发一次即走终止。**返工不是免费的循环，它是有次数上限的资源。**

图中的 Subagent 是**专业角色类型**，不是只允许一个运行实例——但**实例数受 §2.11.2 的预算约束**：A1 ≤4、A3 ≤6、A4 ≤3、A2 与 A5 恒为 1、B0 为 0。合并与专业冲突处理由该阶段既有的整合角色完成，**不额外增派**；Workflow 仅做确定性归集。

**B0 为什么单独成环节而不是塞进 WF1 尾巴或 WF2 开头**：它是唯一"不产出专业内容、只产出事实"的环节。放进 WF1 会让"需求完成"与"需求冻结"混为一个状态；放进 WF2 会让 WF2 有权修改自己要消费的输入。**把冻结权从生产者手里拿走，是这套方案能谈"基线不可变"的前提。**

### 2.4 A0：唯一的用户协同与全局衔接者

| 职责 | 具体动作 | 明确边界 |
| --- | --- | --- |
| 用户沟通 | 确认 US 来源、目标、变更层级；展示进度与关键风险 | 不把内部调度细节转嫁给用户 |
| Workflow 启动 | 校验启动材料是否由人提供，启动/恢复 WF1、B0、WF2，传递冻结版本 | 不根据模型偏好选择流程，不绕过 WF1 直接做设计 |
| **问题文档转述** | 把 `ART-26` 问题文档交给对应人，回收答复，逐条记录进 `ART-00.answers[]` | 不代答、不推断、不把"没人回"记成"同意" |
| 人机协同 | 展示 G1/G2/G3 的阻断项、待决策项与证据入口，记录实名决定 | 不代填审批人，不因沉默或超时自动通过 |
| 异常处理 | 解释异常、组织补料/授权/裁决，按恢复点重新启动 | 不替 A3 补证、不替 A4 修方案、不擅自修改返工上限 |
| 最终交付 | 校验交付许可，汇总技术方案、覆盖情况、风险和审批记录并交付 | 不新增设计内容，不交付 `draft`/`STALE` 产物 |

A0 可以读取产物用于展示和转述，但"读过了"不等于专业验收。专业正确性由 A5 与人负责，机械质量由 Workflow 负责。

### 2.5 WF1：US 信息获取与需求结构化（**不停点**）

**目标**：把多源、非结构化的 US 转为经确认的、机器可消费的需求基线，并**把所有疑问一次性攒到 G1**。

| 项目 | 约定 |
| --- | --- |
| 输入 | US 来源、分析环境基线（`ART-01`）、`change_tier` |
| 固定主链 | Preflight → `fetch.mjs` 取数固化 → A1 识读与归属 → A1 机械校验 → A2 结构化 → AC 独立成包 → A2 机械校验 → **问题文档渲染** → `WAITING_G1` |
| 可并行任务 | 同一批次内不重叠的附件获取；独立图片识读（**≤4 实例，超出转分批串行**，§2.11.2）；按内容块拆分的事实整理 |
| 依赖 | A2 只能消费通过 C13/C14 的 A1 冻结版本 |
| 结果收集 | 汇总 A1/A2 返回的文件清单、版本、GAP/OQ/DEC、校验结果；不回传全文 |
| 返工 | **内部返工不停点**：获取缺口回 A1、规则/AC 问题回 A2、范围归属错误回 A1；同一问题重试一次仍无产物则 `BLOCKED` |
| 出口 | `WAITING_G1`（唯一出口）、`BLOCKED`（取数或 Preflight 硬失败）、`MAX_ACTIONS` |

#### 2.5.1 停点收缩规则（V6 的核心）

| 情形 | V5 行为 | **V6 行为** |
| --- | --- | --- |
| 图片无法识别 | 影响后端判断则 `BLOCKED` 等人 | 记 `GAP`（四要素）+ 对应内容块 `scope=unknown`，**继续**；到 G1 由人答 |
| 附件缺失 | 记 `GAP`，影响后端判断则阻断 | 记 `GAP`，**继续**；到 G1 由人答 |
| 存在 `blocking: true` 的 `OQ` | 返回 `NEED_HUMAN` 停点 | 保持 `status: open`，**继续**；渲染进问题文档 |
| 规则 `confidence=low` | 转 `OQ`/`DEC` 停点 | 转 `OQ`/`DEC` 并标 `blocking`，**继续** |
| 正文与图冲突 | 记 `CONFLICT`，可能停点 | 记 `CONFLICT` + 两方原文，**继续** |
| 取数失败 / Preflight 失败 | `BLOCKED` | `BLOCKED`（**保留**：没有输入就没有专业工作可做） |
| 子代理两次空返回 | `BLOCKED` | `BLOCKED`（**保留**） |

**判准一句话**：**"缺少信息"不停，"缺少能力"才停。** 缺信息是正常状态，它属于需求的一部分，必须被记录并交给人；缺能力（取不到数、模型不返回）是故障，继续跑只会产出假产物。

#### 2.5.2 问题文档 `ART-26`（`02-requirement/open-questions.md`）

A2 落盘后，由适配器**机械渲染**一份 Markdown 问题文档。它不是版本化产物，是**给人在 G1 一次性作答的问答单**。

```markdown
# US-2026-001 待确认问题（12 条，其中阻断 4 条）

> 生成时间 2026-12-17T10:02:11Z · 来源 ART-20:v2 / ART-10:v2
> 答复方式：在「答复」行填写；由 A0 逐条录入 ART-00.answers[]，不要直接改本文件的其他部分。

## 一、阻断项（不答则 G1 不得通过）

### Q-001 · 阻断 · 来自 GAP-003（A1）· 责任人：产品-李工
- **问题**：退款失败后是否需要回滚库存？
- **为什么必须由人答**：库存扣减在 MQ 消费端，静态分析无法确定消费失败是否重试。
- **不答的后果**：若设计成幂等重试而实际不回滚，会造成库存少扣。
- **可选答复**：A) 回滚，需重试  B) 不回滚，人工补偿  C) 其他（说明）
- 答复：＿＿＿＿＿＿＿＿＿＿＿＿＿＿

### Q-002 · 阻断 · 来自 OQ-002（A2）· 责任人：产品-李工
- **问题**：退款渠道是否包含"退回余额"？
- **冲突双方**：正文 §2.1 只写原路退回；`ASSET-001` 图内文字含"退回余额"。
- **不答的后果**：A2 无法产出 AC-004；A3 找不到余额服务；A4 接口与既有契约不一致。
- 答复：＿＿＿＿＿＿＿＿＿＿＿＿＿＿

## 二、非阻断项（可延后，但需记责任人与期限）
…
```

**渲染来源**（全部机械，无模型参与）：

| 问题来源 | 字段 | 渲染成 |
| --- | --- | --- |
| A1 获取缺口 | `ART-10.gaps[]` | 第一节的 GAP 条目 |
| A1 未定归属块 | `ART-10.blocks[scope=unknown]` | 第一节的"范围待定"条目 |
| A2 待确认问题 | `ART-20.open_questions[]` | 按 `blocking` 分节 |
| A2 冲突 | `ART-20.conflicts[]` | 带两方原文的对照条目 |
| A2 低置信规则 | `ART-20.rules[confidence=low]` | 转成 `OQ` 后渲染 |
| A2 待定决策 | `ART-20.decisions[status=pending]` | 附各 option 的利弊摘要 |

**四条纪律**：

1. **问题文档不新增信息**。它只投影已有字段；渲染时不允许模型"补一句建议"——建议必须已在 `OQ.suggested_options[]` 里，那是 A2 的专业产出。
2. **每条问题必须有责任人与"不答的后果"**。没有责任人的问题等于没有主的问题；没有后果的问题人不会答。
3. **答复的唯一写入口是 `ART-00.answers[]`**，由 A0 记录。人直接改 Markdown 不生效（下次渲染就没了），这也避免了"改文档骗过门禁"。
4. **答复回收后重渲染**。人答完后适配器重新渲染一次，文档里带上答复内容，作为 G1 的审批依据附件。

#### 2.5.3 G1 的回收动作

```text
WAITING_G1
  → A0 交付 ART-26 给人（可分批：阻断项先问，非阻断项后问）
  → 人作答（文档内填写 / 口头 / 会议纪要，A0 逐条录入）
  → A0 通过操作技能写 ART-00.answers[]：{q_id, answer, answered_by, answered_at, source}
  → 适配器重渲染 ART-26（带答复）
  → A0 恢复 WF1：A2 消费 answers[]，把答复转成规则/AC/DEC 并生成 A2-002（版本 +1）
  → 适配器重跑 C01/C02/C09/C25/C27
  → 人确认 G1：A0 写 approvals.G1 = APPROVED
```

**未答复的阻断项不会自动变成通过**：`ART-26` 里仍有未答的阻断项时，C27 判 FAIL，G1 不得 `APPROVED`。`G1-B11` 就是拦这个。

### 2.6 WF2：影响分析、技术设计与评审

**目标**：在 B0 冻结的需求基线上完成有证据的影响分析、可实施的技术设计和独立评审，并控制返工闭环。

| 项目 | 约定 |
| --- | --- |
| 输入 | **`ART-05` 需求基线冻结单**（含 `baseline_id` 与各输入 `content_hash`）、代码工作树与运行时通道基线 |
| 固定主链 | A3 影响分析 → G2 → A4 技术设计（含 AC→测试映射）→ A5 独立评审 → G3 |
| 可并行任务 | **A3 按五维度分波次派发**（≤6 实例，见 §8.3.1）；**A4 数据/契约专项仅在数据契约触点数 ≥5 时启用**（≤3 实例）；**A5 恒为单实例**，八层在同一上下文内完成（§2.11.2） |
| 阶段依赖 | A4 必须消费通过校验且 G2 已处置的影响包；A5 必须消费冻结的 A4 版本；返工后必须重跑受影响下游与 A5 |
| 结果收集 | 按任务 ID 收集结构化返回并核对完整性；机械合并清单；专业去重、冲突消解和方案整合仍交对应 A3/A4 |
| 质量检查 | 每阶段执行文件/字段/引用/版本/目录/C 规则检查；A5 的语义评审不能退化成这些机械检查 |
| 返工循环 | A5 `FAIL` 按 `ART-50.revision_instructions[]` 定向回 A3 或 A4；**需求问题置 `REBASELINE` 交 A0**，经 WF1 修复后必须重新过 B0；**`wf2_rework_round` 达 3 且再触发 → `TERMINATED`（不是停点）** |
| 出口 | `READY_FOR_DELIVERY`、`NEED_HUMAN`（G2/G3）、`REBASELINE`、`BLOCKED`、`MAX_ACTIONS`、**`TERMINATED`**（超限终止，§10.7.2） |

**并行不等于越序**：A3 各维度按 §8.3.1 的波次派发（D1 是屏障），但 A4 不能在影响基线未稳定时提前开始；A4 专项可以并行，但 A5 必须等待整合设计完成；任何并行分支都不能写同一文件，不能绕过 C 规则和人工门禁。

**并行的上限由预算决定，不由"还能拆多少"决定**（§2.11.2）：A3 ≤6、A4 ≤3、A1 ≤4、A2 与 A5 恒为 1。超预算时按 §2.11.4 合并实例并留痕，**不得为了并行而绕过预算**——并行的目的是缩短墙钟时间，不是增加派发次数。

**WF2 不得自行"补一个基线"**：若发现 `ART-05` 缺失、哈希不符或 `baseline_id` 与输入版本不一致，立即 `BLOCKED`（C28），由 A0 回 `REBASELINE` 重新过 B0。**不允许 WF2 一边消费输入一边修改输入的定义。**

### 2.7 三环节交接

三个环节共享一个 US 的 `workflow-manifest.yaml`，但各有独立的 `run_id`、执行游标、任务记录与返工计数。A0 管理全局状态，Workflow 管理局部执行状态，二者不得互相覆盖。

| 全局阶段 | 活跃环节 | 允许的动作 |
| --- | --- | --- |
| `CREATED` | 无 | A0 获取 US 引用与人工提供的环境基线，初始化实例 |
| `A1_RUNNING` / `A2_RUNNING` | WF1 | 取数、A1/A2、校验、内部返工 |
| `WAITING_G1` | WF1 已暂停 | A0 组织问题文档作答与需求审批；人未答复则不推进 |
| `BASELINE_FROZEN` | B0 已完成 | WF2 可启动；任何输入变化都会使此状态失效 |
| `A3_RUNNING` / `A4_RUNNING` / `A5_RUNNING` | WF2 | A3/A4/A5、并行、校验、内部返工 |
| `WAITING_G2` / `WAITING_G3` / `CONDITIONAL_RESOLUTION` | WF2 已暂停 | A0 执行门禁、补运行时证据或异常裁决 |
| `DESIGN_REVISION` | WF2 | 定向返工；若 `return_to ∈ {A1,A2}` 则置 `REBASELINE` |
| `REBASELINE` | 无，等待交接 | A0 恢复 WF1 修复需求，完成后**必须重新过 B0** |
| `WAITING_DEPENDENCY` | 当前环节暂停 | 等上游 US 或冲突裁决 |
| `COMPLETED` / `BLOCKED` | 无 | 完成归档，或等待明确的人工恢复指令 |

**交接包最小字段**（跨环节传递唯一允许的载体）：

```yaml
handoff:
  handoff_id: HO-004
  us_id: US-2026-001
  source_run_id: wf2-run-007
  to: WF1                       # WF1 | B0 | WF2
  reason: requirement_defect    # requirement_defect | baseline_invalid | g1_rejected | g3_rejected
  baseline_id: BASE-US-2026-001-01
  input_refs: [ "A2-002:v3", "A3-001:v1" ]
  return_to: A2                 # A1 | A2 | A3 | A4
  revision_refs: [REV-003]
  invalidated_artifacts: [ART-30, ART-40, ART-43, ART-50]
  required_human_decisions: []
```

A0 负责传递，WF1/B0/WF2 各自负责执行；不得由 A5 直接调用 A1/A2，也不得在 WF2 内嵌套 WF1。

### 2.8 上下文装配（每次派发必须齐全的 13 项）

子代理没有记忆（K6），Workflow 的派发 prompt 必须自包含。A0 提供用户意图与人工答复，Workflow 将其连同版本化上下文一并传给 Subagent。

| # | 项 | 说明 |
| --- | --- | --- |
| 1 | Agent 名、角色与任务 ID | 如 `a3-impact-analyst / A3 / task-03`；多个实例须有唯一任务 ID |
| 2 | 必读文件**绝对路径** | 含 skill 与 reference，不许写"见上文" |
| 3 | 输入产物路径与版本 | 如 `02-requirement/requirement-package.yaml(A2-001:v2)` |
| 4 | 环境基线、工作树与 `graph.lag_policy` | repo / graph / docs / skills / worktree，均来自 `ART-01` |
| 5 | 知识层与运行时通道 | L0/L1/L2 路径及 hash，R1–R4 的可用性和登记入口 |
| 6 | **适用项目技能清单** | 命中的 `project-*` 技能绝对路径 + 其缺失时的降级标记（§3.10） |
| 7 | 本任务输出目录与写范围 | 只许写授权文件；并行实例写范围必须不相交 |
| 8 | 适用检查项清单 | A3–A5 必给；语义检查与机械检查分别标明 |
| 9 | 批次依赖与冲突 | 有则给 US 列表、冻结版本与冲突关系 |
| 10 | 本轮修订指令 | 有则给 `REV-NNN` 原文、来源、轮次与必须回应的问题 |
| 11 | 硬约束 | 不改代码、不越界、不派发、不改全局状态、证据格式、单产物纪律 |
| 12 | 上下文预算 | 图片张数 / 检索次数 / 规范份数 / 本次任务边界 |
| 13 | 返回格式 | `STAGE_SCHEMA`，≤15 行摘要，不写散文；`next` 仅为建议 |

### 2.9 结果、校验与状态写入契约

Subagent 只返回结构化摘要，不回传全文：

```yaml
taskId: wf2-a3-001
stage: A3
bundleId: A3-001
version: 1
status: draft
files:
  - 03-impact/impact-package.yaml
  - 03-impact/evidence-manifest.yaml
counts: { mandatory: 4, potential: 8, high_risk: 10, evidence_gaps: 2 }
blocked: [ "IMPACT-007 缺少运行时证据" ]
needHuman: [ "确认退款事件消费者是否在本次范围" ]
gateSignals: { blocker: 0, high: 10, accepted_gaps: 0 }
conclusion: null
next: "建议校验 C03 后进入 G2；不构成状态迁移"
```

```text
A0 提供人工输入与启动参数
  → Workflow 根据固定 DAG 检查前置依赖
  → agent() 派发一个或多个专业 Subagent
  → 按 taskId 收集 STAGE_SCHEMA，检查是否有缺失/空返回
  → 确定性适配器读取实际产物，返回 VERIFY_SCHEMA
  → Workflow 根据检查结果选择：继续、返工、返回人工停点
  → A0 通过操作技能持久化全局状态、审批和跨 Workflow 交接
```

- `STAGE_SCHEMA`：专业任务执行摘要，**不是质量通过证明**。
- `VERIFY_SCHEMA`：机械校验结果，含 `passed/checks/failures/pendingHuman`，**不是专业正确性证明，也不是审批结论**。
- `PREFLIGHT_SCHEMA`：环境基线、工作树、知识层与通道的检查结果，缺失即停止，不猜测补齐。
- `BASELINE_SCHEMA`：B0 的冻结结果，含 `baseline_id`、逐项 `content_hash`、`passed`、`failures[]`。
- `REVISION_SCHEMA`：返工目标、原问题、失效产物与轮次；Workflow 据此局部重派，不扩张范围。

**摘要必须与落盘文件一致**：由适配器核对，而不是由 A0 代做专业复核。专业 Subagent 只能写本任务目录；A0 只能写流程与协同记录，不能直接改 A1–A5 的专业产物。任何越界写入均判校验失败，不进入下一阶段。

### 2.10 并行、结果归集与返工算法

```text
schedule(stage, frozen_inputs, round):
  tasks = fixed_plan(stage, frozen_inputs, change_tier)   # 固定规则切分，不由 Workflow 做专业推理
  assert 所有任务输入版本一致且写范围两两不交
  assert 派发后 stage_instances[stage] <= budget[stage]   # K12：先查预算再派发
  assert 派发后 us_dispatches <= budget.per_us
  results = parallel(agent(task) for task in tasks)        # 唯一的派发点，全部是 A1–A5
  record_dispatches(results)                               # 每次调用写 ART-00.dispatches[]（DSP-NNN）
  if 存在 null / 超时 / 越界:
      按任务重试一次；仍失败则返回异常停点                  # 重试也计入预算
  merged = deterministic_collect(results)                  # 只按 ID 归集、排序、检查重复与缺失
  if 存在跨分片冲突且该阶段有指定的整合角色:
      派发该阶段的整合实例（A3 整合者 / A4 主实例），输入为 merged 与冲突清单
  verify = adapter_validate(merged_or_revised)             # 适配器，不是 Agent
  return route_by_fixed_table(verify, round)               # 继续 / 局部返工 / 终止
```

**这段算法里有三处是本次收紧的重点**：

1. **`agent()` 只出现在一处**，且 `task.role` 必须 ∈ `{A1,A2,A3,A4,A5}`（§2.11 的白名单）。V5 的算法在"归集之后"还留了"派发同角色的汇总 Subagent"这个口子——它没有角色约束，也没有数量约束，是派发膨胀的主要来源。
2. **`adapter_validate` 不是 Agent**。校验结果必须能被 C 规则复算；一个 Agent 说"我检查过了没问题"不能写进 `checks[]`（K3、P13）。
3. **预算检查在派发之前**，不是之后。超预算时**不是"再派一个来确认"**，而是按 §2.11.4 降级为单实例并留痕。

| 场景 | Workflow 可做 | 必须交给谁 |
| --- | --- | --- |
| 多个 A3 维度返回相同触点 | 按 `IMPACT-ID + path:line` 检测重复，生成合并任务 | A3 整合者确认专业含义、证据与风险（**该实例已在 A3 的 6 个预算内**） |
| 数据与契约设计结论冲突 | 检测同一字段/文件/契约被多个任务声明，暂停后续 A5 | A4 主实例消解并写 ADR（**不额外增派**） |
| A5 `FAIL` | 按 `return_to`、失效清单和轮次重派目标阶段 | 目标 Subagent 修订；A5 独立复审；**轮次超 3 则终止出报告**（§10.7） |
| G3 退回 A1/A2 | 输出 `REBASELINE` 交接包，**计入同一个 `wf2_rework_round`** | A0 恢复 WF1，完成后**重新过 B0** 再启动 WF2 |

**V5 表里的"两个 A5 专题结论不同"这一行被删掉了**，因为 V6 收紧后 A5 恒为单实例，这种情形不再存在。这是一处有代价的取舍，理由写在 §10.2：多实例评审的独立性收益，抵不上"多个实例各读一段、最后还要一个实例来综合"的成本；而独立性真正依赖的是**检索必须自己发起**，不是**实例必须更多**。**代价是 A5 单实例的上下文更长**——八层评审加 ≥10 次检索，一次跑完，这确实压榨了单次上下文；换来的是不需要一个"综合实例"来消解分歧。

### 2.11 派发预算（Subagent 只在 A1–A5 内，且必须可预算）

**这一节解决的问题**：V5 的 `agent()` 调用点散落在"派发专业任务""派发汇总实例""派发校验""派发门禁复核"四类地方，其中后三类都不需要专业判断。它们的共同后果是：**一个 US 的派发次数随产物规模自然增长，且没有任何地方记录"到底派了几次"**。跑完一个复杂 US 派了 40 次和派了 12 次，在文档里看不出区别。

#### 2.11.1 派发白名单（机械可判）

| 允许派发 | 理由 |
| --- | --- |
| **A1** 需求获取 | 读图、判归属、识别后端信号——需要理解 |
| **A2** 需求结构化 | 从正文提炼规则、写 AC、判冲突——需要理解 |
| **A3** 影响分析（含整合者） | 判影响是否真实、证据是否够、风险归属——需要理解 |
| **A4** 技术设计（含主实例） | 选方案、写 ADR、定测试落点——需要理解 |
| **A5** 独立评审 | 语义正确性判断，且必须独立检索——需要理解 |

**没有第六个角色**。`dispatch_role` 枚举只有这五个取值（§0.3），这是**枚举层面的封闭**，不是纪律要求。

| 明确禁止派发 | 应该由谁做 |
| --- | --- |
| 校验一个阶段的产物 | **适配器**（`verify.mjs --stage X`），结果进 `checks[]` |
| 检查门禁阻断项是否满足 | **适配器**（`gates.mjs`），结果进 `verify` 输出 |
| 判断某条 C 规则是否通过 | **适配器**（`checks.mjs`），一条规则一个函数 |
| 渲染人读视图 / 问题文档 | **适配器**（`--render ART-XX`） |
| 归集多份分片、去重、排序、查缺 | **Workflow 的 `deterministic_collect`**（只按 ID 归集） |
| 汇总多份分片成一份 | **该阶段的整合角色**（A3 整合者 / A4 主实例），**在既有预算内，不额外增派** |
| 复核另一个 Agent 的输出 | **A5**（它本来就是干这个的），或**人** |
| 预检环境、基线、哈希 | **适配器**（`preflight.mjs` / `baseline.mjs`） |

**判据一句话**：**这个任务的输出能不能被代码复算？能，就不派 Agent。** 一条 C 规则是否通过、一个哈希是否相等、一个字段是否非空，都能被代码复算；一个设计是否合理、一个影响是否真实，不能。前者派 Agent 只会得到"看起来检查过了"。

#### 2.11.2 每个阶段的实例预算

| 阶段 | 预算 | 拆分依据 | 超预算时 |
| --- | --- | --- | --- |
| **A1** | **≤ 4** | 图片预算 30 张/实例（§5.3.6）；超过 120 张时不再拆实例，改为**分批串行** | 串行，不并行；剩余图片登记 `GAP` |
| **A2** | **1** | 不拆分——规则、AC、决策、冲突共享同一份上下文，拆开必然产生跨分片矛盾 | 不适用（恒为 1） |
| **A3** | **≤ 6** | D1 业务影响（1，屏障）+ D2/D3/D4/D5（各 1，并行）+ 整合者（1） | **降级为 4 实例**：D2 与 D3 合并为一个实例，并在 `ART-30.degradations[]` 记 `dimension_merged: [D2,D3]` |
| **A4** | **≤ 3** | 主设计实例（1）+ 数据专项（1）+ 契约专项（1）；专项仅在**数据契约触点数 ≥ 5** 时启用 | **降级为 1 实例**：主实例吞并两个专项，并在 `ART-40.degradations[]` 记 `shard_merged: [data,contract]` |
| **A5** | **1** | 八层评审在同一上下文内完成，共享同一批检索结果 | 不适用（恒为 1） |
| **B0** | **0** | 纯确定性（`baseline.mjs`），**无 Agent** | 不适用 |

**单 US 总预算**：`budget.per_us = 24`。按最坏情况算：A1×4 + A2×1 + A3×6 + A4×3 + A5×1 = 15，留 9 次给返工（3 轮 × 平均 3 次）。**返工派发同样计入预算**——重试、修订、整合都算，因为它们都消耗完整上下文。

**为什么 A2 和 A5 恒为 1**：

- **A2 拆开必然矛盾**：规则说"金额不得超过余额"，AC 说"余额不足返回 400"，决策说"部分扣减允许"。这三者共享同一套判断，拆成三个实例后要么互相矛盾，要么需要第四个实例来统一——而统一者做的正是 A2 本来的工作。
- **A5 的独立性不靠数量**：V5 让 A5 分专题并行，再派一个"综合评审"。问题是综合评审没有独立检索，它只能读各专题的结论，**于是 A5 的独立性在最后一步被自己的汇总抵消了**。V6 让 A5 单实例跑完八层，把独立性要求落在"≥10 次自己发起的检索"上（§10.2）——这是可机械校验的，而"分成几个实例"不是。

#### 2.11.3 派发记录（`ART-00.dispatches[]`）

每次 `agent()` 调用必须落一条记录，由 Workflow 在收到结果时写入：

```yaml
dispatches:
  - id: DSP-007
    at: 2026-12-17T09:14:02Z
    run_id: wf2-run-007
    stage: A3
    role: A3                      # 只能是 A1–A5
    purpose: produce              # produce | revise | merge
    instance_label: D3            # 维度/分片/专项标识，A2/A5 恒为 main
    round: 1                      # 本阶段第几轮（返工递增）
    input_refs: ["A2-002:v2", "A3-001:v1"]
    write_scope: ["03-impact/shards/D3.yaml"]
    result: produced              # produced | null | timeout | out_of_scope
    counted_against: stage_budget # stage_budget | rework_budget
```

**为什么必须记录**：没有这份记录，"控制派发数量"就只是一句倡议。有了它，三件事变成机械可判：①预算超限能被 C29 拦住；②M19（单 US 派发次数）有采集点；③"这个 US 为什么跑了 3 天"能查到是哪一轮派发最多。

**`purpose` 的三个取值不是修辞**：`produce` 是首次产出，`revise` 是返工修订，`merge` 是整合。返工预算按 `revise` 计，与首轮预算分开核算——**否则返工可以无限消耗首轮预算的余额**。

#### 2.11.4 超预算的处置：降级，不阻断

| 情形 | 处置 | 留痕 |
| --- | --- | --- |
| 某阶段实例数超预算 | **按上表的降级方案合并实例**（A3→4、A4→1、A1→串行） | `degradations[]` 记 `instance_merged` + 合并了哪几个 |
| 单 US 总预算将超 | 优先砍**非屏障维度**（D5 → D4 → D2/D3 合并），**A5 与 A1 的预算不砍** | `degradations[]` 记 `budget_trimmed` + 砍了什么 |
| 返工派发使总预算超 | **直接触发 §10.7 的终止路径**——预算耗尽与轮次耗尽同等对待 | `ART-53` 问题文档记 `budget_exhausted` |

**为什么超预算不阻断流程**：预算超限说明"这个 US 比预期复杂"，不是"流程出错了"。阻断会让人以为必须人工介入才能继续；而降级是**有损但可继续**的——D2/D3 合并后影响面可能不够细，这个损失会被 `degradations[]` 记录，并被 A5 的 L2 层和 G2 的审批页看到。**降级必须可见，这是底线；但降级不必停下。**

**A5 与 A1 的预算为什么不砍**：A1 少一个实例意味着有一批图片没人读（会变成 `GAP`，可接受但要登记）；A5 少一次检索意味着评审退化（不可接受）。所以砍的顺序是 D5 → D4 → D2/D3，最后才考虑 A1 串行。

#### 2.11.5 C29：派发合规（新增规则）

**规则正文登记在 §4.2 的 C 规则总表**（唯一定义处，本节不重复写第二份）。要点三条：`role` 必须 ∈ `{A1,A2,A3,A4,A5}`；各阶段实例数与单 US 总数不得超预算；超预算的必须在 `degradations[]` 有对应留痕。

**C29 为什么是 A 强度而不是"纪律"**：`role` 是枚举、实例数是计数、降级记录是字段存在性——三项都是机械可判的。V5 把"不要乱派 Agent"写在反模式表里，实际效果为零，因为反模式表没人读、也没人查。**能写成断言的就不要写成告诫。**

### 2.12 十条反模式（禁止）

| 反模式 | 后果 | 正确做法 |
| --- | --- | --- |
| A0 亲自补写规则、影响、设计或评审 | 专业责任消失，交付变成主 Agent 的一次性生成 | A0 只做协同，专业任务交 A1–A5 |
| A0 代替 A2 向人作专业结论 | 口头答复取代结构化需求，推断被静默确认 | A2 提出 OQ/DEC，人作决定，A2 回写产物 |
| A0 在对话里临时编排多个专业 Agent | 形成第三套隐式流程，依赖和返工不可审计 | 一律进入 WF1/B0/WF2 的固定 DAG |
| **专业阶段中途返回问人** | 一次 US 被打断十余次；答复散落在对话里无法审计 | 疑问落盘成 `ART-26`，G1 一次性回收 |
| **派 Agent 去做校验 / 门禁 / 渲染 / 归集** | 得到一段"看起来检查过了"的自然语言；C 规则无法采信；成本线性增长 | 校验走适配器，归集走 Workflow，只有专业判断才派 Agent（§2.11） |
| **为"更仔细"而多派一个实例** | 派发数量随产物规模自然膨胀，且无处记录；同一 US 跑 12 次与 40 次无区别 | 先查预算表；超预算降级并留痕，不增派（§2.11.4） |
| Workflow 理解业务后自行合并冲突 | 编排层变成专业推理层，错误不可追责 | 检测并派**该阶段既有的整合角色**，必要时交人 |
| Subagent 直接调用其他 Subagent 或 Workflow | 全局路径失控，可能跳过门禁 | 只返回问题和产物，由所属 Workflow 路由 |
| 以"并行"为名提前执行下游 | 消费未冻结输入，产生大量 STALE 产物 | 并行仅限同阶段独立任务，严格检查依赖 |
| A5 复用 A3 的检索结果 | 共同盲区 | 独立检索 ≥10 次并记录检索词（§10.2） |
| 把机械 C 规则当专业评审 | 文件齐全但方案可能错误 | 机械校验与 A5 语义评审分别留痕 |
| 子代理改别的阶段文件或全局状态 | 版本与责任混乱，可能自我放行 | 只写本任务范围；全局状态仅 A0 操作技能写入 |

---

## 3. 基础设施

### 3.1 能力清单

| ID | 能力 | 形态 | 本期状态 | 不可用时的降级 |
| --- | --- | --- | --- | --- |
| INF-01 | 代码图谱（结构 + 调用 + 数据流） | skill + mcp | **依赖外部** | 降级为纯静态检索，结论全部标 `evidence_gap`（§3.4） |
| INF-02 | 规范库（编码规范、SaaS 规范、领域规则） | 仓库内 Markdown，纳入 `ART-01` | 已有 | 缺规范 → `checklist` 置 `not_applicable` 并写理由 |
| **INF-03** | **项目通用代码知识**（公司自研 Starter / 拦截器 / 工具类 / 统一返回体 / 租户上下文 / 分布式锁） | **Skill 包（`project-*`，§3.10）** | **待建设（已预留槽位）** | A4 只能按通用 Spring 习惯设计，公共封装偏差必须走 ADR；A3/A5 相关结论标 `evidence_gap` |
| INF-04 | 运行时证据（Trace / SQL 日志 / 配置中心 / 灰度开关只读查询） | skill + mcp | **未建设** | `include_runtime_evidence=off`，相关结论一律 `needs_runtime_confirm` |
| INF-06 | 规则执行与校验 | 适配器 + CI 的 JSON Schema 校验 | 待补齐适配器（见 §4.6） | 脚本无法判定的条目转人工，**不得默认通过** |
| INF-07 | 文档渲染 | `verify.mjs --render` 从事实源机械渲染 | 已有 | 视图不参与判定，无需一致性检查 |
| INF-08 | 代码检索能力 | Grep / Glob / Read / Git（平台内置） | 已有 | — |
| INF-09 | 回归评测集（历史 US + 人工标注影响集） | 数据集 + 评测脚本 | **二期** | M9/M10 不可用（§1.7） |
| INF-11 | 契约差异检查 | 对比改动前后的 Controller 签名 / DTO / MQ 消息体 / Feign 接口 | 人工 + 脚本辅助 | 契约类触点必须两侧证据，否则 `evidence_gap` |
| INF-12 | 契约登记中心（业务功能字典 + 接口↔表映射 + 外部 actor 台账 + 数据契约） | 仓库内 YAML 事实源 + 适配器 | **待建设（§8.8 给出最小可用形态）** | `knowledge_source=contract_registry` 不可用，业务链路置信度封顶 `low`，并登记 `business_graph_gap` |
| INF-13 | 外部 actor 观测通道（binlog / 审计日志 / 网关日志） | 只读查询 / 平台导出 | **未建设** | 外部写入方只能靠"反向差集 + 人工确认"，全部标 `needs_runtime_confirm`，且 `external_coverage.complete=false` |
| INF-14 | 平台任务清单快照 | 元数据中心表 / 只读文件 | **未建设** | 登记门禁的分母不可得 → 门禁只报告不阻断（§8.8.2） |
| **INF-15** | **UT 生成器**（消费 `ART-25` + `ART-40.ac_test_mapping[]`） | 后续独立项目 | **本版只产出契约，不产出生成器** | 无降级——本版交付到"AC→测试落点"为止（§9.5） |

### 3.2 规范库元数据

每份纳入基线的规范文档必须有以下字段，缺一不得进入 `ART-01`：

```yaml
doc_id: SPEC-003
title: 多租户数据隔离规范
version: "2.1"
status: ACTIVE            # ACTIVE | DEPRECATED | DRAFT
effective_from: 2026-06-01
applicable_modules: [order, refund, billing]
content_hash: sha256:...
path: docs/spec/tenant-isolation.md
```

**三条硬规则**：

1. **只有 `ACTIVE` 可被引用**。引用 `DEPRECATED`/`DRAFT` 由 C19 判 FAIL。
2. **`applicable_modules` 必须与本 US 的模块交集非空**才可引用；跨模块引用需在证据里说明理由。
3. **`content_hash` 参与基线一致性**。规范内容变化等同基线变化，触发 `/cac-awf:rerun` 的 `checklist` 类型。

### 3.3 环境基线有效性（C12 的判定口径）

C12 说"基线有效"，"有效"只按本节判定，别处不得另立口径。`ART-01` 必须同时满足以下四项：

| # | 条件 | 判据 |
| --- | --- | --- |
| 1 | 工作树与基线同源 | `worktree.head_commit == repository.base_commit`，且工作树路径真实存在（`git worktree list` 可见） |
| 2 | 图谱未失效 | `knowledge_graph.commit` 等于 `base_commit`，或落后未超 `lag_policy` **且**差异未命中已分析触点（见 §13.6 的 `none` 类型） |
| 3 | 被引用资料全部有效 | `documentation` / `skills` / 规范文档全部 `status=ACTIVE`，且 `content_hash` 与磁盘一致（§3.2） |
| 4 | 无未复核证据 | 不存在 `reference_unverified` 级别的证据（§4.5） |

任一条不满足 → **不得进入 A1**，也不得交付。第 2 条最易误判：**图谱只落后但差异不命中已分析触点时，允许继续并登记 `superseded_commits[]`**，不要因为版本号不同就一律判失效——那会让活跃仓库里的 `final` 长期不可达。

### 3.4 证据不可解析时的降级链

`graph_proven` 无法复核到 `file:line` 时降 `heuristic`；运行时通道未登记时降 `needs_runtime_confirm`；两者都不可得时写 `evidence_gap` 四要素。**降级必须留痕，且不改变门禁结论**（§14.3）。

### 3.5 知识层的三级归属

L0/L1 来自 `AGENTS.md` 第 1、2 章（`missing: block-creating`）；L2 来自 `docs/knowledge/modules/<module>.md`，按 `applicable_modules` 命中才读（`missing: evidence-gap`）；术语表 `docs/knowledge/etp/glossary.md` 由 A2/A4 读（`missing: evidence-gap`）。路径与缺失行为一律登记在配置根 `paths`（§3.7），不在正文重复。

**第四级 L3：项目通用代码知识**，由 `project-*` 技能提供（§3.10），`missing: evidence-gap`，是 A3/A4 判断"这段代码在项目里应该怎么写"的主要依据。

### 3.6 单一事实源与渲染纪律

#### 3.6.1 字段定义

事实源（YAML）的公共头：

```yaml
artifact:
  id: ART-40
  type: design-package
  version: 2
  content_hash: sha256:9f2a...   # 本文件去掉 content_hash 字段后的规范化哈希
```

渲染件（Markdown）的公共头：

```yaml
artifact:
  id: ART-41
  type: design-package-view
  version: 2                    # 必须与事实源相同
  source_hash: sha256:9f2a...   # 等于事实源的 content_hash（仅作阅读提示）
  render_revision: 3            # 渲染次序，仅文字性重渲染时递增
  rendered_from: docs/awf/US-2026-001/04-design/technical-design-package.yaml
```

#### 3.6.2 视图不参与判定（原 C18 已退役）

原判定是「渲染件的 `source_hash` 等于事实源的 `content_hash`」，用来抓「有人手改了 Markdown」。视图降为按需渲染后**不参与任何判定**，这条规则失去判定对象，因此从 `pre_gate` 集合中移除。**编号 C18 保留、不复用**——这是 §0.1 编号纪律的要求。

**原本由它兼管的风险没有消失，而是换了防线**：

| 原风险 | 现在由谁接 |
| --- | --- |
| 手改 Markdown 让内容与事实源不符 | 视图不参与判定，改它既不让检查变红也不让它变绿 |
| 事实源被手改却没重算 `content_hash` | 自检项 `SRC-HASH`（A1–A5 每阶段跑）+ **C28**（B0 与 WF2 入口比对冻结哈希） |

#### 3.6.3 三条渲染纪律

1. 视图由 `--render` 生成，禁止手工编辑正文（改了下次渲染就没了）。
2. 改内容只能改事实源，并把事实源的 `version` 递增。
3. `01-source/raw.md` 与 `01-source/assets/` **只读**，任何修正都必须重新获取并生成新版本（落到 C14 与 `/cac-awf:rerun` 的 `source` 类型）。

### 3.7 配置根：路径与默认值的唯一事实源

规范路径、默认值、预算、证据下限、轮次上限、门禁 SLA 全部登记在一个文件里（`.cac/cac-config.yaml`，`kind: cac-config`），**不在脚本、prompt 或文档正文里重复写第二份**。

| 段 | 内容 | 谁读 |
| --- | --- | --- |
| `paths` | 每个被流程读取的文件：`path` + `stores` + `readers` + **`missing`（缺失时怎么办）** | A0 装配、各阶段子代理、适配器 |
| `fetch` | US 取数源 `source`（本地路径或 HTTP，支持 `{us_id}`）与 `timeout_ms` | `fetch.mjs`（§3.9） |
| `defaults` | `change_tier: T1`、`max_actions: 8` / `cap: 20`、`budget_floor`、`risk_default: MEDIUM` | Workflow、适配器 |
| `change_tier` | T0/T1/T2 各自裁掉什么深度（`a3_retrieval_max`、`a5_layer2_sampling`、`single_approver`、`sla_half`…） | A3/A4/A5、门禁 |
| `budgets` | `a1_images_per_instance: 30`、A5 独立检索下限（总 10 次 + 四类各 1）、`file_changes_max: 25`、`new_files_max: 3`、**`dispatch: {per_us: 24, per_stage: {A1: 4, A2: 1, A3: 6, A4: 3, A5: 1, B0: 0}}`** | A1/A4/A5、Workflow、适配器（C29） |
| `evidence` | 各风险等级的最少证据数、`hard_types`、`mandatory_types`、`gap_ratio_limit: 0.3` | 适配器、A5 |
| **`limits`** | **`wf2_rework_round: 3`（唯一返工计数）、`g1_rejection: 3`、`g2_rejection: 3`、`g3_rejection: 2`、`agent_null_retry: 1`** | **Workflow、A0（§10.7）** |
| **`termination`** | **`on_rework_exceeded: terminate`（不是 `block`）、`report: ART-53`、`notify[]`、`preserve_partial: true`** | **Workflow（§14.4）** |
| `gate_sla` | G1/G2/G3 的 `days` 与 `escalate_after_days` | 门禁 |
| `change_classes` | 12 类变化的 `rerun_from` / `gates` / `semantic` | 重跑判定 |
| `artifact_header` / `spec_doc_required_fields` | 产物公共头与规范文档必填字段 | 适配器 |
| `biz_impact` | 业务关联影响：`modeling_scope`、`sensitivity_dimensions`（六维度名与判据）、`unmodeled_kinds`、`owner_required: true`、`biz_function_id_pattern` | A3 整合者、适配器（C21/C24） |
| `contract_registry` | 契约登记：`scheduler_annotations`、`data_contract_path`、`platform_snapshots[]`、`gate_stage` | A3/D5、登记门禁（§8.8.2） |
| **`acceptance`** | **AC 契约：`levels`（unit/integration/contract）、`assertion_kinds`（六值）、`automatable_required_fields[]`、`id_pattern: AC-\d{3}`、`min_assertions_per_ac: 1`** | **A2（写 AC）、A4（写映射）、A5（复核）、C25/C26/C27** |
| **`project_skills`** | **项目技能注册：`index_path`、`required: false`、`missing: evidence-gap`、`max_load_per_task: 3`、`slots[]`（八个槽位名 + 各自 `applicable_stages`）** | **A0 装配、A1–A5、适配器（§3.10）** |
| **`baseline`** | **B0：`freeze_inputs[]`（哪些产物参与冻结）、`hash_algo: sha256`、`id_pattern`、`require_g1_approved: true`** | **`baseline.mjs`、C28** |

**`missing` 的五个取值**（每个路径项必须声明，不得省略）：

| 取值 | 含义 |
| --- | --- |
| `block-creating` | 停在工作流创建阶段（`CREATED`），不得开始 A1 |
| `block-stage` | 该阶段不可执行，置 `BLOCKED` |
| `block-artifact` | 该产物不得产出，置 `BLOCKED` |
| `evidence-gap` | 结论降级，记 `evidence_gap` / `needs_runtime_confirm` 继续 |
| `fallback-skeleton` | 用内建最小骨架，并在产物 `gaps[]` 记 `template_missing` |

**四条硬规则**：

1. **没有"运行模式"这类默认值**。V6 已删除 `run_mode`，配置根里也不再保留该键；任何"这次跑松一点"的诉求只能通过 `change_tier` 表达，而 `change_tier` 有默认值 `T1` 且**降级必须人工确认**。
2. **缺文件不是"降级"，是缺陷**。适配器在第 1、2 步校验时判 fail；代码内建默认值只在该文件**缺键**时逐键回落，不整体回落。
3. **新增一个可配置项 = 加一行**；新增一个被读取的文件 = 加一行 `paths`。加一条平台能力、一条 D/I 检查项、一个项目技能槽位，都不应改任何 `.js` / `.mjs`。
4. **上限类配置只增不减，且必须有唯一定义处**。`limits` 从 8 个键收敛为 5 个：返工上限只有 `wf2_rework_round` 一个（不再按问题类型分设），因为**分设的计数器会被"换个类型再回流一次"绕过**——同一根因以 `impact_rerun` 回一次、再以 `revision_round` 回一次，每个计数器都没超限，实际已经返工两次。门禁退回计数保留独立，因为它们是**人的决定**，与 Workflow 内部返工不是同一类事件（§10.7）。

### 3.8 确定性校验适配器（实现形态与 CLI）

适配器不是 Agent，不做专业推理，不自行批准，也不改变全局流程。实现为**零 npm 依赖**的 Node 脚本（目标仓库是 Java 项目，不该为它装 `node_modules`；YAML 子集自行实现）。

```bash
# 校验某阶段（退出码 0 = 通过，1 = 有规则 FAIL，2 = 输入错误）
node .cac/lib/verify.mjs --us US-2026-001 --stage A3

# 只生成/复算覆盖矩阵（不写盘）
node .cac/lib/verify.mjs --us US-2026-001 --coverage

# 机械生成并写入 ART-43（仅 A4；保留 A4 写的 note）
node .cac/lib/verify.mjs --us US-2026-001 --stage A4 --write-coverage

# 渲染人读视图（含 ART-26 问题文档）
node .cac/lib/verify.mjs --us US-2026-001 --render ART-26
node .cac/lib/verify.mjs --us US-2026-001 --render-all

# 只读 manifest 摘要
node .cac/lib/verify.mjs --us US-2026-001 --manifest

# 列出 C01–C29 与阶段归属
node .cac/lib/verify.mjs --list-checks
```

输出 `VERIFY_SCHEMA`：`{passed, stage, checks[], failures[], pendingHuman[], coverage, stateAfterSuggested: null}`。

**三条纪律**（与 §4.6.3 一一对应）：

| 纪律 | 实现 |
| --- | --- |
| 判不了 → 不默认通过 | 进 `pendingHuman`，门禁里要求审批人逐条给结论 |
| 空集通过 → 标记 | `vacuous: true`，避免"没检查"被读成"检查通过" |
| 适配器不提状态迁移 | `stateAfterSuggested` 恒为 `null`；路由由 Workflow 的固定表决定 |

**C04/C10 是 `post_gate`**：它们需要 `approvals` 才能判，不能在阶段落盘时跑。`C12` 属于"每次迁移前全量重跑"，`C16` 只在批次模式适用，`C28` 在 B0 与 WF2 入口跑。

### 3.9 确定性取数器（A1 第一步，不是 Agent）

与校验适配器同级、同样是零依赖 Node 脚本：`.cac/lib/fetch.mjs`。它承担 A1 的**取数与固化**，把「按 US 编号取回正文与附件」从模型手里拿走。

```bash
# 本地文件源（同名目录下的文件全部作为附件）
node .cac/lib/fetch.mjs --us US-2026-001 --source docs/requirements/US-2026-001.md

# HTTP 端点源
node .cac/lib/fetch.mjs --us US-2026-001 --source https://platform.internal/api/us/US-2026-001

node .cac/lib/fetch.mjs --us US-2026-001 --source ... --dry-run   # 只报告不写盘
node .cac/lib/fetch.mjs --us US-2026-001 --source ... --force     # 内容已变，生成新版本
```

退出码：`0` 成功（含「内容未变」）、`1` 取数失败、`2` 参数或基线缺失。

**它产出什么**：`01-source/raw.md`（快照）、`01-source/assets/`（原件）、ART-10 骨架。骨架里 `source{}`、`assets[]{id,path,type,size,sha256}`、`external_refs[]` 已填好；`blocks[]`、`excluded[]`、`gaps[]` 与图片的 `parse_status` **留空待 A1 判断**，并用 `pending_agent_completion` 显式标记「本阶段未完成」。

**四条纪律**：

| 纪律 | 实现 |
| --- | --- |
| 幂等 | 内容未变不写盘、不升版本，返回 `unchanged: true` |
| 快照只读 | 内容已变且无 `--force` → 拒绝，退出码 1（自动覆盖会让「需求何时变的」消失在历史里） |
| 不猜 | 取不到/正文为空/附件下载失败 → 整体失败，**不生成空快照冒充成功** |
| 保留判断 | 重跑时 `blocks[]`/`excluded[]`/`gaps[]` 与各资产的识读字段原样保留 |

**为什么 `parse_status` 不由代码填**：代码判不出图上写了什么。编一个 `parsed` 就是伪造证据，而 C14 会把它当成「已识读」放行——这正是幻觉进入需求的主路径。

### 3.10 项目通用代码技能（`project-*`）：预留位置与加载纪律

**为什么需要**：本工作流跑在**存量**系统上。A3 判断"这个改动会影响谁"、A4 判断"这段代码在项目里应该怎么写"，都依赖一批**代码之外的知识**：公司自研 Starter 提供了什么、统一返回体长什么样、租户上下文怎么注入、分布式锁用哪个工具类、拦截器链的顺序、公共异常码表。这些知识**不在需求里，也不在业务代码的注释里**，目前只能靠模型按通用 Spring 习惯猜——这正是 `INF-03` 被标成"部分（需补）"的原因。

**本版不实现这些技能**，但把位置、契约、加载规则和降级行为全部定死，使后续填充只需写 `SKILL.md`，不动任何脚本与流程。

#### 3.10.1 目录与索引

```text
.cac/skills/
├── project-index/SKILL.md          # 索引：有哪些项目技能、各自管什么、何时加载
├── project-starter/SKILL.md        # 1. 自研 Starter 与自动装配
├── project-web/SKILL.md            # 2. Web 层约定：统一返回体 / 全局异常 / 参数校验
├── project-tenant/SKILL.md         # 3. 多租户与上下文传递
├── project-persistence/SKILL.md    # 4. 持久层：MyBatis/JPA 用法、分页、审计字段、逻辑删除
├── project-integration/SKILL.md    # 5. 集成：MQ 生产消费模板、Feign、重试与幂等
├── project-observability/SKILL.md  # 6. 可观测：日志规范、Trace、指标、审计切面
├── project-testing/SKILL.md        # 7. 测试基建：测试基类、Mock 约定、数据准备（★ 与 ART-25 对接）
└── project-conventions/SKILL.md    # 8. 编码与命名规范、包结构、错误码表
```

索引 `project-index/SKILL.md` 是唯一被 A0 无条件加载的项目技能，它回答"这个 US 应该加载哪几个"，其余按需加载。

#### 3.10.2 每个技能必须声明的元数据

```yaml
# .cac/skills/project-tenant/SKILL.md 的 frontmatter（约定格式）
name: project-tenant
description: 多租户与上下文传递：TenantContext 注入、租户拦截器顺序、跨租户查询红线
metadata:
  slot: tenant                      # 八个槽位之一，与 project_skills.slots[] 对应
  applicable_stages: [A3, A4, A5]   # 只在这些阶段允许加载
  applicable_modules: []            # 空 = 全模块适用
  priority: high                    # high | medium | low，装配时决定加载顺序
  verified_against:                # ★ 这份知识对哪个 commit 有效
    repo: order-service
    commit: 3f2a91c
    checked_at: 2026-12-10
  owner: 架构组-张工
  status: ACTIVE                    # ACTIVE | DEPRECATED | DRAFT
```

**`verified_against` 是这份技能能进流程的前提**。项目知识会随代码演进腐烂，一份没有 commit 锚点的"公司框架说明"会在半年后变成误导。加载时若 `verified_against.commit` 与 `ART-01.repository.base_commit` 相差超过配置的 `project_skills.max_commit_lag`，该技能降级为 `evidence-gap`，不得作为 `static_analysis` 证据的替代。

#### 3.10.3 加载纪律（四条）

| # | 纪律 | 理由 |
| --- | --- | --- |
| 1 | **按槽位加载，不按目录扫描** | 目录里有二十个技能时，让模型"自己挑"等于随机加载；槽位由 US 的模块与变更类型决定 |
| 2 | **每个任务最多加载 3 个**（`max_load_per_task`） | 上下文有限，且技能正文越长越容易被忽略；超出的按 `priority` 截断并在 `STAGE_SCHEMA` 记 `skills_skipped[]` |
| 3 | **技能只提供"项目怎么做"，不提供"这次该怎么做"** | 技能里出现具体 US 的结论即判失效（避免把技能写成第二份设计） |
| 4 | **A5 可加载但不得据以复用 A4 的结论** | A5 用技能判断"设计是否符合项目惯例"，这是独立的第二意见，不是引用 |

#### 3.10.4 缺失时的降级（`missing: evidence-gap`）

技能未建设不是阻断项，但**必须留痕**，否则"按通用习惯设计"会被读成"符合项目惯例"：

| 阶段 | 技能缺失时的行为 |
| --- | --- |
| A3 | 相关触点照常产出，但 `evidence.type` 不得写 `configuration_proven`；公共封装相关结论标 `evidence_gap` |
| A4 | 只能按通用 Spring 习惯设计；`compatibility.deviations[]` 里"复用公共封装"的结论必须改为"待确认"，并在 `checklist` 中把对应项置 `not_applicable` 且写理由 |
| A5 | L5（SaaS 与检查项）层增加一条固定问题：`project_skill_missing`，作为非阻断问题记录 |
| 门禁 | G3 的 `notes` 必须出现"本次未加载 N 个项目技能，公共封装一致性未机械核对" |

**这条降级链的意义**：它把"我们还没有项目知识"从**隐形的质量风险**变成**显式的交付限制**，与 P12（盲区必须可见）一致。


---

## 4. 通用规则层

### 4.1 规则的三种判定强度与时点

不是所有规则都能机器判。每条规则标注判定强度：

| 强度 | 含义 | 执行者 | 未通过时 |
| --- | --- | --- | --- |
| **A（自动）** | 字段存在性、集合包含、相等比较、ID 闭合 | 适配器 | 直接 FAIL，阻断推进 |
| **B（半自动）** | 需要读取代码/文档内容做模式匹配 | 适配器做正则/结构解析；语义问题交 A5 | FAIL 并列出待人工确认项 |
| **C（人工）** | 需要业务判断（如"这个影响是否成立"） | 门禁审批人 | 必须显式给结论，不给不允许推进 |

**判定时点**：`pre_gate`（进入门禁前判定）与 `post_gate`（门禁结论写入后判定）。

### 4.2 C 规则总表

**C01–C16 原样沿用仓库 `gates-and-checks.md` 的编号与语义**（不得改义，改义会造成同一编号两套含义，正是 V3 的错误）。C17–C24 为业务侧新增，**C25–C28 为 V6 新增**（AC 契约、问题文档闭环、基线冻结），**C29 为编排收紧新增**（派发合规），编号接续。

| ID | 规则 | 强度 | 时点 | 阶段 | 失败含义 |
| --- | --- | --- | --- | --- | --- |
| C01 | 每条非 `rejected` 规则都被某个 `acceptance_criteria[].rule_ids` 覆盖 | A | pre_gate | A2 | 需求无法验收 |
| C02 | 不存在「`inferred` + `confirmation_required=true` + `decision_status=confirmed`」；推断转 confirmed 必须有 DEC 或 `human` 来源 | A | pre_gate | A2 | 推断被当成需求 |
| C03 | 每个 `impact_type=mandatory` 的 `rule_refs` 或 `acceptance_refs` 至少一个指向存在的 A2 条目 | A | pre_gate | A3 | 触点无需求依据 |
| C04 | 存在 BLOCKER/HIGH 时 G2 已完成 | A | **post_gate** | A3 | 高风险未确认 |
| C05 | 每个 mandatory 触点都出现在某个 `designs[].impact_refs`，且出现在某个 `file_changes[].impact_refs` | A | pre_gate | A4 | 必改项无落点 |
| C06 | 每个 `DESIGN` 至少被一个 ADR 的 `references[]` 覆盖；`migration.required=true` 时必须存在 ADR | A | pre_gate | A4 | 决策不可解释 |
| C07 | 存在契约类触点时 `compatibility.required=true`、`strategy` 非空、`contracts[]` 覆盖这些触点 | A | pre_gate | A4 | 契约无兼容策略 |
| C08 | A5 结论非 `FAIL` 且无 `status=open` 的 `blocking` 问题 | A | pre_gate | A5 | 评审未通过 |
| C09 | A2–A5 的 `*_ref` 与当前上游版本一致；`*_text` 类重渲染可豁免 | A | pre_gate | A2–A5 | 版本串味 |
| C10 | 关键人工修改后，对应门禁已重新确认，且 `decided_at` 晚于修改时间 | A | **post_gate** | 门禁 | 人工改动未复核 |
| C11 | 每个 DESIGN 的 impact 引用有效且可回溯到规则；每个文件变更都挂 DESIGN 与 IMPACT | A | pre_gate | A4 | 无依据设计 |
| C12 | 所有产物 `baseline_id` 一致；环境基线有效（§3.3 的单一定义） | A | pre_gate | 全阶段 | 基线失效 |
| C13 | ART-10 每个内容块有 `scope`；`frontend`/`out_of_scope` 在 `excluded[]` 给理由；图片独有信息（接口/字段/枚举/错误码）已单独成块 | B | pre_gate | A1 | 内容被静默丢弃 |
| C14 | ART-10 的 `source` 含 `source_url`/`fetched_at`/`content_hash` 且快照文件存在；每个 `assets[]` 的 `path` 存在非空；`type=image` 的 `parse_status` ∈ 四态并带 `text`/`description`/`confidence`；非 `parsed` 时 `missing_parts` 非空且已登记 `gap` | A | pre_gate | A1 | 来源不可追溯 |
| C15 | 适用当前阶段的检查项全部有结论；`not_applicable` 均有理由 | A | pre_gate | A1–A5 | 检查项漏执行 |
| C16 | 批次模式下触点重叠的 US 均已在 `ART-04` 登记并以 `depends_on` 或 `conflicts_with` 处理 | A | pre_gate | A3 | 跨 US 冲突未登记 |
| C17 | 覆盖矩阵 `ART-43` 的每一行可复算：`ref_id` 存在于上游、`design_id` 存在于 `ART-40.designs[]`、`section` 与 `designs[].section` 一致；`status=Missing` 的行必须有 `note` | A | pre_gate | A4 | 覆盖矩阵是自述 |
| ~~C18~~ | **已退役**：视图不再参与判定，无可对账字段（§3.6.2）。编号保留不复用 | — | — | — | — |
| C19 | 引用文档 `status=ACTIVE`；`applicable_modules` 与本 US 模块交集非空（§3.2） | A | pre_gate | A2/A4 | 引用过期规范 |
| C20 | 迁移与回滚成对：`migration.required=true` 时 `migration.rollback` 非空且 `rollback.data_rollback` 非空；DDL 含不可逆操作时必须有人工签署的 `risk_acceptance` | B | pre_gate | A4 | 迁移不可回滚 |
| C21 | 六维度敏感性裁决已逐点完成：每个 `mandatory` 触点的 `sensitivity` 六维度全部有布尔值；`false` 的每维度必须有 `insensitive_reason`；`verdict=unknown` 必须挂 `evidence_gap` | A | pre_gate | A3 | 敏感性漏判被当成"不敏感" |
| C22 | 外部 actor 已登记且与平台快照核对：每条含 `kind`/`reference`/`owner`/`freq`/`evidence_type`；`contract_declared` 的必须有 `verified=true` 与 `snapshot_ref`；`external_coverage.complete=false` 时必须在 `unmodeled[]` 有对应条目 | A | pre_gate | A3 | 外部依赖是自述，未与平台核对 |
| C23 | 数据契约已登记且口径唯一：被变更触及语义的 `表.字段` 必须在 `data_contracts[]` 存在；`contract=external` 且语义改变时必须有 `change_policy=add_only` 的替代方案或 `semantic_change_waiver`；同一字段不得存在两个冲突的 `semantic` 声明 | A | pre_gate | A3 | 同一字段两套口径同时写 |
| C24 | 未建模影响源已显式暴露：`unmodeled[]` 必须存在（允许为空数组）；每条含 `kind`/`what`/`why_unavailable`/`impact_if_wrong`；非空时视图首屏与 G2 审批页必须渲染该行 | A | pre_gate | A3 | 盲区被"看起来很完整的清单"掩盖 |
| **C25** | **AC→测试落点闭合（TDD 门）**：① 每条 `automatable=true` 的 AC 至少被一个 `file_changes[kind=test].ac_refs` 覆盖；② 每个 `ac_test_mapping[]` 条目的 `ac_id` 存在于 `ART-25`；③ 同一 `DESIGN` 下，覆盖其 AC 的测试文件变更的 `seq` **必须小于**该设计的首个 `kind=production` 变更的 `seq`（先写测试后写实现）；④ `coverage=partial/none` 必须有 `note` | A | pre_gate | A4 | 测试落点缺失，或实现先于测试（TDD 名存实亡） |
| **C26** | **AC 可测试性**：每条 AC 有 `title`、`rule_ids` 非空、`preconditions[]` 非空、`steps[]` 非空、`then[]` 非空；`then[]` 每项有 `assertion_kind`（六值）与 `expected`；`automatable=true` 时 `test_hint{class,method,framework}` 齐全；`automatable=false` 时 `non_automatable_reason` 与 `manual_verification` 齐全；`level` ∈ 三值 | A | pre_gate | A2 | AC 写成了"正确处理了"，无法翻译成断言 |
| **C27** | **问题文档闭环**：`ART-26` 中 `blocking=true` 的条目全部有对应答复（`ART-00.answers[]` 中存在 `q_id` 匹配且 `answer` 非空）；每个答复有 `answered_by` 与 `answered_at`；非阻断项未答复时必须在 `deferred[]` 登记责任人与期限 | A | pre_gate | G1 | 带着未答的阻断问题进入审批 |
| **C28** | **需求基线冻结一致**：`ART-05` 存在且 `passed=true`；`baseline_id` 在 `ART-20/ART-25` 与 `ART-05` 中一致；`ART-05.inputs[].content_hash` 与磁盘实算值逐一相等；`ART-05.g1_approval_hash` 与 `approvals.G1` 的 `prev_approval_hash` 衔接 | A | pre_gate | **B0 / WF2 入口** | 基线被绕过或输入被改动后仍继续消费 |
| **C29** | **派发合规**：① `ART-00.dispatches[]` 每条 `role` ∈ `{A1,A2,A3,A4,A5}`；② `purpose=merge` 的条目其 `role` ∈ `{A3,A4}`；③ 各阶段实例数 ≤ `budgets.dispatch.per_stage`；④ 单 US 总数 ≤ `per_us`；⑤ `dispatches[]` 非空（空集通过必须标记）；⑥ 超预算的必须能在 `degradations[]` 找到 `instance_merged` / `budget_trimmed` | A | pre_gate | 全阶段 | 派发了不该派的角色，或超预算而无留痕（§2.11.5） |

**C21–C24 的引入理由**：C01–C20 全部围绕"需求→代码→设计"的**代码侧**链条，无法约束业务侧与外部依赖。业务侧的失败模式不是"引用错"，而是"没有这份数据"——它无法用引用闭合校验发现，只能用"必须显式存在、必须与平台快照核对、缺口必须暴露"这三类断言兜住。

**C25–C28 的引入理由**：

- **C25/C26** 把"验收标准可测"从形容词变成字段。V5 的 AC 只有 `expected: "接口返回 400，错误码 BALANCE_NOT_ENOUGH"` 这样一句自然语言，生成 UT 时仍要靠模型再理解一遍——这正是幻觉进入测试的主路径。V6 要求 `then[]` 带 `assertion_kind`，`test_hint` 带类名方法名，**生成器不需要理解业务语义就能产出骨架**。
- **C27** 是 §2.5 停点收缩的必要配套。既然不让 A1/A2 中途停下来问人，就必须有一道机械检查保证"问题确实被问了、确实被答了"。否则停点收缩会变成"问题被跳过"。
- **C28** 是 B0 存在的意义。没有它，B0 只是一个写文件的步骤；有了它，"基线不可变"从约定变成哈希事实。

**C29 的引入理由**：它约束的对象不是产物，是**流程自己的行为**。C01–C28 全部在检查"产物对不对"，没有一条在检查"流程是不是花了不该花的成本"。V5 把这件事写在反模式表里（"Workflow 理解业务后自行合并冲突"），但反模式表既不可执行也不被检查——**一条不可检查的纪律，等于一条不存在的规则**。C29 把 `role`、实例数、降级留痕三项都做成字段，于是"控制派发"从倡议变成闸门。

### 4.3 规则的可执行断言

每条规则不能只写"应该怎样"，必须能写成断言。以四条最容易写虚的为例：

**C05（必改项无落点）**

```text
for impact in ART-30.impacts where impact.impact_type == "mandatory":
    assert exists d in ART-40.designs where impact.id in d.impact_refs
    assert exists f in ART-40.file_changes where impact.id in f.impact_refs
```

**C17（覆盖矩阵可复算）**

```text
for row in ART-43.rows:
    assert row.ref_id in (ART-20.rules + ART-25.acceptance_criteria + ART-30.impacts)
    assert row.design_id in ART-40.designs
    if row.status == "Missing": assert row.note 非空
```

**C25（AC→测试落点 + TDD 顺序）**

```text
for ac in ART-25.acceptance_criteria where ac.automatable == true:
    assert exists f in ART-40.file_changes
           where f.kind == "test" and ac.id in f.ac_refs
for m in ART-40.ac_test_mapping:
    assert m.ac_id in ART-25.acceptance_criteria
    if m.coverage in ("partial","none"): assert m.note 非空
for d in ART-40.designs:
    test_seq = min(f.seq for f in ART-40.file_changes
                   where f.kind == "test" and d.id in f.design_refs)
    prod_seq = min(f.seq for f in ART-40.file_changes
                   where f.kind == "production" and d.id in f.design_refs)
    if test_seq exists and prod_seq exists: assert test_seq < prod_seq
```

**C28（基线冻结一致）**

```text
assert ART-05 exists and ART-05.passed == true
assert ART-05.baseline_id == ART-20.artifact.baseline_id == ART-25.artifact.baseline_id
for i in ART-05.inputs:
    assert i.content_hash == sha256(normalize(read(i.path)))
assert ART-05.g1_approval_hash == ART-00.approvals.G1.prev_approval_hash
```

**无法判定时怎么办**：

1. 字段缺失 → 判 FAIL，报"字段缺失"，不猜。
2. 字段存在但内容无法自动理解 → 降级为强度 C，列进"待人工确认清单"，**在门禁里显式要求审批人逐条给结论**。
3. 数据集为空（例如没有任何 mandatory 触点）→ 判 **PASS 但记 `vacuous: true`**，并在报告中标注"空集通过"，避免"没有检查"被误读为"检查通过"。

### 4.4 风险等级：从自然语言到稳定 ID

判定输入只允许是"字段为真"或"集合非空"，不允许模型打分。

| ID | 等级 | 命中条件（全部为可判定的字段谓词） |
| --- | --- | --- |
| RSK-01 | BLOCKER | 触点命中 `tenant_context_paths`，且该文件同时命中 `data_read_write_paths` 的写路径 |
| RSK-02 | BLOCKER | `file_changes[].operation=delete` 作用于数据表/字段/对外接口；或 DDL 含 `DROP`/`TRUNCATE` |
| RSK-03 | BLOCKER | 触点命中 `permission_checkpoints`，且变更移除了校验注解/条件 |
| RSK-04 | BLOCKER | 变更文件所属模块 ∈ `billing_modules`（基线配置），且触及金额/账务字段 |
| RSK-05 | HIGH | 数据写路径变更（`data_read_write_paths` 中 `write=true` 的路径被修改） |
| RSK-06 | HIGH | 权限点新增/删除/改名（`permission_checkpoints` 集合变化） |
| RSK-07 | HIGH | 契约类触点（C07 的同一集合）发生变化 |
| RSK-08 | HIGH | 动态配置（`feature_flags` / `config_references`）控制主流程分支 |
| RSK-09 | HIGH | 命中 `special_tenant_logic` 且变更影响该分支 |
| RSK-10 | MEDIUM | 间接依赖 / Job / 缓存 / 只读表 / 异步链路 |
| RSK-11 | LOW | 边缘引用 / 仅日志监控 |
| RSK-12 | INFO | 仅参考，不产生变更 |
| RSK-13 | BLOCKER | 变更字段 `contract=external`，且 `sensitivity.precision`/`value_domain`/`historical_data` 任一为真 |
| RSK-14 | HIGH | 变更接口存在调度类消费方（`external_actors[].kind=scheduler`），且该消费方 `idempotent=false` |
| RSK-15 | HIGH | 变更字段存在 binlog 观测到但未登记的写入账号 |
| RSK-16 | HIGH | 变更字段参与对账规则（`data_contracts[].reconciliation=true`），或该表存在对账作业 |

**计算规则（确定性）**：

```text
risk(impact) = max_level( { RSK-i | 该 impact 命中 RSK-i } )，无命中则 MEDIUM，不许更低
risk(us)     = max_level( 所有 impact 的 risk )
```

`risk_rule_hits` 字段**只允许写 `RSK-NN`**，不允许写中文标签。写标签即 FAIL（无法比对）。

**RSK-13 为何是 BLOCKER**：`contract=external` 且语义改变，意味着"同一字段两套口径同时写"。这不是"可能出问题"，而是"必然静默污染且历史数据无法区分"——后果不可回滚。正确处置是拦住，让它走**新增字段**而不是改原字段。

### 4.5 证据模型

#### 4.5.1 八种类型与使用约束

| 类型 | 含义 | 可用于 mandatory | 额外要求 |
| --- | --- | --- | --- |
| `graph_proven` | 图谱查询命中 | ✅ | 必须带 `graph_version` + `commit`，且被静态代码复核过 |
| `static_analysis` | 直接读代码/配置得出 | ✅ | 必须给 `file:line` |
| `runtime_proven` | 运行时观测 | ✅ | 必须给 `runtime:<source>` 与时间窗 |
| `configuration_proven` | 配置项/开关取值 | ✅ | 必须给配置键与来源环境 |
| `git_history` | 历史提交 | ❌ | 只能作辅证 |
| `heuristic` | 模式推断 | ❌ | **必须写推断链**（从什么现象推出什么结论，缺一步即无效） |
| `needs_runtime_confirm` | 静态无法确认 | ❌ | 必须同时存在 `evidence_gap` 四要素 |
| `contract_declared` | 注解或契约文件声明 | ❌ **单独不可** | 必填 `reference` + `registry_id` + `verified`；**必须与 `configuration_proven` 配对**才可支撑 mandatory |

**`contract_declared` 为什么不能单独支撑 `mandatory`**：它是"自己声明自己"。注解说"这个接口由 TASK_ORDER_DAILY 调度"，与平台清单里真有这个任务、路径一致、频率一致，是**两个不同的证据**。只有后者能证明声明为真。若允许它单独成立，§8.8.2 门禁的方向 1（代码有注解 → 平台无任务）永远不会被发现。

#### 4.5.2 evidence_gap 四要素（缺一即无效）

```yaml
gap_id: GAP-007
what: "退款失败后是否回滚库存"
why_static_insufficient: "库存扣减在 MQ 消费端，静态无法确定消费失败是否重试"
would_mislead: "若不回滚而设计成幂等重试，会造成库存少扣"
how_to_fill: "查预发环境 refund-fail 主题的消费日志，或由业务确认"
owner: 张工
due: 2026-12-01
```

#### 4.5.3 覆盖要求

| 风险 | 最少证据数 | 其中必须包含 |
| --- | --- | --- |
| BLOCKER | ≥2 | ≥1 条 `static_analysis` 或 `runtime_proven` |
| HIGH | ≥2 | 同上 |
| MEDIUM | ≥1 | 任意可复核类型 |
| 契约变更 | 生产方 + 消费方各 ≥1 | 两侧都要有 |
| 外部 actor（`kind=scheduler`） | ≥2 | ≥1 条 `configuration_proven`（平台快照核对） |
| 外部 actor（`integration`/`manual_dba`/`external_system`） | ≥1 | 有观测证据时为 `runtime_proven`/`configuration_proven`；仅有登记时为 `contract_declared` + `verified=false`，且 `impact_type` 不得为 `mandatory` |

### 4.6 规则执行与记录

#### 4.6.1 执行者

- **适配器**执行 A/B 强度规则，Workflow 收集结果并通过 A0 的操作入口写入 `00-workflow/workflow-report.md` 的 `checks[]`，每条 `{id, passed, evidence, note}`。
- **专业自检不能替代独立校验**。A1–A5 可以在自己的产物里写 `self_check`，但只有适配器结果计入机械 C 规则，A5 的独立检索负责语义复核。这条是防"自批"的关键。
- **C 强度（人工）**由门禁审批人给结论，A0 取得实名、明确决定后写进 `approvals`。

#### 4.6.2 执行时机

| 时机 | 跑哪些 |
| --- | --- |
| 阶段产物落盘后 | 该阶段的 `pre_gate` 规则 + `SRC-HASH` 自检 |
| 门禁通过后 | `post_gate` 规则（C04/C10） |
| **B0 与 WF2 入口** | **C28 + C12 + C09**（基线一致性与版本对齐） |
| 状态迁移前 | 全量重跑适用子集（防"上次通过了这次不算"） |

按阶段归集：A1→C13/C14；A2→C01/C02/C19/C26；**G1→C27**；**B0→C28**；A3→C03/C21/C22/C23/C24；A4→C05/C06/C07/C11/C15/C17/C20/**C25**；A5→C08/C09/C12/C15；**全阶段→C29（每次派发后与每阶段末各跑一次）**。

#### 4.6.3 无法判定时的三条纪律

1. **不得默认通过**。脚本做不到就转人工，人工不给结论就停在原地。
2. **不得用"看起来没问题"代替判定**。判断不了就写"无法判定"，不要写 PASS。
3. **空集通过要标记**（§4.3 第 3 条）。

#### 4.6.4 本期与三期的能力差

| 规则 | 本期执行方式 | 三期 |
| --- | --- | --- |
| C01–C04, C06–C09, C11–C12, C14–C19, C21–C29 | 适配器读 YAML 逐条断言 | CI 里用 JSON Schema + 脚本，脱离 LLM |
| C05, C13, C20 | 适配器 + 正则/结构匹配 | 静态分析器 |
| C10 | 比对 `human_edits[]` 时间戳与 `approvals[].decided_at` | 同左（已经是机械判定） |
| 语义级"结论是否成立" | A5 抽样 | 语义校验器（INF-05） |

---

## 5. A1 需求获取

### 5.1 职责与边界：取数归代码，判断归 A1

A1 阶段实际上是**两个步骤**，边界必须分清——否则会用模型去做 IO 的活：

| 步骤 | 谁做 | 做什么 | 为什么是这个分工 |
| --- | --- | --- | --- |
| **① 取数与固化** | **代码**（`fetch.mjs`） | 按 US 编号取回正文与附件、写 `raw.md`、下载 `assets/`、算哈希、按文件名排序分配 `ASSET-NNN`、产出 ART-10 骨架 | 没有判断成分，是纯 IO。**同样输入必须得到同样的快照与同样的哈希**——模型做不到这个确定性 |
| **② 识读与归属** | **A1 子代理** | 逐张读图产出识读卡、`text`/`description` 分离、提取 `backend_signals`、划分内容块判 `scope`、登记缺口 | 需要理解与判断，代码做不到 |

**A1 子代理不做取数**：它读 `fetch.mjs` 已落盘的产物，只补判断字段。骨架里用 `pending_agent_completion` 显式标记「本阶段未完成」，A1 补齐后删除该字段。

| 做（判断） | 不做 |
| --- | --- |
| 逐张识读图片，产出识读卡 | 取回/重下载 US 正文与附件（代码已做） |
| 划分内容块并判定前后端归属 | 改写快照与 assets（**只读**） |
| 登记获取缺口 `GAP-NNN` | 解释业务规则（那是 A2） |
| 提取图内后端信号 | 判断技术影响（那是 A3） |
| **把所有疑问写进 `gaps[]` / `scope=unknown`** | **停下来问人**（V6 禁止，§2.5） |

**为什么取数必须是代码**，四条实测理由：

| 交给模型 | 交给代码 |
| --- | --- |
| 同一个 US 两次运行可能得到不同 asset 编号 | 按文件名排序分配，必然一致 |
| 可能漏下载某附件，C14 只能事后发现「文件不存在」 | 每个附件逐个校验，任一失败即整体失败 |
| `fetched_at` 语义可能漂移 | 统一为一次取数的实际时刻 |
| 重跑可能抹掉已做的识图成果 | 判断字段原样保留 |

**上下文白名单**：A1 只能读 US 标识、`cac-requirement-fetch` 技能契约、`ART-01`、L0/L1 平台与产品边界、`01-source/` 下 `fetch.mjs` 已产出的快照与骨架。**禁止读代码、禁止读历史设计文档**，不得把代码现状当需求。

### 5.2 产物

| 产物 | 文件 | 内容 |
| --- | --- | --- |
| **ART-10**（唯一事实源） | `01-source/source-package.yaml` | 来源元数据、内容块、附件索引、缺口、`backend_scope` 段（固定 10 章，见 §5.6） |
| ART-11（视图） | `01-source/backend-scope.md` | 由 `--render ART-11` 从 ART-10 生成，**不手工写** |
| 快照 | `01-source/raw.md` | US 原文逐字快照，**只读** |
| 附件 | `01-source/assets/` | 图片与文件原件，**只读** |

bundle：`A1-001`，每次重新获取版本 +1。**一个 bundle 只有一个文件**——后端范围与快照元数据同写 `source-package.yaml`，A1 一次落盘即可。

### 5.3 多模态图片识读协议

存量 SaaS 的需求文档里，**接口、字段、枚举、错误码经常只画在图上**。漏读一张图，后面五个阶段全部建立在残缺需求上，且没有任何规则能发现。所以图片不是"附件"，是**第一等需求来源**。

#### 5.3.1 识读方式

- **一次一张**。不要一次看多张再回忆，模型对多图细节的保留会显著下降。
- **长图分区重读**。原型长图切分成上/中/下三段分别读，每段单独产出识读卡。
- **读完立刻落盘**。识读卡写进 `source-package.yaml` 后再读下一张；不要把十张图的结论攒在上下文里最后一起写。

#### 5.3.2 识读卡字段（每张图一条）

```yaml
- id: ASSET-001
  path: 01-source/assets/refund-dialog.png
  type: image
  original_name: 退款弹窗.png
  kind: prototype          # prototype | flow | table | screenshot | error_page | other
  parse_status: parsed     # parsed | partial | unreadable | unsupported
  text: |
    【逐字照录】
    退款金额 [输入框] 退款渠道 [下拉：原路退回 / 退回余额]
    按钮：确认退款 / 取消
  description: |
    退款申请弹窗。确认后提交退款请求。渠道为"退回余额"时金额不得超过账户余额。
  backend_signals:
    - "POST /api/refund/apply"
    - "refundAmount"
    - "refundChannel=ORIGINAL|BALANCE"
  related_blocks: [BLK-003]
  confidence: high         # high | medium | low
  missing_parts: []        # 非 parsed 时必填
```

#### 5.3.3 `text` 与 `description` 必须分开

| 字段 | 是什么 | 反例 |
| --- | --- | --- |
| `text` | **逐字照录**图上的文字，不改写、不概括、不补全 | ❌ 写"退款相关字段" |
| `description` | **客观描述**图的结构与可见关系，允许概括，但不许推断业务意图 | ❌ 写"用户想退款所以需要退款接口" |

分开的理由：`text` 是可核对的原文，`description` 是理解。混在一起，事后无法判断"这句话是图上写的还是模型想的"——而这正是幻觉进入需求的主路径。

#### 5.3.4 `parse_status` 四态与处置

| 状态 | 含义 | 必须做的事 |
| --- | --- | --- |
| `parsed` | 图内信息完整读出 | — |
| `partial` | 部分信息读出（模糊、遮挡、切边） | `missing_parts` 逐条列出缺什么，并登记 `GAP`，**继续** |
| `unreadable` | 完全无法识别 | 登记 `GAP`；相关块 `scope=unknown`，**继续** |
| `unsupported` | 格式不支持（如 CAD、加密 PDF） | 同上 |

**V6 的变化**：V5 在 `unreadable` 且"影响后端判断"时要求 `BLOCKED` 等人；V6 一律**继续**并落盘，把问题交给 G1（§2.5.1）。判据是：读不出图不等于不能分析，缺的那块标 `unknown` 后，A2 会为它生成 `OQ`，A3 会在 `unmodeled[]` 里登记"业务语义未建模"，整条链仍然可走且**缺口可见**。

`confidence` 三级（`high`/`medium`/`low`）必须给：`low` 的识读卡内容**不得被 A2 直接作为 `explicit` 来源**，只能作 `inferred` 并 `confirmation_required=true`。

#### 5.3.5 图内后端信号必须单独成块（C13 的核心）

一张图即使整体是"前端原型"，只要里面有接口路径、字段名、枚举值、错误码、状态机流转，**这些信息必须单独成为内容块并归 `backend`**。

**反例**：一张"退款弹窗"原型图，判为"前端原型"，整图归 `frontend`，于是 `POST /api/refund/apply`、`refundChannel` 的枚举值全部丢失。后续 A2 不知道有这两个渠道，A3 找不到退款服务，A4 设计出的接口与既有契约不一致。

#### 5.3.6 图片预算与分批

单个 A1 实例一次调用读图上限 **30 张**。超过则按"正文直接引用 → 流程图/原型/表格 → 装饰图"排序，由 **WF1** 按不重叠的附件集合拆分任务，**并行实例数 ≤4（`budgets.dispatch.per_stage.A1`）**；超过 120 张时不再拆新实例，改为**分批串行**（同一实例跑完一批再跑下一批），剩余未读图片必须登记 `GAP`。A1 不能自行续派，也不能声称"下一轮再读"。每个实例立即落盘自己负责的识读卡，WF1 检查任务是否覆盖全部附件、收集结果并交 A1 做必要的专业归并。未完成集合必须登记 `GAP`，**不得因超预算整体跳过**。

### 5.4 内容块与前后端范围

#### 5.4.1 内容块

```yaml
blocks:
  - id: BLK-001
    title: 退款申请入口
    location: "正文 §2.1 / 图 ASSET-001"
    scope: backend
    reason: null
  - id: BLK-002
    title: 退款弹窗交互样式
    location: "图 ASSET-001"
    scope: frontend
    reason: "纯视觉与交互，无接口/字段信息；接口信息已单独成 BLK-003"
```

`scope` 五值：

| 值 | 含义 | 要求 |
| --- | --- | --- |
| `backend` | 后端需实现或改变 | 进入后端范围清单 |
| `shared` | 前后端共同约定（接口、字段、错误码） | 进入后端范围清单，并在 A2 产出契约类规则 |
| `frontend` | 纯前端 | **必须在 `excluded[]` 给理由** |
| `out_of_scope` | 本期不做 | 必须在 `excluded[]` 给理由 |
| `unknown` | 判不了 | **必须有 `GAP`**，并**自动生成一条 `OQ`**（§5.5） |

#### 5.4.2 排除项

```yaml
excluded:
  - block_id: BLK-002
    category: frontend
    reason: "纯视觉交互；ASSET-001 中的接口与字段已单独成 BLK-003/BLK-004"
```

**判据**：一条块被排除，必须能回答"为什么不影响后端"。答不上来就不是 frontend，是 `unknown`。

### 5.5 缺口登记与问题传递

```yaml
gaps:
  - id: GAP-003
    block_id: BLK-007
    type: missing_asset      # missing_asset | unreadable_image | ambiguous_text | missing_link | external_ref_unreachable
    impact: "无法确认退款失败是否需回滚库存，影响后端事务边界设计"
    action: "请产品补充失败场景流程图，或由业务在 A2 确认"
    blocking: true           # 是否阻断 G1（不是阻断 WF1）
    renders_to: Q-001        # 渲染进 ART-26 的问题编号，由适配器分配
```

**V6 的关键区别**：`gaps[].blocking` 的语义从"阻断 Workflow 推进"改为"**阻断 G1 通过**"。A1 落盘后立即继续，`blocking: true` 的缺口由适配器渲染成 `ART-26` 的第一节，由人在 G1 回答。

**`scope=unknown` 的自动传递**：A1 落盘后，适配器为每个 `scope=unknown` 的块生成一条 `OQ`（`raised_from: BLK-NNN`、`blocking: true`、`suggested_options` 含"归后端/归前端/本期不做"三选一）。**这条由代码生成，不由 A2 判断**——因为"这块该谁做"是人要回答的问题，不是 A2 要推断的问题。

### 5.6 `backend_scope` 的固定 10 章（原 ART-11）

1. 需求来源
2. 快照信息
3. 内容结构与归属
4. 后端范围清单
5. 共用约定（接口/字段/错误码的跨块约定）
6. 前端范围（仅背景，不展开）
7. 剔除项与理由
8. 外部参考摘要
9. 附件与图片解析（识读卡汇总）
10. 获取缺口与建议

### 5.7 A1 的退出条件

- [ ] `ART-10` 存在且为 `draft` 以上（ART-11 是视图，不作退出条件）
- [ ] `source{url, fetched_at, content_hash}` 非空，快照文件存在（C14）
- [ ] 每个 `blocks[].scope` 有值；`frontend`/`out_of_scope` 在 `excluded[]` 有理由（C13）
- [ ] 每张图的 `parse_status` ∈ 四态；非 `parsed` 有 `missing_parts` 且已登记 `GAP`（C14）
- [ ] 内容块覆盖全部正文段落（无孤儿段落）
- [ ] **每个 `scope=unknown` 的块都已有对应 `OQ`**（不是"没有 unknown"，而是"unknown 都有主"）
- [ ] **`gaps[].blocking` 已逐条标注**（决定 G1 能否通过，不影响 A1 退出）

A1 **不设人工门禁，也不设人工停点**。G1 在 A2 之后（因为要审批的是"结构化需求 + 验收标准"，不是"原文快照"）。

---

## 6. A2 需求结构化与 AC 契约

### 6.1 职责与边界

| 做 | 不做 |
| --- | --- |
| 把内容块转成业务规则 `R-NNN` | 评估代码影响（A3） |
| **写验收标准 `AC-NNN` 并保证可断言** | 设计实现方案（A4） |
| 标注规则来源与置信度 | 改 A1 的快照与归属 |
| 记录存量行为 `baseline_behavior[]` | 把代码现状当需求 |
| 产出待确认问题 `OQ-NNN` 与决策 `DEC-NNN` | 自行确认推断项 |
| **把所有不确定项落盘成 `OQ`/`CONFLICT`/`deferred`** | **停下来问人**（V6 禁止） |

**上下文白名单**：`ART-10`（含 `backend_scope`）、`ART-01`、适用的 `ACTIVE` 规范（≤5 份）、命中的 `project-*` 技能（≤3 个）、≤20 个能力节点。**禁止大范围读源码**，禁止读 A3 及之后的产物。

### 6.2 产物

| 产物 | 文件 | 内容 |
| --- | --- | --- |
| **ART-20**（事实源） | `02-requirement/requirement-package.yaml` | 规则、决策 `decisions[]` / `deferred[]`、OQ、冲突、术语校验、存量行为 |
| **ART-25**（事实源，**独立**） | `02-requirement/acceptance-criteria.yaml` | **全部 AC，按 TDD 契约格式（§6.5）** |
| ART-21（视图） | `02-requirement/requirement-clarification.md` | 由 `--render ART-21` 生成，**不手工写** |
| ART-26（视图，**新增**） | `02-requirement/open-questions.md` | 由 `--render ART-26` 生成的问题文档，**不手工写**（§2.5.2） |

**ART-25 为什么必须独立成文件**（这是 V6 最重要的一条产物决策）：

| 理由 | 说明 |
| --- | --- |
| **有独立读者** | 后续 UT 生成器、CI、A4 的测试映射、A5 的 AC 复核**都只需要 AC，不需要规则与决策**。混在 ART-20 里，生成器要么读一份带大量无关字段的大文件，要么自己裁剪——裁剪逻辑又是一处新的口径 |
| **有独立生命周期** | AC 的版本节奏与规则不同：规则变更往往不改 AC，AC 变更（补一个边界条件）往往不改规则。同一文件会逼出"为了改一条 AC 而升整包版本" |
| **是 TDD 的输入契约** | TDD 的起点是"可执行的期望"，不是"业务描述"。`then[]` + `assertion_kind` + `test_hint` 是一份**生成器可直接消费的中间表示**，它与 `rules[].description` 的字段形状完全不同 |
| **可被机械校验** | C25/C26 只读 ART-25 与 ART-40，不读 ART-20；校验器因此可以独立演进 |

**代价（诚实记账）**：AC 与规则之间多了一层 `rule_ids` 引用，A2 必须两边同时维护。缓解手段是 C01（每条规则必须被某个 AC 覆盖）与 C26（每条 AC 必须有 `rule_ids`），两个方向都闭合，缺一边就 FAIL。

### 6.3 规则字段

```yaml
rules:
  - id: R-004
    description: "退款渠道为退回余额时，退款金额不得超过账户可用余额"
    source:
      type: explicit            # explicit|specification|existing|inferred|unknown|human
      reference: "ASSET-001 text / BLK-004"
    confidence: high
    behavior_change: YES        # YES|NO|UNKNOWN
    confirmation_required: false
    decision_status: confirmed
    category: billing           # functional|data|api|permission|tenant|billing|non_functional|compatibility
    risk: HIGH
    source_block: BLK-004
    ac_refs: [AC-004]           # 反向引用，便于 C01 复算
```

**五条硬规则**：

1. **`source.type=existing` 只能用于"现状如此、本次不改"**，`behavior_change` 必须为 `NO`。代码现状不得直接转成需求。
2. **`inferred` + `confirmation_required=true` 不得为 `confirmed`**（C02）。推断要变成需求，必须有 `DEC` 或人工确认。
3. **`behavior_change` 是枚举 `YES|NO|UNKNOWN`**，`UNKNOWN` 强制 `confirmation_required=true`。
4. **`confidence=low` 的规则不得进 G1 的"通过"结论**，必须转成 `OQ` 或 `DEC` 待定项。
5. **规则描述必须是可判定的陈述**。"系统应友好地处理退款"不是规则；"渠道为余额时金额上限=可用余额"是规则。

### 6.4 存量行为分离

```yaml
baseline_behavior:
  - id: BB-002
    description: "现有退款接口不做余额校验，超额会透支"
    evidence: { type: static_analysis, reference: "src/main/java/com/xxx/RefundService.java:142" }
    change: false
```

分开的理由：存量行为是**事实**，需求是**意图**。混在一起，评审时无法区分"这条是要求改的"还是"这条是现状如此"。A2 一旦把存量行为写进 `rules[]`，后续 C01/C02 全部失效。

### 6.5 验收标准 `ART-25`：面向 TDD 的字段设计

**设计目标**：这份文件要能让一个**不懂业务语义**的代码生成器产出可编译的测试骨架，并且让 A4/A5 能机械核对"需求是否被测试覆盖"。

#### 6.5.1 字段结构

```yaml
artifact:
  id: ART-25
  type: acceptance-criteria
  version: 1
  baseline_id: null              # B0 冻结时回填
  content_hash: sha256:...

acceptance_criteria:
  - id: AC-004
    rule_ids: [R-004]
    title: "余额渠道退款金额超过可用余额时拒绝"
    level: unit                  # unit | integration | contract
    preconditions:               # ★ 每个前置条件是一行可 setup 的事实
      - given: "账户可用余额"
        value: 100
        unit: CNY
        setup_hint: "AccountFixture.givenBalance(tenantId, userId, 100)"
    steps:                       # ★ 一个 step = 一次被测调用
      - action: "调用 RefundService.applyRefund"
        input:
          tenantId: "T-001"
          userId: "U-001"
          amount: 150
          channel: BALANCE
        stub:                    # 需要打桩的外部依赖（可选）
          - target: "AccountService.getAvailableBalance"
            returns: 100
    then:                        # ★ 断言，逐条对应一个 assert
      - assertion_kind: exception    # exception|return|data|call_count|log|http_status
        target: "BizException"
        expected: "BALANCE_NOT_ENOUGH"
      - assertion_kind: data
        target: "account.available_balance"
        expected: 100
        compare: equals
    role_scope: "财务"
    tenant_scope: "所有租户"
    automatable: true
    test_hint:
      class: "RefundServiceBalanceTest"
      method: "applyRefund_balanceChannel_amountExceedsBalance_throwsBalanceNotEnough"
      framework: junit5
      fixtures: ["AccountFixture"]
      base_class: "BaseServiceTest"
    non_automatable_reason: null
    manual_verification: null
    uncertainty: null
```

#### 6.5.2 `assertion_kind` 六值（决定生成什么断言）

| 取值 | 生成什么 | 典型场景 |
| --- | --- | --- |
| `exception` | `assertThrows(X)` + 断言错误码 | 业务校验失败 |
| `return` | 断言返回值字段 | 查询类接口 |
| `data` | 断言库/对象状态（`compare: equals/gte/lte/delta`） | 余额不变、状态流转 |
| `call_count` | `verify(mock, times(n))` | 幂等、缓存命中、不重复扣款 |
| `log` | 断言日志关键字 | 审计、告警埋点 |
| `http_status` | 断言 HTTP 状态码与响应体 | Controller 层契约 |

**为什么必须给 `assertion_kind`**：V5 的 `expected` 是一句自然语言（"接口返回 400，错误码 BALANCE_NOT_ENOUGH"）。要把它变成断言，模型必须再理解一遍——理解偏了就是一条错测试，而错测试比没有测试更糟（它给出虚假的绿灯）。有了 `assertion_kind`，生成器按类型套模板，**语义理解被前置到 A2 一次**。

#### 6.5.3 `automatable` 的两条路

| `automatable` | 必须填 | 去向 |
| --- | --- | --- |
| `true` | `test_hint{class,method,framework}` | A4 必须给测试落点（C25），未来 UT 生成器消费 |
| `false` | `non_automatable_reason` + `manual_verification` | 进 `ART-26` 非阻断项；G3 的 `notes` 必须列出 |

**`automatable=false` 不是免检通道**：它必须给出**人工验证方法**（谁、在哪个环境、看什么、什么算通过），否则 C26 FAIL。

#### 6.5.4 `uncertainty`：把"可能不成立"写进 AC

```yaml
uncertainty:
  reason: "余额校验是否包含冻结金额尚未确认"
  blocking: false
  renders_to: Q-007          # 关联到 ART-26 的条目
```

**有 `uncertainty` 的 AC 不得标 `confirmed`**，且必须关联一条 `OQ`。这让"这条 AC 可能不成立"成为可查询的事实，而不是评审时的口头讨论。

#### 6.5.5 边界与反例：什么样的 AC 不合格

| 反例 | 为什么不合格 | 改法 |
| --- | --- | --- |
| `expected: "正确处理了"` | 无法翻译成断言 | 拆成 `then[]`：返回码 + 数据状态 |
| `steps: ["测试退款功能"]` | 一个 step 里混了多次调用 | 拆成独立 step，每步一个 `action` |
| `preconditions: ["系统正常运行"]` | 不可 setup | 改成具体 fixture 调用或数据状态 |
| 只有正向用例 | TDD 的负向用例才是缺陷发现主力 | 每个 `R-NNN` 至少一条负向 AC |
| `automatable: false` 但无 `manual_verification` | 等于放弃验证 | 补人工验证方法，或改为 `true` |

**"每个规则至少一条负向 AC"** 由 C26 的子检查判定：`rule.ac_refs` 中至少一条 AC 的 `then[0].assertion_kind ∈ {exception, http_status}` 或 `expected` 表达拒绝语义。这条不设阈值（不要求每条规则都有），但**资金、权限、租户三类规则强制要求**（`category ∈ {billing, permission, tenant}`）。

### 6.6 待确认问题与冲突

```yaml
open_questions:
  - id: OQ-002
    question: "退款失败后是否需要回滚库存？"
    blocking: true
    status: open            # open | resolved | deferred
    raised_from: BLK-007
    owner: "产品-李工"
    suggested_options:
      - "回滚，消费失败重试"
      - "不回滚，由人工补偿"
      - "其他（请说明）"
    consequence_if_unanswered: "无法产出 AC-006；A4 事务边界设计缺少依据"
    resolution: null
    renders_to: Q-002

conflicts:
  - id: CONFLICT-001
    between: ["正文 §2.1", "ASSET-001"]
    subject: "退款渠道是否含余额"
    text_a: "渠道仅支持原路退回"
    text_b: "退款渠道 [下拉：原路退回 / 退回余额]"
    status: open            # open | resolved
    resolution: null
    renders_to: Q-003
```

**V6 的变化**：`OQ` 不再触发 Workflow 停点，而是**全部渲染进 `ART-26`**。三个字段是新加的，直接服务于"不问也能继续、问的时候问清楚"：

- `owner`：没有责任人的问题没人答。
- `consequence_if_unanswered`：没有后果的问题人不会答。
- `suggested_options`：开放问题让回答成本翻倍；给三选一，人只需挑。

**`deferred` 的处置**：允许 G1 通过，但必须在 `approvals.G1.decisions` 记录"由谁决定延期、延期到什么时候"，并进 `ART-26` 的非阻断节。**没有责任人的 `deferred` 不算延期，算遗漏。**

### 6.7 G1 门禁

**审批对象**：

| 产物 | 为什么批它 |
| --- | --- |
| `ART-20`（结构化需求包） | 机器后续消费的规则、后端范围与决策 |
| **`ART-25`（验收标准）** | **TDD 的输入契约；批它等于批了"什么算做对"** |
| **`ART-26`（问题文档，带答复）** | 人批的是"我回答过这些问题，且答复已进产物" |

**十一条阻断项**（任一命中不得通过）。每条有稳定 ID，门禁预览与审批记录一律用 ID 引用：

| ID | 阻断项 |
| --- | --- |
| `G1-B01` | 有 `rules[]` 无 `source.type` 或 `source.reference` |
| `G1-B02` | 有 `rules[]` 无对应 `AC` |
| `G1-B03` | 存在 `inferred` + `confirmation_required=true` + `confirmed` |
| `G1-B04` | 存在 `blocking: true` 的 `OQ` 且 `status: open` |
| `G1-B05` | 存在 `decision_status: pending` 且未列入待定清单、无责任人 |
| `G1-B06` | 后端范围清单为空，或 `scope: unknown` 未处置 |
| `G1-B07` | `CONFLICT` 未处理 |
| `G1-B08` | `scope=unknown` 或 `excluded[]` 无理由 |
| `G1-B09` | `scope_errors[]` 未关闭 |
| `G1-B10` | `gaps[]` 未逐条处理且影响后端判断 |
| **`G1-B11`** | **`ART-26` 中仍有未答复的 `blocking` 条目（C27）** |

**通过时的分工（A0、WF1、A2 不得互相替代）**：

1. A0 把 `ART-26` 交给对应责任人；回收答复后逐条录入 `ART-00.answers[]`（**A0 只记录，不改写、不推断、不合并**）。
2. A0 恢复 WF1，由 A2 按答复更新 DEC、规则来源、AC 与确认状态，生成 `A2-002`（版本 +1），旧 bundle 标 `SUPERSEDED`。
3. 适配器重跑 C01/C02/C09/C26/C27，并**重渲染 `ART-26`（带答复）**。
4. 校验通过后，A0 通过操作技能写入 `approvals.G1 = {status: APPROVED, approver, decided_at, decisions, accepted_gaps}`，然后启动 B0。

**没有 `PARTIALLY_APPROVED`**。V5 的这个状态只允许非阻断项待定，但它与"条件未关不得推进"的纪律冲突，且实践上等于"带着半份需求往下走"。V6 的做法是：**非阻断项可以在 G1 通过时仍处于 `deferred`**，但必须有责任人与期限，并且被记录进 `approvals.G1.decisions`——状态只有一个 `APPROVED`，待定项由 `deferred[]` 表达。

**退回**：`REJECTED` + `rejected_to`，若原因是范围错误则回 `A1_RUNNING`，否则回 `A2_RUNNING`。人工退回计入 `g1_rejection_count`（上限 3，**超限 `TERMINATED`**，§10.7.4）。

### 6.8 A2 的退出条件

- [ ] `ART-20` / `ART-25` 存在，字段完整
- [ ] C01、C02、C19、C26 通过
- [ ] 每条规则有 `source`、每条 AC 有 `rule_ids` 与非空 `then[]`
- [ ] `baseline_behavior[]` 与 `rules[]` 分离
- [ ] `scope_errors[]` 为空或已上报
- [ ] `ART-26` 已渲染，每条问题有 `owner` 与 `consequence_if_unanswered`
- [ ] `automatable=false` 的 AC 均有 `manual_verification`

---

## 7. B0 需求基线初始化

### 7.1 定位：把"冻结"从约定变成事实

V5 里"需求基线冻结"是一个**动作描述**：A0 在 G1 通过后启动 WF2，并"传递冻结版本"。问题是：

- 冻结了**什么**？没有清单，只有一句"`A1/A2 bundle + version`"。
- 谁保证 WF2 拿到的是冻结的那份？靠约定。若有人在这中间改了 `ART-25` 的一条 `expected`，没有任何检查会发现——WF2 会照常消费，A5 会照常评审，最后交付的设计基于一份已变的需求。
- 中途需求变更怎么处理？靠"`RETURN_TO_WF1` 后重新启动 WF2"，但重新启动时**新基线与旧基线的关系没有任何记录**，追溯链断在这里。

**B0 把这件事变成一个确定性步骤**：入口校验 → 分配 `baseline_id` → 逐文件算哈希 → 写 `ART-05` → 生成 WF2 启动清单。之后 C28 在 WF2 入口比对哈希，**篡改一个字节就会被拦下**。

**B0 不做任何专业判断**，它是一个适配器（`.cac/lib/baseline.mjs`），不是 Agent，也不是 Workflow。它没有"要不要冻结"的决定权——G1 `APPROVED` 是它的唯一启动条件。

### 7.2 位置与状态

```text
A2_RUNNING → WAITING_G1 → (人 APPROVED) → BASELINE_FROZEN → A3_RUNNING
                    ↑                            │
                    └── REBASELINE ←──────────────┘（需求变更时）
```

| 状态 | 含义 | 退出条件 |
| --- | --- | --- |
| `WAITING_G1` | 等 G1 决定 | `APPROVED` → 触发 B0；`REJECTED` → 回 A1/A2 |
| `BASELINE_FROZEN` | `ART-05` 已写且 `passed=true` | A0 启动 WF2 → `A3_RUNNING`；任一输入变化 → `REBASELINE` |

**B0 失败时状态不变**，停在 `WAITING_G1`（G1 结论仍有效），修复后重跑 B0。**B0 失败不是新状态**——它只是"G1 通过了但还没冻结成功"，不需要第五种等待状态。

### 7.3 冻结什么（`freeze_inputs[]`）

配置根 `baseline.freeze_inputs[]` 列出参与冻结的产物。默认七项：

| # | 产物 | 为什么必须冻结 |
| --- | --- | --- |
| 1 | `ART-01` 分析基线 | 代码 commit 变了，影响分析的前提就变了 |
| 2 | `ART-10` 需求快照包 | 内容块归属决定后端范围 |
| 3 | `ART-20` 结构化需求包 | 规则与决策 |
| 4 | **`ART-25` 验收标准** | **TDD 的输入；改一条 `expected` 等于改了"什么算做对"** |
| 5 | `ART-26` 问题文档（带答复） | 答复是需求的一部分，不能只在对话里 |
| 6 | `ART-00.approvals.G1` | 冻结的对象必须包含"谁批准了它" |
| 7 | 规范文档集合（§3.2 的 `ACTIVE` 文档） | 引用过期规范等于引用错需求 |

**不冻结的**：`raw.md` / `assets/`（它们已被 `ART-10.source.content_hash` 覆盖）、各类视图（不参与判定）。

### 7.4 算法

```text
freeze(us):
  # 1. 入口校验（任一项失败即 passed=false，不写 ART-05）
  assert approvals.G1.status == "APPROVED"
  assert C27 passed                      # 问题文档已闭环
  assert C01/C02/C19/C26 passed
  assert C12 passed                      # 环境基线有效（§3.3）
  assert 每个 freeze_inputs 文件存在且可解析
  assert 所有产物的 artifact.version 与 bundle 一致

  # 2. 分配 baseline_id（单调递增，不复用）
  seq = next_seq(us)                     # 从 ART-05 历史推导，不读时钟
  baseline_id = "BASE-" + us + "-" + pad(seq)

  # 3. 逐文件算哈希（去掉 content_hash 字段后规范化）
  for f in freeze_inputs:
      h = sha256(normalize(strip_content_hash(f)))
      inputs.append({path: f.path, artifact: f.id, version: f.version, content_hash: h})

  # 4. 写 ART-05（唯一写者：本适配器）
  write("00-workflow/baseline-freeze.yaml", {...})

  # 5. 生成 WF2 启动清单（WF2 只读这一份，不自己拼装输入）
  write_launch_manifest(baseline_id, inputs)

  return BASELINE_SCHEMA{passed, baseline_id, inputs, failures}
```

**四条纪律**：

1. **`baseline_id` 由序号分配，不由时间戳**。时间戳在同一秒内会冲突，且不可复算。
2. **哈希口径必须与 `SRC-HASH` 完全一致**（同一 `normalize` 函数），否则两处永远对不上。
3. **B0 不修改任何被冻结文件**。它只读、只算、只写自己的产物。回填 `baseline_id` 到 `ART-20/ART-25` 的 `artifact.baseline_id` 字段时，**回填发生在算哈希之前**，且回填本身也是一次版本递增（记 `rebind`）。
4. **失败不写半份**。`passed=false` 时不生成 `ART-05`（避免出现"有一份基线但它是坏的"）。

### 7.5 `ART-05` 字段

```yaml
artifact:
  id: ART-05
  type: baseline-freeze
  version: 1
  content_hash: sha256:...

baseline_id: BASE-US-2026-001-01
us_id: US-2026-001
passed: true
frozen_at: 2026-12-17T10:20:00Z
frozen_by: baseline.mjs              # 执行体，不是人
change_tier: T1

g1_approval:
  status: APPROVED
  approver: 张工
  decided_at: 2026-12-17T10:10:00Z
  approval_hash: sha256:...          # 与 approvals.G1.prev_approval_hash 衔接

inputs:
  - artifact: ART-01
    path: 00-workflow/analysis-baseline.yaml
    version: 1
    content_hash: sha256:aa11...
  - artifact: ART-10
    path: 01-source/source-package.yaml
    version: 2
    content_hash: sha256:bb22...
  - artifact: ART-20
    path: 02-requirement/requirement-package.yaml
    version: 2
    content_hash: sha256:cc33...
  - artifact: ART-25
    path: 02-requirement/acceptance-criteria.yaml
    version: 2
    content_hash: sha256:dd44...
  - artifact: ART-26
    path: 02-requirement/open-questions.md
    version: 2
    content_hash: sha256:ee55...
  - artifact: ART-00.approvals.G1
    path: 00-workflow/workflow-manifest.yaml#approvals.G1
    content_hash: sha256:ff66...
  - artifact: SPEC-SET
    path: docs/spec/                   # 集合哈希：按 path 排序后串联再哈希
    content_hash: sha256:0077...

spec_set:
  docs: [SPEC-003, SPEC-011]
  content_hash: sha256:0077...

supersedes: null                     # 重冻结时填上一版 baseline_id
superseded_by: null

checks:
  - {id: C27, passed: true}
  - {id: C12, passed: true}
  - {id: SRC-HASH, passed: true}

launch_manifest:                     # WF2 的唯一启动输入
  workflow: wf2-design
  baseline_id: BASE-US-2026-001-01
  required_inputs: [ "A2-002:v2", "A1-002:v2" ]
  frozen_hashes: { ART-20: sha256:cc33..., ART-25: sha256:dd44... }
  forbidden_reads: [ "05-review/*", "04-design/*" ]   # A3 不得预读设计
```

**`launch_manifest` 为什么写在 ART-05 里而不是单独成文件**：它没有独立写者（B0 同一次落盘产生）、没有独立读者（只有 WF2 启动时读一次）、内容可由 `inputs[]` 机械投影。三条都命中 §12.1.3 的"不该拆"判据。

### 7.6 C28 与重冻结

**C28 的两个执行点**：

1. **B0 自身**：`ART-05` 写盘前自检一次（`passed=true` 才写）。
2. **WF2 入口**：WF2 启动时重算 `inputs[].content_hash`，与 `ART-05` 声明值比对。**不一致立即 `BLOCKED`**，不得继续。

**重冻结（`REBASELINE`）的三种触发**：

| 触发 | 谁发现 | 处置 |
| --- | --- | --- |
| G3 退回且 `return_to ∈ {A1, A2}` | WF2 → A0 | 恢复 WF1 修复 → **重新过 B0**（新 `baseline_id`，`supersedes` 指旧值） |
| WF2 入口 C28 失败 | WF2 适配器 | `BLOCKED`，A0 判断是"输入被误改"还是"需求真的变了" |
| 增量重跑分类命中 `source`/`a1_scope`/`a2_rules`/`a2_decision`/`checklist` | A0（§13.6） | 恢复 WF1，完成后重新过 B0 |

**重冻结不覆盖旧基线**：`ART-05` 每次冻结生成新版本（`version` +1），旧版本保留 `superseded_by`。**历史基线可查**是这条链能追溯的前提——"当时 A3 分析的是哪份需求"必须永远答得出来。

### 7.7 B0 的退出条件

- [ ] `ART-05` 存在且 `passed=true`
- [ ] `baseline_id` 已回填到 `ART-20` / `ART-25` 的 `artifact.baseline_id`
- [ ] `inputs[]` 七项齐全，每项有 `content_hash`
- [ ] `g1_approval.approval_hash` 与 `approvals.G1.prev_approval_hash` 衔接
- [ ] `launch_manifest` 已生成
- [ ] `supersedes` 在重冻结时非空


---

## 8. A3 影响分析

### 8.1 职责与边界

| 做 | 不做 |
| --- | --- |
| 定位所有需要改的代码位置 | 设计怎么改（A4） |
| 为每个触点提供可复核证据 | 修改代码 |
| 判定影响类型与风险等级 | 决定是否接受风险（人） |
| 登记跨 US 冲突与证据缺口 | 评价需求合理性（A2） |
| 锚定双中枢（接口 + 表.字段），建接口↔表映射边 | 决定业务功能是什么（人给的字典） |
| 采集外部 actor 台账（调度/集成/人工 DBA） | 对接平台 API 取全量清单（元数据工程，见 §8.8.4） |
| 逐消费方做六维度敏感性裁决 | 判断对账差异是否可接受（财务/合规） |
| 显式暴露未建模影响源 | 让盲区消失（做不到，只能可见） |

**上下文白名单**：`ART-05`（启动清单）、`ART-20`（含 `decisions[]` 与 `change_semantics{}`）、`ART-25`、`ART-01`、图谱、仓库代码、运行时能力（若可用）、`ART-04`、契约登记中心（§3.1 INF-12~14）、命中的 `project-*` 技能（≤3 个）。**不得读 A4 及之后的产物**（防止"按设计找影响"的确认偏差）。

**A3 的三类判断分别归谁（防越界）**：

| 判断 | 归谁 | 理由 |
| --- | --- | --- |
| "这个接口服务于哪个业务功能" | **人给字典，A3 只做映射** | 意图在代码之外，模型推不出来 |
| "这个消费方对值变化敏感吗" | **A3 逐点裁决 + 必写理由** | 需要理解业务语义，但可复核 |
| "这个风险能不能接受" | **人（G2）** | 接受风险是决策，不是分析 |

**绝不指望自动化的三类判断**：合规/审计口径、财务/结算口径、外部合作方约定。这三类只能**显式列给人**，不得由 A3 给结论。

### 8.2 产物

| 产物 | 文件 | 内容 |
| --- | --- | --- |
| **ART-30**（唯一事实源） | `03-impact/impact-package.yaml` | 触点、`impacts[].evidence[]`、`evidence_gaps[]`、检索留痕、冲突、`change_semantics{}`、`biz_functions[]`、`entry_points[]`、`biz_impact[]`、`external_actors[]`、`data_contracts[]`、`interface_table_edges[]`、`unmodeled[]`、`owner_rollup[]` |
| ART-31（视图） | `03-impact/impact-analysis.md` | 由 `--render ART-31` 生成，**不手工写** |
| 分片 | `03-impact/shards/D1–D5.yaml` | 五维度并行中间件，整合后并入 ART-30；**降级为 4 实例时 D2/D3 合并为一份分片**，并在 `degradations[]` 留痕（§2.11.4） |

**ART-30 为何是唯一事实源而不拆成多份**：`external_actors[]`、`data_contracts[]`、`biz_impact[]` 三者与 `impacts[]` 之间是**互相引用**的关系。拆成多份后，每次引用闭合校验要跨文件读盘，且版本对齐从"一份"变成"N 份"。三条精简判据（§12.1.3）在这里全部命中。

### 8.3 分析十步（顺序不可颠倒）

| # | 步骤 | 产出 | 为什么这个顺序 |
| --- | --- | --- | --- |
| 0 | **变更语义单**（人工确认，见 §8.4.2） | `change_semantics{}`：变/不变清单 + 六维度预判 | 后续所有判断的基准。没有它，评审退化成"看一眼觉得没问题" |
| 1 | **双中枢锚定**（接口 + 表.字段） | 命中的接口集与字段集 | 只锚接口必然漏外部写入方；只锚表必然漏接口消费方 |
| 2 | 规则→入口映射（`find_entry_points`） | 候选入口清单 | 从需求找代码，不从代码找需求 |
| 3 | 调用链与数据读写（`blast_radius` / `data_read_write_paths`） | 候选触点集 | 图谱给广度 |
| 4 | **静态代码复核**（Read/Grep 关键文件） | 确认/否定候选 | **图谱会漂移，必须复核**；不复核的图谱结论不能作 `graph_proven` |
| 5 | 运行时证据（可选） | `runtime_proven` 或 `needs_runtime_confirm` | 静态定不了的才用 |
| 6 | 横向逐项检查（DB / 缓存 / MQ / API / 权限 / 租户 / **外部 actor**） | 七类补充触点 | 防漏，这七类是历史事故高发区 |
| 7 | **缝合**：用「接口↔表」边把服务域与数据域合成一张子图，按 owner 去重 | 统一影响子图 | 两侧各自完整但互不连通时，走不到"哪些下游表受影响" |
| 8 | **敏感性裁决**：逐消费方过六维度（§8.9） | `sensitivity{}` + 不敏感理由 | 判定标准不是"有没有引用"，而是"这个消费方对值的变化敏感吗" |
| 9 | 存量行为对比 | `constraints[]` | 改动会不会破坏现有行为 |
| 10 | 风险分级（RSK 规则）+ 冲突检测 + 按 owner 汇总 | `risk` / `CONFLICT` / `owner_rollup[]` | 最后算，因为依赖前面全部结果 |

**第 4 步不可跳过**：图谱说"这里引用了 X"，代码里可能已经删了；图谱说"没有别的调用方"，可能有反射/SPI。凡未经代码复核的图谱结论，`evidence.type` 只能是 `heuristic`。

**第 0 步为什么必须有**：平台能自动触发的三类变更（DDL、契约 diff、配置项）都带事件；**"字段获取逻辑变更"不带任何事件**——DDL 没变、契约没变、配置没变，编译器和 IDE 引用查找也全都发现不了。这条变更只能由人写成语义单。

**第 10 步为什么按 owner 汇总**：同一个 owner 名下 5 个影响点，对他来说是一件事，不是清单里的 5 行。

#### 8.3.1 五维度拆分与波次派发

A3 的并行**按影响维度拆，不按模块拆**。按模块分片解决"广度"，按维度拆分解决"深度与盲区"。

| 维度 | 负责范围 | 独占的横向类别 | 必做步骤（缺一即 FAIL） |
| --- | --- | --- | --- |
| **D1 业务影响** | 页面/功能入口、完整业务操作涉及的接口、上下游业务流程、跨角色/跨组织/跨租户操作、必须保持的历史业务行为 | — | `entry_point_mapping`、`static_review`、`baseline_compare` |
| **D2 代码影响** | 直接与间接调用者、接口实现、父类子类与动态分派、跨模块依赖、Spring 注入与事件监听、定时任务/反射/注解扫描等间接调用、受影响的测试代码 | — | `blast_radius`、`static_review` |
| **D3 数据与接口影响** | REST 契约、Dubbo 接口与消费者、DTO/VO、表结构索引约束、MQ 生产与消费、Redis Key 与失效机制、外部存储、**接口↔表映射边**、**数据契约与写入方** | `db`、`cache`、`mq`、`api` | `static_review`、`horizontal_check`、`interface_table_edge` |
| **D4 非功能及运行影响** | 权限与租户隔离、事务边界、幂等与并发、性能与容量、日志指标 Trace、历史数据兼容、**六维度敏感性裁决** | `permission`、`tenant` | `static_review`、`baseline_compare`、`horizontal_check`、`sensitivity_adjudication` |
| **D5 外部依赖影响** | 调度平台任务、集成平台作业、平台直写表、中间平台传输、人工 DBA、野生脚本与未登记消费方 | **`external`（独占）** | `external_actor_survey`、`unmodeled_exposure` |
| **整合者** | 归并五份分片、缝合双中枢、按 owner 去重、分配正式触点 ID、重算风险、交叉校验、写 `ART-30` | — | `risk_and_conflict`、`stitching` |

**波次（不可乱序）**：

```text
wave 1  D1 业务影响            ← 必须先完成：规则→入口映射 + 业务功能归属
wave 2  D2 / D3 / D4 / D5 并行 ← 读 D1 的入口清单，不得各自从代码反推入口
wave 3  整合者                 ← 读五份分片，缝合 + 归并 + 交叉校验 + 重算风险
```

**为什么 D1 是屏障**：第 2 步是"从需求找代码，不从代码找需求"。若 D2–D5 与 D1 同时启动，它们会各自从代码搜索起步，正是这条规则明令禁止的方向。

**同一波次的分片互相不可读**：D2/D3/D4/D5 各写各的，不得读兄弟分片（避免循环引用与互相抄结论）；只有整合者读全部。

**横向七类每类只归一个维度**：`db`/`cache`/`mq`/`api` 归 D3，`permission`/`tenant` 归 D4，**`external` 归 D5 独占**。"没查"与"查了没有"是不同的事实，七类必须逐项留痕。

**`external` 为什么必须独立成一类**：调度平台调接口在代码里只留被调方，看不到调用方；平台直写表代码里零痕迹；中间平台传输可能只有导出代码。这三类**既不在代码仓库里，也不走接口**，并进 `api` 就等于宣称"从接口能查到"，而这正是漏掉它们的根因。

**D5 与 D2/D3 的边界（防重复计数）**：D5 只负责"不在代码仓库里的 actor"；凡调用方能在代码里定位到 `file:line` 的，归 D2/D3。**D5 的输出形态也不同**——它不是 `impacts[]` 里的触点，而是 `external_actors[]` 与 `unmodeled[]`。

**维度状态**：`produced` / `degraded` / `failed`。**`failed` 不得当作已完成**——它意味着缺一整类影响，整合者必须据此降置信或阻断。

**整合者必须做的五项交叉校验**：

| 类型 | 含义 | 是否必做 |
| --- | --- | --- |
| `requirement_code_match` | 需求依据与代码证据是否匹配 | **必做**，缺失即 FAIL |
| `duplicate_impact` | 多个维度报出同一触点 | 有则处理 |
| `evidence_conflict` | 两个维度对同一位置的结论相反 | 有则交人裁决 |
| `dimension_gap` | 某条规则没有任何维度认领 | 有则补维度 |
| `business_graph_gap` | 业务图谱不可用导致业务链路结论降级 | 有则登记缺口 |

**业务链路结论的知识来源**：只有 `business_graph` 才是权威业务链路源。`contract_registry` **可以给 `medium`，但不得给 `high`**——注解只覆盖被登记的部分。`project_skill` 同理封顶 `medium`（技能是惯例知识，不是这次的事实）。非 `business_graph` 时**不得给出高置信业务链路结论**，且必须登记 `business_graph_gap`。

> **实现侧事实源**：维度集合、必做步骤与横向归属的唯一事实源是 `.cac/lib/constants.mjs` 的 `A3_DIMENSIONS`。
>
> **⚠️ 实现与本文的差口（按 D-13 必须显式标注）**：本文的 D5 维度、`external` 横向类别、C21–C24、RSK-13~16、`contract_declared` 证据类型与 ART-30 的九张新表，**当前 `.cac/lib/constants.mjs` 与 `checks.mjs` 尚未实现**。在这些常量补齐之前，本文对业务侧与外部侧的约束只对人工评审有效，机械校验不会拦。**不得把本文当作"已具备该能力"的依据。**

### 8.4 关联影响模型（双中枢 / 双入口 / 四类边 / 外部 actor）

#### 8.4.1 模型：接口 + 数据 双中枢

```text
                        业务功能 / 场景 / 规则
                              ↑（人给：PRD / 用例 / 术语表 / 业务功能字典）
        ┌─────────────────────┴─────────────────────┐
        │                                            │
   ★ 接口契约 ★  ←── 服务目录 ──→  消费方（已登记）
   (路径/方法/字段)                          ↑
        │                                   │ 网关日志（实际调用方）
        │  ★★ 接口 ↔ 表.字段 映射（静态分析产出）★★
        │                                   │
   ★ 数据契约 ★  ←── 血缘平台 ──→  下游表/指标/报表
   (表.字段/语义/读写方)                      ↑
        │                                binlog（实际写入方）
        ↓
   写入方：应用 / 调度平台 / 集成平台 / 人工 DBA
```

**为什么接口是中枢**：接口（路径 + 方法 + 请求/响应契约）是唯一同时被业务侧和代码侧都描述的东西——PRD 会写接口路径，Controller 注解也写接口路径。

**为什么必须加数据中枢**：调度平台、平台直写表、中间平台传输这三类场景**全部不走接口**，只暴露在数据契约上。

**两个中枢各自的盲区，正好由对方补**：

| 只看接口中枢 | 只看数据中枢 |
| --- | --- |
| 漏平台直写表（代码零痕迹） | 漏前端与外部消费方（不碰表） |
| 漏中间平台传输（无调用关系） | 漏接口层的值域/精度变化影响 |
| 漏调度任务的批量放大效应 | 漏权限点与租户分支 |

#### 8.4.2 变更入口：双入口缺一不可

| 变更类型 | 平台能检测吗 | 为什么 |
| --- | --- | --- |
| 表结构变更（DDL） | 能 | 有事件 |
| 接口契约变更（OpenAPI diff） | 能 | 有 diff |
| 配置项变更 | 能 | 有引用关系 |
| **字段获取逻辑变更** | **不能** | **DDL 没变、契约没变、配置没变** |

```text
入口A：平台事件（自动）          入口B：语义变更单（人工，必填）
  DDL / 契约 / 配置变更              字段获取逻辑变更
         ↓                                ↓
    自动扩散                       人工填写变更语义 diff
         └───────────┬────────────────────┘
                     ↓
               统一影响分析
```

**变更语义单（`change_semantics`，写进 ART-30 扩展段）**：

```yaml
change_semantics:
  entry: B                        # A（平台事件）| B（人工语义单）
  entity: order_main.amount
  interface: GET /api/order/detail
  before: "下单时写入快照，精度 2 位，实时读"
  after: "按明细实时汇总，精度 4 位，200ms 缓存"
  unchanged: [字段名, 类型BigDecimal, 接口路径, 表结构]
  dimension_prejudge:             # ★ 精髓：让人先自己勾一遍
    value_domain: true
    precision: true
    timing: false
    historical_data: true
    performance: true
    idempotency: false
  source_ref: OQ-007              # 若来自 G1 的答复，必须回指
```

**"影响维度预判"是精髓**：让人先自己勾一遍，等于强迫他思考，比写自由文本有效得多。它也给了 A3 一个可对照的基准——若 A3 的裁决结果与人的预判不一致，差异本身就是要讨论的点。

#### 8.4.3 四类边，职责不重叠

| # | 边 | 产出方 | 本期状态 |
| --- | --- | --- | --- |
| 1 | 接口 → 消费方 | 服务目录（登记）+ 网关日志（实际） | 部分（登记率未知） |
| 2 | 表.字段 → 下游 | 血缘平台 | 需验证（OLTP 是否字段级） |
| 3 | **接口 ↔ 表.字段** | **静态代码分析（Mapper/JPA/SQL/ORM）** | **必建，且是瓶颈** |
| 4 | 表 → 写入方 | 血缘平台 + binlog + 集成平台配置 | 需验证 |

**第 3 类边是全套方案的连通性关键，也是唯一必须自建的一块。** 没有它，服务目录的接口图和血缘平台的数据图各自完整但互不连通。

**第 3 类边的技术路线**取决于数据访问方式分布（MyBatis XML / JPA / JdbcTemplate / 自研）。若 MyBatis XML 占大头且大量用动态 SQL，纯静态解析准确率会是长期难题，必须**静态解析 + 运行时 SQL 采样**双保险（见 §17.2 待确认问题 3）。

#### 8.4.4 三类外部 actor：同一件事的三个面

这三个场景表面无关，实质是同一件事：**它们都不在代码仓库里，也不走接口**。

| 场景 | 从哪发起 | 代码里有痕迹吗 | 静态分析能看到吗 |
| --- | --- | --- | --- |
| 调度平台调接口 | 平台配置 | 只有被调方的接口 | 看不到调用方 |
| 平台直写数据表 | 平台配置 | 完全没有 | 完全看不到 |
| 平台传数据到中间平台 | 平台配置 | 可能只有导出代码 | 看不到消费方 |

**没有外部 actor 台账，"影响多少处"这个数字一定是错的**，而且错得危险——会报"17 处代码"，然后漏掉 3 个外部平台，其中一个每天凌晨跑一次，坏了一周后才在对账时发现。

**调度平台调接口**：不在调用图里，静态分析必然漏；批量调用会放大性能问题；**发现延迟极高**（日批任务改坏了，第二天凌晨才炸）；幂等性要求不同（重跑是常态）。找法：① 调度平台任务清单（必须"进口"，没有替代品）；② 兜底：网关日志按调用方特征聚合（来源 IP 段、User-Agent、调用时间分布），**凌晨整点集中调用的，基本就是调度任务**。命中时严重度至少 HIGH（RSK-14）。

**平台直写表（三个里最危险）**：代码里零痕迹，后果不可回滚。手段：binlog/审计日志按连接账号与来源 IP 分组（最有效）；数据库账号权限清单；表变更历史；**反向差集**（代码里出现的表 vs 库里实际被写的表）；平台侧数据映射配置。对"有外部写入方"的表，字段语义变更不能走普通需求流程，必须走**数据契约变更流程**——先冻结写入、或双写过渡、或新增字段。

**平台传输到中间平台**：没有调用关系，**不报错**，只有对账时才暴露。找法：集成平台作业配置；数据血缘（表级 → 字段级）；**对账文件/核对规则**（最实用）；中间平台的下游注册信息。对这类链路，验收标准不是"代码改对了"，而是**"对账能平"**。

### 8.5 触点字段

**触点分两层**：`target` 是"改哪里"（代码坐标），`owner` / `business` / `external_refs` 是"谁受影响"（影响面）。两者必须同一条记录里都有——**只有代码坐标的触点，产出的是一份"改哪里"清单，不是影响分析**。

```yaml
impacts:
  - id: IMPACT-007
    rule_refs: [R-004]
    acceptance_refs: [AC-004]
    target:
      module: refund
      file: src/main/java/com/xxx/RefundService.java
      symbol: applyRefund
      line: 142
    impact_type: mandatory          # mandatory | potential | read_only
    evidence:
      - type: static_analysis
        reference: "file:src/main/java/com/xxx/RefundService.java:142"
        confidence: high
    affected_features: [退款申请, 余额校验]
    owner: 张工                      # ★ 影响分析的终点是"通知到人"，必填
    owner_team: trade-team
    business:
      biz_function_refs: [BIZ-0012]
      knowledge_source: contract_registry
      entry_points: [ENTRY-003]
      confidence: medium
    external_refs: [EXT-001, EXT-004]
    data_contract_refs: [DC-002]
    sensitivity: null                # mandatory 触点不得为 null（C21）
    reason: "现有实现不校验余额，需求要求校验"
    constraints: [ "退款流程已在生产运行 3 年，不得改变成功路径的行为" ]
    risk: HIGH
    risk_rule_hits: [RSK-05]
    status: confirmed               # confirmed | pending | unconfirmed
    evidence_gap: null
```

**`owner` 为什么必填**：影响分析的产物最终要按人分发确认。没有 owner 的清单是噪音——评审时它会变成"大家都知道要改，但没人负责确认"。`G2-B05` 就是拦这个。

**`evidence_gap` 的强制规则**：

| 风险 | `evidence_gap` 要求 |
| --- | --- |
| BLOCKER / HIGH | 必须为空，或在 G2 被显式记入 `accepted_gaps` |
| MEDIUM | 允许非空，但必须写四要素 |
| LOW / INFO | 允许非空 |

**`mandatory` 的证据底线**：至少一条 `graph_proven` / `static_analysis` / `runtime_proven` / `configuration_proven`。`needs_runtime_confirm` **不能单独支撑 mandatory**（V3 F-28 的死结在这里解开：mandatory 要么有实证据，要么降级为 `potential` 并在 G2 说明）。

### 8.6 业务关联影响（`biz_impact`）

业务关联影响的载体是**三张互相引用的登记表 + 触点上的一个挂载点**：

| 表 | 谁写 | 回答什么 |
| --- | --- | --- |
| **业务功能字典** `biz_functions[]` | 人维护，A3 只读引用 | 这个系统有哪些业务功能（ID 化，杜绝 20 种叫法） |
| **接口 → 业务功能映射** `entry_points[]` | A3 产出，人确认 | 这个接口服务于哪个业务功能 |
| **触点业务归属** `impacts[].business` | A3 | 这个改动影响哪个业务功能、什么角色、什么入口 |
| **业务影响汇总** `biz_impact[]` | 整合者按 owner 汇总 | 对**这个业务功能**来说，本次改动的整体影响是什么 |

**为什么字典必须独立成表**：同一业务功能会被多个触点引用，也会跨 US 复用。写进触点必然出现"下单/创建订单/订单提交"三种叫法。**必须引用字典 ID，CI 校验 ID 是否存在——又是一个外键。**

```yaml
biz_functions:
  - id: BIZ-0012
    name: "订单退款"
    aliases: [退款申请, 退货退款]        # 检索用，允许别名但不允许成为主名
    domain: trade
    owner: 张工
    actors: [财务, 客服, 消费者]
    importance: high                     # 由人给，A3 不得自评
    change_frequency: high               # 由人给，A3 不得自评
    modeled: true
    knowledge_source: contract_registry

biz_impact:
  - biz_function_ref: BIZ-0012
    biz_function_name: "订单退款"
    impact_summary: "退款金额口径由快照改为实时汇总，精度 2→4 位"
    impact_kind: data_semantic      # behavior_change | data_semantic | contract | permission | non_functional
    affected_actors: [财务, 客服]
    impact_ids: [IMPACT-007, IMPACT-008]
    external_actor_refs: [EXT-001]
    sensitivity_verdict: sensitive
    owner: 张工
    notify_required: true
    acceptance_note: "需财务确认对账口径"   # ★ 给 owner 的一句话：他要确认什么
    knowledge_source: contract_registry
    confidence: medium
```

**`acceptance_note` 是这张表的灵魂**：owner 拿到清单时第一个问题是"要我确认什么"。写"需财务确认对账口径"能让他 5 秒内进入状态；写"请确认"等于没写。

**`impact_kind` 五值决定后续动作**：`behavior_change` → 必须有过期行为对比与回归范围；`data_semantic` → 必须查 `data_contracts[]` 的 `contract` 归属，`external` 则 RSK-13；`contract` → 必须两侧证据 + 兼容策略（C07）；`permission` → 必须有权限点变更说明（RSK-06）；`non_functional` → 必须有性能/容量/幂等结论。

### 8.7 外部 actor 台账 `external_actors[]`

```yaml
external_actors:
  - id: EXT-001
    kind: scheduler                    # scheduler | integration | manual_dba | low_code | external_system
    reference: "TASK_ORDER_DAILY"       # 平台任务 ID / 作业 ID / 表名 / 账号
    platform: scheduler-center
    target:
      type: api                        # api | table | topic | middle_platform
      ref: "GET /api/order/detail"
    direction: read                    # read | write | read_write
    freq: "daily 02:00"
    batch_scale: 100000                # 单次批量条数；null 表示未知
    idempotent: false                  # ★ 决定 RSK-14 是否命中
    owner: "李工"
    owner_team: integration-team
    notify_channel: "钉钉群-集成平台告警"  # ★ 有没有通知机制，最易忽略但决定风险
    evidence_type: configuration_proven
    snapshot_ref: "scheduler-snapshot-2026-12-15"
    verified: true
    note: "失败重试 3 次，接口非幂等 → 重跑产生脏数据"
```

**四条字段纪律**：

1. **`notify_channel` 不可省**。没有通知机制的消费方，坏了没人知道——它的风险与"有通知机制但坏了"不是一个量级。
2. **`evidence_type=contract_declared` 且 `verified=false` 时，该 actor 只能挂 `potential` 触点**。
3. **`snapshot_ref` 是外键**：门禁校验时去比对快照里是否真有这个 `reference`，路径与频率是否一致。查不到就是错，能被发现。
4. **`batch_scale > 10000` 时**，性能结论不得只依据在线压测数据。

### 8.8 数据契约 `data_contracts[]` 与登记门禁

#### 8.8.1 数据契约格式

```yaml
data_contracts:
  - id: DC-002
    table: order_main
    field: amount
    semantic: "订单应付金额（含税）"
    contract: external                 # internal | external —— 决定能否改语义
    owner: trade-team
    writers:
      - {type: app, ref: order-service}
      - {type: external_actor, ref: EXT-001}
    readers:
      - {type: lineage, ref: auto}
      - {type: report, ref: "财务对账日报"}
    reconciliation: true               # ★ 是否参与对账，决定 RSK-16
    change_policy: "external 字段只允许新增，禁止改语义"
    last_verified_at: 2026-12-15
    snapshot_ref: "lineage-snapshot-2026-12-15"
```

**`contract: external` 这一行是精髓**——它把一个判断变成了一个字段。改到 `external` 字段时门禁直接拦住（RSK-13），不需要任何人临时判断"这个字段算不算对外契约"。**判断前置了，就不会在赶工期时被跳过。**

#### 8.8.2 登记门禁：四个方向必须都查

| # | 校验方向 | 发现什么问题 | 严重度 |
| --- | --- | --- | --- |
| 1 | 代码有注解 → 平台无此任务 | 幽灵声明（任务已下线/写错 ID） | 中 |
| 2 | **平台有任务 → 代码无注解** | **漏登记（真正的覆盖率缺口）** | **高** |
| 3 | 注解声明的路径/方法 ≠ 平台配置 | 漂移（接口改了路径，平台没改） | 高（上线即故障） |
| 4 | 注解声明的幂等/频率 ≠ 平台配置 | 语义漂移（配了重试 3 次但接口非幂等） | **最高（会脏数据）** |

**第 2 条是整个方案的价值所在**，也最难做——要求门禁手里有平台的全量任务清单，而不是只有代码里的注解。

> **门禁的参照集必须是平台全量清单，不能是代码注解集合。**

#### 8.8.3 注解声明"事实的坐标"，不声明"事实"

```java
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface ScheduleTask {
    String taskId();                        // ★ 外键，指向平台任务，必填
    String platform() default "scheduler";
    String owner();                         // ★ 谁负责，通知用，必填
    boolean idempotent();                   // ★ 是否幂等，必填无默认
    String freq() default "";
    String bizFunction() default "";        // 关联业务功能 ID（引用字典）
    String note() default "";
}
```

**三个 ★ 的理由**：`taskId` 没有它门禁无法校验；`owner` 影响分析的终点是"通知到人"；`idempotent` 是**白送的高价值检查**——平台配了失败重试但接口非幂等，直接是生产事故。

**`bizFunction` 是全套方案里成本最低的业务映射采集点**——写注解的人恰好最懂这个接口，而且他正在改这段代码。**属性数量克制**：超过 6~7 个字段没人愿意填。

#### 8.8.4 门禁落地的三个坑

**坑 1：不要直连平台 API**。平台抖一下全公司发布被拦；每次发布几千次调用。正确做法是**平台侧定时导出任务清单快照到元数据中心，门禁读快照**——解耦、可回溯、平台抖动不影响发布。

**坑 2：必须双向触发**。只挂在代码 CI 上会漏掉"平台侧改了配置"和"平台侧删了任务"两类——代码 CI 不会触发。**代码 CI 和平台配置变更事件，都要触发同一个校验服务。**

**坑 3：不能一上线就全量阻断**。

| 阶段 | 策略 | 时长 |
| --- | --- | --- |
| 观察期 | 只报告不阻断，产出覆盖率基线 + 存量缺口清单 | 2~4 周 |
| 增量阻断 | **只对 diff 中新增/修改的接口阻断**，存量进豁免名单（带到期日） | 1~2 月 |
| 全量 | 存量清理完，豁免名单清空，全量阻断 | 3 月后 |

**「只卡 diff」是核心技巧**：新代码必须合规，老代码给缓冲。**豁免名单必须带到期日**，否则会变成永久豁免——这是所有门禁方案的死法。

### 8.9 敏感性裁决的六个维度

这是"字段获取逻辑变更"特有的爆点清单。字段名、类型、签名都没变，编译器、IDE 引用查找、契约校验**全都发现不了**问题。

| 变化维度 | 典型后果 | 谁会发现 |
| --- | --- | --- |
| **值域**（null / 空串 / 0 / 负数） | 前端展示异常、`if` 判断反转、NPE | 只能靠测试/审查 |
| **精度 / 单位 / 四舍五入** | 金额差几分钱、对账不平 | 财务对账 |
| **时序**（实时 → T+1、加缓存） | 列表页看到旧值、状态机错乱 | 线上投诉 |
| **历史数据** | 老数据仍是旧口径，新旧混存 | 报表 / 数据修复 |
| **性能**（单查 → 聚合 / N+1） | 列表页超时、慢查询 | 压测 / 监控 |
| **幂等**（重跑语义变化） | 调度补跑产生脏数据 | 对账 / 数据修复 |

**判定标准不是"有没有引用"，而是"这个消费方对值的变化敏感吗"。** 必须逐个消费方问，不能只数个数。

```yaml
sensitivity:
  value_domain: true
  precision: true
  timing: false
  historical_data: true
  performance: true
  idempotency: true
  verdict: sensitive
  insensitive_reason:                 # 每个 false 的维度必须有理由，留空等于漏检（C21）
    timing: "该消费方每次调用都实时查库，未走缓存"
  reason: "精度 2→4 位，参与对账"
```

**`insensitive_reason` 是这条规则的牙齿**：允许判"不敏感"，但必须写清为什么。**留空等于漏检**——因为"没想"和"想过认为不敏感"在产物上必须可区分。

### 8.10 未建模影响源的显式暴露 `unmodeled[]`

**盲区不可消灭，只能可见。** 四类补不齐的影响源必须显式登记，而不是假装分析过了：人工 DBA 操作、临时脚本/野生作业、未登记的野生消费方、纯口头约定的外部依赖。

**做法**：把它们做成**固定检查清单**，每次变更强制过一遍，而不是试图让模型判断。**清单化比智能化更可靠。**

```yaml
unmodeled:
  - id: UM-001
    kind: unregistered_writer
    what: "binlog 显示账号 dw_etl_03 近 30 天对 order_main.amount 有 1200 次 UPDATE"
    why_unavailable: "该账号未登记在外部 actor 台账，归属团队未知"
    impact_if_wrong: "若它写的是快照值，本次改实时汇总会造成两套口径同时写"
    how_to_clarify: "DBA 提供账号归属；或临时回收该账号写权限观察影响"
    owner: 待定

unmodeled_check:
  manual_dba: {checked: true, source: "DBA 账号清单", hit: false}
  wild_script: {checked: true, source: "crontab 全量扫描", hit: false}
  unregistered_consumer: {checked: true, source: "网关日志近 30 天", hit: true, ref: UM-001}
  oral_agreement: {checked: true, source: "业务方访谈", hit: false}
```

**输出必须常驻的一行**（`ART-31` 视图首屏 + G2 审批页）：

```text
未建模/未确认的影响源：3 个
  依据：binlog 发现 3 个未登记写入账号；网关日志发现 2 个未登记调用方
```

**这行字比多找回 5 个影响点重要得多。** 它让评审的人知道该追问什么，而不是被一份看起来完整的清单骗过去。

**`unmodeled[]` 允许为空数组，但不允许缺字段**（C24）。空数组意味着"查过四个类别，都没有"，这必须在 `unmodeled_check` 里留痕。

### 8.11 按 owner 汇总与分发 `owner_rollup[]`

```yaml
owner_rollup:
  - owner: 张工
    owner_team: trade-team
    impact_ids: [IMPACT-007, IMPACT-008, IMPACT-011]
    biz_function_refs: [BIZ-0012]
    external_actor_refs: [EXT-001]
    summary: "退款金额口径变更，3 处代码 + 1 个调度消费方需同步"
    action_required: "确认对账口径；确认调度任务是否需改批量策略"
    risk: HIGH
    deadline: 2026-12-20
  - owner: 李工
    owner_team: integration-team
    impact_ids: []
    external_actor_refs: [EXT-001]
    summary: "调度任务 TASK_ORDER_DAILY 消费 GET /api/order/detail"
    action_required: "确认任务是否需要停跑或改路径"
    risk: HIGH
```

**两条纪律**：

1. **`owner` 必须能落到真实的人**。落不到人时填团队负责人姓名 + `owner_team`——**不得只填团队**，否则分发时无人接收。
2. **`impact_ids` 可以为空**，只要 `external_actor_refs` 非空。外部平台 owner 名下可能一个代码触点都没有，但他确实是受影响方——这正是双中枢模型要解决的问题。

### 8.12 风险、冲突与 G2 门禁

- 风险等级一律由 §4.4 的 RSK 规则算出，**不允许 A3 自评**。
- 出现 `BLOCKER` 时：**仍然进入 G2**，但 `gateSignals.blocker > 0`，G2 必须逐条给出处置（`accepted` / `fixed` / `rejected`）。**不得因为"有 BLOCKER"就不让进 G2**——V3 正是这么写的，结果高风险 US 卡死在 A2/A3 之间（F-02）。

**冲突检测**：

| 冲突类型 | 检测方式 | 处置 |
| --- | --- | --- |
| `in_flight`（在途改动） | 读 `git log` 近 30 天同文件改动 | 记 `CONFLICT`，G2 提示 |
| `cross_us`（跨 US） | 读 `portfolio.yaml` 的 `claims[]` + `depends_on`/`conflicts_with` | 记 `CONFLICT`，C16 校验 |
| `contract`（契约生产/消费双方） | `api_contracts` + `message_consumers` | 两侧证据都要 |

**G2 审批对象**：`ART-30`（影响包）——它同时是影响分析、证据清单与缺口的唯一事实源。人读时可先 `--render ART-31`。

**九条阻断项**：

| ID | 阻断项 |
| --- | --- |
| `G2-B01` | `BLOCKER` 未经人工确认 |
| `G2-B02` | `BLOCKER` / `HIGH` 且 `evidence_gap` 非空，未补证也未记入 `accepted_gaps` |
| `G2-B03` | `mandatory` 无有效证据 |
| `G2-B04` | 高风险缺口未处理 |
| `G2-B05` | 存在无 `owner` 的影响点（M16 < 1.00 时触发） |
| `G2-B06` | `change_semantics` 缺失：入口 B 的变更没有变/不变清单与六维度预判 |
| `G2-B07` | `unmodeled[]` 未暴露：存在观测到的未登记写入方或调用方，但 `unmodeled[]` 为空且 `unmodeled_check` 无对应留痕（C24） |
| `G2-B08` | `contract=external` 字段语义改变未处置（RSK-13 命中且无 `add_only` 替代方案或无 `semantic_change_waiver`） |
| `G2-B09` | `external_actors[]` 中 `verified=false` 的 actor 挂了 `mandatory` 触点 |

**必须确认的九项**：

1. 影响面是否完整（对照 §8.3 十步逐项核对）
2. 风险分级是否合理（对照 RSK 命中，含 RSK-13~16）
3. `mandatory` 是否都是真必改
4. `potential` 是否已明确"不改"的理由
5. 证据缺口是否接受
6. 跨 US 冲突如何排期
7. `biz_impact[]` 是否覆盖了所有受影响业务功能，且每个 `acceptance_note` 都写清了"要他确认什么"
8. 外部 actor 是否已逐条与平台快照核对
9. 未建模影响源是否已逐类过检查清单

**`accepted_gaps` 的写法**：

```yaml
accepted_gaps:
  - impact_id: IMPACT-011
    gap: "无法确认退款失败是否触发库存回滚"
    accepted_by: 张工
    accepted_at: 2026-11-26
    mitigation: "上线前在预发验证；若回滚缺失则本次不启用自动退款"
```

**没有 `mitigation` 的 `accepted_gaps` 无效**——接受缺口不等于不管理缺口。

### 8.13 A3 的退出条件

- [ ] `ART-30` / `ART-31` 存在
- [ ] C03、C04（post_gate）、C21、C22、C23、C24 通过
- [ ] 每个 `mandatory` 有证据、有 `rule_refs`/`acceptance_refs`
- [ ] 风险等级全部由 RSK 规则给出，`risk_rule_hits` 只含 `RSK-NN`
- [ ] 冲突已登记
- [ ] `evidence_gaps[]` 每条有四要素
- [ ] 每个 `mandatory` 触点有 `owner`、有 `business.biz_function_refs`、有完整的 `sensitivity` 六维度
- [ ] `biz_impact[]` 覆盖所有受影响业务功能，每条有 `acceptance_note`
- [ ] `external_actors[]` 每条有 `notify_channel`；`verified=true` 的有 `snapshot_ref`
- [ ] `unmodeled[]` 存在（可空），且 `unmodeled_check` 四类均已 `checked: true`
- [ ] `owner_rollup[]` 已生成，`owner` 全部落到真实姓名

---

## 9. A4 技术设计

### 9.1 职责与边界

| 做 | 不做 |
| --- | --- |
| 设计实现方案 `DESIGN-NNN` | 改需求（回 A2） |
| 写 ADR 记录关键决策 | 改影响范围（回 A3） |
| 列文件变更清单（含 `kind` 与 `seq`） | 写业务代码 |
| **建立 AC → 测试落点映射（TDD 契约）** | 生成测试代码（那是生成器的事） |
| 设计迁移、兼容、可观测、回滚 | 决定流程状态、替代人工审批或自行计算 ART-43 覆盖矩阵 |

**上下文白名单**：`ART-05`、`ART-20`、`ART-25`、`ART-30`、框架封装知识、命中的 `project-*` 技能（≤3 个）。**不得读 A5 的评审报告**（本轮内）。

### 9.2 产物

| 产物 | 文件 | 内容 |
| --- | --- | --- |
| **ART-40**（唯一事实源） | `04-design/technical-design-package.yaml` | 设计项、`adrs[]`、`file_changes[]`、**`ac_test_mapping[]`**、迁移回滚、检查项 |
| ART-41（视图） | `04-design/technical-design.md` | 由 `--render ART-41` 生成，**不手工写** |
| ART-43 | `04-design/design-coverage.yaml` | 适配器机械生成；A4 只写 `note` |
| 分片 | `04-design/shards/data.yaml`、`contract.yaml` | 数据/契约专项中间件；**仅在数据契约触点数 ≥5 时产出**，否则由主实例直接写入 `ART-40`（§2.11.2） |

### 9.3 DESIGN 字段

```yaml
designs:
  - id: DESIGN-002
    impact_refs: [IMPACT-007, IMPACT-008]
    ac_refs: [AC-004, AC-005]              # ★ 这个设计覆盖哪些验收标准
    description: "在 RefundService.applyRefund 入口增加余额校验，复用 AccountService.getAvailableBalance"
    status: confirmed
    rules: [R-004]
    approach: |
      1. 在 RefundService.applyRefund 参数校验后插入渠道判断
      2. 渠道=BALANCE 时调用 AccountService.getAvailableBalance(tenantId, userId)
      3. 金额 > 可用余额时抛 BizException(BALANCE_NOT_ENOUGH)
      4. 校验在事务外，避免长事务
    alternatives: "在 Controller 层校验（否决：多入口会漏）"
```

**`approach` 必须具体到可实施**：写"在 X 类的 Y 方法增加 Z 校验"，不写"增加校验逻辑"。

**`ac_refs` 是 TDD 链条的中间环**：`AC-004 → DESIGN-002 → 测试文件`。没有它，C25 无法把 AC 与测试落点连起来（只能靠 `file_changes[].ac_refs` 直接挂，但那会让"哪个设计覆盖哪条 AC"不可查）。

### 9.4 文件变更（含 `kind` 与 `seq`）

```yaml
file_changes:
  # seq 是本次变更内的执行顺序，从 1 开始，不可重复
  - seq: 1
    path: src/test/java/com/xxx/RefundServiceBalanceTest.java
    operation: add
    kind: test                     # ★ production | test | migration | config
    impact_refs: [IMPACT-007]
    design_refs: [DESIGN-002]
    ac_refs: [AC-004, AC-005]      # ★ 这个测试文件验证哪些 AC（C25 的输入）
    reason: "先写失败测试：余额不足应拒绝（TDD 第一步）"
  - seq: 2
    path: src/main/java/com/xxx/RefundService.java
    operation: modify
    kind: production
    impact_refs: [IMPACT-007]
    design_refs: [DESIGN-002]
    reason: "增加余额校验分支（使 seq=1 的测试转绿）"
  - seq: 3
    path: src/main/resources/db/migration/V12__refund_record_channel.sql
    operation: add
    kind: migration
    impact_refs: [IMPACT-008]
    design_refs: [DESIGN-003]
    reason: "refund_record 增加 channel 字段"
```

**为什么加 `kind` 和 `seq`**（这是 V6 相对 V5 的第二处结构性变化）：

| 字段 | 解决什么问题 |
| --- | --- |
| `kind` | V5 的 `file_changes[]` 混装生产代码、测试、DDL、配置。C25 无法判断"这个变更是不是测试落点"，也无法统计"测试文件数 / 生产文件数"这个 TDD 健康度 |
| `seq` | **TDD 的核心不是"有测试"，而是"测试先于实现"**。V5 无法表达这个顺序，于是 TDD 只能靠自觉。有了 `seq`，C25 可以机械判定"覆盖某设计的测试文件排在首个生产变更之前" |

**四条纪律**：

1. **每个文件变更必须同时挂 `impact_refs` 与 `design_refs`**（C11）。挂不上说明这个改动没依据。
2. **不允许"顺手重构"**。无关的格式化、重命名、包移动一律不得出现在清单里。
3. **文件变更数与需求规模要匹配**。默认阈值 25 个文件；超过必须在 ADR 里说明理由。新增文件超过 3 个同理。
4. **`kind=test` 的变更必须挂 `ac_refs`**，且至少一条。挂不上说明这个测试没有验收依据——那是"为了覆盖率而写的测试"。

### 9.5 AC → 测试落点映射 `ac_test_mapping[]`

这是 **TDD 链路的最后一环**，也是未来 UT 生成器的直接输入。

```yaml
ac_test_mapping:
  - ac_id: AC-004
    design_ref: DESIGN-002
    test_files:
      - path: src/test/java/com/xxx/RefundServiceBalanceTest.java
        method: applyRefund_balanceChannel_amountExceedsBalance_throwsBalanceNotEnough
        framework: junit5
        seq: 1
    coverage: full                 # full | partial | none
    note: null
    stub_requirements:
      - target: "AccountService.getAvailableBalance"
        strategy: mockito_stub
    fixtures: [AccountFixture]
  - ac_id: AC-005
    design_ref: DESIGN-002
    test_files:
      - path: src/test/java/com/xxx/RefundServiceBalanceTest.java
        method: applyRefund_balanceChannel_amountEqualsBalance_succeeds
        framework: junit5
        seq: 1
    coverage: full
    note: null
```

**字段用途**：

| 字段 | 谁消费 | 用途 |
| --- | --- | --- |
| `ac_id` / `design_ref` | C25 | 引用闭合校验 |
| `test_files[].path` / `method` | C25 + **UT 生成器** | 生成器直接往这个位置写骨架，不自己猜路径 |
| `test_files[].seq` | C25 | 与 `file_changes[].seq` 对照，判定 TDD 顺序 |
| `coverage` | C25 + G3 | `partial`/`none` 必须有 `note`，并在 G3 的 `notes` 里体现 |
| `stub_requirements[]` | UT 生成器 | 需要打桩的外部依赖，生成器据此产出 `@Mock` 与 `when(...)` |
| `fixtures[]` | UT 生成器 | 需要的数据准备类 |

**`coverage=none` 的合法情形只有两种**：AC 的 `automatable=false`（此时 C25 不要求落点），或该 AC 本期不实现（此时必须有 `note` 并由 G3 明确知悉）。**不允许用 `coverage=none` 掩盖"忘了写测试"。**

### 9.6 ADR

每个**关键决策**一条 ADR。什么算关键：技术选型、数据结构变更、契约变更、公共封装的使用或偏离、迁移方式、并发/事务策略。

```yaml
id: ADR-002
title: "余额校验放在 Service 层而非 Controller 层"
status: accepted            # proposed | accepted | rejected | superseded
context:
  - "退款有 3 个入口：自助、客服、定时补单"
  - "Controller 层校验会漏掉客服与定时入口"
options:
  - name: "Controller 层校验"
    reason: "改动集中"
    selected: false
    rejected_because: "多入口漏校验"
  - name: "Service 层校验"
    reason: "所有入口收敛到同一方法"
    selected: true
consequences:
  - "RefundService 增加对 AccountService 的依赖"
  - "需要处理 AccountService 不可用时的降级"
references: [IMPACT-007, DESIGN-002, R-004, AC-004]
```

**硬要求**：`options` ≥ 2，且**被否决的选项必须写 `rejected_because`**。只有一个选项的 ADR 不是决策记录，是说明文。

### 9.7 公共封装的使用与偏离

存量 SaaS 系统通常有自研的统一返回体、统一异常、审计切面、租户上下文工具、分布式锁。**必须优先复用。**

**复用的依据是 `project-*` 技能**（§3.10）。技能未建设时，A4 只能按通用 Spring 习惯设计，此时：

1. 必须新增 ADR，说明"按通用习惯设计，未核对项目公共封装"
2. 在 `compatibility.deviations[]` 登记，`reason` 写 `project_skill_missing`
3. **G3 需要架构师签署 `waiver_ref`**，未签署不得 `final`

确实无法复用（例如需要用新的重试语义）时：

```yaml
compatibility:
  deviations:
    - component: "统一重试组件 RetryTemplate"
      reason: "退款需要幂等键 + 指数退避，现有组件不支持幂等键"
      adr_ref: ADR-005
      waiver_ref: null          # G3 架构师签署后填 WAIVER-001
```

### 9.8 迁移、兼容、可观测、回滚

四个字段**不能空**，即使 `required: false` 也要写明理由：

```yaml
migration:
  required: true
  reason: "refund_record 表增加 channel 字段"
  steps:
    - "ALTER TABLE refund_record ADD COLUMN channel VARCHAR(16) DEFAULT 'ORIGINAL'"
    - "回填历史数据（分批，每批 1000 条）"
  order: "先 DDL 后发版"
  rollback: "ALTER TABLE refund_record DROP COLUMN channel（确认无代码引用后）"

compatibility:
  required: true
  strategy: "新增字段可选，旧客户端不传时默认 ORIGINAL"
  contracts: [ "POST /api/refund/apply 增加可选参数 channel" ]
  legacy_behavior: [ "旧版本调用方不传 channel，行为不变" ]
  deviations: []

observability:
  logging: "退款渠道、金额、校验结果写入业务日志"
  metrics: "refund_balance_check_fail_total（按租户标签）"
  tracing: "applyRefund 增加 span，标记 channel 与校验结果"
  audit: "退款操作写入审计表（既有 AuditAspect 覆盖）"

rollback:
  strategy: "应用回滚到上一版本，字段保留不删"
  data_rollback: "channel 字段默认值不影响旧逻辑，无需数据回滚"
  release_order: "DDL → 灰度 10% → 全量"
  gray_strategy: "按租户白名单，先 2 个内部租户"
```

**C20 校验迁移与回滚成对**：`migration.required=true` 时 `migration.rollback` 与 `rollback.data_rollback` 都不能空。DDL 含 `DROP`/`TRUNCATE`/改类型时，必须有人工签署的 `risk_acceptance`。

### 9.9 覆盖矩阵 ART-43

```yaml
rows:
  - ref_id: R-004
    ref_type: R
    design_id: DESIGN-002
    section: "9.3 DESIGN-002"
    status: Covered
    note: null
  - ref_id: AC-004
    ref_type: AC
    design_id: DESIGN-002
    section: "9.3 DESIGN-002"
    status: Covered
    note: null
  - ref_id: IMPACT-009
    ref_type: IMPACT
    design_id: null
    section: null
    status: Missing
    note: "该触点属客服入口，本期不改；已在 G2 accepted_gaps 记录"
```

**要求**：

1. `status=Missing` 必须有 `note`（C17），否则视为漏覆盖。
2. A4 只提供设计项、需求/影响引用和文件清单，**不自行计算或声明最终覆盖矩阵**。适配器基于 A2/A3/A4 事实源机械生成并复算 `ART-43`；A5 独立复核其语义覆盖是否真实。
3. **覆盖率不设统一阈值**。`Missing` 有合理理由才可提交 G3 裁决；强行要求 100% 会逼出假覆盖。

**V6 的补充**：`ref_type` 现在包含 `AC`，且 `ART-43` 的行来源增加了 `ART-25.acceptance_criteria`。原因很简单——**AC 是需求的一部分，如果覆盖矩阵只查 `R-NNN`，会出现"规则被设计覆盖了但对应的 AC 没人管"的空洞**，而那正是测试最容易漏的地方。

### 9.10 设计检查项

| 层 | 检查什么 | 常见失败 |
| --- | --- | --- |
| 分层 | Controller 只做参数与响应，业务在 Service | 业务逻辑写进 Controller |
| 事务 | 事务边界在 Service；无嵌套事务；无长事务（>3s） | 校验放在事务内导致锁等待 |
| 幂等 | 有幂等键且可落库；重复请求结果一致 | 只靠前端防重 |
| 并发 | 有竞态分析；锁的粒度与顺序明确 | 无锁扣减 |
| 异常 | 走统一异常处理；错误码有定义 | 抛 RuntimeException |
| 复用 | 公共封装优先；偏离走 ADR | 重造轮子 |
| 复杂度 | 方案复杂度与需求规模匹配 | 简单需求引入新中间件 |
| **可测性** | **每条 `automatable=true` 的 AC 有可落点的测试设计；测试先于实现** | 先写实现再补测试（C25 拦） |

### 9.11 A4 的退出条件

- [ ] `ART-40` / `ART-41` / `ART-43` 存在
- [ ] C05、C06、C07、C11、C15、C17、C19、C20、**C25** 通过
- [ ] 每个 `mandatory` 触点都有 `designs[].impact_refs` **且** 有 `file_changes[].impact_refs`
- [ ] 每个 `DESIGN` 被至少一个 ADR 覆盖
- [ ] 契约类触点有兼容策略
- [ ] 迁移/回滚/观测/灰度四段非空
- [ ] **每条 `automatable=true` 的 AC 都在 `ac_test_mapping[]` 有 `coverage=full` 的条目**
- [ ] **`file_changes[]` 的 `seq` 连续无重复，且每个设计的测试变更排在首个生产变更之前**

---

## 10. A5 独立评审

### 10.1 职责与边界

A5 是**唯一**能对前四阶段说"不"的角色，它必须独立。

| 做 | 不做 |
| --- | --- |
| 独立检索验证影响面 | 复用 A3 的检索结果 |
| 复核需求覆盖、设计正确性、契约、SaaS 风险 | 替 A4 改设计 |
| **复核 AC 是否可断言、是否被测试真实覆盖** | 生成或修改测试代码 |
| 报出 A3 未识别的触点 | 把 A3 的 `EVIDENCE-NNN` 当自己的证据 |
| 给结论与修订指令 | 决定是否豁免（人） |

**上下文白名单**：全部正式产物（`ART-10/20/25/30/40/43`）+ `ART-01` + `ART-04`。**不得把 A1–A4 的结论当证据**——它只能当"待验证的断言"。

### 10.2 独立性要求（硬性）

**A5 恒为单实例**（`budgets.dispatch.per_stage.A5 = 1`，§2.11.2）。V5 允许"按专题并行多个 A5 实例 + 一个综合评审"，V6 取消这条路，理由在 §2.11.2 已经写明：**综合评审实例没有独立检索，它只能读各专题的结论，于是独立性在最后一步被自己的汇总抵消了。** 独立性真正依赖的是下面这张表里的"自己发起检索"，不是"实例更多"。

| 要求 | 数值 | 记录方式 |
| --- | --- | --- |
| 独立检索次数 | ≥ 10 次（检索/读文件/图谱查询合计） | `ART-50.independent_verification.queries[]` 记检索词与范围 |
| 每个 mandatory 触点的调用方检索 | ≥ 1 次 | 同上 |
| 契约类触点的消费方检索 | ≥ 1 次 | 同上 |
| 租户路径检索 | ≥ 1 次 | 同上 |
| 配置引用检索 | ≥ 1 次 | 同上 |

**"独立"的定义**：A5 自己发起检索并自己读结果，不是读 A3 的报告说"这里有个影响"。检索词可以相同，但必须自己执行、自己看代码。

**为什么必须是 10 次**：这个数字不是精确的科学结论，是工程经验下限。低于它，评审基本等于"读一遍 A3 的报告然后说看起来没问题"，共同盲区必然存在。

### 10.3 八层评审

| 层 | 检查什么 | 失败必须给什么 |
| --- | --- | --- |
| **L1 需求覆盖** | 规则→设计映射、**AC→测试映射**、范围是否被扩大、推断是否被当已确认 | 具体的 `R-NNN` / `AC-NNN` 编号 |
| **L2 影响覆盖** | 调用方、数据、消息、Job、配置权限、租户、**外部 actor** 七类是否都查了；双中枢两侧是否都锚定 | `file:line` 或 `graph:<node>`，**仅凭命名猜测不算** |
| **L3 设计正确性** | 分层、事务边界、幂等、竞态、异常、复杂度 | 具体代码位置与问题描述 |
| **L4 数据与契约** | DDL 可逆、大表锁、回填可重入、API 兼容、MQ 兼容、缓存一致、迁移回滚成对 | 契约对照（改前/改后） |
| **L5 SaaS 与检查项** | 复核 A4 的检查项结论，查漏项与虚假 `not_applicable`；**`project_skill_missing` 记录** | 检查项 ID + 理由 |
| **L6 发布与回滚** | 发布顺序与迁移一致、新旧同跑、灰度维度、回滚后数据可读、不可逆操作有备份 | 具体步骤问题 |
| **L7 合理性** | 文件变更数与需求规模匹配（默认阈值 25）、无关重构、新中间件必要性 | 变更清单位置 |
| **L8 跨 US 一致性** | 与 portfolio 其他 US 冲突、依赖上游版本一致、未登记即阻断 | US 编号与冲突点 |

### 10.4 AC 可验证性复核 `ac_verification[]`

L1 中新增一个机械可核对的子项：**A5 必须逐条判断"这条 AC 的断言是否真的能被写出来"**，并把结论落成字段。

```yaml
ac_verification:
  - ac_id: AC-004
    verdict: pass                  # pass | weak | wrong
    assertion_check: "then[0] 是 exception + BALANCE_NOT_ENOUGH，可写成 assertThrows + 错误码断言"
    test_mapping_check: "RefundServiceBalanceTest 的方法名与 test_hint 一致，stub 覆盖 AccountService"
    issue: null
  - ac_id: AC-007
    verdict: weak
    assertion_check: "then[0] expected 为'正确返回订单列表'，无 assertion_kind 可判定的具体值"
    test_mapping_check: "coverage=full 但测试只断言 size>0"
    issue: "AC 过弱，测试形同虚设"
```

| `verdict` | 含义 | 后续 |
| --- | --- | --- |
| `pass` | 断言具体、测试落点真实覆盖 | 无 |
| `weak` | 断言能写但不足以发现问题（如只断言非空） | 非阻断问题，建议补强；进 G3 `notes` |
| `wrong` | 断言写不出来，或测试与 AC 不符 | **阻断问题**，`return_to: A2`（AC 问题）或 `A4`（映射问题） |

**为什么这条必须独立于 C25**：C25 只检查"有没有落点"，它无法判断"这个落点是否真的在验证这条 AC"。一个 `coverage=full` 但只断言 `assertNotNull(result)` 的测试，C25 会放过，而它给出的是虚假的绿灯。**机械校验查存在性，A5 查有效性——这是 P9 的直接应用。**

### 10.5 结论与问题

```yaml
conclusion: CONDITIONAL_PASS      # PASS | CONDITIONAL_PASS | FAIL
round: 1
issues:
  - id: REVIEW-003
    category: impact_coverage      # 14 类之一
    description: "客服入口的退款也会走 RefundService.applyRefund，A3 未识别"
    references: [IMPACT-007]
    evidence: [ "file:src/main/java/com/xxx/CsRefundController.java:31" ]
    recommendation: "补充 IMPACT-012 并在设计里覆盖"
    return_to: A3
    status: open                   # open | closed | accepted
    blocking: true
    check: L2
conditions:
  - id: COND-001
    description: "补充客服入口影响点与设计"
    status: open                   # open | closed
    closed_at: null
    closed_by: null
    closed_note: null
```

**三种结论的判定**：

| 结论 | 条件 | 后续 |
| --- | --- | --- |
| `PASS` | 无 `blocking: true` 且 `status: open` 的问题 | 进 G3 |
| `CONDITIONAL_PASS` | 有非阻断问题，`conditions[]` 全部有明确关闭条件 | **条件未关闭不得进 G3**（C08 + G3 前置） |
| `FAIL` | 存在阻断问题（需求无法实现、数据/资金/权限风险、契约不兼容、覆盖缺失、跨 US 冲突未处理、**AC 断言不成立**） | 回 `DESIGN_REVISION` |

### 10.6 条件的关闭（三步，缺一不可）

1. 责任人确认已完成（谁、什么时候、怎么验证的）
2. 写 `conditions[].status=closed` + `closed_at` + `closed_by` + `closed_note`
3. A5 生成新版本、重跑 C08

**未关闭的条件阻塞 G3**。不接受"口头确认已完成"。

### 10.7 回流与轮次（**WF2 统一 3 轮，超限终止**）

#### 10.7.1 为什么收敛成一个计数器

V5 按问题类型分设六个计数器：需求 1、AC 1、影响 1、设计 2、证据 2、空返回 1。它在纸面上"每类问题都有上限"，实际有两个洞：

1. **换类型绕过**：同一个根因（比如"A3 漏了客服退款入口"）第一次以 `impact_rerun_count` 回流一次，A3 补了入口但没补全，A5 复审时以 `revision_round` 再回流一次，A4 改了设计后 A5 又报出关联遗漏，第三次以 `impact_rerun_count` 回流——**每个计数器都没超限，实际已经返工三次**。
2. **跨环节不受控**：需求问题走 `REBASELINE` 回 WF1，这条路径**不消耗 WF2 的任何计数器**。一个需求反复改三次，WF2 的计数器全是 0。

**收敛后的口径**：`wf2_rework_round` 是 **US 级累计**，不是阶段级、不是问题类型级。凡导致 WF2 已经产出的产物被判失效、需要重派 A3/A4/A5 的事件，都 +1。**包括 `REBASELINE` 回 WF1 后再进 WF2。**

| 事件 | 计数 | 回流目标 |
| --- | --- | --- |
| A5 `FAIL`（任何问题类型：需求/AC/影响/设计/证据） | `wf2_rework_round += 1` | 按 `return_to` 回 A3 或 A4；需求与 AC 问题置 `REBASELINE` 回 WF1 |
| G2 `REJECTED` 后重跑 A3 | `wf2_rework_round += 1` | A3 |
| G3 `REJECTED` 后重跑 A3/A4 | `wf2_rework_round += 1` | 按 `rejected_to` |
| `REBASELINE` 修复后重新进 WF2 | `wf2_rework_round += 1` | WF1 → B0 → WF2 |
| A3 自环补证（`evidence_retry`） | **不单独计数**，但**同一阶段第 3 次自环时 `wf2_rework_round += 1`** | A3 |
| 子代理空返回后重试一次 | **不计数**（这是故障，不是返工） | 同阶段 |

**上限 `wf2_rework_round = 3`**。达到 3 且再触发一次返工 → **终止**（§10.7.2），不是第 4 轮。

#### 10.7.2 超限：终止，不是 BLOCKED

**这是本次修订最实质的一处变化。** V5 的做法是超限 → `BLOCKED` + `DISPUTE.md`（争议报告：分歧点、双方理由、需谁裁决），等人裁决后恢复。

它的问题在于：**`BLOCKED` 是可恢复状态，而"返工三次仍未收敛"恰恰说明继续按原路径跑不会收敛。** 实践中的结果是人看一眼争议报告，说"再改一次试试"——于是又开了一轮，计数器重置或人手工加一个，四次、五次。**`BLOCKED` 把"该停了"变成了"暂停一下"。**

V6 改为：

```text
wf2_rework_round 达到 3 且再次触发返工
  → 适配器渲染 ART-53（问题文档，不是争议报告）
  → 状态置 TERMINATED（终态，不可恢复）
  → 保留全部已完成产物，标 artifact.status = draft + 记录失效范围
  → A0 向人交付 ART-53，说明"这条 US 在当前方案下无法收敛"
```

**`TERMINATED` 与 `BLOCKED` 的区别**：

| | `BLOCKED` | `TERMINATED` |
| --- | --- | --- |
| 语义 | 缺东西，补上就能继续 | 这条路走不通，需要换方案或换人 |
| 可恢复 | ✅ 人工解除后从 `return_to` 恢复 | ❌ **终态**；要再跑必须新建 US 或重新走 `CREATED` |
| 产物 | 保留，标 `STALE` | 保留，标 `draft` + 失效范围清单 |
| 交付物 | 阻断卡 | **`ART-53` 问题文档**（含全部未决问题与三轮返工轨迹） |

**为什么是终态而不是"可恢复的失败"**：如果它能被恢复，那么"终止"就只是"暂停"的另一种叫法，人会恢复它，然后第四次返工照样发生。**终态是一个承诺：这套流程认为它自己解决不了这个问题。** 这比无限重试诚实，也比 `BLOCKED` 有信息量——`ART-53` 里能看到三轮各改了什么、A5 每次报了什么、分歧在哪。

#### 10.7.3 `ART-53` 问题文档（终止报告）

它是**视图**（§12.1.2），由 `ART-00` / `ART-50` / `ART-30` / `ART-40` 机械投影，不是新的写者。

```markdown
# US-2026-001 终止报告（返工 3 轮未收敛）

> 终止时间 2026-12-17T15:40:00Z · 原因 wf2_rework_round=3 且再次触发返工
> 保留产物：ART-20:v3 / ART-25:v3 / ART-30:v4 / ART-40:v3 / ART-50:v4

## 一、未决问题（按阻断性排序）

### ISSUE-001 · 阻断 · 三轮均未关闭 · 来源 A5 REVIEW-007
- **问题**：客服入口的退款也走 RefundService.applyRefund，A3 未识别。
- **第 1 轮处置**：A3 补了 IMPACT-012（只覆盖 Web 端），A5 复审仍报。
- **第 2 轮处置**：A3 补了 IMPACT-015（覆盖客服端），A4 未在设计中回应，A5 报 L1 覆盖缺失。
- **第 3 轮处置**：A4 补了 DESIGN-009，A5 报该设计的回滚步骤与迁移顺序矛盾。
- **当前状态**：open
- **需要谁定**：架构师 + 客服端负责人
- **为什么流程内解决不了**：三轮分别卡在"影响未识别→设计未回应→设计自身矛盾"，
  每次都在不同环节暴露，说明**根因是客服端退款链路没有被建模**，不是某一处遗漏。

## 二、三轮返工轨迹

| 轮次 | 触发 | 回流目标 | 本轮改了什么 | A5 结论 |
| --- | --- | --- | --- | --- |
| 1 | A5 FAIL | A3 | IMPACT-012 | FAIL |
| 2 | A5 FAIL | A3 + A4 | IMPACT-015, DESIGN-009 | FAIL |
| 3 | A5 FAIL | A4 | DESIGN-009 回滚步骤 | FAIL |

## 三、如果继续，建议怎么做

（由 A5 在最后一轮的 `revision_instructions[]` 投影，不改写、不新增判断）

## 四、已确认可用的部分

ART-20/ART-25 已通过 G1 与 B0，需求基线可用；ART-30 的 D1/D2/D3/D5 维度结论可用，
D4 与整合结论因上述问题不可用。
```

**四个必须有的部分**：未决问题（带三轮轨迹）、返工轨迹表、A5 的继续建议（投影，不是新判断）、**哪些部分仍然可用**。最后一条最容易被忽略——终止不等于全部作废，`ART-20`/`ART-25` 已经过 G1 与 B0，换个方案重跑时不必从头做需求。

#### 10.7.4 门禁人工退回的计数（保留独立）

门禁退回**不消耗** `wf2_rework_round`，因为它计数的是"人否了"，不是"机器发现不对"：

| 计数器 | 计入事件 | 上限 | 超限 |
| --- | --- | --- | --- |
| `g1_rejection_count` | G1 `REJECTED` | 3 | **终止**（`ART-53`，原因 `g1_rejected_3_times`） |
| `g2_rejection_count` | G2 `REJECTED` | 3 | **终止** |
| `g3_rejection_count` | G3 `REJECTED` | 2 | **终止** |

**为什么门禁退回也终止而不是 `BLOCKED`**：人连续三次否掉同一份产物，说明的不是"缺东西"，而是"这份产物按这个方向做不出来"。继续走只会得到第四份同样被否的产物。`ART-53` 会把三次退回的 `notes` 和 `rejected_to` 并排列出来，让人看清分歧点在哪一层。

**为什么门禁退回不并入 `wf2_rework_round`**：两者可以同时发生——A5 判 `FAIL` 修好、G3 又退回，这是两个独立信号。合并计数会让"人否一次"吃掉一次机器返工额度，掩盖真实情况。**但两者超限的处置相同：终止 + `ART-53`。**

#### 10.7.5 三个角色各自做什么

A5 只提交修订指令，不自行启动返工；A0 只负责跨 Workflow 交接，不决定专业修订内容；Workflow 计数、判超限、触发终止。**超限时没有任何角色有权"再试一次"**——包括 A0，包括人。要重新做，必须新建 US 实例（`CREATED` 重新开始，`ART-53` 作为输入）。

### 10.8 A5 的退出条件

- [ ] `ART-50` / `ART-51` 存在
- [ ] 独立检索次数 ≥10 且已记录
- [ ] **`ac_verification[]` 覆盖全部 `automatable=true` 的 AC，无 `wrong` 结论**
- [ ] 结论与问题状态自洽（`FAIL` 必有 blocking open；`PASS` 必无）
- [ ] `CONDITIONAL_PASS` 的每个条件有关闭条件与责任人
- [ ] 轮次已写


---

## 11. 人工门禁

### 11.1 三道门禁的共同纪律

| 纪律 | 说明 |
| --- | --- |
| **只有 A0 通过操作技能能写审批记录** | 人作出决定后由 A0 记录（K9）。A1–A5 与 Workflow 都不能写 `APPROVED`，A5 不能给自己放行 |
| **操作技能不得由模型自主调用** | 六个操作技能（`start` / `run` / `gate` / `status` / `rerun` / `batch`）必须带 `disable-model-invocation: true`：**模型不能自行触发它们，只有用户能通过斜杠命令调用**。这不是性能限制，是门禁的物理前提——若模型能自己调 `gate`，就能自己给自己放行，P6 立刻失效。领域技能（`cac-workflow`、`cac-design-review` 等）**不得**带该字段 |
| **审批人必须是真实姓名** | 记 `approver: 张工`，不记 `approver_role: 架构师`。角色只是流程说明，责任要落到人。禁止代填、禁止"默认同意"、禁止"未回复记为通过" |
| **审批对象是事实源** | 人批的是机器要消费的那份 YAML；Markdown 视图只作阅读辅助 |
| **阻断项必须逐条清零** | 不是"整体感觉可以"，是逐条 `pass`。阻断项以稳定 ID 引用，不写自然语言描述 |
| **超时不改变结论** | 超时只提醒、升级，不产生任何自动通过或自动拒绝 |
| **退回必须给去向** | `rejected_to` 只能是 `A1` / `A2` / `A3` / `A4`，且必须写原因 |

### 11.2 G1｜需求确认

**时点**：A2 完成、`ART-26` 已渲染时。

**审批对象**：

| 产物 | 版本要求 | 为什么批它 |
| --- | --- | --- |
| `ART-20` 结构化需求包 | 与 `ART-10` 同 `baseline_id` | 机器后续消费的规则、后端范围与决策 |
| **`ART-25` 验收标准** | 同上 | **TDD 的输入契约；批它等于批了"什么算做对"** |
| **`ART-26` 问题文档（带答复）** | 同上 | 人批的是"我回答过这些问题，且答复已进产物" |

**十一条阻断项**（§6.7 已列，此处不重复）。

**通过时必须执行的动作**（按职责顺序）：

1. 审批人逐条为 `pending` 的 `DEC` 选定 option；A0 记录 `decided_by` / `decided_at`，不替人选择。
2. A0 恢复 WF1，A2 将相关规则改为 `decision_status=confirmed`、`source.type=human`、`confirmation_required=false`，更新受影响的 AC，并**生成 `A2-002`**（版本 +1），旧 bundle 标 `SUPERSEDED`。
3. 适配器重跑 C01/C02/C09/C26/C27 并重渲染 `ART-26`。
4. 校验通过后，A0 通过操作技能写入 `approvals.G1`；**然后启动 B0**（不是直接启动 WF2）。

**待定项的表达**：非阻断项可以在 G1 通过时仍处于 `deferred`，但必须列"条目、责任人、期限"并记录进 `approvals.G1.decisions`。**没有 `PARTIALLY_APPROVED` 状态**——状态只有一个 `APPROVED`，待定由 `deferred[]` 表达。

**退回**：范围问题 → `A1_RUNNING`；规则/AC/决策问题 → `A2_RUNNING`。计入 `g1_rejection_count`（上限 3，**超限 `TERMINATED`**）。

**SLA**：2 个工作日。到期提醒审批人；超 5 个工作日升级到技术负责人，**仍不自动通过**。

### 11.3 G2｜影响确认

**时点**：A3 完成时。

**审批对象**：`ART-30`（影响包，内含证据清单与缺口）。

**九条阻断项**（§8.12 已列）。

**`BLOCKER` 的处置规则（修正 V3 F-02 的死锁）**：

> V3 规定"有未决 BLOCKER 不得进入 `WAITING_G2`"，同时规定"BLOCKER 必须由 G2 裁决"。两条规则互相否定：高风险需求既进不了 G2，也得不到裁决，只能永久卡在 A2/A3。

本版：

| 情形 | 状态迁移 | 门禁表现 |
| --- | --- | --- |
| 有 `BLOCKER`，证据齐全 | **正常进入 `WAITING_G2`** | `gateSignals.blocker > 0`，审批页首屏置顶，必须逐条处置 |
| 有 `BLOCKER`，证据缺失（`evidence_gap` 非空） | 停在 `A3_RUNNING`，回补证据 | 不进门禁；**同一阶段第 3 次自环时 `wf2_rework_round += 1`**（§10.7.1） |
| 证据存在但引用断裂（C11/C19 fail） | 停在 `A3_RUNNING`，修复引用 | 同上 |

`BLOCKER` 的三选一处置：`accepted`（带 `mitigation`）/ `fixed`（补证据或改方案）/ `rejected`（判定为误报，需说明为什么 RSK 规则命中但实际不成立）。

**通过后**：写 `approvals.G2`，迁 `A4_RUNNING`。**退回**：`A3_RUNNING`，计入 `g2_rejection_count`（上限 3）**并 `wf2_rework_round += 1`**；任一超限即 `TERMINATED`。

**SLA**：1 个工作日。

### 11.4 G3｜设计交付确认

**时点**：A5 结论为 `PASS`，或 `CONDITIONAL_PASS` 且**全部 conditions 已 closed**。

**审批对象**：

| 产物 | 为什么批它 |
| --- | --- |
| `ART-40` 设计包 | 机器消费的主体；内含 ADR、文件清单与 **AC→测试映射** |
| `ART-43` 覆盖矩阵 | 需求（含 AC）是否真的被设计覆盖 |
| `ART-50` 评审报告 | 问题是否已闭环；内含修订指令与 AC 复核结论 |

**十条前置（缺一不得进入 G3）**，同样给稳定 ID：

| ID | 前置 |
| --- | --- |
| `G3-P01` | A5 结论为 `PASS`，或 `CONDITIONAL_PASS` 且 `conditions[]` 全部 `closed` |
| `G3-P02` | 无 `status=open` 的 `blocking` 问题 |
| `G3-P03` | G1、G2 均为 `APPROVED` |
| `G3-P04` | C01/C02/C03/C05/C06/C07/C11/C15/C17/C19/C20/**C25**/C26/C27/**C28** 全通过 |
| `G3-P05` | `rollback` 四段（`strategy`/`data_rollback`/`release_order`/`gray_strategy`）均有内容 |
| `G3-P06` | 无 `STALE` 产物 |
| `G3-P07` | 批次模式下 `ART-04` 冲突全部关闭 |
| `G3-P08` | `compatibility.deviations[]` 每项有 `waiver_ref`（架构师签署） |
| `G3-P09` | 不可逆 DDL 有 `risk_acceptance` |
| `G3-P10` | `accepted_gaps[]` 每项有 `mitigation` |

**通过后**：所有 bundle 置 `final`，写 `frozen_at`，迁 `COMPLETED`。

**退回**：按 `return_to` 回 `A1`/`A2`/`A3`/`A4`；回 A1/A2 时置 `REBASELINE`。计入 `g3_rejection_count`（上限 2）**并 `wf2_rework_round += 1`**；任一超限即 `TERMINATED`。

**SLA**：3 个工作日。

### 11.5 审批记录格式

```yaml
approvals:
  G2:
    status: APPROVED              # not_started | APPROVED | REJECTED
    approver: 张工                 # 真实姓名
    decided_at: 2026-11-26T14:30:00Z
    notes: "影响面认可；IMPACT-011 的缺口按 mitigation 执行"
    decisions:
      - IMPACT-011: "接受缺口，上线前预发验证"
    accepted_gaps: [IMPACT-011]
    rejected_to: null
    prev_approval_hash: sha256:...   # 哈希链，防断链
```

**字段纪律**：

- `approver` 为空 → 记录无效，不得推进
- `status=APPROVED` 但有未处置的阻断项 → 记录无效，C 规则拦
- `accepted_gaps` 只装 `impact_id`，具体承诺写 `decisions`
- `prev_approval_hash` 是上一条审批记录的哈希；断链即视为记录被改动。**G1 的这条哈希会被 B0 抄进 `ART-05.g1_approval_hash`**，C28 用它证明"冻结的基线确实对应这次审批"

### 11.6 门禁与变更分级

| 层级 | G1 | G2 | G3 | 说明 |
| --- | --- | --- | --- | --- |
| T0 | ✅ 完整 | ✅ 完整 | ✅ 完整 | 只缩减分析深度与 SLA，**不缩减门禁** |
| T1 | ✅ | ✅ | ✅ | — |
| T2 | ✅ 加严 | ✅ 加严 | ✅ 加严（架构师必到） | — |

**门禁数量恒为三道，与变更层级无关**。V5 的"`draft` 模式可跳过 G1/G2/G3"已随 `run_mode` 一并删除——跳过门禁的"快速跑一遍"在实践中会变成正式交付，这是 P8（自动化不等于无门禁）的直接反例。

---

## 12. 产物体系、版本与追溯

### 12.1 产物总表

#### 12.1.1 版本化事实源（11 个，机器判定只读它们）

| ID | 名称 | 产生 | 消费 | 内容 | 目录 |
| --- | --- | --- | --- | --- | --- |
| ART-00 | 工作流清单 | A0 | 全体 | 状态、门禁、计数、失效、阻断、**答复记录**、**`dispatches[]` 派发记录**、`degradations[]` | `00-workflow/` |
| ART-01 | 分析基线 | 人工提供，A0 登记 | A1–A5 | 六项基线 + `baseline_id` | `00-workflow/` |
| ART-04 | 批次清单 | 人/A0 | A1–A5 | 批次依赖与冲突（仅批次模式） | `00-workflow/` |
| **ART-05** | **需求基线冻结单** | **B0（`baseline.mjs`）** | **WF2 / A3–A5 / C28** | **`baseline_id`、逐项 `content_hash`、G1 审批哈希、WF2 启动清单** | `00-workflow/` |
| ART-10 | 需求快照包 | A1 | A2 / G1 | 快照、内容块、附件、后端范围、缺口 | `01-source/` |
| ART-20 | 结构化需求包 | A2 | A3 / G1 | 规则、决策、待定项、冲突、存量行为 | `02-requirement/` |
| **ART-25** | **验收标准包** | **A2** | **A4 / A5 / G1 / B0 / UT 生成器** | **AC 全量，TDD 契约格式（`then[]`+`assertion_kind`+`test_hint`）** | `02-requirement/` |
| ART-30 | 影响包 | A3 | A4 / G2 | 触点、证据、缺口、冲突、变更语义单、业务功能字典与映射、业务影响汇总、外部 actor 台账、数据契约、接口↔表映射边、未建模源、owner 汇总 | `03-impact/` |
| ART-40 | 设计包 | A4 | A5 / G3 | 设计项、ADR、文件清单（含 `kind`/`seq`）、**AC→测试映射**、迁移回滚、检查项 | `04-design/` |
| ART-43 | 覆盖矩阵 | 适配器机械生成；A4 只提供 `note` | A5 / G3 | 需求（含 AC）→设计→文件的落点 | `04-design/` |
| ART-50 | 评审报告 | A5 | G3 / 回流 | 结论、问题、条件、独立检索、修订指令、**AC 复核结论** | `05-review/` |

**为什么是 11 个而不是 19 个**：每个阶段只留**一个事实源**——同一批内容共享同一个写者、同一份版本、同一次读盘。V6 相对 V5 增加了两个（`ART-05`、`ART-25`），原因都是"它有了独立的写者与独立的读者"：`ART-05` 的写者是适配器不是 Agent，`ART-25` 的读者包含未来的 UT 生成器与 CI。

#### 12.1.2 人读视图（7 份，按需渲染，不版本化）

| ID | 名称 | 来源 | 生成方式 |
| --- | --- | --- | --- |
| ART-11 | 后端范围（视图） | ART-10 | `--render ART-11` |
| ART-21 | 需求澄清（视图） | ART-20 | `--render ART-21` |
| **ART-26** | **问题文档（视图）** | **ART-10.gaps + ART-20.oq/conflicts + ART-00.answers** | **`--render ART-26`** |
| ART-31 | 影响分析（视图） | ART-30 | `--render ART-31` |
| ART-41 | 技术设计（视图） | ART-40 | `--render ART-41` |
| ART-51 | 评审报告（视图） | ART-50 | `--render ART-51` |
| **ART-53** | **终止报告（视图）** | **ART-00 / ART-50 / ART-30 / ART-40** | **`--render ART-53`（仅 `TERMINATED` 时）** |

视图**不是产物**：不带 `artifact` 头、不参与任何 C 规则。目录里可有可无；缺了不算缺陷。需要人读时 `--render-all` 一次生成。**例外**：`ART-53` 在 `TERMINATED` 状态下是必有的——它是终止的唯一交付物，`--render-all` 不含它，必须显式渲染。

**`ART-53` 为什么也是视图**：它 100% 由 `ART-00.transitions[]`、`ART-50` 各轮的 `issues[]`/`revision_instructions[]`、`ART-30`/`ART-40` 的版本号投影而来，没有独立写者。**但它是唯一一个"终止时才渲染、且终止时必须渲染"的视图**——这是它与其他六份的区别，不是它变成事实源的理由。

**`ART-26` 为什么是视图而不是事实源**：它 100% 由 `ART-10.gaps[]`、`ART-20.open_questions[]`、`ART-20.conflicts[]`、`ART-00.answers[]` 机械投影而来，没有独立写者，也没有任何判定需要读它（C27 读的是 `ART-26` 背后的字段，不是 Markdown 本身）。**给人看的东西不必是事实源，但事实源必须能机械生成给人看的东西。**

#### 12.1.3 为什么精简：读写次数是一等成本

中间件产物不是免费的。一个产物被创建，就带来四笔持续开销：**写盘、每次校验的读盘、版本号对账、上游变更时的失效传播**。

**精简的三条判据**（只砍满足全部三条的产物）:

1. **没有独立读者**：没有任何 C 规则或阶段读取它。
2. **没有独立写者**：与上游同一次落盘产生，拆开只是多一个文件。
3. **不能机械投影**：内容无法从上游确定性算出。

按这三条：ART-32/44/52 命中 1+2，ART-22 命中 2，ART-42 命中 2，七份 Markdown 视图命中"机器从不消费"。

**V6 新增两个产物时同样用这三条反查**：

| 新产物 | 独立写者？ | 独立读者？ | 不能机械投影？ | 结论 |
| --- | --- | --- | --- | --- |
| `ART-05` | ✅ 适配器（不是 A0、不是 A2） | ✅ WF2 启动 + C28 | ✅ 需要哈希与序号分配 | **应当独立** |
| `ART-25` | ⚠️ 同为 A2 写 | ✅ A4/A5/G1/B0/UT 生成器/CI | ✅ `then[]` 结构无法从规则投影 | **应当独立**（判据 2 不满足，但判据 1、3 强满足，且生命周期不同） |
| `ART-26` | ❌ 纯投影 | ❌ 机器不读 | ❌ 全可机械生成 | **不独立，降级为视图** |
| `ART-53` | ❌ 纯投影 | ❌ 机器不读 | ❌ 全可机械生成 | **不独立，降级为视图**（终止时必渲染，§14.4） |

### 12.2 bundle 与版本

```yaml
# 引用格式
requirement_ref: A2-001:v2
acceptance_ref: A2-001:v2        # 同一 bundle，两个文件
baseline_ref: BASE-US-2026-001-01
impact_ref: A3-001:v3
```

**六条版本纪律**：

1. bundle 内**所有文件版本相同**。`ART-20` 与 `ART-25` 同属 `A2-001`，全部 v2。
2. 新版本 = 旧版本 + 1，**不跳号**。
3. 追加新版本前，必须能在 Git 里看到旧版本的 `sha256` 记录（不覆盖历史）。
4. 被替代的旧版本：`status: SUPERSEDED`（被新版本替代）或 `status: STALE`（上游变了，本阶段要重算）。**两者不同**：`SUPERSEDED` 是"这版已经不用了"，`STALE` 是"这版要重做但还没做"。
5. `final` 是终态，不可原地修改；要改必须新版本，且旧版本保持 `final` 与 `frozen_at`（历史可查）。
6. `render_revision` 只用于渲染件重排，**不改变 `version`**，不触发下游失效。

**`baseline_id` 与 `version` 是两个维度**：`version` 是"这个文件改了几次"，`baseline_id` 是"这一批输入被一起冻结成了哪一份基线"。同一个 `baseline_id` 下，各文件的 `version` 可以不同（A1 可能是 v2，A2 是 v3）；重新冻结会产生新的 `baseline_id`，但文件版本不一定变。

### 12.3 追溯链

每条需求必须能走完整条链，**任一环断开即为不完整**：

```text
US 原文块 (BLK-003)
  → 规则 (R-004)              [ART-20: rule.source.reference 指向 BLK]
  → 验收 (AC-004)             [ART-25: AC.rule_ids 含 R-004]
  → 触点 (IMPACT-007)         [ART-30: impact.rule_refs 含 R-004, acceptance_refs 含 AC-004]
  → 设计 (DESIGN-002)         [ART-40: design.impact_refs 含 IMPACT-007, ac_refs 含 AC-004]
  → 文件 (RefundService.java) [ART-40: file_change.impact_refs 含 IMPACT-007]
  → 测试 (RefundServiceBalanceTest.java) [ART-40: file_change.ac_refs 含 AC-004, kind=test]
  → 检查项结论 (CHK-xx)        [ART-40/A5: checklist]
```

**V6 在追溯链上多了两环**：`AC` 与 `测试文件`。原链是"需求→代码"，V6 是"需求→验收→代码→测试"——**没有验收这一环，追溯链回答不了"这段代码为什么存在"；没有测试这一环，回答不了"怎么证明它对"**。

**终止时追溯链会被截断，这是允许的，但必须可见**：`TERMINATED` 的 US 可能停在"触点→设计"之间，此时链尾缺失不是缺陷。`ART-53` 的"哪些部分仍然可用"一节必须写明每条已确认需求走到了哪一环——**因为下一个实例会从这里接着做，而不是从头做。**

**追溯查询**（`/cac-awf:status` 提供）：

- 给定 `R-NNN`：它被哪些 AC / IMPACT / DESIGN / 文件 / 测试覆盖
- 给定 `AC-NNN`：它的 `test_hint` 与实际测试落点是否一致
- 给定文件：它服务于哪些需求（反向追溯）
- 给定 `Missing` 覆盖行：它挂在哪条规则或 AC 上

**断链的处置**：断链不一定是错误（可能本期不做），但**必须有 `note` 说明**。无说明的断链 = 漏覆盖（C11/C17/C25 拦）。

### 12.4 覆盖矩阵的意义

`ART-43` 是本工作流**唯一的量化交付依据**。它回答一个问题：**需求里的每一条（规则与 AC），在设计里有没有落点？**

| `status` | 含义 | 是否阻断交付 |
| --- | --- | --- |
| `Covered` | 有设计、有文件 | 否 |
| `Partial` | 有设计、文件不全 | 否，但必须写 `note` |
| `Missing` | 无设计 | 否，但必须写 `note` 并由 G3 明确知悉 |

**为什么 `Missing` 不自动阻断**：存量系统的很多需求是"本期只改一半"，强行 100% 覆盖会逼出假覆盖。真正该做的是**让缺口可见**，由人在 G3 决定接不接受。

---

## 13. 状态机（18 状态，全部可达、全部有出口）

### 13.1 设计原则

1. **每个状态必须有入口、出口、守卫、失败去向**；等待型状态必须能由明确的人工动作恢复；**唯一例外是终态 `COMPLETED` 与 `TERMINATED`，它们没有出边**。
2. **状态只表达"流程在哪"，不表达"问题多严重"**。风险等级与流程状态分开记录。
3. **三个环节共用同一底层状态机，不各造一套枚举**。
4. **WF1/B0/WF2 的路由合计覆盖这 18 个状态**，跨环节迁移只能经 A0 交接；一致性测试比对路由键集合。
5. **终态只有两个**：`COMPLETED`（做完了）与 `TERMINATED`（做不下去）。两者都不可恢复；区别是前者有交付物，后者只有 `ART-53`。

### 13.2 状态定义

V6 相对 V5 的差异：**删除 `WAITING_RUNTIME_EVIDENCE`**（它只是"补证据"，与 `A3_RUNNING` 的自环没有区别，多一个状态就多一条边和一处口径）；**删除 `COMPLETED_AUTO`**（随 `run_mode` 消失）；**新增 `BASELINE_FROZEN`**（B0 的产物状态）；**`RETURN_TO_WF1` 改名 `REBASELINE`** 并明确"必须重新过 B0"；**新增 `TERMINATED`**（返工/门禁/预算超限的终态，§14.4）。

| # | 状态 | 归属 | 含义与退出条件 |
| --- | --- | --- | --- |
| 1 | `CREATED` | A0 | US 已登记；人工提供的环境基线、工作树与 L0/L1 校验通过后到 `BASELINE_CONFIRMED`，失败到 `BLOCKED` |
| 2 | `BASELINE_CONFIRMED` | WF1 | 环境基线已登记；启动取数后到 `A1_RUNNING` |
| 3 | `A1_RUNNING` | WF1 | 取数、识读、归属；C13/C14 通过到 `A2_RUNNING`；阻断性故障到 `BLOCKED` |
| 4 | `A2_RUNNING` | WF1 | 需求结构化与 AC 产出；C01/C02/C19/C26 通过后到 `WAITING_G1`；范围错误回 `A1_RUNNING` |
| 5 | `WAITING_G1` | A0 / WF1 暂停 | 问题文档作答 + 需求审批；`APPROVED` → 触发 B0 并到 `BASELINE_FROZEN`；`REJECTED` → 回 A1/A2 |
| 6 | **`BASELINE_FROZEN`** | **B0（已完成）** | **`ART-05` 已写且 `passed=true`；A0 启动 WF2 → `A3_RUNNING`；任一输入变化 → `REBASELINE`；C28 失败 → `BLOCKED`** |
| 7 | `A3_RUNNING` | WF2 | 影响分析；到 `WAITING_G2` 或（补证据自环）`A3_RUNNING` |
| 8 | `WAITING_G2` | A0 / WF2 暂停 | 等 G2 决定；通过到 `A4_RUNNING`，退回到 `A3_RUNNING` |
| 9 | `A4_RUNNING` | WF2 | 技术设计、AC→测试映射与机械校验；通过到 `A5_RUNNING`，失败按修订规则返工或阻断 |
| 10 | `A5_RUNNING` | WF2 | 独立评审（含 AC 可验证性）；到 `WAITING_G3`、`CONDITIONAL_RESOLUTION` 或 `DESIGN_REVISION` |
| 11 | `CONDITIONAL_RESOLUTION` | A0 / WF2 暂停 | 等待条件逐项关闭并重新评审；通过后到 `WAITING_G3` |
| 12 | `DESIGN_REVISION` | WF2；跨域经 A0 | 按 `ART-50.revision_instructions[]` 定向返工，**`wf2_rework_round += 1`**；目标为 A1/A2 时置 `REBASELINE`；**轮次达 3 且再触发 → `TERMINATED`** |
| 13 | **`REBASELINE`** | **无，等待交接** | **A0 恢复 WF1 修复需求；完成后必须重新过 B0（新 `baseline_id`），再启动 WF2** |
| 14 | `WAITING_DEPENDENCY` | 当前环节暂停 | 等上游 US 或冲突裁决；解除后回原阶段，超时到 `BLOCKED` |
| 15 | `WAITING_G3` | A0 / WF2 暂停 | 等交付确认；通过到 `COMPLETED`，退回按 `return_to` 经 A0 回到相应环节；**`g3_rejection_count` 超限 → `TERMINATED`** |
| 16 | `COMPLETED` | A0 | 正式完成并冻结；**终态，无出边**；重开必须新建实例并判定失效范围和重开门禁 |
| 17 | `BLOCKED` | A0 | 等人工解除；记录恢复环节、恢复点、解决人和理由 |
| 18 | **`TERMINATED`** | **A0** | **返工轮次 / 门禁退回 / 派发预算超限的终态。`ART-53` 已渲染；产物保留并标注可用性；**终态，无出边**；重做必须新建实例并引用 `ART-53`（§14.4）** |

> **注**：上表共 18 个状态。V6 相对 V5 的净变化是 −1 +3 −1 = +1（删 `WAITING_RUNTIME_EVIDENCE`、删 `COMPLETED_AUTO`、增 `BASELINE_FROZEN`、增 `TERMINATED`、`RETURN_TO_WF1` 改名不增数），故由 17 变为 18。

### 13.3 关键转换与调度责任

| # | 从 → 到 | 守卫 | 调度责任 |
| --- | --- | --- | --- |
| T1 | `CREATED` → `BASELINE_CONFIRMED` | 环境基线、工作树、知识层校验通过 | A0 提供材料；适配器检查；A0 记录状态 |
| T2 | `BASELINE_CONFIRMED` → `A1_RUNNING` | WF1 已启动，取数成功 | WF1 派发 A1，A0 不代替获取 |
| T3 | `A1_RUNNING` → `A2_RUNNING` | C13/C14 通过 | WF1 路由（**不因缺口阻断**） |
| T4 | `A2_RUNNING` → `WAITING_G1` | C01/C02/C19/C26 通过，`ART-26` 已渲染 | WF1 停点；A0 执行 G1 |
| T5 | `A2_RUNNING` → `A1_RUNNING` | 上报 `scope_errors[]` | WF1 内部返工，不跨环节 |
| T6 | `WAITING_G1` → `BASELINE_FROZEN` | G1 `APPROVED` + C27 通过 + **B0 `passed=true`** | A0 记录人决定；B0 冻结；A0 记录状态 |
| T7 | `WAITING_G1` → `A2_RUNNING`/`A1_RUNNING` | `REJECTED` + `rejected_to` | A0 恢复 WF1，WF1 定向重派 |
| T8 | `BASELINE_FROZEN` → `A3_RUNNING` | C28 通过（哈希一致） | A0 启动 WF2 |
| T9 | `A3_RUNNING` → `WAITING_G2` | C03 等适用规则通过；**不要求"无 BLOCKER"** | WF2 停点；A0 把 BLOCKER 交 G2 处置 |
| T10 | `A3_RUNNING` → `A3_RUNNING` | 补证自环；**同一阶段第 3 次自环时 `wf2_rework_round += 1`** | WF2 记录轮次并定向重派 |
| T11 | `WAITING_G2` → `A4_RUNNING` | G2 `APPROVED`，BLOCKER 已处置 | A0 记录决定并恢复 WF2 |
| T12 | `WAITING_G2` → `A3_RUNNING` | G2 `REJECTED` | A0 恢复 WF2，WF2 重派 A3 |
| T13 | `A4_RUNNING` → `A5_RUNNING` | C05/C06/C07/C11/C15/C17/C19/C20/**C25** 通过 | WF2 冻结设计版本并派发 A5 |
| T14 | `A5_RUNNING` → `WAITING_G3` | `PASS`，或条件已关闭且 A5 复审通过 | WF2 停点；A0 执行 G3 |
| T15 | `A5_RUNNING` → `CONDITIONAL_RESOLUTION` | `CONDITIONAL_PASS` 且条件未全关 | WF2 停点；A0 组织落实，A5 复审 |
| T16 | `A5_RUNNING` → `DESIGN_REVISION` | `FAIL` 且 **`wf2_rework_round < 3`** | WF2 读取 `ART-50.revision_instructions[]`，决定固定路由 |
| T17 | `DESIGN_REVISION` → `A3`/`A4_RUNNING` | 目标版本已失效且修订指令已传递 | WF2 内部定向返工，完成后必须重跑 A5 |
| T18 | `DESIGN_REVISION` → `REBASELINE` | 问题确属需求、范围或 AC | WF2 置 `REBASELINE`；A0 显式交接，禁止嵌套调用 |
| T19 | `REBASELINE` → `A1`/`A2_RUNNING` | A0 已完成交接 | A0 恢复 WF1 |
| T20 | `REBASELINE` → `BASELINE_FROZEN` | WF1 修复完成 + **重新过 B0** | A0 记录；新 `baseline_id` |
| T21 | `WAITING_G3` → `COMPLETED` | 交付前置、门禁和校验全通过 | A0 记录 G3，核验交付许可后正式交付 |
| T22 | `WAITING_G3` → `A1`–`A4_RUNNING` | G3 `REJECTED` + `rejected_to`，且 `g3_rejection_count` 未超限 | A0 恢复到 WF1 或 WF2；回 A1/A2 时置 `REBASELINE` |
| T23 | 任意 → `WAITING_DEPENDENCY` → 原阶段 | 依赖未解除 / 依赖已解除 | 当前环节停点；A0 跟进依赖 |
| T24 | 任意 → `BLOCKED` | 人工阻断、不可恢复异常、**C28 失败**、C29 派发越界 | Workflow 记录原因并停点；A0 协调恢复 |
| T25 | `BLOCKED` → 人工指定状态 | 解决人、恢复环节、恢复点与理由齐全 | 仅 A0 通过操作技能恢复 |
| **T26** | **任意（除终态）→ `TERMINATED`** | **`wf2_rework_round = 3` 且再触发返工；或 `g1/g2/g3_rejection_count` 超限；或派发预算耗尽且无可砍维度** | **WF2 渲染 `ART-53`，Workflow 提交迁移建议，A0 写入终态；无出边** |

### 13.4 状态迁移的八条规则

1. **只有 A0 通过操作技能能改全局 `status`**。Workflow 只提交迁移建议，专业 Subagent 只写产物文件。
2. **每次迁移写 `ART-00.transitions[]`**：`{at, from, to, run_id, reason, operator, checks[]}`。人工决定必须同时写 `approvals`。
3. **守卫不满足不得迁移**，保持原状态并记 `failed_transition{from,to,reason}`，不允许"先过去再补"。
4. **迁移请求带 `run_id` 与输入版本**；过期运行返回的结果不得覆盖新运行或人工决定。
5. **同状态可重复进入**，但只有内容实际变化才递增产物版本。
6. **迁移前重跑适用的 C 规则**，不复用上一次的 `checks[]`。
7. **跨环节必须经过 A0**，跨阶段返工必须带修订指令；A1–A5 不能自行跳转。
8. **终态没有出边**。`COMPLETED` 与 `TERMINATED` 一旦进入即不可迁移；"重开"不是迁移，是新建实例（新 `run_id`）。**把终态写成可恢复，等于取消了终止。**

### 13.5 状态与门禁的对应

| 门禁 | 所属环节 / 协同者 | 通过后 | 退回后 |
| --- | --- | --- | --- |
| G1 | WF1 暂停，A0 组织审批 | **B0 冻结**，然后 A0 启动 WF2 → `A3_RUNNING` | A0 恢复 WF1，到 `A2_RUNNING`（范围问题到 `A1_RUNNING`）；**`g1_rejection_count` 达 3 → `TERMINATED`** |
| G2 | WF2 暂停，A0 组织审批 | 恢复 WF2，进入 `A4_RUNNING` | 恢复 WF2，进入 `A3_RUNNING`，**`wf2_rework_round += 1`**；**达 3 → `TERMINATED`** |
| G3 | WF2 暂停，A0 组织审批与交付 | 进入 `COMPLETED`，A0 正式交付 | A0 按 `return_to` 恢复 WF1 或 WF2，**`wf2_rework_round += 1`**；回 A1/A2 时置 `REBASELINE`；**`g3_rejection_count` 达 2 或轮次达 3 → `TERMINATED`** |

**三道门禁的退回都推进返工轮次**（G1 除外），因为它们都导致"WF2 已产出的产物被判失效"。G1 在 B0 之前，此时 WF2 尚未启动、`wf2_rework_round` 恒为 0，所以 G1 只用自己的 `g1_rejection_count` 计数（上限 3）。**两个计数器不是重复，是分工：一个数"机器发现不对"，一个数"人否了"。**

### 13.6 增量重跑（按变化分类，统一口径）

| 变化 | 类型 | 重跑范围 | 重置门禁 | **重过 B0** |
| --- | --- | --- | --- | --- |
| US 正文/附件变更 | `source` | A1→A5 | G1, G2, G3 | ✅ |
| 内容块归属/剔除项 | `a1_scope` | A1→A5 | G1, G2, G3 | ✅ |
| 规则/范围 | `a2_rules` | A2→A5 | G1, G2, G3 | ✅ |
| **AC 变更（断言/边界）** | **`a2_ac`** | **A2→A5** | **G1, G2, G3** | ✅ |
| 决策记录 | `a2_decision` | A2→A5 | G1, G2, G3 | ✅ |
| 需求仅措辞 | `a2_text` | 不重跑，重渲染 | 不重置 | ❌ |
| 触点/证据 | `a3_impacts` | A3→A5 | G2, G3 | ❌ |
| 影响仅措辞 | `a3_text` | 不重跑，重渲染 | 不重置 | ❌ |
| 设计/ADR/文件清单/**AC 映射** | `a4_design` | A4, A5 | G3 | ❌ |
| 评审结论/问题 | `a5_review` | A5 | G3 | ❌ |
| 检查项清单版本变化 | `checklist` | 按检查项适用阶段 | 对应阶段 | ✅ |
| 代码基线变化且命中触点 | `code` | A3→A5 | G2, G3 | ❌ |
| 代码基线变化但未命中 | `none` | 无 | 不重置 | ❌ |

**V6 新增 `a2_ac` 类型**：AC 变更的重跑范围与 `a2_rules` 相同，但**必须重过 B0**——因为 `ART-25` 在冻结清单里（§7.3 第 4 项）。若把 AC 变更当作"需求措辞"处理，会出现"设计基于旧断言、测试验证新断言"的错位，而这正是 TDD 链条最容易断的地方。

**失效处理八步**：

1. 适配器基于 diff、文件 hash 与版本引用计算受影响范围，不做业务语义猜测。
2. 专业 Subagent 生成内容变化后的新 bundle，旧版本留 Git（不覆盖）。
3. 下游 bundle 置 `artifact.status: STALE`，并在 `ART-00.stale[]` 记录。
4. A0 通过操作技能追加 `{stage, ref, reason, at, run_id}`。
5. `*_text` 类型只重渲染、更新 `render_revision`；语义变化必须重派对应专业 Subagent。
6. A0 按事实源规则重置受影响门禁，Workflow 不自行清除审批。
7. 命中 A1/A2 时，A0 恢复 WF1；命中 A3–A5 时恢复 WF2；从**最早受影响阶段**继续。
8. 批次模式下若影响其他 US，A0 只在 `ART-04` 登记 `needs_review`。

**判断不了怎么办**：适配器先读 `git diff` 和 `human_edits[]` 的字段摘要；仍无法机械分类时停点交 A0，由人确认变化类别，不得由 Workflow 猜测语义，也不得默认"一律全量重跑"。

### 13.7 人工修改的处理

| 修改了什么 | 类型 | 重验门禁 | 处置 |
| --- | --- | --- | --- |
| 内容块归属/剔除项 | `a1_scope` | G1, G2, G3 | 从 A1 起重跑 |
| 需求规则 | `a2_rules` | G1, G2, G3 | 从 A2 起重跑 |
| **验收标准** | `a2_ac` | G1, G2, G3 | 从 A2 起重跑，**重过 B0** |
| 决策记录 | `a2_decision` | G1, G2, G3 | 从 A2 起重跑 |
| 需求文案（不改语义） | `a2_text` | 无 | 重渲染 + 记 `human_edits` |
| 影响触点/证据 | `a3_impacts` | G2, G3 | 从 A3 起重跑 |
| 设计/ADR/文件清单/AC 映射 | `a4_design` | G3 | 从 A4 起重跑 |
| 评审结论/问题 | `a5_review` | G3 | 从 A5 起重跑 |

**判定"仅措辞"的标准**（三条全满足才算）：

① 规则/AC/影响/设计的**结构化字段**（`description`/`title` 以外的 id、类型、状态、引用、数值、`then[]`）无变化；

② 覆盖矩阵的行数与 `ref_id` 不变；

③ 变更 diff 只涉及 `description` / `notes` / `reason` / `title` 四类自然语言字段。任一条不满足即按语义变更处理。

**字段级 diff 由适配器给出；无法机械判定的语义变化交 A0 请人确认，不由模型"感觉"，更不能直接改专业产物。**

---

## 14. 失败与降级

### 14.1 异常总表（15 类）

V6 相对 V5 的收缩：把"附件缺失/图片无法识别/超预算"三类合并为"需求获取不完整"（它们的处置完全相同：记 `GAP` + 继续 + 到 G1 说），把"图谱不可用/落后/漂移"合并为一类（处置都是降级证据类型）。**异常表变短不是覆盖变少，是同类项合并。**

同时新增第 15 类（派发超预算），并把第 11 类（回流轮次用尽）的处置从 `BLOCKED` 改为 `TERMINATED`。**这张表现在有两种结局，不是一种**：能补的进 `BLOCKED`（可恢复），补不了的进 `TERMINATED`（终态）。判据是"继续跑会不会更好"，不是"问题严重不严重"。

| # | 异常 | 检测方式 | 处置 | 用户可见输出 |
| --- | --- | --- | --- | --- |
| 1 | US 取不到 | `fetch.mjs` 失败 | `BLOCKED` | 缺哪个 URL/权限，需要谁开通 |
| 2 | **需求获取不完整**（附件缺失 / 图片不可识别 / 超图片预算） | `assets[]` 与链接不符；`parse_status ∈ unreadable/unsupported`；WF1 计数 | **记 `GAP` + `missing_parts`，继续**；渲染进 `ART-26` | 缺哪个附件/哪张图、缺什么、需要谁补、在 G1 的哪个问题编号 |
| 3 | 图谱不可用或漂移 | 查询超时/报错；版本对比；A3 静态复核 | 降级纯静态检索，`evidence.type` 降级，记 `graph_drift[]` | 哪些结论因此降级 |
| 4 | 运行时证据不可用 | 只读查询失败 | 记 `needs_runtime_confirm` + `evidence_gap`，**A3 自环补证或降级，不停点** | 哪些触点缺运行时证据 |
| 5 | 规则执行无法判定 | 适配器遇到歧义 | 进 `pendingHuman`，门禁里逐条给结论，不默认通过 | 具体哪条、需要什么判断 |
| 6 | 子代理空返回 | `null` | 重试 1 次 | 第二次仍空 → `BLOCKED` |
| 7 | 子代理越界写文件 | 目录比对 | C 规则 FAIL，产物回滚 | 写了哪个不该写的文件 |
| 8 | 达到 `maxActions` | 脚本计数 | `status: max_actions` 停 | 再执行 `/cac-awf:run` 继续 |
| 9 | 预算不足 | `budget.remaining() < 50000` | 主动停 | 剩余预算与建议 |
| 10 | 审批超时 | SLA 计时 | 提醒 + 升级，**不自动通过** | 超期天数与升级对象 |
| 11 | **返工轮次用尽** | `wf2_rework_round = 3` 且再次触发返工；或 `g*_rejection_count` 超限 | **`TERMINATED` + `ART-53`**（§10.7.2） | 未决问题、三轮轨迹、哪些部分仍可用 |
| 12 | 环境基线过期 | C12 FAIL | 定向重跑（按 §13.6） | 哪些文件变了、影响哪阶段 |
| 13 | **需求基线不一致** | **C28 FAIL（`ART-05` 哈希不符）** | **`BLOCKED`；A0 判定"误改"或"需求真变"，后者置 `REBASELINE`** | 哪个文件的哈希不符、声明值与实算值 |
| 14 | 跨 US 冲突 / 版本分叉 | C16 / C09 FAIL | `WAITING_DEPENDENCY` 或 G2 合并审批；分叉按 `*_text` 或语义变更处理 | 与哪个 US 冲突、哪一对版本不一致 |
| **15** | **派发超预算且无法降级** | C29 FAIL / `budget.per_us` 将超且已无可砍维度 | 降级并留痕；降级后仍超 → **`TERMINATED` + `ART-53`**（原因 `budget_exhausted`） | 派发次数、超在哪个阶段、砍了什么 |

### 14.2 `BLOCKED` 的标准输出

`BLOCKED` 必须产出三样东西：

**1. 阻断卡（写进 `ART-00.blocked_reasons[]`）**

```yaml
blocked_reasons:
  - id: BLK-001
    type: baseline_mismatch     # human_decision | missing_input | dependency | limit_exceeded | baseline_invalid | baseline_mismatch
    stage: A3
    summary: "ART-05 声明的 ART-25 哈希与磁盘不一致"
    detail: "ART-25 在冻结后被修改：AC-004 的 then[0].expected 由 400 改为 200"
    return_to: A2               # 恢复时回到哪个阶段（T25 用）
    needs: "确认这是误改还是需求变更；若为变更，重新过 B0"
    owner: 李工
    created_at: 2026-12-17T11:00:00Z
    resolution: null
    resolved_by: null
    resolved_at: null
```

**2. 终止报告 `05-review/termination-report.md`（`ART-53`）**——**仅在 `TERMINATED` 时产出**，`BLOCKED` 不产出。内容见 §10.7.3：未决问题（含三轮轨迹）、返工轨迹表、A5 的继续建议、**哪些部分仍然可用**。

> **`BLOCKED` 与 `TERMINATED` 的交付物不同，这是刻意的**：`BLOCKED` 是「缺东西，补上就继续」，所以它只需要一张阻断卡说清缺什么、找谁；`TERMINATED` 是「这条路走不通」，所以它需要一份完整报告说清三轮试过什么、为什么都不行、还剩什么可用。**把两者混成一份文档，会让终止看起来像一次暂停。**

**3. 用户可见的一句话摘要**（`/cac-awf:status` 首行）。

### 14.3 降级的三条底线

1. **降级必须留痕**：每一种降级都要写进 `ART-00.degradations[]`（什么能力不可用、影响了哪些结论、置信度如何变化）。
2. **降级不能改变门禁**：能力不可用不等于门禁可以通过。要么补证据，要么走 `accepted_gaps`。
3. **降级要有上限**：`evidence_gap` 占 `mandatory` 触点的比例超过 30% 时，**必须** `BLOCKED`——不是"SaaS 系统就是这样"，是这套分析已经不可信。

### 14.4 终止路径（`TERMINATED`）

**终止不是异常的一种处置，是一个终态。** §14.1 里有两类事件导向它：返工轮次用尽（第 11 类）与派发预算耗尽（第 15 类）。两者的共同点是——**继续跑不会更好，只会更久**。

#### 14.4.1 什么时候终止

| 触发条件 | 阈值来源 | `ART-53` 的 `termination.reason` |
| --- | --- | --- |
| `wf2_rework_round = 3` 且再次触发返工 | `limits.wf2_rework_round` | `rework_limit_exceeded` |
| `g1_rejection_count = 3` | `limits.g1_rejection` | `g1_rejected_3_times` |
| `g2_rejection_count = 3` | `limits.g2_rejection` | `g2_rejected_3_times` |
| `g3_rejection_count = 2` | `limits.g3_rejection` | `g3_rejected_2_times` |
| 派发预算耗尽且无可砍维度 | `budgets.dispatch.per_us` | `budget_exhausted` |
| A5 连续两轮报出**同一** blocking 问题且第二轮处置为空 | 见下 | `unrecoverable_defect` |

**最后一行需要解释**：如果 A5 报了同一个 blocking 问题，返工后 A5 又报一次，且这轮的修订指令里没有给出任何新的处置（`revision_instructions[]` 为空或与上轮完全相同），说明**返工环节没有理解问题**。此时继续第三轮是无意义的——但这一条**不自动终止**，而是强制把该问题升级进 `ART-53` 的"需要谁定"一节，并允许流程再走一轮。**它是预警，不是终止条件。**

#### 14.4.2 终止时保留什么

**终止不等于作废。** 必须保留并标明可用性：

| 产物 | 处置 | 为什么 |
| --- | --- | --- |
| `ART-20` / `ART-25`（已过 G1 + B0） | **保留，标 `status: draft`，注明"需求基线已确认，可直接复用"** | 需求确认是独立于设计的一次人工投入，重跑时不该重做 |
| `ART-05` | 保留 | 基线哈希是事实，重跑时可比对 |
| `ART-30` | 保留，按维度标注可用性（`D1/D2/D3/D5` 可用，`D4` 因问题不可用） | 影响分析的分片是独立产出 |
| `ART-40` / `ART-43` | 保留，标 `draft` + 失效范围 | 设计的部分结论可能仍可参考，但不得直接交付 |
| `ART-50` | 保留全部轮次 | 三轮轨迹是 `ART-53` 的主要素材 |
| `ART-53` | **生成**，作为唯一交付物 | 它是"为什么停下"的完整说明 |

**`preserve_partial: true` 是配置项而不是惯例**：终止时如果清空产物，人重跑就得从取数开始，而问题往往出在设计的某一处。**保留 + 标注可用性**才是终止的正确形态。

#### 14.4.3 重新开始的条件

`TERMINATED` 是终态，**不能恢复**。要重新做，必须：

1. A0 新建 US 实例（新 `run_id`，状态从 `CREATED` 开始）；
2. 新实例的 `ART-01` 里**必须引用旧实例的 `ART-53`**（`prior_termination_ref`）；
3. 若新实例复用了旧实例的 `ART-20`/`ART-25`，**必须重新过 B0**（哈希会变，因为 `baseline_id` 含实例序号）；
4. 旧实例目录保留，不删除、不覆盖。

**第 2 条是关键**：没有它，重新开始的人不会知道上次为什么失败，会重复同样的三轮。**终止报告的价值在于它是一次有成本的教训，必须被下一次消费。**

---

## 15. 交付物与完成标准

### 15.1 目录结构

```text
docs/awf/US-2026-001/
├── 00-workflow/
│   ├── workflow-manifest.yaml          # ART-00（状态、门禁、计数、失效、阻断、answers[]、dispatches[]）
│   ├── analysis-baseline.yaml          # ART-01
│   ├── portfolio.yaml                  # ART-04（仅批次模式）
│   └── baseline-freeze.yaml            # ART-05（B0 生成，含 launch_manifest）
├── 01-source/
│   ├── source-package.yaml             # ART-10（事实源，含 backend_scope）
│   ├── backend-scope.md                # ART-11 视图（可缺）
│   ├── raw.md                          # 只读快照
│   └── assets/                         # 只读附件
├── 02-requirement/
│   ├── requirement-package.yaml        # ART-20（事实源，含 decisions[]）
│   ├── acceptance-criteria.yaml        # ART-25（事实源，TDD 契约）
│   ├── requirement-clarification.md    # ART-21 视图（可缺）
│   └── open-questions.md               # ART-26 视图（G1 问答单，可缺）
├── 03-impact/
│   ├── impact-package.yaml             # ART-30（事实源）
│   ├── impact-analysis.md              # ART-31 视图（可缺）
│   └── shards/                         # A3 五维度分片
│       ├── D1.yaml                     # 业务影响；D2–D5 的必读输入
│       ├── D2.yaml                     # 代码影响
│       ├── D3.yaml                     # 数据与接口影响
│       ├── D4.yaml                     # 非功能及运行影响
│       └── D5.yaml                     # 外部依赖影响
├── 04-design/
│   ├── technical-design-package.yaml   # ART-40（事实源，含 adrs/file_changes/ac_test_mapping）
│   ├── technical-design.md             # ART-41 视图（可缺）
│   ├── design-coverage.yaml            # ART-43（适配器生成）
│   └── shards/                         # A4 数据/契约专项中间件
│       ├── data.yaml
│       └── contract.yaml
└── 05-review/
    ├── review-report.yaml              # ART-50（事实源，含 ac_verification[] 与各轮 revision_instructions）
    ├── review-report.md                # ART-51 视图（可缺）
    └── termination-report.md           # ART-53 视图（仅 TERMINATED 时，必有）
```

### 15.2 完成判定（DoD，21 项）

| # | 条件 | 校验方 |
| --- | --- | --- |
| 1 | 目录齐全，六个目录都有内容 | 适配器 |
| 2 | 全部必填字段非空 | 适配器 |
| 3 | 引用闭合：所有 `*_ref` / `rule_ids` / `references` / `ac_refs` 指向存在 | C09/C11/C25 |
| 4 | 每个事实源的 `content_hash` 与实际内容一致 | `SRC-HASH` + C28 |
| 5 | 无 `STALE` 产物 | 适配器核验，A0 确认交付许可 |
| 6 | A5 无 `status=open` 的 `blocking` 问题 | C08 + A5 专业复核 |
| 7 | 检查项全部有结论，`not_applicable` 有理由 | C15 + A5 语义复核 |
| 8 | G1、G2、G3 均为 `APPROVED` | 人审批，A0 核验记录 |
| 9 | 无 `draft` 状态的正式产物 | 适配器核验，A0 确认交付许可 |
| 10 | 批次模式：`ART-04` 冲突全关 | C16，A0 协调冲突裁决 |
| 11 | 需求获取：C13、C14 通过 | 适配器 |
| 12 | 需求完整：C01、C02、C19、C26 通过；**C27 通过（问题全部有答复）** | 适配器 |
| 13 | 影响完整：每个 `mandatory` 有 ≥1 有效证据；C03、C21–C24 通过 | 适配器 + A5 独立复核 |
| 14 | 设计完整：C05 两段通过；C06 全覆盖；C17 通过 | 适配器 + A5 独立复核 |
| 15 | 契约与迁移：C07、C20 通过；`compatibility.deviations` 全部有 `waiver_ref` | 适配器 + A5 + 架构师 |
| 16 | **TDD 就绪：C25 通过（每条可自动化 AC 有测试落点且测试先于实现）；A5 的 `ac_verification[]` 无 `wrong`** | 适配器 + A5 |
| 17 | 业务侧完整：每个 `mandatory` 有 `owner` 与 `biz_function_refs`；`biz_impact[]` 覆盖全部受影响业务功能 | 适配器 + A5 |
| 18 | 外部侧完整：`external_actors[]` 逐条有 `notify_channel` 且与平台快照核对；C22、C23 通过 | 适配器 + A5 |
| 19 | 盲区已暴露：`unmodeled_check` 四类均已检查；`ART-31` 首屏与 G2 审批页渲染了"未建模/未确认的影响源：N 个"；C24 通过 | 适配器 + A5 |
| 20 | **基线冻结有效：`ART-05.passed=true` 且 WF2 全程 C28 通过** | 适配器 |
| 21 | **派发合规：C29 通过；`ART-00.dispatches[]` 完整；单 US 派发数 ≤24 且各阶段 ≤预算** | 适配器 |

**附加三条非 DoD 但重要的检查**：

1. `ART-43` 的 `Missing` 行必须每条有 `note`，且 G3 的 `notes` 里明确提到"已知 N 处未覆盖，已接受"。
2. `unmodeled[]` 非空时，G3 的 `notes` 必须明确提到"已知 N 个未建模影响源，已接受"，并写清各自的 `how_to_clarify` 是否有人跟进。**盲区可以接受，但不能被忘记。**
3. `ac_test_mapping[]` 中 `coverage=partial/none` 的条目，G3 的 `notes` 必须逐条列出，并说明由谁在什么时间补。

### 15.3 A0 最终交付

A0 是唯一的正式交付入口。WF2 返回 `READY_FOR_DELIVERY` 后，A0 只能依据已登记的校验和人工审批结果组织交付，不得临时改写设计内容。

| 交付项 | 内容 | 来源 |
| --- | --- | --- |
| **需求基线** | 后端范围、规则、**验收标准（含 `test_hint`）**、已确认决策、已答复问题、未决事项 | `ART-05` 冻结版本 + G1 |
| 影响与风险 | 触点、证据、风险等级、接受的缺口及缓解措施 | A3 + G2 |
| 业务与外部影响 | 业务功能影响汇总、外部 actor 台账、数据契约、按 owner 的分发清单 | A3 + G2 |
| 未建模影响源 | `unmodeled[]` 与四类检查留痕，含每条的澄清路径与责任人 | A3 + G2 |
| 技术设计 | 技术设计正文、ADR、文件清单（含 `kind`/`seq`）、迁移/兼容/回滚 | A4 |
| **TDD 交接包** | **`ART-25` + `ART-40.ac_test_mapping[]`，即 UT 生成器的完整输入** | A2 + A4 |
| 覆盖与评审 | `ART-43`、A5 结论、条件关闭记录、**AC 复核结论**、已知限制 | 适配器 + A5 |
| 审批与交付摘要 | G1/G2/G3、`baseline_id`、版本、`frozen_at`、交付说明 | A0 的流程记录与汇总 |

若交付校验失败或人未批准，A0 返回明确的恢复建议与目标环节，不输出"已完成"。若用户临时提出新需求或设计意见，A0 启动变更/重跑流程，不亲自补写对应专业产物。

**`TERMINATED` 的交付是另一套**：A0 交付 `ART-53` 终止报告 + 保留产物的可用性清单，**不输出"已完成"，也不输出"待补料"**——后者会让人以为补个材料就能继续。交付话术只有一句：**这条 US 在当前方案下无法收敛，报告里写了三轮试过什么、还剩什么可用、需要谁定。** 要重做，A0 新建实例并在 `ART-01.prior_termination_ref` 引用本次 `ART-53`（§14.4.3）。

---

## 16. 验收与度量

### 16.1 一期验收清单

| 项 | 标准 | 验证方式 |
| --- | --- | --- |
| 流程可跑 | A0 依次启动 WF1、B0、WF2，从初始化到 `COMPLETED` 无人工改专业产物 | 实跑 3 个 US |
| 职责隔离 | A0 不做专业产出，Workflow 不做语义推理，Subagent 不改全局状态 | 权限测试 + 越界负例 |
| 固定编排 | 只有 WF1/B0/WF2 三个固定环节；阶段、依赖、停点与返工路径可静态审查 | DAG 与状态映射测试 |
| **不停点** | **A1/A2 执行期间对用户零打扰；单次 US 的人工交互轮次 = 门禁次数** | 实跑统计交互次数 |
| **问题文档闭环** | 故意造 3 个阻断缺口，`ART-26` 必须逐条渲染；不答则 G1 拦下（C27） | 负例测试 |
| **基线不可变** | 冻结后手改 `ART-25` 一个字符，WF2 启动必须被 C28 拦下 | 负例测试 |
| **AC 可测** | 每条 `automatable=true` 的 AC 都能被生成器产出可编译骨架 | 手工生成 3 条验证 |
| **TDD 顺序** | 故意把实现变更的 `seq` 排到测试之前，C25 必须 FAIL | 负例测试 |
| 并行有效 | 同阶段独立任务可并行；输入版本不一致或写范围相交时禁止并行 | 并行调度测试 |
| **派发受控** | 造一个"校验阶段产物"的派发，C29 必须 FAIL；造一个 A3 派 7 个实例的用例，必须降级为 4 并留痕 | 负例测试（C29） |
| **返工终止** | 造一个第 4 轮返工用例，流程必须进 `TERMINATED` 并产出 `ART-53`，且不可恢复 | 负例测试（§10.7.2） |
| **终止报告可用** | 检查 `ART-53` 四节齐全，且"哪些部分仍然可用"一节准确（新实例可复用 `ART-20`/`ART-25`） | 手工抽查 |
| 返工闭环 | WF2 可定向回 A3/A4；需求问题经 A0 回 WF1 并**重过 B0**；恢复后下游按依赖重跑 | 跨环节返工演练 |
| 门禁有效 | 故意造 1 个缺 AC 的需求，G1 必须拦下 | 负例测试 |
| 证据有效 | 故意造 1 条假 `file:line`，适配器必须 FAIL | 负例测试 |
| 独立评审有效 | A5 至少报出 1 个 A3 未识别的触点（M5） | 统计 5 个 US |
| 可追溯 | 任取 1 条规则，能查到文件清单与测试文件 | 手工抽查 |
| 可恢复 | 制造 1 次 `BLOCKED`，A0 按 `return_to` 恢复到正确环节 | 演练 |
| 版本不覆盖 | 任意 bundle 的历史版本与历史 `baseline_id` 可查 | 查 Git |
| 双中枢连通 | 任取 1 个变更字段，能从接口走到下游表，也能从表走回接口消费方 | 跑通 1 个真实变更 |
| 外部 actor 可见 | 故意留 1 个未登记的 binlog 写入账号，输出必须报出"未建模影响源：1 个" | 负例测试（C24） |
| 登记门禁四方向 | 造 4 个负例（幽灵声明/漏登记/路径漂移/幂等漂移），门禁必须逐条报出 | 负例测试（§8.8.2） |
| 敏感性可追问 | 任取 1 个 `insensitive` 判定，能读到 `insensitive_reason` 并被人复核 | 手工抽查（C21） |
| owner 可分发 | 任取 1 个 owner，能看到他名下全部影响点与"要他确认什么" | 手工抽查（`owner_rollup[]`） |
| **项目技能降级可见** | 故意不提供 `project-*`，G3 `notes` 必须出现"未加载 N 个项目技能" | 负例测试（§3.10.4） |

### 16.2 指标采集点

| 指标 | 采集点 | 频率 | 责任人 |
| --- | --- | --- | --- |
| M1 C 规则通过率 | `verify` 输出的 `checks[]` | 每阶段 | 适配器 |
| M2 引用失效率 | C09/C11/C25 结果 | 每阶段 | 适配器 |
| M4 事实源哈希自洽率 | `SRC-HASH` + C28 | 每阶段 / B0 | 适配器 |
| M16 owner 触达率 | `ART-30.impacts[]` 中 `owner` 非空占比 | 每 US | 适配器 |
| **M17 AC 可自动化率** | `ART-25` 中 `automatable=true` 占比 | 每 US | 适配器 |
| **M18 AC→测试落点覆盖率** | C25 复算 | 每 US | 适配器 |
| **M19 单 US 派发次数** | `ART-00.dispatches[]` 按 `stage`/`purpose` 分组计数 | 每 US | 适配器 |
| **M20 返工收敛率** | `ART-00.transitions[]` 中 `wf2_rework_round` 终值 | 每 US | 适配器 |
| 观察项 M3/M5/M6/M7/M8/M12/M15 | 见 §1.7 | 按阶段或每月 | 技术负责人 / A5 |
| 二期 M9/M10/M13/M14 | 需回归集与平台快照 | 二期 | 平台工程师 |
| 三期 M11 | 需语义校验器 | 三期 | 技术负责人 |

### 16.3 指标与阶段闸门的关系

| 阶段 | 哪些指标参与闸门 | 哪些只看不判 |
| --- | --- | --- |
| 一期 | M1, M2, M4, M16, **M18**, **M19** | M3, M5, M6, M7, M8, M12, M15, **M17**, **M20** |
| 二期 | + M9, M10, M13, M14 | M11 |
| 三期 | + M11 | — |

**规则**：**指标只有在采集点存在之后才能进闸门**。V3 在一期就把 M9/M10/M11 当成功标准，而 gold set 与语义校验器都不存在，等于给了一个测不出来也没人负责的数。

---

## 17. 决策记录与遗留前提

### 17.1 关键决策（V6 新增与变更部分）

完整决策表见 V5 §16.1（D-01…D-23，仍然有效）。以下是 V6 新增或推翻的条目：

| ID | 决策 | 理由 | 备选与否决原因 |
| --- | --- | --- | --- |
| **D-24** | **删除 `run_mode`（draft/final）** | 它同时承担三种含义（门禁是否必需、产物状态、交付许可），导致每处规则都要写"draft 除外"；实际效果是给了一条绕过门禁的隐性通道 | 保留 draft：与 P8 冲突，且"快速跑一遍"必然演变成正式交付 |
| **D-25** | **A1/A2 不停点，疑问集中到 G1** | 一次 US 被中断十余次；答复散落在对话里无法审计；缺口本该是需求的一部分 | 保留中途停点：交互成本随图片数线性增长，且无法机械校验"问题是否被回答" |
| **D-26** | **新增 B0 需求基线初始化环节** | "冻结"若只是约定，就无法发现输入被改动；B0 把冻结变成哈希事实（C28） | 把冻结塞进 WF1 尾或 WF2 头：生产者自己冻结自己的输入，等于没有冻结 |
| **D-27** | **AC 独立成文件 `ART-25`** | 有独立读者（A4/A5/UT 生成器/CI）、独立生命周期、独立字段形状 | 留在 ART-20 内：生成器要么读大文件，要么自己裁剪，裁剪逻辑成为第二处口径 |
| **D-28** | **AC 引入 `then[].assertion_kind` 与 `test_hint`** | 把"语义理解"从生成时前置到 A2 一次；错测试比没测试更糟（虚假绿灯） | 只写自然语言 `expected`：每次生成都要重新理解，偏差不可追溯 |
| **D-29** | **`file_changes[]` 增加 `kind` 与 `seq`** | TDD 的核心是"测试先于实现"，没有顺序字段就只能靠自觉；C25 需要它做机械判定 | 只列路径：无法区分测试/生产，无法校验顺序 |
| **D-30** | **问题文档 `ART-26` 定为视图** | 它 100% 由既有字段投影，没有独立写者，机器也不读它 | 定为事实源：多一份要与上游对账的数据，且会出现"人改了 Markdown 但答复没进 answers[]" |
| **D-31** | **项目通用代码技能预留八个槽位** | 项目惯例知识是 A3/A4 的主要依据，且会随代码腐烂，必须有 commit 锚点与降级链 | 不预留：A4 只能按通用 Spring 习惯设计，偏差不可见 |
| **D-32** | **删除 `PARTIALLY_APPROVED`** | 它与"条件未关不得推进"冲突，实践上等于带着半份需求往下走 | 保留：需要额外状态与出边，且与 `deferred[]` 语义重复 |
| **D-33** | **删除 `WAITING_RUNTIME_EVIDENCE` 状态** | 它只是"补证据"，与 `A3_RUNNING` 自环无区别；多一个状态就多一条边和一处口径 | 保留：状态机多一条边，路由表多一个键 |
| **D-34** | **`RETURN_TO_WF1` 改名 `REBASELINE` 并要求重过 B0** | 原设计"恢复 WF1 后重新启动 WF2"，新基线没有 `baseline_id`，追溯链断在这里 | 沿用原名：语义上暗示"回到 WF1"，但没说明回来后必须重新冻结 |
| **D-35** | **Subagent 只允许 A1–A5 五个角色，校验/门禁/渲染/归集一律不派** | 这些任务的输出能被代码复算，派 Agent 得到的是一段不可采信的自然语言（K3、P9、P13）；且派发次数无处记录、随产物规模自然膨胀 | 保留"校验 Agent"：它既做不到机械可靠，又让 M1 通过率失去意义；且每个阶段多一次完整上下文成本 |
| **D-36** | **A5 由多实例改为单实例** | 多实例的"综合评审"没有独立检索，只能读各专题结论，独立性在最后一步被自己的汇总抵消；独立性应落在"≥10 次自己发起的检索"这个可校验的量上 | 保留多实例：成本翻数倍，且需要额外一个实例来消解，而它做的正是 A5 本来的工作 |
| **D-37** | **A2 恒为单实例** | 规则、AC、决策、冲突共享同一套判断，拆开必然互相矛盾，或需要第四个实例来统一 | 按内容块拆分：矛盾会以"规则说 A、AC 说 B"的形式进入 A3，且无人负责统一 |
| **D-38** | **六个返工计数器收敛为 `wf2_rework_round` 一个（上限 3）** | 分类型计数会被"换个类型再回流一次"绕过——每个计数器都没超，实际已返工三次；且 `REBASELINE` 走跨环节路径时完全不消耗 WF2 的计数器 | 保留分类型：`impact_rerun` 与 `revision_round` 的语义差异不足以抵消被绕过的风险 |
| **D-39** | **返工超限终止（`TERMINATED`）而非 `BLOCKED`** | `BLOCKED` 可恢复，而"三次未收敛"恰恰说明继续按原路径不会收敛；实践结果是人说"再改一次试试"，于是有第四、五次 | 保留 `BLOCKED` + 争议报告：把"该停了"变成"暂停一下"，终止语义丢失 |
| **D-40** | **终止交付物是 `ART-53` 问题文档，不是争议报告** | `BLOCKED` 需要"缺什么、找谁"；`TERMINATED` 需要"三轮试过什么、为什么都不行、还剩什么可用"。两者信息结构不同，混用会让终止看起来像暂停 | 复用 `DISPUTE.md`：它按"分歧点/双方理由"组织，无法表达"同一根因在三轮中换了三个环节暴露"这种终止的典型形态 |
| **D-41** | **终止时保留产物并标注可用性（`preserve_partial: true`）** | 需求确认（G1）与基线冻结（B0）是独立于设计的人工投入，终止后重跑不该重做；清空产物会让重跑从取数开始，而问题往往只出在设计的一处 | 终止即清空：重跑成本翻倍，且旧实例的教训（`ART-53`）失去可对照的产物 |
| **D-42** | **门禁退回计数与返工轮次分开，但超限处置相同** | 两者可同时发生（A5 判 FAIL 修好、G3 又退回），合并会让"人否一次"吃掉一次机器返工额度，掩盖真实情况；但处置同为终止，因为两者都说明"这个方向做不出来" | 合并成一个计数器：无法区分"机器发现不对"与"人否了"，M20 的收敛率失去意义 |

### 17.2 待确认的三个前提（答案决定方案形态）

这三条不确认，§8.4 的边与 §8.7/§8.8 的登记表就只能按最坏情况设计。**建议动手前先问清。**

| # | 问题 | 影响什么 | 若答案是"最坏情况" |
| --- | --- | --- | --- |
| 1 | **血缘平台对 OLTP 库是字段级还是表级？** | 决定"改一个字段"能不能收敛到字段（§8.4.3 第 2 类边） | 只能给到"表"，字段级靠人工下钻；`data_contracts[].field` 的 `readers` 全部标 `needs_runtime_confirm` |
| 2 | **服务目录的消费方登记率大概多少？** | 决定接口侧是否必须靠网关日志兜底（§8.4.3 第 1 类边） | 低于 50% 时，`external_actors[]` 的 `verified` 普遍为假，M14 无法达标 |
| 3 | **数据访问方式分布如何？MyBatis XML 动态 SQL 占比多少？** | 决定「接口↔表」映射边能覆盖多少（M13） | 若占大头且大量用动态 SQL，纯静态解析准确率会是长期难题，必须**静态解析 + 运行时 SQL 采样**双保险 |

**共同点**：它们都是"外部能力现状"，A3 无法自行判断，也不能靠加强模型能力绕过。

### 17.3 V6 遗留的已知缺口（诚实记账）

| # | 缺口 | 影响 | 补齐条件 |
| --- | --- | --- | --- |
| G-1 | `.cac/lib/constants.mjs` 与 `checks.mjs` **尚未实现 C21–C29** | 本文对业务侧、外部侧、AC、基线与派发预算的约束目前只对人工评审有效，机械校验不会拦 | 按 §17.4 的顺序落地 |
| **G-5** | **`ART-53` 与 `TERMINATED` 尚未实现** | 目前返工超限只会停住，不会终止、不会出报告；`dispatches[]` 也还没有写入点 | `constants.mjs` 加状态、`gates.mjs` 加终止判定、`verify.mjs` 加 `--render ART-53` |
| G-2 | `project-*` 技能**尚未建设** | A3/A4 只能按通用 Spring 习惯工作；公共封装一致性无机械核对 | 由架构组按 §3.10.2 的元数据格式填充 |
| G-3 | **UT 生成器不在本方案范围** | 本版交付到"AC→测试落点"为止；生成器是独立项目 | 消费 `ART-25` + `ART-40.ac_test_mapping[]` |
| G-4 | 契约登记中心、外部 actor 观测通道、平台任务清单快照**均未建设** | 登记门禁只报告不阻断（§8.8.4 阶段一） | 元数据工程，跨团队 |

### 17.4 落地顺序（补实现时的最小改动集）

| 步 | 改什么 | 验收 |
| --- | --- | --- |
| 1 | `constants.mjs`：`STATES` 换 18 状态（含 `TERMINATED`）、`CHECKS` 加 C25–C29、`A3_DIMENSIONS` 加 D5、`A3_HORIZONTAL_KINDS` 加 `external`、`EVIDENCE_TYPES` 加 `contract_declared`、`RSK_RULES` 加 13–16、新增 `DISPATCH_ROLES` 与 `DISPATCH_BUDGET` | `--list-checks` 输出 28 条（C18 已退役） |
| 2 | `checks.mjs`：实现 C25–C29（都是字段存在性/非空/引用闭合/顺序比较/计数比较，属强度 A） | 五个负例各 FAIL 一次 |
| 3 | 新增 `lib/baseline.mjs`（B0）+ `verify.mjs` 加 `--render ART-26` | 手改一个字节 → C28 FAIL |
| 4 | `gates.mjs`：G1 加 `B11`、G2 加 `B05`–`B09`、G3 前置加 `C25/C28` | 门禁负例测试 |
| 5 | `cac-config.yaml`：加 `acceptance` / `project_skills` / `baseline` 三段，删 `defaults.run_mode` | 配置校验通过 |
| 6 | `agents/a2-requirement-analyst.md`：产出 `ART-25`；`a4-technical-designer.md`：产出 `ac_test_mapping[]` 与 `kind`/`seq` | 跑通一个 US |
| 7 | **`workflow` 脚本：`dispatches[]` 写入点 + 派发前预算断言 + `wf2_rework_round` 计数 + 超限触发终止** | 三个负例：校验类派发被拒、A3 派 7 个实例降级为 4、第 4 轮返工进 `TERMINATED` |
| 8 | 最后才动 `A3_DIMENSIONS` 的派发逻辑（WF2 的波次） | **前七步不做，这一步无意义** |

---

## 附录 A：一页速查

**一张架构卡**：

| 角色 | 一句话职责 | 一句话禁令 |
| --- | --- | --- |
| A0 Main Agent | 沟通、启动、问题文档转述、门禁组织、异常协调、交付 | 不代替专业 Subagent，不替人审批 |
| WF1 | 调度取数/A1/A2、并行、依赖、校验、内部返工与 G1 停点 | 不做专业分析，不做代码影响与技术设计，**不中途停点问人** |
| **B0** | **入口校验、`baseline_id`、哈希、`ART-05`、WF2 启动清单** | **不做任何专业判断，不修改被冻结文件** |
| WF2 | 调度 A3/A4/A5、并行、依赖、校验、返工与 G2/G3 停点 | 不做专业推理，不解释或扩张需求，**不自行补基线**，**不派 Agent 做校验** |
| A1–A5 Subagent | 各自产出专业结果与证据 | 不派发、不改全局状态、不决定返工路径；**是 `agent()` 的唯一合法角色集合** |

**三条主链**：
- **WF1**：取数 → A1 识读归属 → A2 结构化 + AC → 问题文档 → G1。
- **B0**：G1 通过 → 入口校验 → 冻结哈希 → `ART-05` → WF2 启动清单。
- **WF2**：A3 查 → G2 → A4 设（含 AC→测试映射）→ A5 评 → G3 → A0 交付；影响/设计问题由 WF2 定向返工，需求与 AC 问题经 A0 回 WF1 并**重过 B0**。

**十条铁律**：
1. 没有证据不许说"没影响"（写 `evidence_gap`）。
2. 人没明确决定不算通过（A0 只记录真实审批，不能代批）。
3. 图里的接口字段不许丢（C13）。
4. 专业结论、机械校验、人工批准三者不可互相替代。
5. **双中枢**：影响面必须同时从接口和表.字段锚定（P10）。
6. **双入口**：字段获取逻辑变更只能由语义变更单发起（P11）。
7. **盲区必须可见**：`unmodeled[]` 非空时，输出首屏必须有"未建模/未确认的影响源：N 个"（P12）。
8. **专业阶段不打断人**：疑问落盘成 `ART-26`，G1 一次问完（V6 新增）。
9. **只有 A1–A5 能被派发**：校验、门禁、渲染、归集一律走适配器与 Workflow，能复算的不派 Agent（P13、C29）。
10. **返工 3 轮即终止**：超限不是 `BLOCKED` 暂停，是 `TERMINATED` + `ART-53`，终态不可恢复（§10.7）。

**十个最容易出错的地方**：
- A0 顺手写规则/设计 → 转交对应专业 Subagent。
- Workflow 合并语义冲突 → 只检测和收集，交**该阶段既有的整合角色**（A3 整合者 / A4 主实例），不额外增派。
- 想派个 Agent"再校验一遍" → 校验走 `verify.mjs`，能复算的事不派 Agent（§2.11）。
- 返工到第 3 轮还想"再试一次" → `TERMINATED` 是终态，重做必须新建实例并引用 `ART-53`（§14.4）。
- 图片整图判前端 → 图内后端信号必须单独成块。
- 把代码现状写成需求 → `existing` 只能配 `behavior_change: NO`。
- A5 复用 A3 的检索 → 必须自己检索 ≥10 次。
- 只查接口不查表 → 调度平台、平台直写表、中间平台传输三类必漏。
- 把"不敏感"当默认值 → 每个 `false` 必须有 `insensitive_reason`（C21）。
- **AC 写成"正确处理了"** → 必须有 `assertion_kind` 与具体 `expected`，否则生成器只能靠猜（C26）。

**A3 产物的四张表（缺一张就交不出影响面）**：

| 表 | 回答什么 | 对应 C 规则 |
| --- | --- | --- |
| `impacts[]` | 改哪里、谁负责、什么证据 | C03、C05、C21 |
| `biz_impact[]` | 哪个业务功能受影响、要 owner 确认什么 | C21、C24 |
| `external_actors[]` | 哪些平台在读写、有没有通知机制 | C22 |
| `unmodeled[]` | 哪些影响源根本查不到 | C24 |

**TDD 交接包（三个文件，缺一不可）**：

| 文件 | 提供什么 | 谁产出 |
| --- | --- | --- |
| `ART-25` | 每条 AC 的 `given/when/then` + `assertion_kind` + `test_hint` | A2 |
| `ART-40.ac_test_mapping[]` | 每条 AC 落到哪个测试类/方法、要打什么桩、用什么 fixture | A4 |
| `ART-40.file_changes[]` | `kind=test` 与 `kind=production` 的 `seq`，证明测试先写 | A4 |

**遇到问题怎么办**：
- 卡住 → Workflow 停点，A0 组织补料或裁决，记录 `BLOCKED + return_to`。
- 判不了 → 转人工，不默认通过。
- 缺证据 → `evidence_gap` 四要素。
- **缺信息 → 不停，写进 `ART-26`，G1 一起问。**
- 改口径 → 按事实源规则判定变化、失效范围、需重开的环节与门禁；命中 A1/A2/AC 时**必须重过 B0**。
- **返工 3 轮还不收敛 → 不是再试一次，是 `TERMINATED` + `ART-53`；要重做必须新建实例并引用旧报告。**
- **想"再派一个 Agent 确认一下" → 先看 §2.11 的白名单；能复算的用适配器，超预算的降级留痕。**
