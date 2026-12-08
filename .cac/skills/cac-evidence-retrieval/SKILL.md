---
name: cac-evidence-retrieval
description: 存量 Java/Spring Boot 仓库的检索阶梯与证据规范。三级阶梯且语义检索优先：L1 IDE 语义 → L2 代码图谱 → L3 静态降级（必须登记）；证据七型、evidence_gap 四要素、RSK 风险规则。A3 影响分析与 A5 独立复核前必须读取。
---

# 检索阶梯与证据规范

**读者**：A3（影响分析）、A5（独立评审）、A4（设计时核实封装入口）。

## 1. 三级检索阶梯

本仓库面向存量 Java / Spring Boot 微服务群。**禁止用文本搜索代替语义检索。**

| 级 | 手段 | 用于 | 降级条件 |
| --- | --- | --- | --- |
| **L1** | `intellij-index` MCP 语义检索 | 找符号定义、找引用、找实现、找调用链、找继承关系 | 索引不可用（见 §1.2） |
| **L2** | 公司代码知识图谱 | 跨模块、跨仓库扩散与数据/契约关系 | 图谱不可用或落后超 `lag_policy` |
| **L3** | Grep / Glob / Read | 配置文件、MyBatis XML/SQL、注解与字符串常量、既有检索的补充核对 | — |

### 1.1 为什么必须语义优先

`Grep`/`Glob` 在「找定义、找引用、找实现、找调用链」这四类问题上不是「另一种做法」，而是**错误做法**：grep 看不到别名、重写、接口实现与间接调用。

**图谱结论必须复核到 `file:line`**；只有自然语言描述的返回无效。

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

## 2. 证据七型

| 类型 | 含义 | 可用于 mandatory | 额外要求 |
| --- | --- | --- | --- |
| `graph_proven` | 图谱查询命中 | ✅ | 必须带 `graph_version` + `commit`，**且被静态代码复核过** |
| `static_analysis` | 直接读代码/配置得出 | ✅ | 必须给 `file:line` |
| `runtime_proven` | 运行时观测 | ✅ | 必须给 `runtime:<source>` 与时间窗 |
| `configuration_proven` | 配置项/开关取值 | ✅ | 必须给配置键与来源环境 |
| `git_history` | 历史提交 | ❌ | 只能作辅证 |
| `heuristic` | 模式推断 | ❌ | **必须写推断链**（从什么现象推出什么结论，缺一步即无效） |
| `needs_runtime_confirm` | 静态无法确认 | ❌ | 必须同时存在 `evidence_gap` 四要素 |

### 2.1 图谱会漂移

图谱说「这里引用了 X」，代码里可能已经删了；图谱说「没有别的调用方」，可能有反射/SPI。

**凡未经代码复核的图谱结论，`evidence.type` 只能是 `heuristic`，不能是 `graph_proven`。**

### 2.2 推断链的写法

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

## 4. A3 分析七步（顺序不可颠倒）

| # | 步骤 | 产出 | 为什么这个顺序 |
| --- | --- | --- | --- |
| 1 | 规则→入口映射（`find_entry_points`） | 候选入口清单 | 从需求找代码，不从代码找需求 |
| 2 | 调用链与数据读写（`blast_radius` / `data_read_write_paths`） | 候选触点集 | 图谱给广度 |
| 3 | **静态代码复核**（Read/Grep 关键文件） | 确认/否定候选 | **图谱会漂移，必须复核** |
| 4 | 运行时证据（可选） | `runtime_proven` 或 `needs_runtime_confirm` | 静态定不了的才用 |
| 5 | 横向逐项检查（DB / 缓存 / MQ / API / 权限 / 租户） | 六类补充触点 | 防漏，历史事故高发区 |
| 6 | 存量行为对比 | `constraints[]` | 改动会不会破坏现有行为 |
| 7 | 风险分级（RSK 规则）+ 冲突检测 | `risk` / `CONFLICT` | 最后算，依赖前面全部结果 |

### 第 5 步六类必须逐项留痕

`retrieval.stats.horizontal` 下 `db` / `cache` / `mq` / `api` / `permission` / `tenant` 六项都要有值（可以是 0，但必须显式写）。

**「没查」和「查了没有」是不同的事实**，缺项即校验 FAIL。

### 七步留痕字段

```yaml
retrieval:
  mode: semantic            # semantic | static
  static_reviewed: true     # 第 3 步是否做了
  degraded: []              # mode=static 时必填
  stats:
    entry_point_mapping: true
    blast_radius: true
    static_review: true
    horizontal_check: true
    baseline_compare: true
    risk_and_conflict: true
    horizontal: { db: 2, cache: 0, mq: 1, api: 3, permission: 1, tenant: 2 }
```

## 5. mandatory 的证据底线

至少一条 `graph_proven` / `static_analysis` / `runtime_proven` / `configuration_proven`。

**`needs_runtime_confirm` 不能单独支撑 `mandatory`**。要么补实证据，要么降级为 `potential` 并在 G2 说明。

## 6. 证据数量下限

| 风险 | 最少证据数 | 其中必须包含 |
| --- | --- | --- |
| BLOCKER | ≥2 | ≥1 条 `static_analysis` 或 `runtime_proven` |
| HIGH | ≥2 | 同上 |
| MEDIUM | ≥1 | 任意可复核类型 |
| 契约变更 | 生产方 + 消费方各 ≥1 | 两侧都要有 |

## 7. RSK 风险规则

风险等级**一律由规则算出，不允许自评**。你只给 `risk_rule_hits[]`。

| ID | 等级 | 命中条件 |
| --- | --- | --- |
| RSK-01 | BLOCKER | 命中 `tenant_context_paths` 且同时命中 `data_read_write_paths` 写路径 |
| RSK-02 | BLOCKER | `operation=delete` 作用于数据表/字段/对外接口；或 DDL 含 DROP/TRUNCATE |
| RSK-03 | BLOCKER | 命中 `permission_checkpoints` 且变更移除了校验注解/条件 |
| RSK-04 | BLOCKER | 模块 ∈ `billing_modules` 且触及金额/账务字段 |
| RSK-05 | HIGH | `data_read_write_paths` 中 `write=true` 的路径被修改 |
| RSK-06 | HIGH | 权限点新增/删除/改名 |
| RSK-07 | HIGH | 契约类触点发生变化 |
| RSK-08 | HIGH | 动态配置控制主流程分支 |
| RSK-09 | HIGH | 命中 `special_tenant_logic` 且变更影响该分支 |
| RSK-10 | MEDIUM | 间接依赖 / Job / 缓存 / 只读表 / 异步链路 |
| RSK-11 | LOW | 边缘引用 / 仅日志监控 |
| RSK-12 | INFO | 仅参考，不产生变更 |

计算：`risk = max_level(命中的 RSK)`；**无命中不得低于 MEDIUM**。

**`risk_rule_hits` 只允许写 `RSK-NN`**，写中文标签即校验 FAIL。

## 8. A5 独立性要求

| 要求 | 数值 |
| --- | --- |
| 独立检索次数 | **≥ 10 次**（检索/读文件/图谱查询合计） |
| 每个 mandatory 触点的调用方检索 | ≥ 1 次 |
| 契约类触点的消费方检索 | ≥ 1 次 |
| 租户路径检索 | ≥ 1 次 |
| 配置引用检索 | ≥ 1 次 |

**「独立」的定义**：你自己发起检索并自己读结果，不是读 A3 的报告说「这里有个影响」。检索词可以相同，但必须自己执行、自己看代码。

每条 query 记 `{query, scope, reused_from_a3}`。`reused_from_a3` 必须为 `false`。

**为什么必须是 10 次**：这个数字不是精确的科学结论，是工程经验下限。低于它，评审基本等于「读一遍 A3 的报告然后说看起来没问题」，共同盲区必然存在。

## 9. 降级

| 能力不可用 | 降级 |
| --- | --- |
| 图谱不可用（超时/报错） | 降级纯静态检索，`evidence.type` 降级；登记 `degraded[]` |
| 图谱落后超 `lag_policy` | `knowledge_graph=false`，C12 FAIL（final 模式） |
| 图谱与代码不符 | 代码为准，记 `graph_drift[]` |
| 运行时证据不可用 | 记 `needs_runtime_confirm` + `evidence_gap` |

**降级必须留痕**：什么能力不可用、影响了哪些结论、置信度如何变化。

**降级不能改变门禁**：能力不可用不等于门禁可以通过。要么补证据，要么走 `accepted_gaps`。

## 10. 运行时事实不靠猜

动态配置、条件装配、反射调用、MQ 运行时拓扑一律不得靠猜。按 `.cac/skills/cac-runtime-evidence/SKILL.md` 的通道取证；通道不可用时写 `needs_runtime_confirm`，**数据库写操作永远禁止**。
