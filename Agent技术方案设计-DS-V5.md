# 基于多 Agent 的存量 Spring Boot SaaS 系统需求分析与技术设计工作流

> **版本与实现对应关系**
>
> | 项 | 内容 |
> | --- | --- |
> | 本文定位 | **唯一保留的设计基线**（其余历史方案已从工作区移除） |
> | 实现目录 | `.cac/`（插件 `cac-awf`，命令命名空间 `/cac-awf:*`） |
> | 配置根 | `.cac/cac-config.yaml`（路径与默认值的唯一事实源，见 §3.7） |
> | 校验适配器 | `.cac/lib/verify.mjs` + `.cac/lib/*.mjs`（零依赖 Node，见 §3.8） |
> | 取数器 | `.cac/lib/fetch.mjs`（A1 第一步，纯 IO，见 §3.9） |
> | 自测 | `node .cac/test/run-all.mjs`（197 项） |
>
> **关于文中出现的 "V3" / "V2"**：本文在多处引用历史方案的缺陷编号（如 `V3 F-02`、`V3 F-28`、`修正仓库 D18`）作为论证依据。那些方案已归档到 Git 历史，文中引用保留原样以维持论证完整性——它们**不是当前可查的文件**，读到时按"历史评审结论"理解即可，不必回头查证。

## 0. 阅读约定与全局词汇表

### 0.1 引用与版本格式

| 形式 | 含义 |
| --- | --- |
| `ART-XX:vN` | 产物编号 + bundle 版本，如 `ART-40:v2` |
| `A3-001:v2` | bundle ID + 版本，跨阶段引用一律用这种写法 |
| `ART-XX`（事实源） | 9 个版本化 YAML，机器判定只读它们（§11.1.1） |
| `ART-XX`（视图） | 5 份按需渲染的 Markdown，**不版本化、不参与判定**（§11.1.2） |
| `R-NNN` / `AC-NNN` | 业务规则 / 验收标准 |
| `IMPACT-NNN` / `EVIDENCE-NNN` / `CONFLICT-NNN` | 影响触点 / 证据 / 冲突 |
| `DESIGN-NNN` / `ADR-NNN` | 设计项 / 架构决策 |
| `REVIEW-NNN` / `REV-NNN` / `COND-NNN` | 评审问题 / 修订指令 / 条件 |
| `SRC-NNN` / `BLK-NNN` / `ASSET-NNN` / `GAP-NNN` | 需求源 / 内容块 / 附件 / 获取缺口 |
| `US-YYYY-NNN` / `BATCH-NNN` / `BASE-NNN` / `WF-NNN` | US / 批次 / 基线 / 执行记录 |

**编号纪律（R2 的修法）**：编号一旦发布不得复用、不得改义。新增产物只能追加段号（A1 段 1x、A2 段 2x……），不得插号。本版不重排仓库既有编号；被精简的编号（ART-02/03/11/21/22/31/32/41/42/44/51/52）**继续保留其历史含义**，只是不再作为独立产物存在（见 §11.1.2 与 §3.6.2）。

### 0.2 四层状态（不得混用）

| 层 | 字段 | 取值 | 写入者 |
| --- | --- | --- | --- |
| 架构状态 | `workflow-manifest.yaml.orchestration` | `INIT` / `WF1_RUNNING` / `WF1_WAITING_HUMAN` / `WF2_RUNNING` / `WF2_WAITING_HUMAN` / `RETURN_TO_WF1` / `DELIVERY_READY` / `COMPLETED` / `BLOCKED` | A0 通过操作技能登记 |
| 流程状态 | `workflow-manifest.yaml.status` | 17 状态（§12.2） | **只有 A0 通过操作技能写入；Workflow 只提议迁移** |
| 产物状态 | `artifact.status` | `draft` / `final` / `STALE` | 专业 Subagent 产出，Workflow 校验适配器核验与登记 |
| 评审结论 | `review-report.yaml.conclusion` | `PASS` / `CONDITIONAL_PASS` / `FAIL` | A5 子代理，不能替代 G3 人工审批 |

`DRAFT` / `FINAL` 是**运行模式**（`run_mode`），不是产物状态。架构状态用于表达双 Workflow 的归属；17 状态用于底层实现，两者按 §2.7 映射，不得各自独立流转。

### 0.3 统一枚举

| 枚举 | 取值 |
| --- | --- |
| `run_mode` | `draft` / `final` |
| `change_tier` | `T0` / `T1` / `T2`（只影响深度，不影响门禁） |
| `risk` | `BLOCKER` / `HIGH` / `MEDIUM` / `LOW` / `INFO` |
| `impact_type` | `mandatory` / `potential` / `read_only` |
| `evidence.type` | `graph_proven` / `static_analysis` / `runtime_proven` / `configuration_proven` / `git_history` / `heuristic` / `needs_runtime_confirm` |
| `confidence` | `high` / `medium` / `low` |
| `rule.source.type` | `explicit` / `specification` / `existing` / `inferred` / `unknown` / `human` |
| `decision_status` | `confirmed` / `pending` / `rejected` / `assumption` |
| `approval_status` | `not_started` / `APPROVED` / `PARTIALLY_APPROVED` / `REJECTED` |
| `parse_status` | `parsed` / `partial` / `unreadable` / `unsupported` |
| `scope`（内容块归属） | `backend` / `shared` / `frontend` / `out_of_scope` / `unknown` |
| `checklist.result` | `pass` / `fail` / `not_applicable` |
| `conclusion` | `PASS` / `CONDITIONAL_PASS` / `FAIL` |

### 0.4 术语

- **事实源（Source of Truth）**：YAML 文件。Markdown 是渲染件，不是事实源。
- **人读视图**：由事实源按需渲染的 Markdown，**不是版本化产物**，不参与判定（§3.6.2）。
- **bundle**：一个阶段的全部产物集合，如 `A3-001`。bundle 内所有文件版本相同。
- **停点（stop point）**：Workflow 暂停执行并返回可恢复游标的状态。人工等待、达到动作上限和不可恢复异常都是停点；只有人工等待需要用户决定，其余由 A0 按显式恢复指令继续。
- **机械可判定**：能用字段存在性、集合包含、相等比较、ID 引用闭合算出来的判断。凡是需要"理解语义"的判断都不属于此类。
- **证据缺口（evidence_gap）**：无法获得证据时的显式登记，含缺什么、为什么静态分析不够、会导致什么误判、建议怎么补。

---

## 1. 项目背景、目标与度量

### 1.1 背景

存量 Spring Boot SaaS 系统的技术设计有两个结构性难题：

1. **需求在图片里**。产品 US 大量以原型图、截图、流程图承载，接口、字段、枚举、错误码只画在图上。文字描述经常与图不一致，且图里独有的信息一旦漏读，后续所有设计都建立在残缺需求上。
2. **影响在暗处**。一个字段改动会牵动 Controller、Service、Mapper、MQ 消费者、定时任务、权限点、租户上下文、特殊租户分支、前端契约。人靠经验检索，覆盖率不稳定；模型靠"看起来相关"检索，幻觉率高。

本工作流把这两个难题拆成五个可追责的专业阶段和三道人工门禁，用**证据**和**门禁**而不是模型自信来保证质量。

整体采用 **“一个 Main Agent + 两个固定 Workflow + 多个专业 Subagent”** 的架构：A0 负责与人协同和跨 Workflow 衔接，Workflow 负责确定性的阶段编排，A1–A5 负责各自的专业工作。三者不是同一职责的三种叫法，而是三个互相约束的责任层。

### 1.2 架构目标

| 目标 | 设计要求 | 验收口径 |
| --- | --- | --- |
| 单一协同入口 | 用户只与 Main Agent（A0）交互 | 用户不需要直接调用 Subagent 或处理内部调度 |
| 固定流程 | 仅设 WF1、WF2 两个业务 Workflow，不由模型临时生成流程 | 阶段顺序、依赖、停点、返工路径可静态审查 |
| 专业自治 | 专业结论由对应 Subagent 在授权上下文内产出 | A0 与 Workflow 不代写规则、影响、设计或评审结论 |
| 并行可控 | 并行只发生在同一 Workflow 内、输入版本一致且写入范围不冲突的任务间 | 不越过上游依赖，不并行写同一产物，不跳过门禁 |
| 人机闭环 | A0 把问题、证据摘要和审批项交给人，把明确结论传回 Workflow | 未回复、超时、沉默均不等于通过 |
| 异常可恢复 | 异常有类型、责任人、恢复点和重试上限 | 不无限返工，不因重试绕过校验或门禁 |

### 1.3 责任边界总表

| 责任层 | 负责 | 不负责 |
| --- | --- | --- |
| **Main Agent（A0）** | 用户沟通、Workflow 启动与恢复、需求澄清对话、人机协同、异常协调、最终交付 | 代替 A1–A5 做专业分析；决定 Subagent 内部步骤；在 Workflow 内并发调度；替人审批 |
| **Workflow（WF1/WF2）** | 阶段调度、Subagent 并行、阶段依赖、结果收集、机械质量检查、返工循环 | 专业推理；解释业务规则；判断影响是否真实；选择技术方案；作出人工审批决定 |
| **专业 Subagent（A1–A5）** | 在限定上下文和目录内完成专业任务，给出产物、证据、问题和结构化摘要 | 决定全局流程；调用其他 Subagent；跨阶段派工；修改流程状态或审批记录 |
| **人（产品/研发/架构师等）** | 确认需求口径、影响与风险、设计交付，裁决争议和例外 | 替代系统留痕；用口头默认代替审批记录 |

> **边界判准**：A0 的“需求澄清”是组织问答并取得人的明确结论，不是代替 A2 编写专业需求包；Workflow 的“质量检查”是字段、引用、版本、状态和目录等机械校验，不是代替 A5 做语义评审；Subagent 的 `next` 只是建议，只有 Workflow 能决定本次局部调度，只有 A0 能衔接全局 Workflow 和人工停点。

### 1.4 成功度量

| 指标 | 定义式 | 数据来源 | 可用阶段 | 阈值 |
| --- | --- | --- | --- | --- |
| M1 C 规则通过率 | 通过项数 ÷ 适用项数（按阶段统计） | `workflow-report.md` 的 `{id,passed}` | 一期 | 闸门：100%（不通过不得推进） |
| M2 引用失效率 | 无效引用数 ÷ 引用总数（`*_ref`/`rule_ids`/`references` 指向不存在或版本不符的条目） | Workflow 引用闭合校验 | 一期 | ≤ 0.02 |
| M3 覆盖缺口数 | `ART-43` 中 `status≠Covered` 且未写理由的行数 | Workflow 复算矩阵 | 一期 | = 0（有理由不计） |
| M4 事实源哈希自洽率 | `content_hash` 与实际内容一致的事实源数 ÷ 声明了哈希的事实源数 | `SRC-HASH` | 一期 | = 1.00 |
| M5 独立评审有效性 | A5 报出的"A3 未识别触点"数 ÷ REVIEW 总数 | `ART-50.independent_verification.missed_impacts[]` | 一期 | ≥ 0.15（低于说明评审在复述） |
| M6 门禁一次通过率 | 首次即 `APPROVED` 的门禁数 ÷ 门禁总数 | `ART-00.approvals` | 一期 | ≥ 0.60（过低说明上游质量差） |
| M7 回流率 | 发生 `DESIGN_REVISION` 的 US 数 ÷ US 总数 | `ART-00.review_rounds` | 一期 | ≤ 0.30 |
| M8 人工修改未复核数 | `human_edits[]` 中 `recheck_gate` 已过但未重新确认的条数 | C10 | 一期 | = 0 |
| M9 影响召回率 | 命中人工标注集的 mandatory 触点数 ÷ 标注集 mandatory 触点数 | 历史 US 回归集（**二期才建**） | 二期 | ≥ 0.90 |
| M10 影响精确率 | 人工复核为真的触点数 ÷ 申报触点数 | 抽样复核（每 US 抽 20 条） | 二期 | ≥ 0.80 |
| M11 语义幻觉率 | 抽检中"证据存在但结论不成立"的条数 ÷ 抽检条数 | 人工抽检 + LLM 交叉复核 | 三期 | ≤ 0.05 |
| M12 交付周期 | US 登记到 G3 通过的日历天（中位数） | `ART-00` 时间戳 | 一期 | 对比人工基线下降 ≥ 40% |

**三条纪律**：

1. **M9/M10/M11 不得在本期作为门禁阈值**。本版降级为"二期/三期演进指标"，并在 §15 给出启用前置条件。
2. **每个指标必须有分母与采集点**，没有分母的指标不进本表。
3. **指标不得反向驱动产物**。禁止为了压低 M7 而把 `FAIL` 改判 `CONDITIONAL_PASS`。

### 1.5 变更分级（只裁剪深度，不裁剪门禁）

| 层级 | 判定条件（满足其一） | 深度裁剪 | 门禁 |
| --- | --- | --- | --- |
| **T0** | 单文件、单方法、无 DB/契约/权限/租户变更、无新增外部依赖 | A3 检索预算减半（≤20 次）；A5 八层中第二层可抽样；A4 文件变更数预期 ≤3 | **完整 G1/G2/G3**，但允许单人审批、SLA 减半 |
| **T1** | 涉及 2–5 个模块，或含 DB 变更（非破坏性），或含非契约类配置 | 不裁剪 | 完整 |
| **T2** | 含 BLOCKER/HIGH 风险、契约变更、权限点变更、多租户路径、跨 US 冲突、迁移 | **加严**：A5 必须全量八层；G3 必须架构师参与 | 完整 |

**升级规则**：任何层级在分析中命中 `BLOCKER` 或 `HIGH`，立即按 T2 执行，已产出的浅层分析标记 `STALE` 并重跑。**降级只能由人工在 G1 显式确认，Agent 不得自行降级。**

### 1.6 九条核心原则

这九条是整套方案的价值观约束。当规则之间出现解释分歧时，以下原则优先。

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

**原则之间的冲突处理**：P2（证据）与 P7（可追溯）冲突时以 P2 为准——有位置但追溯不上的证据，比没有证据更危险，因为它看起来可信。

---

## 2. 运行载体与编排约束

### 2.1 平台事实

本工作流运行在 **Claude Code 类 coding agent** 上（兼容 CodeBuddy 等把 `.claude/` 目录约定同步过去的实现）。可用的原语只有四种：

> **实现目录**：本方案的落地实现位于 `.cac/`（插件名 `cac-awf`，命令命名空间 `/cac-awf:*`），由 `.cac/cac-config.yaml` 作为路径与默认值的唯一事实源。文中出现的 `.claude/` 指平台目录约定本身，不是本实现的路径。

| 原语 | 能力 | 限制 |
| --- | --- | --- |
| **Main Agent（A0）** | 主线程对话、调用 Workflow、读写工作区、通过操作技能等待并记录人的决定 | 不嵌在 Workflow 内等待人；不替专业 Subagent 产出业务结论 |
| **Workflow 脚本**（`wf1-requirement.js`、`wf2-design.js`） | 按固定 DAG 调度 `agent()`，并行独立任务，收集结构化结果，执行返工计数，返回停点 | 没有文件系统、网络、定时器；不能阻塞等人；不能嵌套 Workflow；不能凭语义改 DAG |
| **专业 Subagent**（`.cac/agents/a1…a5-*.md`） | 独立上下文执行一个专业任务，可读写授权的工作区文件 | 不能再派发 Subagent；无持久记忆；单次上下文有限；可能返回 `null` |
| **技能与确定性校验适配器** | 技能提供领域规则与模板；适配器读文件、校验 Schema/C 规则、计算 hash，并返回结构化结果 | 技能不是代码，不能自动执行；适配器不是 Agent，不做专业推理，不自行批准或改变全局流程 |

**校验能力的归属**：Workflow 负责“发起检查、消费结果、据此路由”，文件读写与 hash 等操作由 Workflow 的确定性校验适配器完成。它不是 A0 的执行层，也不是第六个专业 Subagent。若当前平台尚无适配器，则该能力属于待建设的 Workflow Runtime，不能借 A0 或临时子代理冒充已实现的确定性校验。

### 2.2 由平台事实推出的十条架构约束

| # | 约束 | 设计后果 |
| --- | --- | --- |
| K1 | 一个 US 只有一个 A0 协同实例 | A0 持有用户意图、人工答复与跨 Workflow 交接，不出现多个“主 Agent”争抢会话 |
| K2 | 业务编排只有 WF1、WF2 两个固定 Workflow | 不由 A0 临时增删阶段；专业步骤变化只调整对应 Subagent 的任务模板 |
| K3 | Workflow 无文件系统、无网络 | 文件与规则检查由确定性适配器执行；Workflow 只读取其结构化检查结果 |
| K4 | Workflow 不能阻塞等人 | 澄清、门禁、外部依赖和异常都是停点：Workflow 返回事件，A0 与人沟通后再显式恢复 |
| K5 | 子代理不能再派发 | A1–A5 互不调用；同一阶段的多个实例只能由所属 Workflow 派发 |
| K6 | 子代理无持久记忆 | 每次派发重新装配完整上下文（§2.8），不能依赖“上次说过” |
| K7 | 子代理可能返回 `null` | 空返回按未产出处理：同输入最多重试一次，两次都空则停点交 A0，不得按成功推进 |
| K8 | 单次调用有动作上限 | `maxActions` 默认 8、上限 20；预算不足时返回可恢复的执行游标，不丢弃已完成结果 |
| K9 | 全局状态只有一个写入口 | `workflow-manifest.yaml.status` 与 `approvals` 只由 A0 通过操作技能写入；专业 Subagent 无权修改；Workflow 只提交状态迁移建议 |
| K10 | 一次执行只处理一个 US，阶段内可并行 | 并行限于输入已就绪、写入不重叠的 Subagent 实例；跨 US 由 A0 分别启动独立 Workflow 实例，不伪装成 Workflow 内嵌套 |

### 2.3 总体架构

```mermaid
flowchart TB
    U["用户 / 产品 / 研发 / 架构师"]
    A0["Main Agent · A0<br/>用户沟通 · 启动/恢复 · 澄清协同<br/>异常协调 · 最终交付"]
    GATE["人工协同与门禁<br/>OQ / G1 / G2 / G3 / 异常裁决<br/>仅 A0 通过操作技能记录"]
    subgraph WF1["固定 Workflow 1 · US 信息获取与澄清"]
      A1["A1 · US 信息获取<br/>正文/附件/图片 · 后端范围"]
      A2["A2 · 需求澄清与结构化<br/>规则/AC/OQ/DEC"]
      A1 --> A2
    end
    subgraph WF2["固定 Workflow 2 · 影响分析、技术设计与评审"]
      A3["A3 · 影响分析<br/>可并行分片 + 专业汇总"]
      A4["A4 · 技术设计<br/>可并行专项 + 方案整合"]
      A5["A5 · 独立评审<br/>独立检索 · 结论/修订指令"]
      A3 --> A4 --> A5
      A5 -. "FAIL：定向返工" .-> A3
      A5 -. "设计返工" .-> A4
    end
    U <--> A0
    A0 <--> GATE
    A0 -->|"启动；冻结版本交接"| WF1
    WF1 -->|"G1 前澄清/审批停点"| A0
    A0 -->|"需求基线 + G1 结论"| WF2
    WF2 -->|"G2/G3/异常停点"| A0
    WF2 -->|"需改需求：交接包"| A0
    A0 -->|"恢复 WF1；完成后重新启动 WF2"| WF1
    WF2 -->|"交付包 + 追溯摘要"| A0
    A0 -->|"正式交付"| U
```

图中的 Subagent 是**专业角色类型**，不是只允许一个运行实例。Workflow 可按已确认的模块、数据/契约专题等派发多个同类型实例，但合并与专业冲突处理仍由对应 Subagent 完成；Workflow 仅做确定性归集，不自行“综合出一个专业结论”。

### 2.4 A0：唯一的用户协同与全局衔接者

| 职责 | 具体动作 | 明确边界 |
| --- | --- | --- |
| 用户沟通 | 确认 US 来源、目标、验证模式、变更层级；展示进度与关键风险 | 不把内部调度细节转嫁给用户 |
| Workflow 启动 | 校验启动材料是否由人提供，启动/恢复 WF1、WF2，传递冻结版本 | 不根据模型偏好选择流程，不绕过 WF1 直接做设计 |
| 需求澄清协同 | 把 A1/A2 的 GAP/OQ/DEC 转为用户问题，记录真实答复，恢复对应 Workflow | 不代写规则与 AC，不把推断改成已确认事实 |
| 人机协同 | 展示 G1/G2/G3 的阻断项、待决策项与证据入口，记录实名决定 | 不代填审批人，不因沉默或超时自动通过 |
| 异常处理 | 解释异常、组织补料/授权/裁决，按恢复点重新启动 | 不替 A3 补证、不替 A4 修方案、不擅自修改返工上限 |
| 最终交付 | 校验交付许可，汇总技术方案、覆盖情况、风险和审批记录并交付 | 不新增设计内容，不交付 `draft`/`STALE` 产物 |

A0 可以读取产物用于展示和转述，但“读过了”不等于专业验收。专业正确性由 A5 与人负责，机械质量由 Workflow 负责。

### 2.5 WF1：US 信息获取与澄清

**目标**：把多源、非结构化的 US 转为经确认的、机器可消费的需求基线。

| 项目 | 约定 |
| --- | --- |
| 输入 | US 来源、人工提供的分析基线与知识层、`verify_mode`、`change_tier` |
| 固定主链 | Preflight → A1 信息获取 → A1 机械校验 → A2 澄清与结构化 → A2 机械校验 → G1 或 quick 停点 |
| 可并行任务 | 同一批次内不重叠的附件获取；独立图片识读；按内容块拆分的事实整理 |
| 依赖 | A2 只能消费通过 C13/C14 的 A1 冻结版本；影响后端范围的获取缺口未关闭不得进入 A2 |
| 结果收集 | 汇总 A1/A2 返回的文件清单、版本、GAP/OQ/DEC、校验结果；不回传全文 |
| 返工 | 获取缺口回 A1；规则/AC 问题回 A2；范围归属错误回 A1；同一问题重试一次仍无产物则停点 |
| 出口 | `READY_FOR_DESIGN`（quick 为 `DRAFT_READY`）、`NEED_HUMAN`、`BLOCKED`、`MAX_ACTIONS` |

**澄清循环**：A2 只负责提出结构化问题；WF1 检测 `blocking OQ` 后返回 `NEED_HUMAN`；A0 向人提问并记录答案；恢复 WF1 后由 A2 把答案转化为规则、AC 或 DEC 并重新校验。A0 不直接修改 `ART-20`，WF1 也不自行猜测答案。

**WF1 完成不等于可以开发**：`iterative`/`final` 下必须获得 G1 的 `APPROVED`；`quick` 只产生不可交付的草稿需求基线。

### 2.6 WF2：影响分析、技术设计与评审

**目标**：在 WF1 的需求基线上完成有证据的影响分析、可实施的技术设计和独立评审，并控制返工闭环。

| 项目 | 约定 |
| --- | --- |
| 输入 | WF1 的 `A1/A2 bundle + version`、`G1` 结论（quick 为未评审标记）、代码工作树与运行时通道基线 |
| 固定主链 | A3 影响分析 → G2（按模式）→ A4 技术设计 → A5 独立评审 → G3（按模式） |
| 可并行任务 | **A3 按四维度分波次派发**（见 §7.3.1）；同一 A4 的数据与契约专项；A5 中相互独立且只读自己输出的评审专题 |
| 阶段依赖 | A4 必须消费通过校验且 G2 已处置的影响包；A5 必须消费冻结的 A4 版本；返工后必须重跑受影响下游与 A5 |
| 结果收集 | 按任务 ID 收集结构化返回并核对完整性；机械合并清单；专业去重、冲突消解和方案整合仍交对应 A3/A4 |
| 质量检查 | 每阶段执行文件/字段/引用/版本/目录/C 规则检查；A5 的语义评审不能退化成这些机械检查 |
| 返工循环 | A5 `FAIL` 按 `ART-50.revision_instructions[]` 定向回 A3 或 A4；需求问题返回 A0，经 WF1 修复后重新进入 WF2；轮次超限停点 |
| 出口 | `READY_FOR_DELIVERY`、`NEED_HUMAN`、`RETURN_TO_WF1`、`BLOCKED`、`MAX_ACTIONS` |

**并行不等于越序**：A3 各维度按 §7.3.1 的波次派发（D1 是屏障），但 A4 不能在影响基线未稳定时提前开始；A4 专项可以并行，但 A5 必须等待整合设计完成；任何并行分支都不能写同一文件，不能绕过 C 规则和人工门禁。

### 2.7 双 Workflow 的全局状态与交接

两个 Workflow 共享一个 US 的 `workflow-manifest.yaml`，但各有独立的 `run_id`、执行游标、任务记录与返工计数。A0 管理全局状态，Workflow 管理局部执行状态，二者不得互相覆盖。

| 全局阶段 | 活跃 Workflow | 允许的动作 |
| --- | --- | --- |
| `INIT` | 无 | A0 获取 US 引用与人工基线，初始化实例 |
| `WF1_RUNNING` | WF1 | A1/A2、校验、内部返工 |
| `WF1_WAITING_HUMAN` | WF1 已暂停 | A0 澄清或执行 G1；人未答复则不推进 |
| `WF2_RUNNING` | WF2 | A3/A4/A5、并行、校验、内部返工 |
| `WF2_WAITING_HUMAN` | WF2 已暂停 | A0 执行 G2/G3、补运行时证据或异常裁决 |
| `RETURN_TO_WF1` | 无，等待交接 | A0 接收 WF2 的需求返工包并恢复 WF1 |
| `DELIVERY_READY` | 无 | A0 汇总正式交付包 |
| `COMPLETED` / `BLOCKED` | 无 | 完成归档，或等待明确的人工恢复指令 |

`WF1/WF2_RUNNING/WAITING_HUMAN` 是本方案的**架构层状态**；底层 17 状态机仍是实现的事实源，不另造第二套互相竞争的业务状态。实现映射为：WF1 覆盖 `BASELINE_CONFIRMED`、`A1_RUNNING`、`A2_RUNNING`、`WAITING_G1`；WF2 覆盖 `A3_RUNNING` 至 `COMPLETED_AUTO`/`COMPLETED`；跨 Workflow 需求返工从 `DESIGN_REVISION` 交由 A0 恢复到 WF1。

```mermaid
stateDiagram-v2
    [*] --> WF1_RUNNING: A0 启动 WF1
    WF1_RUNNING --> WF1_WAITING_HUMAN: 澄清 / G1 / 获取异常
    WF1_WAITING_HUMAN --> WF1_RUNNING: A0 记录答复并恢复
    WF1_RUNNING --> WF2_RUNNING: 需求基线冻结 + G1 通过
    WF2_RUNNING --> WF2_WAITING_HUMAN: G2 / G3 / 运行时证据 / 异常
    WF2_WAITING_HUMAN --> WF2_RUNNING: A0 记录决定并恢复
    WF2_RUNNING --> RETURN_TO_WF1: A5/G3 判定需改需求
    RETURN_TO_WF1 --> WF1_RUNNING: A0 交接，不嵌套调用
    WF2_RUNNING --> DELIVERY_READY: 校验与门禁满足
    DELIVERY_READY --> COMPLETED: A0 正式交付
    WF1_RUNNING --> BLOCKED: 不可恢复异常
    WF2_RUNNING --> BLOCKED: 超限或不可恢复异常
    BLOCKED --> WF1_RUNNING: 人工指定 WF1 恢复点
    BLOCKED --> WF2_RUNNING: 人工指定 WF2 恢复点
```

跨 Workflow 交接包必须包含：`handoff_id`、`us_id`、`source_run_id`、`input_bundle_refs[]`、`reason`、`return_to`、`revision_refs[]`、`invalidated_artifacts[]`、`required_human_decisions[]`。A0 负责传递，WF1/WF2 各自负责执行；不得由 A5 直接调用 A1/A2，也不得在 WF2 内嵌套 WF1。

### 2.8 上下文装配（每次派发必须齐全的 12 项）

子代理没有记忆（K6），Workflow 的派发 prompt 必须自包含。A0 提供用户意图与人工答复，Workflow 将其连同版本化上下文一并传给 Subagent。

| # | 项 | 说明 |
| --- | --- | --- |
| 1 | Agent 名、角色与任务 ID | 如 `a3-impact-analyst / A3 / task-03`；多个实例须有唯一任务 ID |
| 2 | 必读文件**绝对路径** | 含 skill 与 reference，不许写“见上文” |
| 3 | 输入产物路径与版本 | 如 `02-requirement/requirement-package.yaml(A2-001:v2)` |
| 4 | 基线、工作树与 `graph.lag_policy` | repo / graph / docs / skills / worktree，均来自人工登记基线 |
| 5 | 知识层与运行时通道 | L0/L1/L2 路径及 hash，R1–R4 的可用性和登记入口 |
| 6 | 本任务输出目录与写范围 | 只许写授权文件；并行实例写范围必须不相交 |
| 7 | 适用检查项清单 | A3–A5 必给；语义检查与机械检查分别标明 |
| 8 | 批次依赖与冲突 | 有则给 US 列表、冻结版本与冲突关系 |
| 9 | 本轮修订指令 | 有则给 `REV-NNN` 原文、来源、轮次与必须回应的问题 |
| 10 | 硬约束 | 不改代码、不越界、不派发、不改全局状态、证据格式、双产物纪律 |
| 11 | 上下文预算 | 图片张数 / 检索次数 / 规范份数 / 本次任务边界 |
| 12 | 返回格式 | `STAGE_SCHEMA`，≤15 行摘要，不写散文；`next` 仅为建议 |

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
  - 03-impact/impact-analysis.md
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
  → 确定性校验适配器读取实际产物，返回 VERIFY_SCHEMA
  → Workflow 根据检查结果选择：继续、返工、返回人工停点
  → A0 通过操作技能持久化全局状态、审批和跨 Workflow 交接
```

- `STAGE_SCHEMA`：专业任务执行摘要，**不是质量通过证明**。
- `VERIFY_SCHEMA`：机械校验结果，含 `passed/checks/failures/stateAfterSuggested`，**不是专业正确性证明，也不是审批结论**。
- `PREFLIGHT_SCHEMA`：基线、工作树、知识层与通道的检查结果，缺失即停止，不猜测补齐。
- `REVISION_SCHEMA`：返工目标、原问题、失效产物与轮次；Workflow 据此局部重派，不扩张范围。

**摘要必须与落盘文件一致**：由 Workflow 的校验适配器核对，而不是由 A0 代做专业复核。专业 Subagent 只能写本任务目录；A0 只能写流程与协同记录，不能直接改 A1–A5 的专业产物。任何越界写入均判校验失败，不进入下一阶段。

### 2.10 并行、结果归集与返工算法

```text
schedule(stage, frozen_inputs):
  tasks = fixed_plan(stage, frozen_inputs)       # 固定规则切分，不由 Workflow 做专业推理
  assert 所有任务输入版本一致且写范围两两不交
  results = parallel(agent(task) for task in tasks)
  if 存在 null / 超时 / 越界:
      按任务重试一次；仍失败则返回异常停点
  merged = deterministic_collect(results)         # 只按 ID 归集、排序、检查重复与缺失
  if 存在机械冲突信号或需统一专业产物:
      派发同角色的汇总 Subagent，输入为 merged 与冲突清单
  verify = deterministic_validate(merged_or_revised)
  return route_by_fixed_table(verify)              # 继续 / 局部返工 / 人工停点
```

| 场景 | Workflow 可做 | 必须交给谁 |
| --- | --- | --- |
| 多个 A3 维度返回相同触点 | 按 `IMPACT-ID + path:line` 检测重复，生成合并任务 | A3 整合者确认专业含义、证据与风险 |
| 数据与契约设计结论冲突 | 检测同一字段/文件/契约被多个任务声明，暂停后续 A5 | A4 整合实例消解并写 ADR |
| 两个 A5 专题结论不同 | 收集结论和证据，不投票、不取多数 | A5 综合评审；仍无法消解则交人裁决 |
| A5 `FAIL` | 按 `return_to`、失效清单和轮次重派目标阶段 | 目标 Subagent 修订；A5 独立复审；人处理超限争议 |
| G3 退回 A1/A2 | 输出 `RETURN_TO_WF1` 交接包 | A0 恢复 WF1，完成后重新启动 WF2 |

### 2.11 十条反模式（禁止）

| 反模式 | 后果 | 正确做法 |
| --- | --- | --- |
| A0 亲自补写规则、影响、设计或评审 | 专业责任消失，交付变成主 Agent 的一次性生成 | A0 只做协同，专业任务交 A1–A5 |
| A0 代替 A2 向人作专业结论 | 口头答复取代结构化需求，推断被静默确认 | A2 提出 OQ/DEC，人作决定，A2 回写产物 |
| A0 在对话里临时编排多个专业 Agent | 形成第三套隐式流程，依赖和返工不可审计 | 一律进入 WF1/WF2 的固定 DAG |
| Workflow 理解业务后自行合并冲突 | 编排层变成专业推理层，错误不可追责 | 检测并派发同角色汇总任务，必要时交人 |
| Subagent 直接调用其他 Subagent 或 Workflow | 全局路径失控，可能跳过门禁 | 只返回问题和产物，由所属 Workflow 路由 |
| 以“并行”为名提前执行下游 | 消费未冻结输入，产生大量 STALE 产物 | 并行仅限同阶段独立任务，严格检查依赖 |
| A5 复用 A3 的检索结果 | 共同盲区 | 独立检索 ≥10 次并记录检索词（§9.2） |
| 把机械 C 规则当专业评审 | 文件齐全但方案可能错误 | 机械校验与 A5 语义评审分别留痕 |
| 把 Markdown 当唯一产物 | 无法机器校验 | YAML 事实源 + 按需渲染视图 |
| 子代理改别的阶段文件或全局状态 | 版本与责任混乱，可能自我放行 | 只写本任务范围；全局状态仅 A0 操作技能写入 |
| A0 默认同意或自动关闭人工问题 | 人工门禁失效 | 必须取得实名、明确、可审计的决定 |
## 3. 基础设施

### 3.1 能力清单

| ID | 能力 | 形态 | 本期状态 | 不可用时的降级 |
| --- | --- | --- | --- | --- |
| INF-01 | 代码图谱（结构 + 调用 + 数据流） | skill + mcp | **依赖外部** | 降级为纯静态检索，结论全部标 `evidence_gap`（§3.4） |
| INF-02 | 规范库（编码规范、SaaS 规范、领域规则） | 仓库内 Markdown，纳入 `ART-01` | 已有 | 缺规范 → `checklist` 置 `not_applicable` 并写理由 |
| INF-03 | 框架封装知识（公司自研 Starter / 拦截器 / 工具类） | Skill + 仓库文档 | 部分（需补） | A4 只能按通用 Spring 习惯设计，公共封装偏差必须走 ADR |
| INF-04 | 运行时证据（Trace / SQL 日志 / 配置中心 / 灰度开关只读查询） | skill + mcp | **未建设** | `include_runtime_evidence=off`，相关结论一律 `needs_runtime_confirm` |
| INF-06 | 规则执行与校验 | WF1/WF2 的确定性校验适配器 + CI 的 JSON Schema 校验 | 待补齐适配器（见 §4.6） | 脚本无法判定的条目转人工，**不得默认通过** |
| INF-07 | 文档渲染 | `verify.mjs --render` 从事实源机械渲染 | 已有 | 视图不参与判定，无需一致性检查 |
| INF-08 | 代码检索能力 | Grep / Glob / Read / Git（平台内置） | 已有 | — |
| INF-09 | 回归评测集（历史 US + 人工标注影响集） | 数据集 + 评测脚本 | **二期** | M9/M10 不可用（§1.4） |
| INF-11 | 契约差异检查 | 对比改动前后的 Controller 签名 / DTO / MQ 消息体 / Feign 接口 | 人工 + 脚本辅助 | 契约类触点必须两侧证据，否则 `evidence_gap` |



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

### 3.3 基线有效性：单一定义（C12 的判定口径）

C12 说"`final` 下基线有效"，"有效"只按本节判定，别处不得另立口径。`ART-01` 必须同时满足以下四项：

| # | 条件 | 判据 |
| --- | --- | --- |
| 1 | 工作树与基线同源 | `worktree.head_commit == repository.base_commit`，且工作树路径真实存在（`git worktree list` 可见） |
| 2 | 图谱未失效 | `knowledge_graph.commit` 等于 `base_commit`，或落后未超 `lag_policy` **且**差异未命中已分析触点（见 §12.6 的 `none` 类型） |
| 3 | 被引用资料全部有效 | `documentation` / `skills` / 规范文档全部 `status=ACTIVE`，且 `content_hash` 与磁盘一致（§3.2） |
| 4 | 无未复核证据 | 不存在 `reference_unverified` 级别的证据（§4.5） |

任一条不满足 → **不得进入 A1**，`run_mode=final` 下也不得交付。四条中第 2 条最易误判：**图谱只落后但差异不命中已分析触点时，允许继续并登记 `superseded_commits[]`**，不要因为版本号不同就一律判失效——那会让活跃仓库里的 `final` 长期不可达。

### 3.4 证据不可解析时的降级链

参考性说明（详细规则见 §4.5）：`graph_proven` 无法复核到 `file:line` 时降 `heuristic`；运行时通道未登记时降 `needs_runtime_confirm`；两者都不可得时写 `evidence_gap` 四要素。**降级必须留痕，且不改变门禁结论**（§13.3）。

### 3.5 知识层的三级归属

L0/L1 来自 `AGENTS.md` 第 1、2 章（`missing: block-creating`）；L2 来自 `docs/knowledge/modules/<module>.md`，按 `applicable_modules` 命中才读（`missing: evidence-gap`）；术语表 `docs/knowledge/etp/glossary.md` 由 A2/A4 读（`missing: evidence-gap`）。路径与缺失行为一律登记在配置根 `paths`（§3.7），不在正文重复。

### 3.6 双产物纪律与 `source_hash`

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
  id: ART-40
  type: design-package
  version: 2                    # 必须与事实源相同
  source_hash: sha256:9f2a...   # 等于事实源的 content_hash
  render_revision: 3            # 渲染次序，仅文字性重渲染时递增
  rendered_from: docs/awf/US-2026-001/04-design/technical-design-package.yaml
```

#### 3.6.2 C18 已退役（视图不再版本化）

原判定是「渲染件的 `source_hash` 等于事实源的 `content_hash`」，用来抓「有人手改了 Markdown」。视图降为按需渲染后**没有 `source_hash` 字段**，这条规则失去判定对象，因此从 `pre_gate` 集合中移除，`CHECK_IMPL` 也不再登记它。

**编号保留、不复用**——这是 §0.1 编号纪律的要求。它的历史含义仍可查，只是不再执行。

**原本由它兼管的风险没有消失，而是换了防线**：

| 原风险 | 现在由谁接 |
| --- | --- |
| 手改 Markdown 让内容与事实源不符 | 视图不参与任何判定，改它既不让检查变红也不让它变绿；判定只读事实源 |
| 事实源被手改却没重算 `content_hash` | 新增自检项 `SRC-HASH`（A2–A5 每阶段跑），复算哈希并与声明值比对 |

#### 3.6.3 三条渲染纪律

1. 视图由 `--render` 生成，禁止手工编辑正文（改了下次渲染就没了）。
2. 改内容只能改事实源，并把事实源的 `version` 递增；重渲染不再需要，也不再触发下游失效。
3. `01-source/raw.md` 与 `01-source/assets/` **只读**，任何修正都必须重新获取并生成新版本（落到 C14 与 `/cac-awf:rerun` 的 `source` 类型）。

### 3.7 配置根：路径与默认值的唯一事实源

规范路径、默认值、预算、证据下限、轮次上限、门禁 SLA 全部登记在一个文件里（`.cac/cac-config.yaml`，`kind: cac-config`），**不在脚本、prompt 或文档正文里重复写第二份**。

| 段 | 内容 | 谁读 |
| --- | --- | --- |
| `paths` | 每个被流程读取的文件：`path` + `stores`（装什么）+ `readers`（谁读）+ **`missing`（缺失时怎么办）** | A0 装配、各阶段子代理、适配器 |
| `fetch` | US 取数源 `source`（本地路径或 HTTP，支持 `{us_id}`）与 `timeout_ms` | `fetch.mjs`（§3.9） |
| `defaults` | `run_mode: null`（**无默认值**）、`change_tier: T1`、`max_actions: 8` / `cap: 20`、`budget_floor`、`risk_default: MEDIUM` | Workflow、适配器 |
| `change_tier` | T0/T1/T2 各自裁掉什么深度（`a3_retrieval_max`、`a5_layer2_sampling`、`single_approver`、`sla_half`…） | A3/A4/A5、门禁 |
| `budgets` | `a1_images_per_instance: 30`、A5 独立检索下限（总 10 次 + 四类各 1）、`file_changes_max: 25`、`new_files_max: 3` | A1/A4/A5、适配器 |
| `evidence` | 各风险等级的最少证据数、`hard_types`、`mandatory_types`、`gap_ratio_limit: 0.3` | 适配器、A5 |
| `limits` | `baseline_rerun: 1`、`impact_rerun: 1`、`revision_round: 2`、`evidence_retry: 2`、`agent_null_retry: 1` | Workflow |
| `gate_sla` | G1/G2/G3 的 `days` 与 `escalate_after_days` | 门禁 |
| `change_classes` | 12 类变化的 `rerun_from` / `gates` / `semantic` | 重跑判定 |
| `artifact_header` / `spec_doc_required_fields` | 产物公共头与规范文档必填字段 | 适配器 |

**`missing` 的五个取值**（每个路径项必须声明，不得省略）：

| 取值 | 含义 |
| --- | --- |
| `block-creating` | 停在工作流创建阶段（`CREATED`），不得开始 A1 |
| `block-stage` | 该阶段不可执行，置 `BLOCKED` |
| `block-artifact` | 该产物不得产出，置 `BLOCKED` |
| `evidence-gap` | 结论降级，记 `evidence_gap` / `needs_runtime_confirm` 继续 |
| `fallback-skeleton` | 用内建最小骨架，并在 ART-03 记 `template_missing` |

**三条硬规则**：

1. **`run_mode` 没有默认值**。它是风险态度而非技术参数，`cac-config.yaml` 里显式写 `run_mode: null`（不是"取代码默认"）；缺失即拒绝启动。
2. **缺文件不是"降级"，是缺陷**。适配器在第 1、2 步校验时判 fail；代码内建默认值只在该文件**缺键**时逐键回落，不整体回落。
3. **新增一个可配置项 = 加一行**；新增一个被读取的文件 = 加一行 `paths`。加一条平台能力、一条 D/I 检查项、一个运行时查询模板，都不应改任何 `.js` / `.mjs`。

### 3.8 确定性校验适配器（实现形态与 CLI）

适配器不是 Agent，不做专业推理，不自行批准，也不改变全局流程。实现为**零 npm 依赖**的 Node 脚本（目标仓库是 Java 项目，不该为它装 `node_modules`；YAML 子集自行实现）。

```bash
# 校验某阶段（退出码 0 = 通过，1 = 有规则 FAIL，2 = 输入错误）
node .cac/lib/verify.mjs --us US-2026-001 --stage A3

# 只生成/复算覆盖矩阵（不写盘）
node .cac/lib/verify.mjs --us US-2026-001 --coverage

# 机械生成并写入 ART-43（仅 A4；保留 A4 写的 note）
node .cac/lib/verify.mjs --us US-2026-001 --stage A4 --write-coverage

# 只读 manifest 摘要
node .cac/lib/verify.mjs --us US-2026-001 --manifest

# 列出 C01–C20 与阶段归属
node .cac/lib/verify.mjs --list-checks
```

输出 `VERIFY_SCHEMA`：`{passed, stage, checks[], failures[], pendingHuman[], coverage, stateAfterSuggested: null}`。

**三条纪律**（与本方案 §4.6.3 一一对应，此处落到实现）：

| 纪律 | 实现 |
| --- | --- |
| 判不了 → 不默认通过 | 进 `pendingHuman`，门禁里要求审批人逐条给结论 |
| 空集通过 → 标记 | `vacuous: true`，避免"没检查"被读成"检查通过" |
| 适配器不提状态迁移 | `stateAfterSuggested` 恒为 `null`；路由由 Workflow 的固定表决定 |

**C04/C10 是 `post_gate`**：它们需要 `approvals` 才能判，不能在阶段落盘时跑。`C12` 属于"每次迁移前全量重跑"，`C16` 只在批次模式适用——所以两者都不在"落盘后"那张表里（见 §4.6.2）。

### 3.9 确定性取数器（A1 第一步，不是 Agent）

与校验适配器同级、同样是零依赖 Node 脚本：`.cac/lib/fetch.mjs`。它承担 A1 的**取数与固化**，
把「按 US 编号取回正文与附件」从模型手里拿走。

```bash
# 本地文件源（同名目录下的文件全部作为附件）
node .cac/lib/fetch.mjs --us US-2026-001 --source docs/requirements/US-2026-001.md

# HTTP 端点源
node .cac/lib/fetch.mjs --us US-2026-001 --source https://platform.internal/api/us/US-2026-001

node .cac/lib/fetch.mjs --us US-2026-001 --source ... --dry-run   # 只报告不写盘
node .cac/lib/fetch.mjs --us US-2026-001 --source ... --force     # 内容已变，生成新版本
```

退出码：`0` 成功（含「内容未变」）、`1` 取数失败、`2` 参数或基线缺失。

**它产出什么**：`01-source/raw.md`（快照）、`01-source/assets/`（原件）、ART-10 骨架。
骨架里 `source{}`、`assets[]{id,path,type,size,sha256}`、`external_refs[]` 已填好；
`blocks[]`、`excluded[]`、`gaps[]` 与图片的 `parse_status` **留空待 A1 判断**，
并用 `pending_agent_completion` 显式标记「本阶段未完成」。

**四条纪律**（与 §5.1 的「为什么取数必须是代码」一一对应）：

| 纪律 | 实现 |
| --- | --- |
| 幂等 | 内容未变不写盘、不升版本，返回 `unchanged: true` |
| 快照只读 | 内容已变且无 `--force` → 拒绝，退出码 1（自动覆盖会让「需求何时变的」消失在历史里） |
| 不猜 | 取不到/正文为空/附件下载失败 → 整体失败，**不生成空快照冒充成功** |
| 保留判断 | 重跑时 `blocks[]`/`excluded[]`/`gaps[]` 与各资产的识读字段原样保留 |

**为什么 `parse_status` 不由代码填**：代码判不出图上写了什么。编一个 `parsed` 就是伪造证据，
而 C14 会把它当成「已识读」放行——这正是幻觉进入需求的主路径。

---

## 4. 通用规则层

### 4.1 规则的三种判定强度与时点

不是所有规则都能机器判。本版给每条规则标注判定强度：

| 强度 | 含义 | 执行者 | 未通过时 |
| --- | --- | --- | --- |
| **A（自动）** | 字段存在性、集合包含、相等比较、ID 闭合 | Workflow 的确定性校验适配器 | 直接 FAIL，阻断推进 |
| **B（半自动）** | 需要读取代码/文档内容做模式匹配 | Workflow 调用适配器做正则/结构解析；语义问题交 A5 | FAIL 并列出待人工确认项 |
| **C（人工）** | 需要业务判断（如"这个影响是否成立"） | 门禁审批人 | 必须显式给结论，不给不允许推进 |

**判定时点**也必须标注：

- `pre_gate`：进入门禁前判定，用于决定能否进审批。
- `post_gate`：门禁结论写入后判定，用于决定能否离开审批状态。

### 4.2 C 规则总表

**C01–C16 原样沿用仓库 `gates-and-checks.md` 的编号与语义**（不得改义，改义会造成同一编号两套含义，正是 V3 的错误）。C17–C20 是本版新增，编号接续。

| ID | 规则 | 强度 | 时点 | 失败含义 |
| --- | --- | --- | --- | --- |
| C01 | 每条非 `rejected` 规则都被某个 `acceptance_criteria[].rule_ids` 覆盖 | A | pre_gate | 需求无法验收 |
| C02 | 不存在「`inferred` + `confirmation_required=true` + `decision_status=confirmed`」；推断转 confirmed 必须有 DEC 或 `human` 来源 | A | pre_gate | 推断被当成需求 |
| C03 | 每个 `impact_type=mandatory` 的 `rule_refs` 或 `acceptance_refs` 至少一个指向存在的 A2 条目 | A | pre_gate | 触点无需求依据 |
| C04 | 存在 BLOCKER/HIGH 时 G2 已完成（draft 除外） | A | **post_gate** | 高风险未确认 |
| C05 | 每个 mandatory 触点都出现在某个 `designs[].impact_refs`，且出现在某个 `file_changes[].impact_refs` | A | pre_gate | 必改项无落点 |
| C06 | 每个 `DESIGN` 至少被一个 ADR 的 `references[]` 覆盖；`migration.required=true` 时必须存在 ADR | A | pre_gate | 决策不可解释 |
| C07 | 存在契约类触点（Controller/API/Listener/Producer/Consumer/MQ/Feign）时 `compatibility.required=true`、`strategy` 非空、`contracts[]` 覆盖这些触点 | A | pre_gate | 契约无兼容策略 |
| C08 | A5 结论非 `FAIL` 且无 `status=open` 的 `blocking` 问题 | A | pre_gate | 评审未通过 |
| C09 | A2–A5 的 `*_ref` 与当前上游版本一致；`*_text` 类重渲染可豁免 | A | pre_gate | 版本串味 |
| C10 | 关键人工修改后，对应门禁已重新确认，且 `decided_at` 晚于修改时间 | A | **post_gate** | 人工改动未复核 |
| C11 | 每个 DESIGN 的 impact 引用有效且可回溯到规则；每个文件变更都挂 DESIGN 与 IMPACT | A | pre_gate | 无依据设计 |
| C12 | 所有产物 `baseline_id` 一致；`final` 下基线有效（§3.3 的单一定义） | A | pre_gate | 基线失效 |
| C13 | ART-10 每个内容块有 `scope`；`frontend`/`out_of_scope` 在 `excluded[]` 给理由；图片独有信息（接口/字段/枚举/错误码）已单独成块，不得因整图判为前端而整体归 `frontend` | B | pre_gate | 内容被静默丢弃 |
| C14 | ART-10 的 `source` 含 `source_url`/`fetched_at`/`content_hash` 且快照文件存在；每个 `assets[]` 的 `path` 存在非空；`type=image` 的 `parse_status` ∈ 四态并带 `text`/`description`/`confidence`；非 `parsed` 时 `missing_parts` 非空且已登记 `gap` | A | pre_gate | 来源不可追溯 |
| C15 | 适用当前阶段的检查项全部有结论；`not_applicable` 均有理由 | A | pre_gate | 检查项漏执行 |
| C16 | 批次模式下触点重叠的 US 均已在 `ART-04` 登记并以 `depends_on` 或 `conflicts_with` 处理 | A | pre_gate | 跨 US 冲突未登记 |
| **C17** | **覆盖矩阵 `ART-43` 的每一行可复算**：`ref_id` 存在于上游、`design_id` 存在于 `ART-40.designs[]`、`section` 与 `designs[].section` 一致；`status=Missing` 的行必须有 `note` | A | pre_gate | 覆盖矩阵是自述 |
| ~~C18~~ | **已退役**：视图不再版本化，无可对账字段（§3.6.2）。编号保留不复用 | — | — | — |
| **C19** | **引用文档 `status=ACTIVE`**；`applicable_modules` 与本 US 模块交集非空（§3.2） | A | pre_gate | 引用过期规范 |
| **C20** | **迁移与回滚成对**：`migration.required=true` 时 `migration.rollback` 非空且 `rollback.data_rollback` 非空；DDL 含不可逆操作（DROP/TRUNCATE/改类型）时必须有人工签署的 `risk_acceptance` | B | pre_gate | 迁移不可回滚 |

### 4.3 规则的可执行断言

每条规则不能只写"应该怎样"，必须能写成断言。以三条最容易写虚的为例：

**C05（必改项无落点）**

```text
for impact in ART-30.impacts where impact.impact_type == "mandatory":
    assert exists d in ART-40.designs where impact.id in d.impact_refs
    assert exists f in ART-40.file_changes where impact.id in f.impact_refs
```

**C11（无依据设计）**

```text
for d in ART-40.designs:
    for ref in d.impact_refs:
        assert ref in ART-30.impacts
        assert ART-30.impacts[ref].rule_refs 或 acceptance_refs 非空
for f in ART-40.file_changes:
    assert f.design_refs 非空 and f.impact_refs 非空
```

**C17（覆盖矩阵可复算）**

```text
for row in ART-43.rows:
    assert row.ref_id in (ART-20.rules + ART-20.acceptance_criteria + ART-30.impacts)
    assert row.design_id in ART-40.designs
    if row.status == "Missing": assert row.note 非空
```

**无法判定时怎么办**：

1. 字段缺失 → 判 FAIL，报"字段缺失"，不猜。
2. 字段存在但内容无法自动理解 → 降级为强度 C，列进"待人工确认清单"，**在门禁里显式要求审批人逐条给结论**。
3. 数据集为空（例如没有任何 mandatory 触点）→ 判 **PASS 但记 `vacuous: true`**，并在报告中标注"空集通过"，避免"没有检查"被误读为"检查通过"。

### 4.4 风险等级：从自然语言到稳定 ID

本版给每条规则一个稳定 ID 与**判定输入**。判定输入只允许是"字段为真"或"集合非空"，不允许模型打分。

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

**计算规则（确定性）**：

```text
risk(impact) = max_level( { RSK-i | 该 impact 命中 RSK-i } )，无命中则 MEDIUM 不许更低
risk(us)     = max_level( 所有 impact 的 risk )
```

`risk_rule_hits` 字段**只允许写 `RSK-NN`**，不允许写中文标签。写标签即 C 规则 FAIL（因为无法比对）。

### 4.5 证据模型

#### 4.5.1 七种类型与使用约束

| 类型 | 含义 | 可用于 mandatory | 额外要求 |
| --- | --- | --- | --- |
| `graph_proven` | 图谱查询命中 | ✅ | 必须带 `graph_version` + `commit`，且被静态代码复核过 |
| `static_analysis` | 直接读代码/配置得出 | ✅ | 必须给 `file:line` |
| `runtime_proven` | 运行时观测 | ✅ | 必须给 `runtime:<source>` 与时间窗 |
| `configuration_proven` | 配置项/开关取值 | ✅ | 必须给配置键与来源环境 |
| `git_history` | 历史提交 | ❌ | 只能作辅证 |
| `heuristic` | 模式推断 | ❌ | **必须写推断链**（从什么现象推出什么结论，缺一步即无效） |
| `needs_runtime_confirm` | 静态无法确认 | ❌ | 必须同时存在 `evidence_gap` 四要素 |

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

### 4.6 规则执行与记录

#### 4.6.1 执行者

- **WF1/WF2 的确定性校验适配器**执行 A/B 强度规则，Workflow 收集结果并通过 A0 的操作入口写入 `00-workflow/workflow-report.md` 的 `checks[]`，每条 `{id, passed, evidence, note}`。
- **专业自检不能替代独立校验**。A1–A5 可以在自己的产物里写 `self_check`，但只有 Workflow 校验适配器的结果计入机械 C 规则，A5 的独立检索负责语义复核。这条是防“自批”的关键。
- **C 强度（人工）**由门禁审批人给结论，A0 取得实名、明确决定后写进 `approvals`。A0 和 Workflow 均无权替人作出决定。

#### 4.6.2 执行时机

| 时机 | 跑哪些 |
| --- | --- |
| 阶段产物落盘后 | 该阶段的 `pre_gate` 规则（A1→C13/C14；A2→C01/C02；A3→C03；A4→C05/C06/C07/C11/C15/C17/C19/C20；A5→C08/C09/C12/C15）+ `SRC-HASH` 自检 |
| 门禁通过后 | `post_gate` 规则（C04/C10） |
| 状态迁移前 | 全量重跑适用子集（防"上次通过了这次不算"） |

#### 4.6.3 无法判定时的三条纪律

1. **不得默认通过**。脚本做不到就转人工，人工不给结论就停在原地。
2. **不得用"看起来没问题"代替判定**。判断不了就写"无法判定"，不要写 PASS。
3. **空集通过要标记**（§4.3 第 3 条）。

#### 4.6.4 本期与三期的能力差

| 规则 | 本期执行方式 | 三期 |
| --- | --- | --- |
| C01–C04, C06–C09, C11–C12, C14–C19 | Workflow 校验适配器读 YAML 逐条断言 | CI 里用 JSON Schema + 脚本，脱离 LLM |
| C05, C13, C20 | Workflow 校验适配器 + 正则/结构匹配 | 静态分析器 |
| C10 | 比对 `human_edits[]` 时间戳与 `approvals[].decided_at` | 同左（已经是机械判定） |
| 语义级"结论是否成立" | A5 抽样 | 语义校验器（INF-05） |

---

## 5. A1 需求获取

### 5.1 职责与边界：取数归代码，判断归 A1

A1 阶段实际上是**两个步骤**，边界必须分清——否则会用模型去做 IO 的活：

| 步骤 | 谁做 | 做什么 | 为什么是这个分工 |
| --- | --- | --- | --- |
| **① 取数与固化** | **代码**（`verify.mjs` 同级的 `fetch.mjs`） | 按 US 编号取回正文与附件、写 `raw.md`、下载 `assets/`、算哈希、按文件名排序分配 `ASSET-NNN`、产出 ART-10 骨架 | 没有判断成分，是纯 IO。**同样输入必须得到同样的快照与同样的哈希**——模型做不到这个确定性 |
| **② 识读与归属** | **A1 子代理** | 逐张读图产出识读卡、`text`/`description` 分离、提取 `backend_signals`、划分内容块判 `scope`、登记缺口 | 需要理解与判断，代码做不到 |

**A1 子代理不做取数**：它读 `fetch.mjs` 已落盘的产物，只补判断字段。骨架里用 `pending_agent_completion` 显式标记「本阶段未完成」，A1 补齐后删除该字段。

| 做（判断） | 不做 |
| --- | --- |
| 逐张识读图片，产出识读卡 | 取回/重下载 US 正文与附件（代码已做） |
| 划分内容块并判定前后端归属 | 改写快照与 assets（**只读**） |
| 登记获取缺口 `GAP-NNN` | 解释业务规则（那是 A2） |
| 提取图内后端信号 | 判断技术影响（那是 A3） |
| | 设计任何方案（那是 A4） |

**为什么取数必须是代码**，四条实测理由：

| 交给模型 | 交给代码 |
| --- | --- |
| 同一个 US 两次运行可能得到不同 asset 编号 | 按文件名排序分配，必然一致 |
| 可能漏下载某附件，C14 只能事后发现「文件不存在」 | 每个附件逐个校验，任一失败即整体失败 |
| `fetched_at` 语义可能漂移 | 统一为一次取数的实际时刻 |
| 重跑可能抹掉已做的识图成果 | 判断字段原样保留 |

**上下文白名单**：A1 只能读 US 标识、`cac-requirement-fetch` 技能契约、基线 `ART-01`、L0/L1 平台与产品边界、`01-source/` 下 `fetch.mjs` 已产出的快照与骨架。**禁止读代码、禁止读历史设计文档**，不得把代码现状当需求。L0/L1 是判断子产品与前后端归属的必要输入，不属于业务规则解释。

### 5.2 产物

| 产物 | 文件 | 内容 |
| --- | --- | --- |
| **ART-10**（唯一事实源） | `01-source/source-package.yaml` | 来源元数据、内容块、附件索引、缺口、**`backend_scope` 段**（固定 10 章，见 §5.6） |
| ART-11（视图） | `01-source/backend-scope.md` | 由 `--render ART-11` 从 ART-10 生成，**不手工写** |
| 快照 | `01-source/raw.md` | US 原文逐字快照，**只读** |
| 附件 | `01-source/assets/` | 图片与文件原件，**只读** |

bundle：`A1-001`，每次重新获取版本 +1。**一个 bundle 只有一个文件**——后端范围与快照元数据同写 `source-package.yaml`，A1 一次落盘即可，不再有「YAML 改完还要重渲染 Markdown 再对账」的往返。

### 5.3 多模态图片识读协议

存量 SaaS 的需求文档里，**接口、字段、枚举、错误码经常只画在图上**。漏读一张图，后面五个阶段全部建立在残缺需求上，且没有任何规则能发现。所以图片不是"附件"，是**第一等需求来源**。

#### 5.3.1 识读方式

用模型的多模态能力**直接读图**，不依赖外部 OCR：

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
| `partial` | 部分信息读出（模糊、遮挡、切边） | `missing_parts` 逐条列出缺什么，并登记 `GAP` |
| `unreadable` | 完全无法识别 | 登记 `GAP`，影响后端判断时 A1 必须 `BLOCKED` 等人工 |
| `unsupported` | 格式不支持（如 CAD、加密 PDF） | 同 `unreadable` |

`confidence` 三级（`high`/`medium`/`low`）必须给：`low` 的识读卡内容**不得被 A2 直接作为 `explicit` 来源**，只能作 `inferred` 并 `confirmation_required=true`。

#### 5.3.5 图内后端信号必须单独成块（C13 的核心）

一张图即使整体是"前端原型"，只要里面有接口路径、字段名、枚举值、错误码、状态机流转，**这些信息必须单独成为内容块并归 `backend`**。

**反例**：一张"退款弹窗"原型图，判为"前端原型"，整图归 `frontend`，于是 `POST /api/refund/apply`、`refundChannel` 的枚举值全部丢失。后续 A2 不知道有这两个渠道，A3 找不到退款服务，A4 设计出的接口与既有契约不一致。

C13 就是拦这个的：`frontend`/`out_of_scope` 必须有 `excluded[]` 理由，且图内后端信号必须已单独成块。

#### 5.3.6 图片预算与分批

单个 A1 实例一次调用读图上限 **30 张**。超过则按“正文直接引用 → 流程图/原型/表格 → 装饰图”排序，由 **WF1** 按不重叠的附件集合拆分多个任务，可并行派发多个 A1 实例；A1 不能自行续派，也不能声称“下一轮再读”。每个实例立即落盘自己负责的识读卡，WF1 检查任务是否覆盖全部附件、收集结果并交 A1 做必要的专业归并。未完成集合必须登记 `GAP`，**不得因超预算整体跳过**。

### 5.4 内容块与前后端范围

#### 5.4.1 内容块

把 US 切成可独立追踪的块，每块必须判归属：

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
| `unknown` | 判不了 | **必须有 `GAP`**，且影响后端判断时 `BLOCKED` |

#### 5.4.2 排除项

```yaml
excluded:
  - block_id: BLK-002
    category: frontend
    reason: "纯视觉交互；ASSET-001 中的接口与字段已单独成 BLK-003/BLK-004"
```

**判据**：一条块被排除，必须能回答"为什么不影响后端"。答不上来就不是 frontend，是 `unknown`。

### 5.5 缺口登记

```yaml
gaps:
  - id: GAP-003
    block_id: BLK-007
    type: missing_asset      # missing_asset | unreadable_image | ambiguous_text | missing_link | external_ref_unreachable
    impact: "无法确认退款失败是否需回滚库存，影响后端事务边界设计"
    action: "请产品补充失败场景流程图，或由业务在 A2 确认"
```

`impact` 里出现"影响后端判断"的缺口，A1 不得标记完成，必须 `BLOCKED` 等人工。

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

### 5.7 A1 的退出条件与门禁

**退出条件（全部满足才可迁出 A1_RUNNING）**：

- [ ] `ART-10` 存在且为 `draft` 以上（ART-11 是视图，不作退出条件）
- [ ] `source{url, fetched_at, content_hash}` 非空，快照文件存在（C14）
- [ ] 每个 `blocks[].scope` 有值；`frontend`/`out_of_scope` 在 `excluded[]` 有理由（C13）
- [ ] 每张图的 `parse_status` ∈ 四态；非 `parsed` 有 `missing_parts` 且已登记 `GAP`（C14）
- [ ] 内容块覆盖全部正文段落（无孤儿段落）
- [ ] 无 `scope: unknown` 的块，或已登记 `GAP` 且不阻断后端判断

A1 **不设人工门禁**。G1 在 A2 之后（因为要审批的是"结构化需求"，不是"原文快照"）。这与 V3 把 G1 放在"需求澄清"之后是一致的，只是 V3 缺了前面的获取阶段。

---

## 6. A2 需求澄清与结构化

### 6.1 职责与边界

| 做 | 不做 |
| --- | --- |
| 把内容块转成业务规则 `R-NNN` | 评估代码影响（A3） |
| 写验收标准 `AC-NNN` | 设计实现方案（A4） |
| 标注规则来源与置信度 | 改 A1 的快照与归属 |
| 记录存量行为 `baseline_behavior[]` | 把代码现状当需求 |
| 产出待确认问题 `OQ-NNN` 与决策 `DEC-NNN` | 自行确认推断项 |

**上下文白名单**：`ART-10`（含 `backend_scope`）、`ART-01`、适用的 `ACTIVE` 规范（≤5 份）、≤20 个能力节点。**禁止大范围读源码**，禁止读 A3 及之后的产物。

### 6.2 产物

| 产物 | 文件 | 内容 |
| --- | --- | --- |
| **ART-20**（唯一事实源） | `02-requirement/requirement-package.yaml` | 规则、AC、**`decisions[]` / `deferred[]`（原 ART-22 决策记录）**、OQ、冲突、术语校验 |
| ART-21（视图） | `02-requirement/requirement-clarification.md` | 由 `--render ART-21` 生成，**不手工写** |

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
```

**五条硬规则**：

1. **`source.type=existing` 只能用于"现状如此、本次不改"**，`behavior_change` 必须为 `NO`。代码现状不得直接转成需求。
2. **`inferred` + `confirmation_required=true` 不得为 `confirmed`**（C02）。推断要变成需求，必须有 `DEC` 或人工确认。
3. **`behavior_change` 是枚举 `YES|NO|UNKNOWN`**，`UNKNOWN` 强制 `confirmation_required=true`。不允许写布尔值（V3 F-40）。
4. **`confidence=low` 的规则不得进 G1 的"通过"结论**，必须转成 `OQ` 或 `DEC` 待定项。
5. **规则描述必须是可判定的陈述**。"系统应友好地处理退款"不是规则；"渠道为余额时金额上限=可用余额"是规则。

### 6.4 存量行为分离

`baseline_behavior[]` 与 `rules[]` 必须分开：

```yaml
baseline_behavior:
  - id: BB-002
    description: "现有退款接口不做余额校验，超额会透支"
    evidence: { type: static_analysis, reference: "src/main/java/com/xxx/RefundService.java:142" }
    change: false
```

分开的理由：存量行为是**事实**，需求是**意图**。混在一起，评审时无法区分"这条是要求改的"还是"这条是现状如此"。A2 一旦把存量行为写进 `rules[]`，后续 C01/C02 全部失效。

### 6.5 验收标准

```yaml
acceptance_criteria:
  - id: AC-004
    rule_ids: [R-004]
    preconditions: "账户可用余额 100 元"
    steps:
      - "发起退款，渠道=退回余额，金额=150"
    expected: "接口返回 400，错误码 BALANCE_NOT_ENOUGH，账户余额不变"
    role_scope: "财务"
    tenant_scope: "所有租户"
```

**要求**：`expected` 必须是可验证的（返回码、状态、数据变化），不能是"正确处理了"。

### 6.6 待确认问题的状态

```yaml
open_questions:
  - id: OQ-002
    question: "退款失败后是否需要回滚库存？"
    blocking: true
    status: open            # open | resolved | deferred
    raised_from: BLK-007
    resolution: null
```

`blocking: true` 且 `status: open` 的 `OQ` **阻断 G1**。`deferred` 允许通过，但必须在 `approvals.G1.decisions` 里记录"由谁决定延期"。

### 6.7 G1 门禁

**审批对象**：

| 产物 | 为什么批它 |
| --- | --- |
| `ART-20.backend_scope` | 人批的是"哪些做、哪些不做" |
| `ART-20`（结构化需求包） | **这是机器后续真正消费的东西**，批它才等于批了需求 |
| `ART-20.decisions[]` / `deferred[]` | 待定项的确认（原 ART-22，已并入） |

**十条阻断项（任一命中不得通过）**。每条有稳定 ID，门禁预览与审批记录一律用 ID 引用，不写自然语言描述——否则"这条待定"无法被机械统计：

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

**通过时的分工（A0、WF1、A2 不得互相替代）**：

1. A0 向审批人展示待决策项，记录真实姓名、明确选择和时间，不直接修改需求产物。
2. A0 恢复 WF1，由 A2 按人工决定更新 DEC、规则来源和确认状态，生成 `A2-002`（版本 +1），旧版本标 `SUPERSEDED`。
3. WF1 的校验适配器复核 C01/C02/C09 与版本一致性。
4. 校验通过后，A0 通过操作技能写入 `approvals.G1 = {status: APPROVED, approver: <真实姓名>, decided_at, decisions, accepted_gaps}`，再启动 WF2。

**`PARTIALLY_APPROVED` 的严格限制**：

- 只允许非阻断项待定
- 必须列"待定清单 + 责任人 + 期限"
- **不改变状态机路径**：仍在 `WAITING_G1` 内等待补齐后重新定稿；补齐后再记一次 `APPROVED`。V3 的 `G1_PARTIALLY_APPROVED` 是个独立状态，但没有出边，实际上会让流程卡死（F-14 同类问题）。

**退回**：`REJECTED` + `rejected_to`，若原因是范围错误则回 `A1_RUNNING`，否则回 `A2_RUNNING`。

### 6.8 A2 的退出条件

- [ ] `ART-20/21/22` 存在，字段完整
- [ ] C01、C02 通过
- [ ] 每条规则有 `source`、每条 AC 有 `expected`
- [ ] `baseline_behavior[]` 与 `rules[]` 分离
- [ ] `scope_errors[]` 为空或已上报
- [ ] `final` 模式下所有 `blocking OQ` 已关闭

---

## 7. A3 影响分析

### 7.1 职责与边界

| 做 | 不做 |
| --- | --- |
| 定位所有需要改的代码位置 | 设计怎么改（A4） |
| 为每个触点提供可复核证据 | 修改代码 |
| 判定影响类型与风险等级 | 决定是否接受风险（人） |
| 登记跨 US 冲突与证据缺口 | 评价需求合理性（A2） |

**上下文白名单**：`ART-20`（含 `decisions[]`）、`ART-01`、图谱、仓库代码、运行时能力（若可用）、`ART-04`。**不得读 A4 及之后的产物**（防止"按设计找影响"的确认偏差）。

### 7.2 产物

| 产物 | 文件 | 内容 |
| --- | --- | --- |
| **ART-30**（唯一事实源） | `03-impact/impact-package.yaml` | 触点、**`impacts[].evidence[]`（原 ART-32 证据清单）**、`evidence_gaps[]`、检索留痕、冲突 |
| ART-31（视图） | `03-impact/impact-analysis.md` | 由 `--render ART-31` 生成，**不手工写** |
| 分片 | `03-impact/shards/D1–D4.yaml` | 四维度并行中间件，整合后并入 ART-30 |

### 7.3 分析七步（顺序不可颠倒）

| # | 步骤 | 产出 | 为什么这个顺序 |
| --- | --- | --- | --- |
| 1 | 规则→入口映射（`find_entry_points`） | 候选入口清单 | 从需求找代码，不从代码找需求 |
| 2 | 调用链与数据读写（`blast_radius` / `data_read_write_paths`） | 候选触点集 | 图谱给广度 |
| 3 | **静态代码复核**（Read/Grep 关键文件） | 确认/否定候选 | **图谱会漂移，必须复核**；不复核的图谱结论不能作 `graph_proven` |
| 4 | 运行时证据（可选） | `runtime_proven` 或 `needs_runtime_confirm` | 静态定不了的才用 |
| 5 | 横向逐项检查（DB / 缓存 / MQ / API / 权限 / 租户） | 六类补充触点 | 防漏，这六类是历史事故高发区 |
| 6 | 存量行为对比 | `constraints[]` | 改动会不会破坏现有行为 |
| 7 | 风险分级（RSK 规则）+ 冲突检测 | `risk` / `CONFLICT` | 最后算，因为依赖前面全部结果 |

**第 3 步不可跳过**：图谱说"这里引用了 X"，代码里可能已经删了；图谱说"没有别的调用方"，可能有反射/SPI。凡未经代码复核的图谱结论，`evidence.type` 只能是 `heuristic`，不能是 `graph_proven`。

### 7.3.1 四维度拆分与波次派发

A3 的并行**按影响维度拆，不按模块拆**。两者正交：按模块分片解决的是"广度"（同一类判断多做几份）；按维度拆分解决的是"深度与盲区"（四类判断各由专职角色负责，谁漏了会留痕）。

| 维度 | 负责范围 | 独占的横向类别 | 必做步骤（缺一即 FAIL） |
| --- | --- | --- | --- |
| **D1 业务影响** | 页面/功能入口、完整业务操作涉及的接口、上下游业务流程、跨角色/跨组织/跨租户操作、必须保持的历史业务行为 | — | `entry_point_mapping`、`static_review`、`baseline_compare` |
| **D2 代码影响** | 直接与间接调用者、接口实现、父类子类与动态分派、跨模块依赖、Spring 注入与事件监听、定时任务/反射/注解扫描等间接调用、受影响的测试代码 | — | `blast_radius`、`static_review` |
| **D3 数据与接口影响** | REST 契约、Dubbo 接口与消费者、DTO/VO、数据库表结构索引约束、MQ 生产与消费、Redis Key 与失效机制、MinIO 等外部存储 | `db`、`cache`、`mq`、`api` | `static_review`、`horizontal_check` |
| **D4 非功能及运行影响** | 权限与租户隔离、事务边界、幂等与并发、性能与容量、日志指标 Trace、历史数据兼容 | `permission`、`tenant` | `static_review`、`baseline_compare`、`horizontal_check` |
| **整合者** | 归并四份分片、去重、分配正式触点 ID、重算风险、交叉校验、写 `ART-30/31/32` | — | `risk_and_conflict` |

**波次（不可乱序）**：

```text
wave 1  D1 业务影响            ← 必须先完成：规则→入口映射
wave 2  D2 / D3 / D4 并行      ← 读 D1 的入口清单，不得各自从代码反推入口
wave 3  整合者                 ← 读四份分片，归并 + 交叉校验 + 重算风险
```

**为什么 D1 是屏障**：七步第 1 步是"从需求找代码，不从代码找需求"。若 D2/D3/D4 与 D1 同时启动，它们会各自从代码搜索起步，正是这条规则明令禁止的方向。所以 D2/D3/D4 的输入**必须包含** D1 的 `03-impact/shards/D1.yaml`。

**同一波次的分片互相不可读**：D2/D3/D4 各写各的，不得读兄弟分片的输出（避免循环引用与互相抄结论）；只有整合者读全部。

**横向六类每类只归一个维度**：`db`/`cache`/`mq`/`api` 归 D3，`permission`/`tenant` 归 D4，其它维度不得再写，避免顶层计数失真。"没查"与"查了没有"是不同的事实，六类必须逐项留痕。

**维度状态**：`produced` / `degraded` / `failed`。**`failed` 不得当作已完成**——它意味着缺一整类影响，整合者必须据此降置信或阻断。

**整合者必须做的五项交叉校验**：

| 类型 | 含义 | 是否必做 |
| --- | --- | --- |
| `requirement_code_match` | 需求依据与代码证据是否匹配 | **必做**，缺失即 FAIL |
| `duplicate_impact` | 多个维度报出同一触点 | 有则处理 |
| `evidence_conflict` | 两个维度对同一位置的结论相反 | 有则交人裁决 |
| `dimension_gap` | 某条规则没有任何维度认领 | 有则补维度 |
| `business_graph_gap` | 业务图谱不可用导致业务链路结论降级 | 有则登记缺口 |

**业务链路结论的知识来源**（`business_graph` / `l0_l1` / `code_entry_mapping` / `unavailable`）：只有 `business_graph` 才是权威业务链路源。非 `business_graph` 时**不得给出高置信业务链路结论**，且必须登记 `business_graph_gap`。这条与 AGENTS.md 第 4 章（图谱尚未实现）直接对应——当前实际取值多为 `code_entry_mapping` 或 `l0_l1`。

> **实现侧事实源**：维度集合、必做步骤与横向归属的唯一事实源是 `.cac/lib/constants.mjs` 的 `A3_DIMENSIONS`；本节只解释"每个角色做什么"，改维度集合改那里。

### 7.4 触点字段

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
    reason: "现有实现不校验余额，需求要求校验"
    constraints: [ "退款流程已在生产运行 3 年，不得改变成功路径的行为" ]
    risk: HIGH
    risk_rule_hits: [RSK-05]
    status: confirmed               # confirmed | pending | unconfirmed
    evidence_gap: null
```

**`evidence_gap` 的强制规则**：

| 风险 | `evidence_gap` 要求 |
| --- | --- |
| BLOCKER / HIGH | 必须为空，或在 G2 被显式记入 `accepted_gaps` |
| MEDIUM | 允许非空，但必须写四要素 |
| LOW / INFO | 允许非空 |

**`mandatory` 的证据底线**：至少一条 `graph_proven` / `static_analysis` / `runtime_proven` / `configuration_proven`。`needs_runtime_confirm` **不能单独支撑 mandatory**（V3 F-28 的死结在这里解开：mandatory 要么有实证据，要么降级为 `potential` 并在 G2 说明）。

### 7.5 风险与阻断

- 风险等级一律由 §4.4 的 RSK 规则算出，**不允许 A3 自评**。
- 出现 `BLOCKER` 时：**仍然进入 G2**，但在 `gateSignals.blocker > 0`，G2 必须逐条给出处置（`accepted` / `fixed` / `rejected`）。**不得因为"有 BLOCKER"就不让进 G2**——V3 正是这么写的，结果高风险 US 卡死在 A2/A3 之间（F-02）。

### 7.6 冲突检测

| 冲突类型 | 检测方式 | 处置 |
| --- | --- | --- |
| `in_flight`（在途改动） | 读 `git log` 近 30 天同文件改动 | 记 `CONFLICT`，G2 提示 |
| `cross_us`（跨 US） | 读 `portfolio.yaml` 的 `claims[]`（含 `PROVISIONAL`）+ `depends_on`/`conflicts_with` | 记 `CONFLICT`，C16 校验 |
| `contract`（契约生产/消费双方） | `api_contracts` + `message_consumers` | 两侧证据都要 |

### 7.7 G2 门禁

**审批对象**：`ART-30`（影响包）——它同时是影响分析、证据清单与缺口的唯一事实源。人读时可先 `--render ART-31`。

> **修正仓库 D18**：仓库 G2 只批 `ART-31/32`（Markdown + 证据清单），漏了机器消费的 `ART-30`。精简后这个问题**从结构上消失**：三类内容本来就是同一份文件，批 `ART-30` 即等于全批。

**四条阻断项**：

| ID | 阻断项 |
| --- | --- |
| `G2-B01` | `BLOCKER` 未经人工确认 |
| `G2-B02` | `BLOCKER` / `HIGH` 且 `evidence_gap` 非空，未补证也未记入 `accepted_gaps` |
| `G2-B03` | `mandatory` 无有效证据 |
| `G2-B04` | 高风险缺口未处理 |

**必须确认的六项**：

1. 影响面是否完整（对照 §7.3 七步逐项核对）
2. 风险分级是否合理（对照 RSK 命中）
3. `mandatory` 是否都是真必改
4. `potential` 是否已明确"不改"的理由
5. 证据缺口是否接受
6. 跨 US 冲突如何排期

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

### 7.8 A3 的退出条件

- [ ] `ART-30/31/32` 存在
- [ ] C03、C04（post_gate）通过
- [ ] 每个 `mandatory` 有证据、有 `rule_refs`/`acceptance_refs`
- [ ] 风险等级全部由 RSK 规则给出，`risk_rule_hits` 只含 `RSK-NN`
- [ ] 冲突已登记
- [ ] `evidence_gaps[]` 每条有四要素

---

## 8. A4 技术设计

### 8.1 职责与边界

| 做 | 不做 |
| --- | --- |
| 设计实现方案 `DESIGN-NNN` | 改需求（回 A2） |
| 写 ADR 记录关键决策 | 改影响范围（回 A3） |
| 列文件变更清单 | 写业务代码 |
| 设计迁移、兼容、可观测、回滚 | 决定流程状态、替代人工审批或自行计算 ART-43 覆盖矩阵 |

**上下文白名单**：`ART-20/21/22`、`ART-30/31/32`、框架封装知识、项目检查项技能。**不得读 A5 的评审报告**（本轮内）。

### 8.2 产物

| 产物 | 文件 | 内容 |
| --- | --- | --- |
| **ART-40**（唯一事实源） | `04-design/technical-design-package.yaml` | 设计项、**`adrs[]`（原 ART-42）**、**`file_changes[]`（原 ART-44）**、迁移回滚、检查项 |
| ART-41（视图） | `04-design/technical-design.md` | 由 `--render ART-41` 生成，**不手工写** |
| ART-43 | `04-design/design-coverage.yaml` | 适配器机械生成；A4 只写 `note` |
| 分片 | `04-design/shards/data.yaml`、`contract.yaml` | 数据/契约专项中间件 |

### 8.3 DESIGN 字段

```yaml
designs:
  - id: DESIGN-002
    impact_refs: [IMPACT-007, IMPACT-008]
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

### 8.4 文件变更

```yaml
file_changes:
  - path: src/main/java/com/xxx/RefundService.java
    operation: modify            # add | modify | delete
    impact_refs: [IMPACT-007]
    design_refs: [DESIGN-002]
    reason: "增加余额校验分支"
  - path: src/main/java/com/xxx/RefundServiceTest.java
    operation: add
    impact_refs: [IMPACT-007]
    design_refs: [DESIGN-002]
    reason: "补充余额不足场景的单测"
```

**三条纪律**：

1. **每个文件变更必须同时挂 `impact_refs` 与 `design_refs`**（C11）。挂不上说明这个改动没依据，删掉或补设计。
2. **不允许"顺手重构"**。无关的格式化、重命名、包移动一律不得出现在清单里。
3. **文件变更数与需求规模要匹配**。默认阈值 25 个文件；超过必须在 ADR 里说明理由。新增文件超过 3 个同理。

### 8.5 ADR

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
references: [IMPACT-007, DESIGN-002, R-004]
```

**硬要求**：`options` ≥ 2，且**被否决的选项必须写 `rejected_because`**。只有一个选项的 ADR 不是决策记录，是说明文。

### 8.6 公共封装的使用与偏离

存量 SaaS 系统通常有自研的统一返回体、统一异常、审计切面、租户上下文工具、分布式锁。**必须优先复用。**

确实无法复用（例如需要用新的重试语义），必须：

1. 新增 ADR，说明为什么不能复用、不复用的影响范围
2. 在 `ART-40.compatibility.deviations[]` 登记
3. **G3 需要架构师签署 `waiver_ref`**，未签署不得 `final`

```yaml
compatibility:
  deviations:
    - component: "统一重试组件 RetryTemplate"
      reason: "退款需要幂等键 + 指数退避，现有组件不支持幂等键"
      adr_ref: ADR-005
      waiver_ref: null          # G3 架构师签署后填 WAIVER-001
```

### 8.7 迁移、兼容、可观测、回滚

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

### 8.8 覆盖矩阵 ART-43

```yaml
rows:
  - ref_id: R-004
    ref_type: R
    design_id: DESIGN-002
    section: "8.3 DESIGN-002"
    status: Covered
    note: null
  - ref_id: AC-004
    ref_type: AC
    design_id: DESIGN-002
    section: "8.3 DESIGN-002"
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
2. A4 只提供设计项、需求/影响引用和文件清单，**不自行计算或声明最终覆盖矩阵**。WF2 的确定性校验适配器基于 A2/A3/A4 事实源机械生成并复算 `ART-43`，检查引用与章节定位；A5 独立复核其语义覆盖是否真实。Workflow 不补写缺失的设计理由，`Missing` 的专业说明由 A4 提供、是否接受由人在 G3 决定。
3. **覆盖率不设统一阈值**。`Missing` 有合理理由才可提交 G3 裁决；强行要求 100% 会逼出假覆盖，机械矩阵也不能替代 A5 对“是否真正覆盖”的判断。

### 8.9 设计检查项

| 层 | 检查什么 | 常见失败 |
| --- | --- | --- |
| 分层 | Controller 只做参数与响应，业务在 Service | 业务逻辑写进 Controller |
| 事务 | 事务边界在 Service；无嵌套事务；无长事务（>3s） | 校验放在事务内导致锁等待 |
| 幂等 | 有幂等键且可落库；重复请求结果一致 | 只靠前端防重 |
| 并发 | 有竞态分析；锁的粒度与顺序明确 | 无锁扣减 |
| 异常 | 走统一异常处理；错误码有定义 | 抛 RuntimeException |
| 复用 | 公共封装优先；偏离走 ADR | 重造轮子 |
| 复杂度 | 方案复杂度与需求规模匹配 | 简单需求引入新中间件 |

### 8.10 A4 的退出条件

- [ ] `ART-40/41/42/43/44` 存在
- [ ] C05、C06、C07、C11、C15、C17、C19、C20 通过
- [ ] 每个 `mandatory` 触点都有 `designs[].impact_refs` **且** 有 `file_changes[].impact_refs`
- [ ] 每个 `DESIGN` 被至少一个 ADR 覆盖
- [ ] 契约类触点有兼容策略
- [ ] 迁移/回滚/观测/灰度四段非空

---

## 9. A5 独立评审

### 9.1 职责与边界

A5 是**唯一**能对前四阶段说"不"的角色，它必须独立。

| 做 | 不做 |
| --- | --- |
| 独立检索验证影响面 | 复用 A3 的检索结果 |
| 复核需求覆盖、设计正确性、契约、SaaS 风险 | 替 A4 改设计 |
| 报出 A3 未识别的触点 | 把 A3 的 `EVIDENCE-NNN` 当自己的证据 |
| 给结论与修订指令 | 决定是否豁免（人） |

**上下文白名单**：全部正式产物 + `ART-01` + `ART-04`。**不得把 A1–A4 的结论当证据**——它只能当"待验证的断言"。

### 9.2 独立性要求（硬性）

| 要求 | 数值 | 记录方式 |
| --- | --- | --- |
| 独立检索次数 | ≥ 10 次（检索/读文件/图谱查询合计） | `ART-50.independent_verification.queries[]` 记检索词与范围 |
| 每个 mandatory 触点的调用方检索 | ≥ 1 次 | 同上 |
| 契约类触点的消费方检索 | ≥ 1 次 | 同上 |
| 租户路径检索 | ≥ 1 次 | 同上 |
| 配置引用检索 | ≥ 1 次 | 同上 |

**"独立"的定义**：A5 自己发起检索并自己读结果，不是读 A3 的报告说"这里有个影响"。检索词可以相同，但必须自己执行、自己看代码。

**为什么必须是 10 次**：这个数字不是精确的科学结论，是工程经验下限。低于它，评审基本等于"读一遍 A3 的报告然后说看起来没问题"，共同盲区必然存在。

> **修正 V3 F-05**：V3 要求调用 `StaticAnalyzer`/`ContractDiffer`/`RuntimeTraceSampler` 各 ≥5 次，但工具不存在。本版改为"独立检索动作 ≥10 次"，用平台内置 Grep/Read/Glob 即可完成，规则可执行。

### 9.3 八层评审

| 层 | 检查什么 | 失败必须给什么 |
| --- | --- | --- |
| **L1 需求覆盖** | 规则→设计映射、AC→测试映射、范围是否被扩大、推断是否被当已确认 | 具体的 `R-NNN` / `AC-NNN` 编号 |
| **L2 影响覆盖** | 调用方、数据、消息、Job、配置权限、租户六类是否都查了 | `file:line` 或 `graph:<node>`，**仅凭命名猜测不算** |
| **L3 设计正确性** | 分层、事务边界、幂等、竞态、异常、复杂度 | 具体代码位置与问题描述 |
| **L4 数据与契约** | DDL 可逆、大表锁、回填可重入、API 兼容、MQ 兼容、缓存一致、迁移回滚成对 | 契约对照（改前/改后） |
| **L5 SaaS 与检查项** | 复核 A4 的检查项结论，查漏项与虚假 `not_applicable` | 检查项 ID + 理由 |
| **L6 发布与回滚** | 发布顺序与迁移一致、新旧同跑、灰度维度、回滚后数据可读、不可逆操作有备份 | 具体步骤问题 |
| **L7 合理性** | 文件变更数与需求规模匹配（默认阈值 25）、无关重构、新中间件必要性 | 变更清单位置 |
| **L8 跨 US 一致性** | 与 portfolio 其他 US 冲突、依赖上游版本一致、未登记即阻断 | US 编号与冲突点 |

### 9.4 结论与问题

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
| `FAIL` | 存在阻断问题（需求无法实现、数据/资金/权限风险、契约不兼容、覆盖缺失、跨 US 冲突未处理） | 回 `DESIGN_REVISION` |

### 9.5 条件的关闭（三步，缺一不可）

1. 责任人确认已完成（谁、什么时候、怎么验证的）
2. 写 `conditions[].status=closed` + `closed_at` + `closed_by` + `closed_note`
3. A5 生成新版本、重跑 C08

**未关闭的条件阻塞 G3**。不接受"口头确认已完成"。

### 9.6 回流与轮次

| 问题类型 | Workflow 的处理 | 回流目标 | 计数器 | 上限 |
| --- | --- | --- | --- | --- |
| 需求问题（规则错/缺/多） | WF2 返回 `RETURN_TO_WF1`，A0 显式恢复 WF1 | A2（范围错误回 A1） | `baseline_rerun_count` | 1 |
| 影响遗漏 | WF2 定向重派，重跑受影响下游 | A3 | `impact_rerun_count` | 1 |
| 设计问题 | WF2 定向重派，随后重新整合并交 A5 | A4 | `revision_round` | 2 |
| 证据反复取不到 | A3 自环补证 | A3 | `evidence_retry_count` | 2 |
| 子代理空返回 | 同输入重试一次 | 同阶段 | `agent_null_retry` | 1 |

A5 只提交修订指令，不自行启动返工；A0 只负责跨 Workflow 交接，不决定专业修订内容。超过上限 → `BLOCKED` + 写 `05-review/DISPUTE.md`（争议报告：分歧点、双方理由、需要谁裁决），A0 向人展示并等待明确裁决。**不是"再试一次"，是"升级给人"。**

> **⚠️ 已知缺口（待实现补齐）**：上表只覆盖**由 A5/WF2 内部触发**的返工，**没有覆盖三道门禁的人工退回**。G1/G2/G3 被 `REJECTED` 后按 `rejected_to` 回到 A1–A4，**既不计数也无上限**——人工退回可以无限循环，绕开了 §1.2"不无限返工"的目标。
>
> 补齐口径（与 `cac-config.yaml` 的 `limits` 段对齐后落地）：
>
> | 计数器 | 计入事件 | 建议上限 |
> | --- | --- | --- |
> | `g1_rejection_count` | G1 `REJECTED` | 3 |
> | `g2_rejection_count` | G2 `REJECTED` | 3 |
> | `g3_rejection_count` | G3 `REJECTED` | 2 |
>
> 超限一律 `BLOCKED` + `DISPUTE.md`，不得自动继续。当前实现与本文均未落此项，属**双方共同缺口**。

### 9.7 A5 的退出条件

- [ ] `ART-50/51/52` 存在
- [ ] 独立检索次数 ≥10 且已记录
- [ ] 结论与问题状态自洽（`FAIL` 必有 blocking open；`PASS` 必无）
- [ ] `CONDITIONAL_PASS` 的每个条件有关闭条件与责任人
- [ ] 轮次已写
---

## 10. 人工门禁

### 10.1 三道门禁的共同纪律

| 纪律 | 说明 |
| --- | --- |
| **只有 A0 通过操作技能能写审批记录** | 人作出决定后由 A0 记录（K9）。A1–A5 与 Workflow 都不能写 `APPROVED`，A5 不能给自己放行。 |
| **操作技能不得由模型自主调用** | 六个操作技能（`start` / `run` / `gate` / `status` / `rerun` / `batch`）必须带 `disable-model-invocation: true`：**模型不能自行触发它们，只有用户能通过斜杠命令调用**。这不是性能限制，是门禁的物理前提——若模型能自己调 `gate`，就能自己给自己放行，P6（人工最终决策）立刻失效。领域技能（`cac-workflow`、`cac-design-review` 等）**不得**带该字段，它们需要被模型按 description 加载。 |
| **审批人必须是真实姓名** | 记 `approver: 张工`，不记 `approver_role: 架构师`。角色只是流程说明，责任要落到人。禁止代填、禁止"默认同意"、禁止"未回复记为通过"。 |
| **审批对象是事实源** | 人批的是机器要消费的那份 YAML；Markdown 视图只作阅读辅助，由 `--render` 从同一份事实源生成。 |
| **阻断项必须逐条清零** | 不是"整体感觉可以"，是逐条 `pass`。阻断项以稳定 ID 引用（`G1-B01…B10`、`G2-B01…B04`、`G3-P01…P10`），不写自然语言描述——否则"这条待定"无法被机械统计。 |
| **超时不改变结论** | 超时只提醒、升级，不产生任何自动通过或自动拒绝。 |
| **退回必须给去向** | `rejected_to` 只能是 `A1` / `A2` / `A3` / `A4`，且必须写原因。 |

### 10.2 G1｜需求确认

**时点**：A2 完成、`run_mode=final` 时。

**审批对象**：

| 产物 | 版本要求 | 为什么批它 |
| --- | --- | --- |
| `ART-20` 结构化需求包 | 与 `ART-10` 同 `baseline_id` | 机器后续消费的规则、AC、**后端范围**与**决策记录**全在这一份里 |

> 精简后 G1 的审批对象**只剩一个文件**。原先批三份（ART-11/20/22）的问题是人要跨三个文件核对同一件事，
> 而现在它们本来就是同一次落盘的三个段——批 `ART-20` 即等于全批，`--render ART-11` 只是方便读。

**十条阻断项**（§6.7 已列，此处不重复）。

**通过时必须执行的动作**（按职责顺序）：

1. 审批人逐条为 `pending` 的 `DEC` 选定 option；A0 记录 `decided_by` / `decided_at`，不替人选择。
2. A0 恢复 WF1，A2 将相关规则改为 `decision_status=confirmed`、`source.type=human`、`confirmation_required=false`，并**生成 `A2-002`**（版本 +1），旧 bundle 标 `SUPERSEDED`。
3. WF1 校验适配器重跑 C01/C02/C09（新版本可能引入引用失配）。
4. 校验通过后，A0 通过操作技能写入 `approvals.G1`；WF1 冻结需求基线，A0 再启动 WF2。

**`PARTIALLY_APPROVED`**：

- 只允许**非阻断项**待定，必须列待定清单（条目、责任人、期限）
- **停在同一状态** `WAITING_G1`，补齐后重新记录 `APPROVED`
- 不允许"部分通过就往下走"——下游拿到的是半份需求

**退回**：范围问题 → `A1_RUNNING`；规则/AC/决策问题 → `A2_RUNNING`。

**SLA**：2 个工作日。到期提醒审批人；超 5 个工作日升级到技术负责人，**仍不自动通过**。

### 10.3 G2｜影响确认

**时点**：A3 完成、`run_mode=final` 时。

**审批对象**：`ART-30`（影响包，内含证据清单与缺口）。

**四条阻断项**（§7.7 已列）。

**`BLOCKER` 的处置规则（修正 V3 F-02 的死锁）**：

> V3 规定"有未决 BLOCKER 不得进入 `WAITING_G2`"，同时规定"BLOCKER 必须由 G2 裁决"。两条规则互相否定：高风险需求既进不了 G2，也得不到裁决，只能永久卡在 A2/A3。

本版：

| 情形 | 状态迁移 | 门禁表现 |
| --- | --- | --- |
| 有 `BLOCKER`，证据齐全 | **正常进入 `WAITING_G2`** | `gateSignals.blocker > 0`，审批页首屏置顶，必须逐条处置 |
| 有 `BLOCKER`，证据缺失（`evidence_gap` 非空） | 停在 `A3_RUNNING`，回补证据 | 不进门禁，`evidence_retry_count++`，上限 2 |
| 证据存在但引用断裂（C11/C19 fail） | 停在 `A3_RUNNING`，修复引用 | 同上 |

`BLOCKER` 的三选一处置：`accepted`（带 `mitigation`）/ `fixed`（补证据或改方案）/ `rejected`（判定为误报，需说明为什么 RSK 规则命中但实际不成立）。

**必须确认的六项**：见 §7.7。

**通过后**：写 `approvals.G2`，迁 `A4_RUNNING`。**退回**：`A3_RUNNING`。

**SLA**：1 个工作日。

### 10.4 G3｜设计交付确认

**时点**：A5 结论为 `PASS`，或 `CONDITIONAL_PASS` 且**全部 conditions 已 closed**。

**审批对象**：

| 产物 | 为什么批它 |
| --- | --- |
| `ART-40` 设计包 | 机器消费的主体；内含 ADR 与文件清单 |
| `ART-43` 覆盖矩阵 | 需求是否真的被设计覆盖 |
| `ART-50` 评审报告 | 问题是否已闭环；内含修订指令 |

> **修正仓库 D19**：仓库 G3 只批 `ART-41/42/51`（Markdown + ADR + 评审报告），漏了 `ART-40`（设计包）、`ART-43`（覆盖矩阵）、`ART-44`（文件清单）。精简后 ADR 与文件清单并入 `ART-40`，审批对象收敛为三项：`ART-40` + `ART-43` + `ART-50`。**覆盖矩阵仍然必须批**——不批它等于"覆盖不足也能交付"。

**七条前置 + 三条额外前置（缺一不得进入 G3）**，同样给稳定 ID：

| ID | 前置 |
| --- | --- |
| `G3-P01` | A5 结论为 `PASS`，或 `CONDITIONAL_PASS` 且 `conditions[]` 全部 `closed` |
| `G3-P02` | 无 `status=open` 的 `blocking` 问题 |
| `G3-P03` | G1、G2 均为 `APPROVED`（`PARTIALLY_APPROVED` 不算） |
| `G3-P04` | C01/C02/C03/C05/C06/C07/C11/C15/C17/C19/C20 全通过 |
| `G3-P05` | `rollback` 四段（`strategy`/`data_rollback`/`release_order`/`gray_strategy`）均有内容 |
| `G3-P06` | 无 `STALE` 产物 |
| `G3-P07` | 批次模式下 `ART-04` 冲突全部关闭 |
| `G3-P08` | `compatibility.deviations[]` 每项有 `waiver_ref`（架构师签署） |
| `G3-P09` | 不可逆 DDL 有 `risk_acceptance` |
| `G3-P10` | `accepted_gaps[]` 每项有 `mitigation` |

**通过后**：五个 bundle 全部置 `final`，写 `frozen_at`，迁 `COMPLETED`。

**退回**：按 `return_to` 回 `A1`/`A2`/`A3`/`A4`。

**SLA**：3 个工作日。

### 10.5 审批记录格式

```yaml
approvals:
  G2:
    status: APPROVED              # not_started | APPROVED | PARTIALLY_APPROVED | REJECTED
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
- `prev_approval_hash` 是上一条审批记录的哈希；断链即视为记录被改动

### 10.6 门禁与变更分级

| 层级 | G1 | G2 | G3 | 说明 |
| --- | --- | --- | --- | --- |
| T0 | ✅ 完整 | ✅ 完整 | ✅ 完整 | 只缩减分析深度与 SLA，**不缩减门禁** |
| T1 | ✅ | ✅ | ✅ | — |
| T2 | ✅ 加严 | ✅ 加严 | ✅ 加严（架构师必到） | — |

---

## 11. 产物体系、版本与追溯

### 11.1 产物总表

#### 11.1.1 版本化事实源（9 个，机器判定只读它们）

| ID | 名称 | 产生 | 消费 | 内容 | 目录 |
| --- | --- | --- | --- | --- | --- |
| ART-00 | 工作流清单 | A0 | 全体 | 状态、门禁、计数、失效、阻断 | `00-workflow/` |
| ART-01 | 分析基线 | 人工提供，A0 登记 | A1–A5 | 六项基线 + `baseline_id` | `00-workflow/` |
| ART-04 | 批次清单 | 人/A0 | A1–A5 | 批次依赖与冲突（仅批次模式） | `00-workflow/` |
| ART-10 | 需求快照包 | A1 | A2 / G1 | 快照、内容块、附件、**后端范围**、缺口 | `01-source/` |
| ART-20 | 结构化需求包 | A2 | A3 / G1 | 规则、AC、**决策记录**、待定项、冲突 | `02-requirement/` |
| ART-30 | 影响包 | A3 | A4 / G2 | 触点、**证据清单**、缺口、冲突 | `03-impact/` |
| ART-40 | 设计包 | A4 | A5 / G3 | 设计项、**ADR**、**文件清单**、迁移回滚、检查项 | `04-design/` |
| ART-43 | 覆盖矩阵 | WF2 校验适配器机械生成；A4 只提供 `note` | A5 / G3 | 需求→设计→文件的落点 | `04-design/` |
| ART-50 | 评审报告 | A5 | G3 / 回流 | 结论、问题、条件、独立检索、**修订指令** | `05-review/` |

**为什么是 9 个而不是 19 个**：每个阶段只留**一个事实源**——同一批内容共享同一个写者、同一份版本、同一次读盘。原先拆成多文件的六类内容（正文、ADR、证据、文件清单、决策、修订指令）没有独立写者，也没有任何规则需要它们独立存在，拆开只增加读写次数与版本对账。

#### 11.1.2 人读视图（5 份，按需渲染，不版本化）

| ID | 名称 | 来源 | 生成方式 |
| --- | --- | --- | --- |
| ART-11 | 后端范围（视图） | ART-10 | `verify.mjs --render ART-11` |
| ART-21 | 需求澄清（视图） | ART-20 | `--render ART-21` |
| ART-31 | 影响分析（视图） | ART-30 | `--render ART-31` |
| ART-41 | 技术设计（视图） | ART-40 | `--render ART-41` |
| ART-51 | 评审报告（视图） | ART-50 | `--render ART-51` |

视图**不是产物**：不带 `artifact` 头、不带 `source_hash`/`render_revision`、不参与任何 C 规则。目录里可有可无；缺了不算缺陷，写了也一定不比事实源新。需要人读时 `--render-all` 一次生成。

**编号纪律**：ART-02/03/11/21/22/31/32/41/42/44/51/52 这些编号都已发布过，**不得复用、不得改义**——它们现在要么是视图，要么已并入上游事实源，编号本身继续保留历史含义。

### 11.1.3 为什么精简：读写次数是一等成本

中间件产物不是免费的。一个产物被创建，就带来四笔持续开销：**写盘、每次校验的读盘、版本号对账、上游变更时的失效传播**。原先 19 个产物在「一次 US」里的实际成本：

| 环节 | 精简前 | 精简后 |
| --- | --- | --- |
| 一次 `verify` 读盘 | 19 个（`loadUs` 遍历全表，`--stage A1` 也读 19 个） | 3–7 个（`LOAD_BY_STAGE` 按阶段加载） |
| 一次 US 的 verify 读盘合计 | 6 × 19 = **114 次** | **31 次**（-73%） |
| 改一次事实源的连锁操作 | 写 YAML → 重算哈希 → 重渲染 Markdown → C18 复查 = **4 次文件操作** | 写 YAML → 重算哈希 = **2 次** |
| ADR 写入 | 每个 ADR 一个文件，N 个 ADR = N 次写 + N 次读 + 目录 glob | 一个 `adrs[]` 数组，1 次 |
| 版本号需要对齐的文件 | 每 bundle 2–5 个 | 每 bundle 1 个 |

**精简的三条判据**（只砍满足全部三条的产物）:

1. **没有独立读者**：没有任何 C 规则或阶段读取它（如 ART-32 证据清单——证据本来就在 `impacts[].evidence[]` 里）。
2. **没有独立写者**：与上游同一次落盘产生，拆开只是多一个文件（如 ART-44 文件清单——A4 写 `ART-40` 时顺手就写了）。
3. **不能机械投影**：内容无法从上游确定性算出（能投影的应交给适配器，不该由模型再写一遍）。

按这三条：ART-32/44/52 命中 1+2，ART-22 命中 2，ART-42 命中 2（且违反「N 个文件」的读写成本），五份 Markdown 视图命中「机器从不消费」。

**没有砍掉的**：`ART-43` 覆盖矩阵保留独立文件——它是**适配器**生成而非 A4 写的（有独立写者），且是唯一的量化交付依据（有独立读者）。`ART-00`/`ART-01`/`ART-04` 保留——跨阶段上下文，无法并入任一阶段事实源。

**这个取舍的代价**（诚实记账）:

| 代价 | 缓解 |
| --- | --- |
| 单文件变大，人工编辑时定位变慢 | 用 `--render` 出视图读，改仍改事实源 |
| 失去了「Markdown 与 YAML 是否同源」的机械检查 | 视图本就不参与判定，改了不影响结论；事实源自身的哈希由 `SRC-HASH` 保证 |
| 一个阶段只有一个文件，部分写入无法原子回滚 | 版本 + git 承担回滚；这与精简前对 YAML 的依赖相同 |

### 11.2 bundle 与版本

```yaml
# 引用格式
requirement_ref: A2-001:v2
impact_ref: A3-001:v3
```

**六条版本纪律**：

1. bundle 内**所有文件版本相同**。`ART-20/21/22` 同属 `A2-001`，全部 v2。
2. 新版本 = 旧版本 + 1，**不跳号**。
3. 追加新版本前，必须在 `ART-02` 里能看到旧版本的 `sha256` 记录（不覆盖历史）。
4. 被替代的旧版本：`status: SUPERSEDED`（被新版本替代）或 `status: STALE`（上游变了，本阶段要重算）。**两者不同**：`SUPERSEDED` 是"这版已经不用了"，`STALE` 是"这版要重做但还没做"。
5. `final` 是终态，不可原地修改；要改必须新版本，且旧版本保持 `final` 与 `frozen_at`（历史可查）。
6. `render_revision` 只用于渲染件重排（如修订错别字），**不改变 `version`**，不触发下游失效。

### 11.3 追溯链

每条需求必须能走完整条链，**任一环断开即为不完整**：

```text
US 原文块 (BLK-003)
  → 规则 (R-004)        [A2: rule.source.reference 指向 BLK]
  → 验收 (AC-004)       [A2: AC.rule_ids 含 R-004]
  → 触点 (IMPACT-007)   [A3: impact.rule_refs 含 R-004]
  → 设计 (DESIGN-002)   [A4: design.impact_refs 含 IMPACT-007]
  → 文件 (RefundService.java)  [A4: file_change.impact_refs 含 IMPACT-007]
  → 检查项结论 (CHK-xx)  [A4/A5: checklist]
```

**追溯查询**（`/cac-awf:status` 提供）：

- 给定 `R-NNN`：它被哪些 AC / IMPACT / DESIGN / 文件覆盖
- 给定文件：它服务于哪些需求（反向追溯）
- 给定 `Missing` 覆盖行：它挂在哪条规则上

**断链的处置**：断链不一定是错误（可能本期不做），但**必须有 `note` 说明**。无说明的断链 = 漏覆盖（C11/C17 拦）。

### 11.4 单一事实源与按需视图

| 项 | 规定 |
| --- | --- |
| 事实源 | YAML，9 个。**所有机器判定只读 YAML**。 |
| 人读视图 | Markdown，5 份。由 `--render` 从事实源生成，**不是产物、不版本化、不参与判定** |
| 一致性 | 视图无需对账（改了不影响结论）；事实源自身的哈希由 `SRC-HASH` 复核 |
| 渲染时机 | 按需。人要看时渲染，不需要在每次改 YAML 后连锁重渲染 |
| 人工修改 | 写 `human_edits[]`，记 `{file, type, at, field_summary, recheck_gate}`，并按 §12.7 处理 |

> **为什么不保留「双产物 + C18」**：那套机制的价值在于「防止有人手改 Markdown 骗过评审」。
> 但精简后 Markdown 根本不参与判定——手改它既不能让检查变红，也不能让它变绿，
> 因此没有需要防的对象。真正需要防的是「手改事实源却不重算哈希」，那由 `SRC-HASH` 守住。

### 11.5 覆盖矩阵的意义

`ART-43` 是本工作流**唯一的量化交付依据**。它回答一个问题：**需求里的每一条，在设计里有没有落点？**

| `status` | 含义 | 是否阻断交付 |
| --- | --- | --- |
| `Covered` | 有设计、有文件 | 否 |
| `Partial` | 有设计、文件不全 | 否，但必须写 `note` |
| `Missing` | 无设计 | 否，但必须写 `note` 并由 G3 明确知悉 |

**为什么 `Missing` 不自动阻断**：存量系统的很多需求是"本期只改一半"，强行 100% 覆盖会逼出假覆盖（把 `Missing` 改成 `Covered`）。真正该做的是**让缺口可见**，由人在 G3 决定接不接受。

---

## 12. 状态机（17 状态，全部可达、全部有出口）

### 12.1 设计原则

1. **每个状态必须有入口、出口、守卫、失败去向**；等待型状态必须能由明确的人工动作恢复。
2. **状态只表达“流程在哪”，不表达“问题多严重”**。风险等级与流程状态分开记录。
3. **两个 Workflow 共用同一底层状态机，不各造一套枚举**。§2.7 的架构状态只表达归属与人工等待，实际状态集以 `orchestration-rules.md` §1 的 17 状态为唯一事实源。
4. **WF1/WF2 的路由合计覆盖这 17 个状态**，跨 Workflow 迁移只能经 A0 交接；一致性测试比对路由键集合，而不是只测某一次顺利执行。

### 12.2 状态定义

| # | 状态 | 归属 | 含义与退出条件 |
| --- | --- | --- | --- |
| 1 | `CREATED` | A0 | US 已登记；人工基线、工作树与 L0/L1 校验通过后到 `BASELINE_CONFIRMED`，失败到 `BLOCKED` |
| 2 | `BASELINE_CONFIRMED` | WF1 | 基线已登记；启动 A1 后到 `A1_RUNNING` |
| 3 | `A1_RUNNING` | WF1 | 获取 US 与范围归属；C13/C14 通过到 `A2_RUNNING`，阻断缺口到 `BLOCKED` |
| 4 | `A2_RUNNING` | WF1 | 需求澄清与结构化；C01/C02 通过后按模式到 `WAITING_G1` 或 `A3_RUNNING`，范围错误回 `A1_RUNNING` |
| 5 | `WAITING_G1` | A0 / WF1 暂停 | 等 G1 决定；通过并由 A2 落回答复、校验后，由 A0 启动 WF2 到 `A3_RUNNING`，否则回 A1/A2 或阻断 |
| 6 | `A3_RUNNING` | WF2 | 影响分析；到 `WAITING_RUNTIME_EVIDENCE`、`WAITING_G2`（需审批）或 `A4_RUNNING`（quick） |
| 7 | `WAITING_RUNTIME_EVIDENCE` | A0 / WF2 暂停 | 等运行时通道或人工补证；恢复到 `A3_RUNNING`，不可恢复到 `BLOCKED` |
| 8 | `WAITING_G2` | A0 / WF2 暂停 | 等 G2 决定；通过到 `A4_RUNNING`，退回到 `A3_RUNNING` |
| 9 | `A4_RUNNING` | WF2 | 技术设计、专项整合与机械校验；通过到 `A5_RUNNING`，失败按修订规则返工或阻断 |
| 10 | `A5_RUNNING` | WF2 | 独立评审；到 `WAITING_G3`、`CONDITIONAL_RESOLUTION`、`DESIGN_REVISION` 或 quick 的 `COMPLETED_AUTO` |
| 11 | `CONDITIONAL_RESOLUTION` | A0 / WF2 暂停 | 等待条件逐项关闭并重新评审；通过后到 `WAITING_G3` 或 `COMPLETED_AUTO` |
| 12 | `DESIGN_REVISION` | WF2；跨域经 A0 | 按 `ART-50.revision_instructions[]` 定向返工；需求问题由 A0 交回 WF1，其余由 WF2 回 A3/A4 |
| 13 | `WAITING_DEPENDENCY` | 当前 Workflow 暂停 | 等上游 US 或冲突裁决；解除后回原阶段，超时到 `BLOCKED` |
| 14 | `WAITING_G3` | A0 / WF2 暂停 | 等交付确认；通过到 `COMPLETED`，退回按 `return_to` 经 A0 回到相应 Workflow |
| 15 | `COMPLETED_AUTO` | A0 | quick 非正式完成、禁交付；只有人显式升级模式才到 `WAITING_G1` 补审 |
| 16 | `COMPLETED` | A0 | 正式完成并冻结；重开必须判定失效范围和重开门禁 |
| 17 | `BLOCKED` | A0 | 等人工解除；记录恢复 Workflow、恢复点、解决人和理由 |

### 12.3 关键转换与调度责任

| # | 从 → 到 | 守卫 | 调度责任 |
| --- | --- | --- | --- |
| T1 | CREATED → BASELINE_CONFIRMED | 人工基线、工作树、知识层校验通过 | A0 提供材料；WF1 校验适配器检查；A0 记录状态 |
| T2 | BASELINE_CONFIRMED → A1_RUNNING | WF1 已启动 | WF1 派发 A1，A0 不代替获取 |
| T3 | A1_RUNNING → A2_RUNNING | C13/C14 通过且无阻断性获取缺口 | WF1 路由 |
| T4 | A1_RUNNING → BLOCKED | 缺口影响后端判断且无法补齐 | WF1 停点；A0 组织补料 |
| T5 | A2_RUNNING → WAITING_G1 | `iterative`/`final` + C01/C02 通过 | WF1 停点；A0 执行 G1 |
| T6 | A2_RUNNING → A3_RUNNING | quick + C01/C02 通过 | WF1 返回草稿基线；A0 启动 WF2，标记未评审 |
| T7 | A2_RUNNING → A1_RUNNING | 上报 `scope_errors[]` | WF1 内部返工，不跨 Workflow |
| T8 | WAITING_G1 → A3_RUNNING | G1 `APPROVED` + A2 已生成确认版本 + 校验通过 | A0 记录人决定，WF1 完成，A0 启动 WF2 |
| T9/T10 | WAITING_G1 → A2/A1_RUNNING | `REJECTED` + `rejected_to` | A0 恢复 WF1，WF1 定向重派 |
| T11 | A3_RUNNING → WAITING_G2 | C03 等适用规则通过；**不要求“无 BLOCKER”** | WF2 停点；A0 把 BLOCKER 交 G2 处置 |
| T12 | A3_RUNNING → A3_RUNNING | 补证重试且次数未超限 | WF2 记录轮次并定向重派 |
| T13 | A3_RUNNING → A4_RUNNING | quick + 适用校验通过 | WF2 路由，保留未评审标记 |
| T14 | WAITING_G2 → A4_RUNNING | G2 `APPROVED`，BLOCKER 已处置 | A0 记录决定并恢复 WF2 |
| T15 | WAITING_G2 → A3_RUNNING | G2 `REJECTED` | A0 恢复 WF2，WF2 重派 A3 |
| T16 | A4_RUNNING → A5_RUNNING | C05/C06/C07/C11/C15/C17/C19/C20 通过 | WF2 冻结设计版本并派发 A5 |
| T17 | A5_RUNNING → WAITING_G3 | `PASS`，或条件已关闭且 A5 复审通过 | WF2 停点；A0 执行 G3 |
| T18 | A5_RUNNING → CONDITIONAL_RESOLUTION | `CONDITIONAL_PASS` 且条件未全关 | WF2 停点；A0 组织落实，A5 复审 |
| T19 | A5_RUNNING → DESIGN_REVISION | `FAIL` 且轮次未满 | WF2 读取 `ART-50.revision_instructions[]`，决定固定路由，不做专业修订 |
| T20 | DESIGN_REVISION → A3/A4_RUNNING | 目标版本已失效且修订指令已传递 | WF2 内部定向返工，完成后必须重跑 A5 |
| T21 | DESIGN_REVISION → A1/A2_RUNNING | 问题确属需求或范围 | WF2 返回 `RETURN_TO_WF1`；A0 显式交接，禁止嵌套调用 |
| T22 | A5_RUNNING → BLOCKED | 返工轮次用尽，DISPUTE 已写 | WF2 停点；A0 升级给人 |
| T23 | WAITING_G3 → COMPLETED | 交付前置、门禁和校验全通过 | A0 记录 G3，核验交付许可后正式交付 |
| T24 | WAITING_G3 → A1/A2/A3/A4_RUNNING | G3 `REJECTED` + `rejected_to` | A0 恢复到 WF1 或 WF2；不得直接改专业产物 |
| T25 | 任意 → WAITING_DEPENDENCY → 原阶段 | 依赖未解除 / 依赖已解除 | 当前 Workflow 停点；A0 跟进依赖 |
| T26 | 任意 → BLOCKED | 人工阻断、计数超限、不可恢复异常 | Workflow 记录原因并停点；A0 协调恢复 |
| T27 | BLOCKED → 人工指定状态 | 解决人、恢复 Workflow、恢复点与理由齐全 | 仅 A0 通过操作技能恢复；专业 Subagent 无权恢复 |

### 12.4 状态迁移的七条规则

1. **只有 A0 通过操作技能能改全局 `status` 与 `orchestration`**。Workflow 只提交迁移建议，专业 Subagent 只写产物文件。
2. **每次迁移写 `ART-03` 的 `transitions[]`**：`{at, from, to, run_id, reason, operator, checks[]}`。人工决定必须同时写 `approvals`。
3. **守卫不满足不得迁移**，保持原状态并记 `failed_transition{from,to,reason}`，不允许“先过去再补”。
4. **迁移请求带 `run_id` 与输入版本**；过期运行返回的结果不得覆盖新运行或人工决定。
5. **同状态可重复进入**，但只有内容实际变化才递增产物版本，避免无效重试制造版本膨胀。
6. **迁移前重跑适用的 C 规则**，不复用上一次的 `checks[]`。
7. **跨 Workflow 必须经过 A0**，跨阶段返工必须带修订指令；A1–A5 不能自行跳转。

### 12.5 状态与门禁的对应

| 门禁 | 所属 Workflow / 协同者 | 通过后 | 退回后 |
| --- | --- | --- | --- |
| G1 | WF1 暂停，A0 组织审批 | A0 启动 WF2，进入 `A3_RUNNING` | A0 恢复 WF1，到 `A2_RUNNING`（范围问题到 `A1_RUNNING`） |
| G2 | WF2 暂停，A0 组织审批 | 恢复 WF2，进入 `A4_RUNNING` | 恢复 WF2，进入 `A3_RUNNING` |
| G3 | WF2 暂停，A0 组织审批与交付 | 进入 `COMPLETED`，A0 正式交付 | A0 按 `return_to` 恢复 WF1 或 WF2 |

### 12.6 增量重跑（按变化分类，统一口径）

变化分类与失效判定以 `orchestration-rules.md` §4 为事实源；本节说明 A0 与双 Workflow 如何承接，不另立一套重跑规则。

| 变化 | 类型 | 重跑范围 | 重置门禁 |
| --- | --- | --- | --- |
| US 正文/附件变更 | `source` | A1→A5 | G1, G2, G3 |
| 内容块归属/剔除项 | `a1_scope` | A1→A5 | G1, G2, G3 |
| 规则/范围/AC | `a2_rules` | A2→A5 | G1, G2, G3 |
| 决策记录 | `a2_decision` | A2→A5 | G1, G2, G3 |
| 需求仅措辞 | `a2_text` | 不重跑，重渲染 | 不重置 |
| 触点/证据 | `a3_impacts` | A3→A5 | G2, G3 |
| 影响仅措辞 | `a3_text` | 不重跑，重渲染 | 不重置 |
| 设计/ADR/文件清单 | `a4_design` | A4, A5 | G3 |
| 评审结论/问题 | `a5_review` | A5 | G3 |
| 检查项清单版本变化 | `checklist` | 按检查项适用阶段 | 对应阶段 |
| 代码基线变化且命中触点 | `code` | A3→A5 | G2, G3 |
| 代码基线变化但未命中 | `none` | 无 | 不重置 |

**失效处理八步**：

1. Workflow 校验适配器基于 diff、文件 hash 与版本引用计算受影响范围，不做业务语义猜测。
2. 专业 Subagent 生成内容变化后的新 bundle，旧版本留 git（不覆盖）；只校验登记不伪增专业版本。
3. 下游 bundle 置 `artifact.status: STALE`，并在 `ART-02` 记录。
4. A0 通过操作技能向 `ART-00.stale[]` 追加 `{stage, ref, reason, at, run_id}`。
5. `*_text` 类型只重渲染、更新 `render_revision` 并写 `human_edits[]`；语义变化必须重派对应专业 Subagent。
6. A0 按事实源规则重置受影响门禁，Workflow 不自行清除审批。
7. 命中 A1/A2 时，A0 恢复 WF1；命中 A3–A5 时恢复 WF2；从**最早受影响阶段**继续，下游按依赖重跑。
8. 批次模式下若影响其他 US，A0 只在 `ART-04` 登记 `needs_review`，不由 Subagent 直接改排程。

**判断不了怎么办**：适配器先读 `git diff` 和 `human_edits[]` 的字段摘要；仍无法机械分类时停点交 A0，由人确认变化类别，不得由 Workflow 猜测语义，也不得默认“一律全量重跑”。

### 12.7 人工修改的处理

| 修改了什么 | 类型 | 重验门禁 | 处置 |
| --- | --- | --- | --- |
| 内容块归属/剔除项 | `a1_scope` | G1, G2, G3 | 从 A1 起重跑 |
| 需求规则/AC | `a2_rules` | G1, G2, G3 | 从 A2 起重跑 |
| 决策记录 | `a2_decision` | G1, G2, G3 | 从 A2 起重跑 |
| 需求文案（不改语义） | `a2_text` | 无 | 重渲染 + 记 `human_edits` |
| 影响触点/证据 | `a3_impacts` | G2, G3 | 从 A3 起重跑 |
| 设计/ADR/文件清单 | `a4_design` | G3 | 从 A4 起重跑 |
| 评审结论/问题 | `a5_review` | G3 | 从 A5 起重跑 |

**判定"仅措辞"的标准（修正 V3 F-14 的"无判定算法"）**：满足全部三条才算仅措辞——

① 规则/AC/影响/设计的**结构化字段**（`description` 以外的 id、类型、状态、引用、数值）无变化；

② 覆盖矩阵的行数与 `ref_id` 不变；

③ 变更 diff 只涉及 `description` / `notes` / `reason` 三类的自然语言字段。任一条不满足即按语义变更处理。

**字段级 diff 由 Workflow 校验适配器给出；无法机械判定的语义变化交 A0 请人确认，不由模型“感觉”，更不能直接改专业产物。**

---

## 13. 失败与降级

### 13.1 异常总表

| # | 异常 | 检测方式 | 处置 | 用户可见输出 |
| --- | --- | --- | --- | --- |
| 1 | US 取不到 | `etp-requirement-fetch` 失败 | `BLOCKED` | 缺哪个 URL/权限，需要谁开通 |
| 2 | 附件缺失 | `assets[]` 与链接不符 | 记 `GAP`，A1 继续 | 缺哪个附件，影响哪些块 |
| 3 | 图片无法识别 | `parse_status ∈ unreadable/unsupported` | 记 `GAP` + `missing_parts`；影响后端判断则 `BLOCKED` | 哪张图、缺什么、需要谁补 |
| 4 | 图片超 30 张 | WF1 按附件集合计数与切分 | 派发不重叠的 A1 并行任务，未覆盖的记 `GAP` | 已读 N 张，剩 M 张待 WF1 补派 |
| 5 | 图谱不可用 | 查询超时/报错 | 降级纯静态检索，`evidence.type` 降级 | 哪些结论因此降级 |
| 6 | 图谱落后超 `lag_policy` | 版本对比 | `.capabilities.knowledge_graph=false`，C12 FAIL | 落后多少 commit，需重建 |
| 7 | 图谱与代码不符 | A3 静态复核/A5 独立检索 | 代码为准，记 `graph_drift[]` | 哪个节点漂移 |
| 8 | 运行时证据不可用 | 只读查询失败 | 记 `needs_runtime_confirm` + `evidence_gap` | 哪些触点缺运行时证据 |
| 9 | 规则执行无法判定 | Workflow 校验遇到歧义 | 停点交 A0，列待人工确认，不默认通过 | 具体哪条、需要什么判断 |
| 10 | 子代理空返回 | `null` | 重试 1 次 | 第二次仍空 → `BLOCKED` |
| 11 | 子代理越界写文件 | 目录比对 | C 规则 FAIL，产物回滚 | 写了哪个不该写的文件 |
| 12 | 达到 `maxActions` | 脚本计数 | `status: max_actions` 停 | 再执行 `/cac-awf:run` 继续 |
| 13 | 预算不足 | `budget.remaining() < 50000` | 主动停 | 剩余预算与建议 |
| 14 | 审批超时 | SLA 计时 | 提醒 + 升级，**不自动通过** | 超期天数与升级对象 |
| 15 | 回流轮次用尽 | `revision_round >= 2` | `BLOCKED` + `DISPUTE.md` | 分歧点、双方理由、需谁裁决 |
| 16 | 证据重取证超限 | `evidence_retry_count >= 2` | `BLOCKED` | 反复缺证的是哪个触点 |
| 17 | 基线过期 | C12 FAIL | 定向重跑（按 §12.6） | 哪些文件变了、影响哪阶段 |
| 18 | 跨 US 冲突 | C16 FAIL | `WAITING_DEPENDENCY` 或 G2 合并审批 | 与哪个 US 冲突在哪个文件 |
| 19 | 文件占位过期 | `expires_at` | 降级 `EXPIRED`，列出待续期 | 哪些占位要续 |
| 20 | 产物版本分叉 | C09 FAIL | 按 `*_text` 或语义变更处理 | 哪一对版本不一致 |

### 13.2 `BLOCKED` 的标准输出（V3 完全缺失的一条）

V3 只说"升级/阻断"，没说什么人看到什么。本版规定 `BLOCKED` 必须产出三样东西：

**1. 阻断卡（写进 `ART-03`）**

```yaml
blocked_reasons:
  - id: BLK-001
    type: human_decision        # human_decision | missing_input | dependency | limit_exceeded | baseline_invalid
    stage: A5
    summary: "评审轮次用尽，需求与影响存在根本分歧"
    detail: "A2 认为退款渠道只有原路退回，ASSET-001 显示还有余额渠道；A2 未采纳"
    return_to: A2               # 恢复时回到哪个阶段（T27 用）
    needs: "产品确认渠道范围"
    owner: 李工
    created_at: 2026-11-26T16:00:00Z
    resolution: null            # 人工填：怎么解决、谁批准
    resolved_by: null
    resolved_at: null
```

**2. 争议报告 `05-review/DISPUTE.md`**（仅轮次用尽时）

- 分歧点陈述（各方的原话，不改写）
- 双方证据（各自的 `file:line` / `graph:node`）
- 已尝试的处置
- 需要谁裁决（角色 + 具体人）

**3. 用户可见的一句话摘要**（`/cac-awf:status` 首行）

### 13.3 降级的三条底线

1. **降级必须留痕**：每一种降级都要写进 `ART-03.degradations[]`（什么能力不可用、影响了哪些结论、置信度如何变化）。
2. **降级不能改变门禁**：能力不可用不等于门禁可以通过。要么补证据，要么走 `accepted_gaps`。
3. **降级要有上限**：`evidence_gap` 占 `mandatory` 触点的比例超过 30% 时，**必须** `BLOCKED`——不是"SaaS 系统就是这样"，是这套分析已经不可信。

---

## 14. 交付物与完成标准

### 14.1 目录结构

```text
docs/awf/US-2026-001/
├── 00-workflow/
│   ├── workflow-manifest.yaml          # ART-00（状态、门禁、计数、失效、阻断）
│   ├── analysis-baseline.yaml          # ART-01
│   └── portfolio.yaml                  # ART-04（仅批次模式）
├── 01-source/
│   ├── source-package.yaml             # ART-10（事实源，含 backend_scope）
│   ├── backend-scope.md                # ART-11 视图（可缺，--render 生成）
│   ├── raw.md                          # 只读快照
│   └── assets/                         # 只读附件
├── 02-requirement/
│   ├── requirement-package.yaml        # ART-20（事实源，含 decisions[]）
│   └── requirement-clarification.md    # ART-21 视图（可缺）
├── 03-impact/
│   ├── impact-package.yaml             # ART-30（事实源，含 impacts[].evidence[]）
│   ├── impact-analysis.md              # ART-31 视图（可缺）
│   └── shards/                         # A3 四维度分片（D1/D2/D3/D4）
│       ├── D1.yaml                     # 业务影响；D2/D3/D4 的必读输入
│       ├── D2.yaml                     # 代码影响
│       ├── D3.yaml                     # 数据与接口影响
│       └── D4.yaml                     # 非功能及运行影响
├── 04-design/
│   ├── technical-design-package.yaml   # ART-40（事实源，含 adrs[] 与 file_changes[]）
│   ├── technical-design.md             # ART-41 视图（可缺）
│   ├── design-coverage.yaml            # ART-43（适配器生成）
│   └── shards/                         # A4 数据/契约专项中间件
│       ├── data.yaml
│       └── contract.yaml
└── 05-review/
    ├── review-report.yaml              # ART-50（事实源，含 revision_instructions[]）
    ├── review-report.md                # ART-51 视图（可缺）
    └── DISPUTE.md                      # 争议报告（仅 BLOCKED 时）
```

### 14.2 完成判定（DoD，15 项）

| # | 条件 | 校验方 |
| --- | --- | --- |
| 1 | 目录齐全，六个目录都有内容 | WF1/WF2 校验适配器 |
| 2 | 全部必填字段非空 | WF1/WF2 校验适配器 |
| 3 | 引用闭合：所有 `*_ref` / `rule_ids` / `references` 指向存在 | Workflow C09/C11 |
| 4 | 每个事实源的 `content_hash` 与实际内容一致 | `SRC-HASH` 自检项 |
| 5 | 无 `STALE` 产物 | Workflow 核验，A0 确认交付许可 |
| 6 | A5 无 `status=open` 的 `blocking` 问题 | Workflow C08 + A5 专业复核 |
| 7 | 检查项全部有结论，`not_applicable` 有理由 | Workflow C15 + A5 语义复核 |
| 8 | G1、G2、G3 均为 `APPROVED`（非 `PARTIALLY`） | 人审批，A0 核验记录 |
| 9 | 无 `DRAFT` 标记 | Workflow 核验，A0 确认交付许可 |
| 10 | 批次模式：`ART-04` 冲突全关 | Workflow C16，A0 协调冲突裁决 |
| 11 | 需求获取：C13、C14 通过 | WF1 校验适配器 |
| 12 | 需求完整：C01、C02 通过 | WF1 校验适配器 |
| 13 | 影响完整：每个 `mandatory` 有 ≥1 有效证据；C03 通过 | WF2 校验适配器 + A5 独立复核 |
| 14 | 设计完整：C05 两段（design + file）通过；C06 全覆盖 | WF2 校验适配器 + A5 独立复核 |
| 15 | 契约与迁移：C07、C20 通过；`compatibility.deviations` 全部有 `waiver_ref` | WF2 校验适配器 + A5 + 架构师 |

**附加一条非 DoD 但重要的检查**：`ART-43` 的 `Missing` 行必须每条有 `note`，且 G3 的 `notes` 里明确提到“已知 N 处未覆盖，已接受”。

### 14.3 A0 最终交付

A0 是唯一的正式交付入口。WF2 返回 `READY_FOR_DELIVERY` 后，A0 只能依据已登记的校验和人工审批结果组织交付，不得临时改写设计内容。

| 交付项 | 内容 | 来源 |
| --- | --- | --- |
| 需求基线 | 后端范围、规则、AC、已确认决策和未决事项 | WF1 冻结版本 + G1 |
| 影响与风险 | 触点、证据、风险等级、接受的缺口及缓解措施 | WF2 的 A3 + G2 |
| 技术设计 | 技术设计正文、ADR、文件清单、迁移/兼容/回滚 | WF2 的 A4 |
| 覆盖与评审 | ART-43、A5 结论、条件关闭记录、已知限制 | Workflow 校验适配器 + A5 |
| 审批与交付摘要 | G1/G2/G3、版本、frozen_at、交付说明 | A0 的流程记录与汇总 |

若交付校验失败或人未批准，A0 返回明确的恢复建议与目标 Workflow，不输出“已完成”。若用户临时提出新需求或设计意见，A0 启动变更/重跑流程，不亲自补写对应专业产物。

### 14.4 `draft` 与 `final` 的区别

| 项 | `draft` | `final` |
| --- | --- | --- |
| 门禁 | G1/G2/G3 可跳过（记 `not_started` 并在报告标 `DRAFT`） | 全部必须通过 |
| 产物状态 | 全部 `draft` | 全部 `final` + `frozen_at` |
| 基线有效性 | C12 不校验 | 必须满足 |
| 用途 | 内部推演、方案对比 | 开发交接 |
| 交付 | **不得交付**，报告首行必须有 `DRAFT` 横幅 | 可交付 |

**`draft` 不是"随便跑"**：C13/C14/C01/C02/C03/C05 等**与门禁无关的质量规则仍要跑**，因为这些是"产物是否自洽"，不是"人是否批准"。



---

## 15. 验收与度量

### 15.1 一期验收清单

| 项 | 标准 | 验证方式 |
| --- | --- | --- |
| 流程可跑 | A0 依次启动 WF1、WF2，从初始化到 `COMPLETED` 无人工改专业产物 | 实跑 3 个 US |
| 职责隔离 | A0 不做专业产出，Workflow 不做语义推理，Subagent 不改全局状态 | 权限测试 + 越界负例 |
| 固定编排 | 只有 WF1/WF2 两个业务 Workflow；阶段、依赖、停点与返工路径可静态审查 | DAG 与状态映射测试 |
| 并行有效 | 同阶段独立任务可并行；输入版本不一致或写范围相交时禁止并行 | 并行调度测试 |
| 返工闭环 | WF2 可定向回 A3/A4；需求问题经 A0 回 WF1；恢复后下游按依赖重跑 | 跨 Workflow 返工演练 |
| 门禁有效 | 故意造 1 个缺 AC 的需求，G1 必须拦下 | 负例测试 |
| 证据有效 | 故意造 1 条假 `file:line`，Workflow 校验必须 FAIL | 负例测试 |
| 独立评审有效 | A5 至少报出 1 个 A3 未识别的触点（M5） | 统计 5 个 US |
| 可追溯 | 任取 1 条规则，能查到文件清单 | 手工抽查 |
| 可恢复 | 制造 1 次 `BLOCKED`，A0 按 `return_to` 恢复到正确 Workflow | 演练 |
| 版本不覆盖 | 任意 bundle 的历史版本可查 | 查 git |

### 15.2 指标采集点

| 指标 | 采集点 | 频率 | 责任人 |
| --- | --- | --- | --- |
| M1 C 规则通过率 | `verify` 输出的 `checks[]` | 每阶段 | WF1/WF2 校验适配器 |
| M2 引用失效率 | C09/C11 结果 | 每阶段 | WF1/WF2 校验适配器 |
| M3 覆盖缺口数 | `ART-43` 复算 | 每 US | WF2 校验适配器 |
| M4 事实源哈希自洽率 | `SRC-HASH` | 每个阶段 | WF1/WF2 校验适配器 |
| M5 独立评审有效性 | `ART-50.independent_verification.missed_impacts[]` | 每 US | A5 |
| M6 门禁一次通过率 | `approvals[]` | 每月 | 技术负责人 |
| M7 回流率 | `review_rounds` | 每月 | 技术负责人 |
| M8 未复核修改数 | C10 | 每周 | Workflow 校验适配器 |
| M9/M10 | 回归集 | 二期 | 平台工程师 |
| M11 | 抽检 | 三期 | 技术负责人 |
| M12 交付周期 | `ART-00` 时间戳 | 每月 | 技术负责人 |

### 15.3 指标与阶段闸门的关系

| 阶段 | 哪些指标参与闸门 | 哪些只看不判 |
| --- | --- | --- |
| 一期 | M1, M2, M3, M4, M8（都是"产物自洽"类） | M5, M6, M7, M12（观察值） |
| 二期 | + M9, M10 | M11 |
| 三期 | + M11 | — |

**规则**：**指标只有在采集点存在之后才能进闸门**。V3 在一期就把 M9/M10/M11 当成功标准，而 gold set 与语义校验器都不存在，等于给了一个测不出来也没人负责的数。

---

## 16. 决策记录与版本对照

### 16.1 关键决策

| ID | 决策 | 理由 | 备选与否决原因 |
| --- | --- | --- | --- |
| D-01 | 保留 A1–A5 五类专业角色，A0 不再承担专业产出 | US、影响、设计、评审需要独立上下文和可追责的专业产物 | 全能 A0：职责混杂，无法形成独立复核 |
| D-02 | **一个 Main Agent + WF1/WF2 + 多个专业 Subagent** | 将人机协同、确定性编排、专业推理解耦 | A0 三件套：把 Workflow 和主线程入口误当成 A0 的内部层级 |
| D-03 | 底层采用仓库定义的 17 状态，双 Workflow 共享一个状态事实源 | 保证每个状态可达、可恢复，避免两套状态枚举漂移 | 另建 14 状态或给每个 Workflow 独立状态机：与实现事实源不一致 |
| D-04 | C 规则沿用仓库语义，新增规则必须接续编号 | 同号不同义会造成两套规则并行 | 各 Workflow 自己定义检查项：判定口径漂移 |
| D-05 | 取消 `WAIVED`，T0 只裁剪深度 | 门禁不可自动通过与快速通道冲突 | 保留 WAIVED：状态机无该边，T0 会死锁 |
| D-06 | `BLOCKER` 必须能进 G2 | BLOCKER 的处置权在 G2，不让进就无法处置 | “无 BLOCKER 才进 G2”：高风险 US 卡死 |
| D-07 | 双产物用 `source_hash` + `version` + `artifact.id` 三字段判定 | 事实源与渲染件不能要求字节哈希相等 | 两文件 `content_hash` 直接相等：合法产物也无法通过 |
| D-08 | 证据类型保留 `needs_runtime_confirm`，但不得单独支撑 mandatory | 运行时不可用时需要显式缺口，而不是伪造证据 | 删除该类型：缺口无法量化 |
| D-09 | 风险规则采用 `RSK-NN` 稳定 ID + 字段谓词 | 机械判定使用字段谓词；专业意义由 A3/A5 负责 | 让 Workflow 用自然语言推断风险：编排层越界 |
| D-10 | 增量重跑分类统一引用 `orchestration-rules.md` | 避免状态与失效规则多份定义 | 另创重跑分类：与实现冲突 |
| D-11 | 审批对象按阶段覆盖全部事实源与关键渲染件 | 人批的与机器跑的必须是同一份 | 只批 Markdown：机器按 YAML 跑，等于没批 |
| D-12 | `CONDITIONAL_PASS` 条件未关不得进 G3 | 条件未关等于问题未解决 | 直接进 G3：绕开条件闭环 |
| D-13 | 未建设的校验与运行时必须显式标缺口 | 不把规划能力写成当前已具备能力 | 让 A0 临时代替适配器或运行时取证：能力与职责均失真 |
| D-14 | 覆盖矩阵由 WF2 适配器机械生成/复算，A5 独立语义复核 | 编排只算引用，设计负责专业内容，评审独立判断 | A4 自述覆盖，或 Workflow 推断专业覆盖：责任错位 |
| D-15 | WF1/WF2 通过 A0 显式交接，禁止嵌套和 Subagent 互相派发 | 支持需求返工且不破坏全局流程唯一性 | WF2 内直接调 WF1，或 A5 直接派 A2：全局流程失控 |



---

## 附录 A：一页速查

**一张架构卡**：

| 角色 | 一句话职责 | 一句话禁令 |
| --- | --- | --- |
| A0 Main Agent | 沟通、启动、澄清协同、异常协调、交付 | 不代替专业 Subagent，不替人审批 |
| WF1 | 调度 A1/A2、并行、依赖、校验、返工与 G1 停点 | 不做专业分析，不做代码影响与技术设计 |
| WF2 | 调度 A3/A4/A5、并行、依赖、校验、返工与 G2/G3 停点 | 不做专业推理，不解释或扩张需求，不直接回派 WF1 |
| A1–A5 Subagent | 各自产出专业结果与证据 | 不派发、不改全局状态、不决定返工路径 |

**两条主链**：
- **WF1**：A1 取 → A2 清 → A0 组织澄清/G1 → 冻结需求基线。
- **WF2**：A3 查 → G2 → A4 设 → A5 评 → G3 → A0 交付；设计/影响问题由 WF2 定向返工，需求问题经 A0 回 WF1。

**四条铁律**：
1. 没有证据不许说“没影响”（写 `evidence_gap`）。
2. 人没明确决定不算通过（A0 只记录真实审批，不能代批）。
3. 图里的接口字段不许丢（C13）。
4. 专业结论、机械校验、人工批准三者不可互相替代。

**五个最容易出错的地方**：
- A0 顺手写规则/设计 → 转交对应专业 Subagent。
- Workflow 合并语义冲突 → 只检测和收集，交同角色汇总实例。
- 图片整图判前端 → 图内后端信号必须单独成块。
- 把代码现状写成需求 → `existing` 只能配 `behavior_change: NO`。
- A5 复用 A3 的检索 → 必须自己检索 ≥10 次。

**遇到问题怎么办**：
- 卡住 → Workflow 停点，A0 组织补料或裁决，记录 `BLOCKED + return_to`。
- 判不了 → 转人工，不默认通过。
- 缺证据 → `evidence_gap` 四要素。
- 改口径 → 按事实源规则判定变化、失效范围、需重开的 Workflow 与门禁。
