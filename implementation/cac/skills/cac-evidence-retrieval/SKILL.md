---
name: cac-evidence-retrieval
description: 存量 Java/Spring Boot 仓库的检索阶梯与 V6 证据规范。三级阶梯且语义检索优先：L1 IDE 语义 → L2 代码图谱 → L3 静态降级（必须登记）；证据八型（含 contract_declared）、evidence_gap 四要素、A3 分析十步与五维度 D1–D5、双中枢/双入口、七类横向检查（含 external）、六维度敏感性、外部 actor、数据契约、未建模影响源、owner 汇总。A3 影响分析与 A5 独立复核前必须读取。
---

# 检索阶梯与证据规范（V6）

**读者**：A3（影响分析）、A5（独立评审）、A4（设计时核实封装入口）。

## 1. 三级检索阶梯

本仓库面向存量 Java / Spring Boot 微服务群。**禁止用文本搜索代替语义检索。**

| 级 | 手段 | 用于 | 降级条件 |
| --- | --- | --- | --- |
| **L1** | `intellij-index` MCP 语义检索 | 找符号定义、找引用、找实现、找调用链、找继承关系 | 索引不可用（见 §1.2） |
| **L2** | 公司代码知识图谱 | 跨模块、跨仓库扩散与数据/契约关系 | 图谱不可用或 commit 与 `base_commit` 不一致 |
| **L3** | Grep / Glob / Read | 配置文件、MyBatis XML/SQL、注解与字符串常量、既有检索的补充核对 | — |

其余补充知识源（**L3 项目代码知识**）：命中的 `project-*` 技能（`knowledge_source=project_skill` 封顶 `medium`，且不得替代 `static_analysis` 证据）与契约登记中心（`knowledge_source=contract_registry` 封顶 `medium`，不得给 `high`）。**只有 `business_graph` 可给 `high` 业务链路置信度**；非 `business_graph` 时必须登记 `business_graph_gap`。

### 1.1 为什么必须语义优先

`Grep`/`Glob` 在「找定义、找引用、找实现、找调用链」这四类问题上不是「另一种做法」，而是**错误做法**：grep 看不到别名、重写、接口实现与间接调用。

**图谱结论必须复核到 `file:line`**；只有自然语言描述的返回无效。凡未经代码复核的图谱结论，`evidence.type` 只能是 `heuristic`，不能是 `graph_proven`。

### 1.2 L1 不可用的处理顺序（不得跳步）

1. `ide_index_status` 查 `isDumbMode`，为真则每 10s 轮询等待；
2. 工作树未被索引时 `ide_open_project {path: <当前工作树绝对路径>}`；
3. `ide_sync_files` 刷新外部写入；
4. 以上都无效才可降级到图谱或静态检索，且必须在产物中写 `retrieval_mode: static`、`degraded: [ide_index]` 与原因。

### 1.3 写操作一律禁止

`ide_refactor_rename`、`ide_move_file`、`ide_edit_member`、`ide_replace_member`、`ide_structural_search_replace`、`ide_create_file`、`ide_change_signature`、`ide_build_project` 等写/构建类工具**不得**用于本工作流——这里只产出文档，不改业务代码。

### 1.4 证据落地

- 任何「没有影响」「不会影响」的结论，必须有 `path:line` 或图谱节点支撑；否则写 `evidence_gap`。
- `symbolId` 会过期，**不得写进产物当证据**，一律转成 `path:line`。

## 2. 证据八型

| 类型 | 含义 | 可用于 mandatory | 额外要求 |
| --- | --- | --- | --- |
| `graph_proven` | 图谱查询命中 | ✅ | 必须带 `graph_version` + `commit`，**且被静态代码复核过** |
| `static_analysis` | 直接读代码/配置得出 | ✅ | 必须给 `file:line` |
| `runtime_proven` | 运行时观测 | ✅ | 必须给 `runtime:<source>` 与时间窗 |
| `configuration_proven` | 配置项/开关取值 | ✅ | 必须给配置键与来源环境 |
| `contract_declared` | 注解或契约文件声明 | ❌ **单独不可** | 必填 `reference` + `registry_id` + `verified`；**必须与 `configuration_proven` 配对**才可支撑 mandatory |
| `git_history` | 历史提交 | ❌ | 只能作辅证 |
| `heuristic` | 模式推断 | ❌ | **必须写推断链**（从什么现象推出什么结论，缺一步即无效） |
| `needs_runtime_confirm` | 静态无法确认 | ❌ | 必须同时存在 `evidence_gap` 四要素 |

**为什么 `contract_declared` 不能单独支撑 mandatory**：它是「自己声明自己」。注解说有调度任务，与平台清单里真有这个任务、路径与频率一致是两个不同证据；只有后者能证明声明为真。若允许单独成立，登记门禁的方向「代码有注解 → 平台无任务」永远不会被发现。外部 actor `kind=scheduler` 的 mandatory 至少要有 1 条 `configuration_proven`（平台快照核对）。

### 2.1 推断链的写法

```yaml
- type: heuristic
  reference: "src/main/java/com/xxx/RefundService.java:88"
  inference_chain: |
    1. RefundService.applyRefund 在第 88 行读取 refundChannel
    2. 该字段名与 ASSET-001 图上的下拉项一致
    3. 因此图上的渠道枚举很可能落到这个字段
    4. 但静态无法确认是否还有别的写入方 → 需运行时确认
  confidence: low
```

**缺一步即无效**——写「看起来像」不是推断链。

## 3. evidence_gap 四要素（缺一即无效）

```yaml
evidence_gap:
  what: "退款失败后是否回滚库存"
  why_static_insufficient: "库存扣减在 MQ 消费端，静态无法确定消费失败是否重试"
  would_mislead: "若不回滚而设计成幂等重试，会造成库存少扣"
  how_to_fill: "查预发环境 refund-fail 主题的消费日志，或由业务确认"
```

**P2 证据优先**：没有证据不许说「没影响」。反例是「看了下没有别的地方调用」。

## 4. A3 五维度（D1–D5，归属唯一）

A3 不是单个主体，而是**五个维度角色加一个整合者**。**维度集合、必做步骤与横向归属的唯一事实源是
`.cac/lib/constants.mjs` 的 `A3_DIMENSIONS` / `A3_STEPS`**；本文只解释口径，改集合改那里。

| 维度 | 角色 | 负责范围 | 必做步骤 | 独占横向类别 |
| --- | --- | --- | --- | --- |
| D1 | 业务影响 | 页面/功能入口、完整业务操作涉及的接口、上下游业务流程、跨角色/跨组织/跨租户操作、必须保持的历史业务行为 | `entry_point_mapping`、`static_review`、`baseline_compare` | — |
| D2 | 代码影响 | 直接与间接调用者、接口实现、父子类与动态分派、跨模块依赖、Spring 注入与事件监听、定时/反射/注解扫描等间接调用、受影响测试代码 | `blast_radius`、`static_review` | — |
| D3 | 数据与接口影响 | REST 契约、Dubbo 接口与消费者、DTO/VO、表结构索引约束、MQ 生产消费、Redis Key 与失效机制、外部存储、接口↔表映射边、数据契约与写入方 | `static_review`、`horizontal_check`、`interface_table_edge` | `db`、`cache`、`mq`、`api` |
| D4 | 非功能及运行影响 | 权限与租户隔离、事务边界、幂等与并发、性能与容量、日志指标 Trace、历史数据兼容、六维度敏感性裁决 | `static_review`、`baseline_compare`、`horizontal_check`、`sensitivity_adjudication` | `permission`、`tenant` |
| D5 | 外部依赖影响 | 调度平台任务、集成平台作业、平台直写表、中间平台传输、人工 DBA、野生脚本与未登记消费方 | `external_actor_survey`、`unmodeled_exposure` | **`external`（独占）** |
| 整合者 | 归并、去重、重算风险、交叉校验 | 归并五份分片、缝合双中枢、按 owner 去重、分配正式触点 ID、重算风险、写 `ART-30` | `stitching`、`risk_and_conflict` | — |

**波次（不可乱序）**：

```text
wave 1  D1 业务影响            ← 必须先完成：规则→入口映射 + 业务功能归属
wave 2  D2 / D3 / D4 / D5 并行 ← 读 D1 的入口清单，不得各自从代码反推入口
wave 3  整合者                 ← 读五份分片，缝合 + 归并 + 交叉校验 + 重算风险
```

**为什么 D1 是屏障**：第 2 步是「从需求找代码，不从代码找需求」。D2–D5 若与 D1 同时启动，会各自从代码搜索起步，正是被禁止的方向。

**同一波次的分片互相不可读**：D2/D3/D4/D5 各写各的，不得读兄弟分片；只有整合者读全部。
**横向七类每类只归一个维度**：`db`/`cache`/`mq`/`api` 归 D3，`permission`/`tenant` 归 D4，**`external` 归 D5 独占**。`external` 必须独立成类：调度平台调接口在代码里只留被调方，平台直写表零痕迹，中间平台传输可能只有导出代码——并进 `api` 等于宣称「从接口能查到」。
**D5 与 D2/D3 的边界**：D5 只负责「不在代码仓库里的 actor」；凡调用方能在代码里定位到 `file:line` 的，归 D2/D3。D5 输出的是 `external_actors[]` 与 `unmodeled[]`，不是 `impacts[]` 里的触点。

### 4.1 分维度留痕

顶层 `retrieval` 的 `analysis_mode` 必须显式声明 `single`（仅 T0 单实例）或 `dimensions`：

```yaml
retrieval:
  analysis_mode: dimensions       # single | dimensions
  mode: semantic
  static_reviewed: true
  degraded: []
  stats:
    change_semantics: true
    dual_center_anchor: true
    entry_point_mapping: true
    blast_radius: true
    static_review: true
    horizontal_check: true
    interface_table_edge: true
    stitching: true
    sensitivity_adjudication: true
    external_actor_survey: true
    unmodeled_exposure: true
    baseline_compare: true
    risk_and_conflict: true
    horizontal: { db: 1, cache: 0, mq: 0, api: 1, permission: 0, tenant: 0, external: 1 }   # 触点的投影
  dimensions:
    D1:
      status: produced            # produced | degraded | failed
      steps: { entry_point_mapping: true, static_review: true, baseline_compare: true }
      horizontal: {}
      knowledge_source: contract_registry   # business_graph | l0_l1 | code_entry_mapping | contract_registry | project_skill | unavailable
      business_chain_confidence: medium
    D2: { status: produced, steps: { blast_radius: true, static_review: true }, horizontal: {} }
    D3: { status: produced, steps: { static_review: true, horizontal_check: true, interface_table_edge: true }, horizontal: { db: 1, cache: 0, mq: 0, api: 1 } }
    D4: { status: produced, steps: { static_review: true, baseline_compare: true, horizontal_check: true, sensitivity_adjudication: true }, horizontal: { permission: 0, tenant: 0 } }
    D5: { status: produced, steps: { external_actor_survey: true, unmodeled_exposure: true }, horizontal: { external: 1 } }
```

**四条留痕纪律**（适配器逐条复算，不信顶层自述）：

1. **顶层值不得掩盖维度未做**：顶层 `static_reviewed: true` 或 `stats.static_review: true` 而某一维度没做，判 FAIL。
2. **横向计数必须是触点的投影**：顶层与维度的 `horizontal.*` 都由 `impacts[].horizontal_kinds` 重算比对，不得另行汇总。
3. **每个触点必须写** `dimensions`（谁报出的）与 `horizontal_kinds`（不属任何类别写 `[]`）；横向类触点必须由该类的归属维度报出。
4. **`degraded` / `failed` 必须留痕**：`degraded` 要 `degraded_reason` + `evidence_gap` 四要素；`failed` 直接判 FAIL——整类影响未分析，不得按已完成推进。

### 4.2 D1 的业务知识源

`knowledge_source` 必须声明，取值见上表。**非 `business_graph` 时不得给出 `business_chain_confidence: high`，且必须在 `cross_checks` 登记一条 `business_graph_gap`**。`contract_registry` 与 `project_skill` 封顶 `medium`（注解只覆盖被登记部分；技能是惯例知识，不是这次的事实）。

> 当前仓库 `AGENTS.md` 第 4 章写明知识图谱**尚未实现**（计划用 LLM Wiki 建业务图谱与代码入口图谱），L0/L1 多为「待补」。因此今天 `knowledge_source` 只能是 `l0_l1` / `code_entry_mapping` / `contract_registry` / `project_skill` / `unavailable`，业务链路与历史行为结论只能降级。**不得用代码搜索反推「业务上应该如此」**——那是把代码现状当需求。

### 4.3 整合者的交叉校验

`cross_checks[]` 每条必须写 `finding`（只登记类型不写结论判 FAIL），且**必须含 `requirement_code_match`**：逐条核对需求依据与代码证据是否匹配。类型取值：`requirement_code_match`（必做）、`duplicate_impact`、`evidence_conflict`、`dimension_gap`、`business_graph_gap`（唯一事实源 `A3_CROSS_CHECK_TYPES`）。

## 5. A3 分析十步（顺序不可颠倒）

| # | 步骤 | 产出 | 为什么这个顺序 |
| --- | --- | --- | --- |
| 0 | **变更语义单**（人工确认） | `change_semantics{}`：变/不变清单 + 六维度预判 | 后续所有判断的基准；字段获取逻辑变更只能由语义单发起（双入口） |
| 1 | **双中枢锚定**（接口 + 表.字段） | 命中的接口集与字段集 | 只锚接口漏外部写入方；只锚表漏接口消费方 |
| 2 | 规则→入口映射（`find_entry_points`） | 候选入口清单 | 从需求找代码，不从代码找需求 |
| 3 | 调用链与数据读写（`blast_radius` / `data_read_write_paths`） | 候选触点集 | 图谱给广度 |
| 4 | **静态代码复核**（Read/Grep 关键文件） | 确认/否定候选 | **图谱会漂移，必须复核** |
| 5 | 运行时证据（可选） | `runtime_proven` 或 `needs_runtime_confirm` | 静态定不了的才用 |
| 6 | 横向逐项检查（DB / 缓存 / MQ / API / 权限 / 租户 / **外部 actor**） | 七类补充触点 | 防漏，历史事故高发区 |
| 7 | **缝合**：用「接口↔表」边把服务域与数据域合成一张子图，按 owner 去重 | 统一影响子图 | 两侧各自完整但互不连通时，走不到「哪些下游表受影响」 |
| 8 | **敏感性裁决**：逐消费方过六维度 | `sensitivity{}` + 不敏感理由 | 判定标准是「这个消费方对值的变化敏感吗」 |
| 9 | 存量行为对比 | `constraints[]` | 改动会不会破坏现有行为 |
| 10 | 风险分级（RSK）+ 冲突检测 + 按 owner 汇总 | `risk` / `CONFLICT` / `owner_rollup[]` | 依赖前面全部结果；**由整合者做**，维度只给 `risk_rule_hits` |

**第 4 步不可跳过**：图谱说「这里引用了 X」代码里可能已删；图谱说「没有别的调用方」可能有反射/SPI。
**第 0 步为什么必须有**：DDL、契约 diff、配置项变更都有平台事件；**「字段获取逻辑变更」不带任何事件**——DDL 没变、契约没变、配置没变，只能由人写成语义单（双入口：平台事件 + 人工语义变更单）。

**七类横向必须逐项留痕**：`retrieval.stats.horizontal` 下 `db` / `cache` / `mq` / `api` / `permission` / `tenant` / `external` 七项都要有值（可以是 0，但必须显式写）。**「没查」和「查了没有」是不同的事实**，缺项即校验 FAIL。

## 6. 双中枢 / 双入口 / 外部 actor / 数据契约

- **双中枢**：接口契约（路径+方法+请求/响应）与数据契约（表.字段/语义/读写方）；四类边中**接口↔表.字段映射**必须静态分析自建。
- **双入口**：入口 A 平台事件（DDL/契约/配置，自动）+ 入口 B 语义变更单（人工必填，`change_semantics` 含 `before`/`after`/`unchanged`/`dimension_prejudge`/`source_ref`）。
- **外部 actor 五类**：`scheduler` / `integration` / `manual_dba` / `low_code` / `external_system`。台账 `external_actors[]` 每条含 `kind`/`reference`/`owner`/`freq`/`evidence_type`/`snapshot_ref`/`verified`/`notify_channel`；`contract_declared` 且 `verified=false` 的 actor 只能挂 `potential` 触点；`scheduler` 且 `idempotent=false` 命中 RSK-14。
- **外部发现手段**：调度任务清单（平台全量清单，不是代码注解集合）；binlog/审计日志按账号与来源 IP 聚合（找平台直写表）；反向差集；网关日志按调用方特征聚合；集成平台作业与对账规则。**四方向登记门禁**：代码有注解→平台无任务；平台有任务→代码无注解；路径/方法漂移；幂等/频率语义漂移。
- **数据契约 `data_contracts[]`**：`table`/`field`/`semantic`/`contract`（`internal` | `external`）/`owner`/`writers`/`readers`/`reconciliation`/`change_policy`/`last_verified_at`/`snapshot_ref`。`contract=external` 的字段只允许新增，禁止改语义（RSK-13 BLOCKER；无 `add_only` 替代方案或无 `semantic_change_waiver` 不得过 G2）。同一字段不得有两个冲突的 `semantic` 声明（C23）。
- **未建模影响源 `unmodeled[]`**：必须存在（允许空数组），每条 `kind`/`what`/`why_unavailable`/`impact_if_wrong`（`how_to_clarify`/`owner` 为必填建议）；`unmodeled_check` 四类（`manual_dba`/`wild_script`/`unregistered_consumer`/`oral_agreement`）均须 `checked: true`。非空时 `ART-31` 首屏与 G2 审批页必须渲染「未建模/未确认的影响源：N 个」。**盲区不可消灭，只能可见。**
- **按 owner 汇总 `owner_rollup[]`**：`owner` 必须落到真实的人（落不到时填团队负责人姓名 + `owner_team`，不得只填团队）；`impact_ids` 可以为空，只要 `external_actor_refs` 非空；每条有 `summary`/`action_required`/`risk`/`deadline`。
- **业务影响三表一挂载**：`biz_functions[]`（人维护字典，A3 只读）、`entry_points[]`（A3 产出接口→业务功能映射）、`impacts[].business`（挂载点）、`biz_impact[]`（整合者按 owner 汇总，每条有 `acceptance_note` 写清「要 owner 确认什么」、`impact_kind` 五值）。

## 7. 敏感性裁决的六个维度（C21）

| 变化维度 | 典型后果 | 谁会发现 |
| --- | --- | --- |
| **值域**（null / 空串 / 0 / 负数） | 前端展示异常、`if` 判断反转、NPE | 只能靠测试/审查 |
| **精度 / 单位 / 四舍五入** | 金额差几分钱、对账不平 | 财务对账 |
| **时序**（实时 → T+1、加缓存） | 列表页看到旧值、状态机错乱 | 线上投诉 |
| **历史数据** | 老数据仍是旧口径，新旧混存 | 报表 / 数据修复 |
| **性能**（单查 → 聚合 / N+1） | 列表页超时、慢查询 | 压测 / 监控 |
| **幂等**（重跑语义变化） | 调度补跑产生脏数据 | 对账 / 数据修复 |

**判定标准不是「有没有引用」，而是「这个消费方对值的变化敏感吗」**，必须逐个消费方问。每个 `mandatory` 触点的 `sensitivity` 六维度全部为布尔值；**每个 `false` 维度必须有 `insensitive_reason`（留空等于漏检）**；`verdict=unknown` 必须挂 `evidence_gap`。六维度名唯一事实源：`constants.mjs` 的 `SENSITIVITY_DIMENSIONS`。

## 8. mandatory 的证据底线与数量下限

至少一条 `graph_proven` / `static_analysis` / `runtime_proven` / `configuration_proven`（`contract_declared` 需与 `configuration_proven` 配对；`needs_runtime_confirm` 不能单独支撑 `mandatory`）。要么补实证据，要么降级为 `potential` 并在 G2 说明。

| 风险 | 最少证据数 | 其中必须包含 |
| --- | --- | --- |
| BLOCKER | ≥2 | ≥1 条 `static_analysis` 或 `runtime_proven` |
| HIGH | ≥2 | 同上 |
| MEDIUM | ≥1 | 任意可复核类型 |
| 契约变更 | 生产方 + 消费方各 ≥1 | 两侧都要有 |
| 外部 actor（`scheduler`） | ≥2 | ≥1 条 `configuration_proven`（平台快照核对） |
| 外部 actor（`integration`/`manual_dba`/`external_system`） | ≥1 | 有观测证据时为 `runtime_proven`/`configuration_proven`；仅有登记时为 `contract_declared` + `verified=false`，且 `impact_type` 不得为 `mandatory` |

**缺口占比上限**：`evidence_gap` 占 `mandatory` 触点比例超过 30% 时**必须 `BLOCKED`**。

## 9. RSK 风险规则（只引用，不复写）

风险等级**一律由规则算出，不允许自评**；你只给 `risk_rule_hits[]`。RSK-01~RSK-16 共 16 条的完整等级与命中条件，**唯一事实源是 `.cac/lib/constants.mjs` 的 `RSK_RULES`**（本文不逐条复制）。

- 命中项只允许写 `RSK-NN`，写中文标签即校验 FAIL。
- `risk = max_level(命中的 RSK)`；**无命中不得低于 `RISK_FLOOR`（MEDIUM）**。
- 新增的 RSK-13~16 覆盖外部契约语义改变、调度非幂等消费方、未登记写入账号与对账规则；命中时在制品中按 `constants.mjs` 对应等级挂到触点并进入 G2 处置。

## 10. A5 独立性要求

| 要求 | 数值 |
| --- | --- |
| 独立检索次数 | **≥ 10 次**（检索/读文件/图谱查询合计） |
| 每个 mandatory 触点的调用方检索 | ≥ 1 次 |
| 契约类触点的消费方检索 | ≥ 1 次 |
| 租户路径检索 | ≥ 1 次 |
| 配置引用检索 | ≥ 1 次 |

**「独立」的定义**：你自己发起检索并自己读结果，不是读 A3 的报告说「这里有个影响」。检索词可以相同，但必须自己执行、自己看代码。每条 query 记 `{query, scope, reused_from_a3}`，`reused_from_a3` 必须为 `false`。**A5 恒为单实例**，八层在同一上下文内完成。

## 11. 降级

| 能力不可用 | 降级 |
| --- | --- |
| 图谱不可用（超时/报错） | 降级纯静态检索，`evidence.type` 降级；登记 `degraded[]` |
| 图谱未建（`knowledge_graph: unavailable`） | 不用图谱，走 L1/L3；**不阻断启动** |
| 图谱与代码不符 | 代码为准，记 `graph_drift[]` |
| 运行时证据不可用 | 记 `needs_runtime_confirm` + `evidence_gap`，A3 自环补证或降级，**不停点** |
| `project-*` 技能未建设/缺失/版本过期 | 公共封装相关结论标 `evidence_gap`；不得写 `configuration_proven`；不得作为 `static_analysis` 证据替代；按槽位记录 `skills_skipped[]` |

**降级必须留痕**：什么能力不可用、影响了哪些结论、置信度如何变化（写 `ART-00.degradations[]`）。
**降级不能改变门禁**：能力不可用不等于门禁可以通过。要么补证据，要么走 `accepted_gaps`。

## 12. 运行时事实不靠猜

动态配置、条件装配、反射调用、MQ 运行时拓扑一律不得靠猜。按 `.cac/skills/cac-runtime-evidence/SKILL.md` 的通道取证；通道不可用时写 `needs_runtime_confirm`，**数据库写操作永远禁止**。
