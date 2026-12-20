---
name: awf-evidence-retrieval
description: AWF 取证与影响分析规则：分析十步、双中枢与双入口、证据八型及必填字段、evidence_gap 四要素、风险规则 RSK-01~16、六维度敏感性裁决、外部 actor 与未建模影响源、接口↔表映射。A3/A4/A5 检索与取证前必须先读。
---

# AWF Evidence Retrieval

## 1. 分析十步（顺序不可颠倒，§8.3）

| # | 步骤 | 产出 |
| --- | --- | --- |
| 0 | 变更语义单（人工确认/平台事件） | `change_semantics{}`：入口 A/B、变/不变清单 + 六维度预判 |
| 1 | 双中枢锚定（接口 + 表.字段） | 命中的接口集与字段集 |
| 2 | 规则→入口映射 | 候选入口清单 `entry_points[]` |
| 3 | 调用链与数据读写 | 候选触点集 |
| 4 | **静态代码复核**（Read/Grep 关键文件） | 确认/否定候选；未复核的图谱结论只能作 `启发式` |
| 5 | 运行时证据（可选） | `运行时证明` 或 `待运行时确认` |
| 6 | 横向逐项检查（DB/缓存/MQ/API/权限/租户/外部 actor） | 七类补充触点 |
| 7 | 缝合：接口↔表边合成一张子图 | 统一影响子图 |
| 8 | 敏感性裁决：逐消费方过六维度 | `sensitivity{}` + 不敏感理由 |
| 9 | 存量行为对比 | `constraints[]` |
| 10 | 风险分级 + 冲突检测 + 整合 | `risk`、`CONFLICT`、ART-30 |

维度分组：D1 业务影响（屏障）→ D2 代码 / D3 数据与接口（db/cache/mq/api）/ D4 非功能（permission/tenant + 敏感性）/ D5 外部依赖（独占 外部依赖，输出 external_actors/unmodeled）→ 整合者。同一波次分片互相不可读。

## 2. 双中枢与双入口（P10）

- 接口与数据表是**两个独立中枢**：影响面必须同时从接口和表.字段锚定，不能被单侧覆盖。
- `interface_table_edges[]`：接口 ↔ 表.字段，基于 Mapper/JPA/SQL/ORM 静态解析；动态 SQL（占比 <5%）由知识图谱占位能力补充。
- **字段获取逻辑变更必须有人工语义变更单入口**（change_semantics 入口 B）；平台事件只能作入口 A。

## 3. 证据八型与必填字段（§4.5）

| 类型 | 必填字段 | 能支撑 必改？ |
| --- | --- | --- |
| `图谱证明` | graph_version、commit、reference | 可以（须能复核到 file:line，否则降 启发式） |
| `静态分析` | reference（file:line） | 可以 |
| `运行时证明` | reference、time_window | 可以 |
| `配置证明` | config_key、source_env | 可以 |
| `契约声明` | reference、registry_id、verified | **不能单独支撑 必改**（须与 配置证明 配对） |
| `历史提交` | reference | 不能 |
| `启发式` | inference_chain | 不能 |
| `待运行时确认` | evidence_gap 四要素 | 不能（只能挂 可能） |

- 高/阻断风险至少 1 条 `静态分析` 或 `运行时证明`。
- 降级链：`图谱证明` → `启发式` → `待运行时确认` → `evidence_gap`；降级必须留痕，不改变门禁结论。
- 证据缺口比例：`evidence_gap` 占 `必改` 触点 > 30% 必须阻塞。

## 4. evidence_gap 四要素

`what`（缺什么）、`why_static_insufficient`（静态分析为什么不足）、`would_mislead`（会导致什么误判）、`how_to_fill`（建议怎么补）。`verdict=未知` 必须挂 evidence_gap。

## 5. 风险规则（RSK-01~RSK-16，§4.4）

| ID | 等级 | 命中条件 |
| --- | --- | --- |
| RSK-01 | 阻断 | 命中租户上下文路径且该文件同时命中数据读写写路径 |
| RSK-02 | 阻断 | 删除数据表/字段/对外接口，或 DDL 含 DROP/TRUNCATE |
| RSK-03 | 阻断 | 命中权限检查点且移除校验注解/条件 |
| RSK-04 | 阻断 | 计费模块且触及金额/账务字段 |
| RSK-05 | 高 | 数据写路径变更 |
| RSK-06 | 高 | 权限点新增/删除/改名 |
| RSK-07 | 高 | 契约类触点发生变化 |
| RSK-08 | 高 | 动态配置控制主流程分支 |
| RSK-09 | 高 | 特殊租户分支受影响 |
| RSK-10 | 中 | 间接依赖/Job/缓存/只读表/异步链路 |
| RSK-11 | 低 | 边缘引用/仅日志监控 |
| RSK-12 | 提示 | 仅参考，不产生变更 |
| RSK-13 | 阻断 | 变更字段 contract=外部 且 sensitivity.precision/value_domain/historical_data 任一为真 |
| RSK-14 | 高 | 接口有调度类消费方（external_actors.kind=调度任务）且 idempotent=false |
| RSK-15 | 高 | 变更字段存在 binlog 观测到但未登记的写入账号 |
| RSK-16 | 高 | 变更字段参与对账规则（reconciliation=true）或表有对账作业 |

`risk` = 命中的 RSK 最高等级；无命中不得低于 `中`（`提示` 最低）。`risk_rule_hits` 只写 RSK-NN。不得自评风险标签。

## 6. 六维度敏感性（§8.9）

逐消费方过：`value_domain`（值域）、`precision`（精度）、`timing`（时点）、`historical_data`（历史数据）、`performance`（性能）、`idempotency`（幂等）。六维度全为布尔；每个 `false` 必须写 `insensitive_reason.<dim>`；`verdict` ∈ 敏感/不敏感/未知；`未知` 挂 evidence_gap 四要素。**“不敏感”不是默认值。**

## 7. 外部 actor 与未建模（§8.7/§8.10）

- 外部平台能力通过 `ext` CLI 占位调用：`kg` / `runtime` / `registry` / `observe` / `platform`；不可用时按 `external_platforms.*.fallback` 降级。
- `external_actors[]` 必填 kind/reference/freq/evidence_type/notify_channel；`契约声明` 必须 verified=true 与 snapshot_ref；verified=false 只能挂 `可能` 触点。
- `external_coverage.complete=false` 时 `unmodeled[]` 必须有对应条目。
- 未建模检查四类：`manual_dba` / `wild_script` / `unregistered_consumer` / `oral_agreement`，均须 `checked: true`；观测到 hit=true 时 `unmodeled[]` 不得为空。
- `unmodeled[]` 每条：kind/what/why_unavailable/impact_if_wrong/how_to_clarify；必须存在（允许空数组），G2 审批页与视图首屏渲染「未建模/未确认的影响源：N 个」。

## 8. 检索纪律

- 每次检索留痕（query / scope / 命中的 file:line 或 graph 节点 / 是否静态复核）。
- 图谱/血缘不可用或漂移：降级为纯静态检索，结论标 `evidence_gap`，写 `graph_drift[]`。
- 运行时证据不可用：记 `待运行时确认` + `evidence_gap`，A3 自环补证或降级，不停点。
- 不猜：取不到就写缺口，不生成空结论冒充完成。
