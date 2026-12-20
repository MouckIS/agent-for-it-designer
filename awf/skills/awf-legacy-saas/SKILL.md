---
name: awf-legacy-saas
description: 存量 Spring Boot SaaS 专项规则：多租户隔离、权限点、兼容性、DDL 迁移与回滚、幂等并发、计费资金、MQ、缓存、可观测性、公共封装复用与项目技能缺失降级。A2–A5 分析存量 SaaS 设计风险时使用。
---

# AWF Legacy SaaS

## 1. 多租户（最高敏感）

- 租户上下文在入口注入、全链路透传；写库前必须校验非空；任何跨租户读取/写入路径都是阻断风险（RSK-01）。
- 检查点：`tenantId` 参数是否来自上下文而非请求体；租户拦截器/Filter 是否覆盖新增入口；异步线程池/定时任务是否透传租户；缓存 Key 是否含租户维度；特殊租户分支（白名单/大客户/灰度租户）是否受影响。
- 新增 SQL / Mapper 查询必须带租户条件或走租户插件；动态表名/分表路由要静态复核。

## 2. 权限

- 权限点注解与网关校验是契约：新增/删除/改名权限点都是高风险（RSK-06）；移除校验注解/条件为阻断（RSK-03）。
- 既要查接口入口，也要查数据级权限（行级/字段级）与管理端入口。

## 3. 兼容性

- REST API 增删字段、改类型、改语义：至少保留一个兼容周期；向后兼容优先（新增可选字段、保留旧字段、版本化路径）。
- MQ 消息体：新增字段可忽略则兼容；删除/改义字段必须走版本化或双写过渡。
- 共享表字段：外部契约字段（contract=外部）只允许 add_only 的替代方案或人工 semantic_change_waiver。
- `compatibility.deviations[]` 每项必须挂 ADR 与 waiver_ref（架构角色签署）；豁免是人的决定，不是模型能给的。

## 4. DDL 迁移与回滚

- 增量迁移优先；大表加字段/索引需评估锁表与回填（分批、可重入、可断点续跑）。
- DDL 含 `DROP` / `TRUNCATE` / 改类型等不可逆操作：必须标出并取得人工签署的 `risk_acceptance{accepted: true, decided_at}`。
- `migration.required=true` 时 `migration.rollback` 与 `rollback.data_rollback` 不得为空；`rollback` 四段（strategy / data_rollback / release_order / gray_strategy）都要写。
- 发布顺序必须与迁移一致；新旧同跑期间的数据可读性要说明。

## 5. 幂等与并发

- 写接口需要幂等键且可落库；重复请求结果一致；不能只靠前端防重。
- 并发扣减/状态流转需要竞态分析与锁粒度/顺序说明；金额与余额场景尤其严格（计费模块 RSK-04/RSK-05）。
- 资金/权限/租户规则在 A2 必须有负向 AC（异常/HTTP状态/拒绝语义）。

## 6. MQ、缓存与集成

- MQ 生产/消费两侧都要查：消息体兼容、消费幂等、重试与死信、顺序性、消费者是否存在未知（外部 actor 调度任务 RSK-14）。
- Redis Key 规范与失效机制：缓存一致性（更新后失效/版本号/延迟双删）、租户隔离、大 Key/热 Key。
- Feign/外部集成：超时、重试、降级、契约两侧证据。

## 7. 可观测性

- 统一日志格式 + traceId + tenantId；关键分支记录指标；拒绝/异常路径有审计。
- 复用平台日志/指标/审计切面，不私造格式；公共封装优先复用。

## 8. 项目通用代码知识与缺失降级（§3.12）

- `project-*` 技能按槽位加载（最多 3 个/任务）：starter / web / tenant / persistence / integration / observability / testing / conventions。先读 `project-index`。
- 技能提供「这个项目里通常怎么做」，不提供「这次具体结论」；技能里出现具体 US 结论即判失效。
- 缺失时：
  - A3：相关结论照常产出，但 `evidence.type` 不得写 `配置证明`；公共封装相关结论标 `evidence_gap`
  - A4：只能按通用 Spring 习惯设计；`compatibility.deviations[]` 中「复用公共封装」的结论必须改为待确认，`checklist` 对应项置 `不适用` 并写理由
  - A5：L5 增加固定问题 `project_skill_missing`（提示）
  - G3：`notes` 必须出现「本次未加载 N 个项目技能，公共封装一致性未机械核对」

## 9. 典型反模式

- 只查接口不查表，漏掉调度平台、平台直写表、中间平台传输三类外部影响源。
- 把「不敏感」当默认值（每个 false 必须有 insensitive_reason）。
- 把代码现状当需求（`现状` 只能配 `behavior_change: 否`）。
- 顺手重构、无关格式化、包移动进入 file_changes。
- 先写实现后补测试（C25 会拦）。
