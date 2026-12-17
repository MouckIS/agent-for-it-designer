---
name: cac-runtime-evidence
description: 运行时证据通道的启用判定、调用模板、授权红线与证据写法（含 contract_declared 配对、外部 actor 观测记录）。A3 影响分析与 A5 独立复核取运行时事实时必须读取。通道未登记即不可用；数据库写操作永远禁止；通道不可用不停点。
---

# 运行时证据

**读者**：A3（静态定不了时）、A5（独立复核时）。

## 1. 为什么需要

动态配置、条件装配、反射调用、MQ 运行时拓扑**一律不得靠猜**。

静态分析能回答「代码写了什么」，回答不了「运行时实际走哪条分支」「这个开关当前是什么值」「这个 topic 有没有消费方」。

## 2. 通道与可用性

| 通道 | 能力 | 启用条件 |
| --- | --- | --- |
| R1 | 数据库只读查询 | **默认 `on`**（登记可显式关掉） |
| R2 | JVM 实值（logpoint） | 登记 `R2_debugger=on` |
| R3 | 中间件平台数据 | 登记 `R3_platform=on` **且** 入口已在平台能力目录登记 |
| R4 | 可观测数据 | 登记 `R4_observability=on` **且** 入口已登记 |

**通道未登记即不可用**——不得「试试能不能查」。

通道可用性由 A0 从工作树（`base_commit`）内的登记推导，不向人索取；**R1 缺省为 `on`**，R2–R4 未登记一律记 `off`，**不得即席探测**。

**运行时通道不是停点理由**（V6 取消了单独的运行时等待状态）：通道不可用或证据缺失时，写 `needs_runtime_confirm` + `evidence_gap` 继续；由 A3 在同一阶段自环补证（`evidence_retry_count`，上限 2；同一阶段第 3 次自环 `wf2_rework_round += 1`）或降级，不中途返回问人。外部 actor 的观测记录（binlog/审计日志/网关日志/平台快照）可作为 `runtime_proven` / `configuration_proven` 证据；`contract_declared` 单独不可支撑 mandatory，必须与 `configuration_proven` 配对。

R1 默认开启不等于可以随便查：授权红线（§3.1）照旧生效——**数据库永远只读**，查询必须带 `--limit` 与 `--timeout`。连接不可用或被安全策略拒绝时记 `channel_denied` 转人工，不得换客户端绕过。

## 3. 授权红线

### 3.1 数据库永远只读

- **绝不加 `--allow-writes`**
- 被安全策略拒绝时**绝不换客户端绕过**，记 `channel_denied` 转人工
- 查询必须带 `--limit` 与 `--timeout`

### 3.2 JVM 只读

- 只用**非挂起 logpoint** 与只读表达式求值
- 不得改字段、不得调有副作用的方法
- 收尾必须删除 agent 断点、恢复 user 断点状态

### 3.3 平台入口必须已登记

未在平台能力目录登记的入口视为不可用，不得即席尝试。

## 4. 证据格式

```yaml
evidence:
  - type: runtime_proven
    reference: "runtime:dbx/refund_record"
    time_window: "2026-11-20T00:00:00Z/2026-11-27T00:00:00Z"
    query: "SELECT channel, COUNT(*) FROM refund_record WHERE tenant_id = :t GROUP BY channel"
    observation: "仅存在 ORIGINAL，存量无 BALANCE 数据"
    confidence: high
  - type: configuration_proven
    reference: "config:feature.refund.balance.enabled"
    environment: "staging"
    observed_value: false
    confidence: high
```

### 外部 actor 的运行时/配置证据

```yaml
evidence:
  - type: configuration_proven
    reference: "scheduler:TASK_ORDER_DAILY"
    environment: "scheduler-snapshot-2026-12-15"
    observed_value: { path: "GET /api/order/detail", freq: "daily 02:00", idempotent: false }
    confidence: high
  - type: contract_declared
    reference: "file:src/main/java/com/xxx/OrderController.java:42"
    registry_id: "TASK_ORDER_DAILY"
    verified: true
    confidence: medium
```

`contract_declared` 必须 `verified=true` 且有 `snapshot_ref`/`registry_id`，并**与 `configuration_proven` 配对**才可支撑 mandatory（C22）。

### 通道不可用时

```yaml
evidence:
  - type: needs_runtime_confirm
    reference: "runtime:unavailable"
evidence_gap:
  what: "退款失败后是否回滚库存"
  why_static_insufficient: "库存扣减在 MQ 消费端，静态无法确定消费失败是否重试"
  would_mislead: "若不回滚而设计成幂等重试，会造成库存少扣"
  how_to_fill: "查预发环境 refund-fail 主题的消费日志，或由业务确认"
```

**`needs_runtime_confirm` 不能单独支撑 `mandatory`**：要么补实证据，要么降级为 `potential` 并在 G2 说明。

## 5. 「开关存在 ≠ 开关生效」

判断一个开关是否生效，必须同时确认两件事：

1. **代码是否读这个开关**（静态可查）
2. **是否有缓存**（缓存 TTL 会影响生效延迟）

两者缺一，标 `needs_runtime_confirm`。

## 6. 降级

| 情形 | 处置 |
| --- | --- |
| 只读查询失败 | 记 `needs_runtime_confirm` + `evidence_gap`；上报 A0 |
| 通道被拒 | 记 `channel_denied`，**转人工**，不绕过 |
| 通道未登记 | 视为不可用，按上面第一种处理 |

**降级必须留痕**：`retrieval.degraded[]` 写清什么能力不可用、影响了哪些结论、置信度如何变化。

**降级不能改变门禁**：能力不可用不等于门禁可以通过。要么补证据，要么走 `accepted_gaps`（带 `mitigation`）。

**降级要有上限**：`evidence_gap` 占 `mandatory` 触点比例超过 30% 时**必须 `BLOCKED`**。

**`project-*` 技能不是运行时证据**：技能缺失时相关结论标 `evidence_gap`，不得用技能文本替代 `runtime_proven` / `configuration_proven`；数据库写操作永远禁止。
