---
name: cac-legacy-saas
description: 存量 Spring Boot SaaS 系统的专项检查规范：多租户隔离、存量行为兼容、数据库与迁移（含 risk_acceptance）、权限、计费权益、消息与异步任务、外部 actor、可观测与审计口径、项目技能缺失降级。A2–A5 做影响判断与设计评审时必须读取。
---

# 存量 SaaS 专项检查

**读者**：A2（判断存量行为）、A3（找 SaaS 相关触点）、A4（设计兼容方案）、A5（L5 层复核）。

存量系统的难点不是「怎么实现新功能」，而是「**怎么不破坏已经在跑的东西**」。

> 项目通用代码知识（自研 Starter、统一返回体、租户上下文、拦截器、审计切面等）由 `project-*` 技能提供（`project-tenant` / `project-persistence` / `project-observability` / `project-integration` 等）。**技能未建设或未加载时按 `evidence-gap` 降级**：相关结论标 `evidence_gap`，不得作为 `static_analysis` 证据替代；A4 走 `project_skill_missing` 偏差；A5 在 L5 记非阻断问题；G3 `notes` 写「本次未加载 N 个项目技能」。

## 1. 多租户隔离（BLOCKER 级）

| 检查 | 为什么 |
| --- | --- |
| 新增查询/更新是否带租户条件 | 串租户是最严重的事故类型 |
| 新增表是否有租户字段且有索引 | 后加索引会锁表 |
| 缓存 key 是否带租户前缀 | 跨租户串读 |
| 定时任务是否按租户遍历 | 漏租户即漏数据 |
| MQ 消息体是否带租户标识 | 消费端无法定位归属 |
| 租户上下文是否全链路透传 | 异步线程丢失上下文 |

**RSK-01 命中条件**：触点命中 `tenant_context_paths` **且** 同时命中 `data_read_write_paths` 的写路径 → `BLOCKER`。

**特殊租户**：`special_tenant_logic` 命中的分支被变更影响 → `RSK-09` HIGH。

**租户上下文**：入口注入、全链路透传，**写库前必须校验非空**。

**`project-tenant` 缺失时**：租户上下文注入顺序、特殊租户判定只能按通用 Spring 习惯处理，相关结论标 `evidence_gap`；不得写 `configuration_proven`。

## 2. 存量行为保护（P3）

**改动不得无意改变既有行为；行为变化必须显式声明。**

| 检查 | 常见失败 |
| --- | --- |
| 成功路径行为是否不变 | 顺手把默认值改了 |
| 已有错误码是否被复用或改变语义 | 前端按旧码做分支 |
| 已有接口响应结构是否变了 | 消费方反序列化失败 |
| 已有排序/分页语义是否变了 | 前端展示错乱 |
| 已有幂等行为是否变了 | 重复提交产生脏数据 |

### 事实与意图必须分开

A2 必须把「现状如此、本次不改」写进 `baseline_behavior[]`，**不得混进 `rules[]`**——混在一起，C01/C02 全部失效。

```yaml
baseline_behavior:
  - id: BB-002
    description: "现有退款接口不做余额校验，超额会透支"
    evidence: { type: static_analysis, reference: "src/main/java/com/xxx/RefundService.java:142" }
    change: false
```

A3 必须在 `constraints[]` 写清「不得改变什么」。

## 3. 数据库与迁移

| 检查 | 要求 |
| --- | --- |
| 已申报数据 | **不可 `UPDATE`/`DELETE`，只能追加冲正记录** |
| 期间归属 | 必须区分「业务发生期」与「系统录入时」 |
| DDL 可逆性 | `DROP`/`TRUNCATE`/改类型 → 需人工签署 `risk_acceptance` |
| 大表锁 | `ALTER TABLE` 在大表上会锁，必须评估并给在线方案 |
| 回填可重入 | 分批脚本失败后能续跑，不重复写 |
| 迁移与回滚成对 | `migration.rollback` 与 `rollback.data_rollback` 都非空（C20） |
| 发布顺序 | 先 DDL 后发版，或明确说明为何可以反 |
| 不可逆 DDL | 必须有人工签署的 `risk_acceptance`（G3-P09） |
| 外部数据契约 | `contract=external` 字段禁止改语义，只能新增字段（C23 / RSK-13） |

详见 `.cac/skills/cac-data-schema/SKILL.md`。

## 4. 权限

| 检查 | 常见失败 |
| --- | --- |
| 权限点是否需要新增/变更 | 新接口裸奔 |
| 是否绕过网关取令牌 | 越权 |
| Service 层是否重复判权 | 逻辑分散、口径不一致 |
| 权限点改名/删除 | 存量角色失效（`RSK-06` HIGH） |
| 移除校验注解/条件 | `RSK-03` **BLOCKER** |

**鉴权约定**：权限点注解 + 网关校验，**Service 层不重复判权**。

权限点变更同时命中 `RSK-06`（HIGH）；移除校验注解/条件命中 `RSK-03`（BLOCKER）；租户隔离写路径命中 `RSK-01`（BLOCKER）。特殊租户分支命中 `RSK-09`。

## 5. 计费与权益

| 检查 | 常见失败 |
| --- | --- |
| 变更是否触及金额/账务字段 | `RSK-04` **BLOCKER**（模块 ∈ `billing_modules` 时） |
| 权益判断是否被顺手改动 | 免费用户拿到付费功能 |
| 计量口径是否变了 | 历史账单对不上 |

**合规/审计/财务口径**：这三类判断**绝不指望自动化**，只能显式列给人，不得由 A3/A4/A5 给结论或默认「没问题」。

## 6. 消息与异步任务

| 检查 | 常见失败 |
| --- | --- |
| MQ topic 是否新增/变更 | 不得自建 Producer，必须走平台封装 |
| 消息体加字段是否向后兼容 | 旧消费者反序列化失败 |
| 消费失败是否重试/死信 | 消息静默丢失 |
| 定时任务是否自行起线程池 | 不得绕过平台调度 |
| 异步链路是否丢租户上下文 | 串租户 |
| 外部 actor 是否登记 | 调度平台/集成平台/人工 DBA/平台直写表漏登记，`external_actors[]` 与 `unmodeled[]` 均须显式暴露 |
| 调度消费方是否幂等 | 非幂等调度消费方 + 平台重试 → RSK-14（HIGH） |

详见 `.cac/skills/cac-api-mq/SKILL.md`。

## 7. 可观测性

| 检查 | 要求 |
| --- | --- |
| 日志 | 统一日志格式 + `traceId` + `tenantId`，**不得私有格式** |
| 指标 | 关键失败路径有计数器，按租户打标签 |
| 链路 | 关键方法有 span |
| 审计 | 关键操作写审计（优先复用既有切面） |

审计口径与敏感数据口径属于合规判断，**只能显式列给人确认**；`project-observability` 技能缺失时审计切面/日志格式约定按 `evidence-gap` 降级。

A4 的 `observability` 四段（`logging`/`metrics`/`tracing`/`audit`）不能空。

## 8. 平台能力复用

| 能力 | 禁止事项 |
| --- | --- |
| 注册中心 | 不得直连 |
| 配置中心 | 不得本地写死配置 |
| MQ | 不得自建 Producer |
| 缓存 | 不得绕过 Key 规范 |
| 调度 | 不得自行起线程池定时 |
| 网关鉴权 | 不得绕网关取令牌 |
| 数据访问 | 不得自建连接池 |
| 可观测 | 不得私有日志格式 |

**无法复用时必须走 ADR + `compatibility.deviations[]`，G3 需架构师签署 `waiver_ref`。**

`project-*` 技能提供项目封装的事实依据；技能缺失时公共封装偏离的 `reason` 写 `project_skill_missing`，不得声称已符合项目惯例。

## 9. 分层与事务约定

| 主题 | 约定 | 违反后果 |
| --- | --- | --- |
| 分层 | Controller / Service / Repository 三层，业务逻辑不进 Controller | 评审阻断 |
| 事务 | 事务边界在 Service 层；跨服务用最终一致（本地消息表 / 事务消息） | 数据不一致 |
| 异常 | 统一异常体系与统一返回结构，不自造响应体 | 契约不一致 |
| 租户上下文 | 入口注入、全链路透传，写库前必须校验非空 | 串租户（BLOCKER） |

## 10. 检查项结果写法

```yaml
checklist:
  - id: S05
    result: pass                   # pass | fail | not_applicable
    reason: null
  - id: S08
    result: not_applicable
    reason: "本次不涉及 MQ，无 topic 或消息体变更"
  - id: S11
    result: fail
    reason: "RefundService 新增查询未带 tenant_id，命中 RSK-01"
```

**`not_applicable` 必须给理由**；`fail` 必须写清问题。

**A5 会专门查虚假 `not_applicable`**——写「不涉及」但实际涉及，会被 L5 层报出来。

## 11. SaaS 检查项（S01–S15）

| ID | 检查什么 |
| --- | --- |
| S01 | 多租户隔离：新增查询/更新是否带租户条件 |
| S02 | 租户上下文全链路透传（含异步） |
| S03 | 缓存 key 租户前缀 |
| S04 | 存量行为保护：成功路径是否不变 |
| S05 | 已有契约/错误码语义是否不变 |
| S06 | 数据库：已申报数据是否避免 UPDATE/DELETE |
| S07 | 数据库：迁移与回滚是否成对 |
| S08 | MQ：topic/消息体变更是否向后兼容 |
| S09 | 权限：新增接口是否有权限点 |
| S10 | 权限：是否绕过网关或重复判权 |
| S11 | 计费：是否触及金额/账务字段 |
| S12 | 权益：是否顺手改了权益判断 |
| S13 | 定时任务：是否绕过平台调度 |
| S14 | 可观测：日志/指标/链路/审计是否到位 |
| S15 | 平台能力：是否绕过封装（偏离需 ADR + waiver） |
| S16 | 外部 actor 是否已登记并与平台快照核对 |
| S17 | 合规/审计/财务口径是否显式列给人而非由 Agent 下结论 |

逐条给 `pass`/`fail`/`not_applicable`，后者必须给理由（C15）。项目特有检查项与 `project-*` 技能槽位见 `.cac/skills/cac-checklists/SKILL.md` 与 `.cac/skills/project-index/SKILL.md`。
