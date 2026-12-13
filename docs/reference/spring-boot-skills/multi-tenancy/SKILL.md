> **原文**：`rrezartprebreza/spring-boot-skills` @ `073e445f63d1` — `skills/spring-boot-3/multi-tenancy/SKILL.md`
> **许可证**：`MIT`（合规义务见 [../../licenses.md](../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: multi-tenancy
description: >
  Use when implementing tenant resolution, database or schema isolation, tenant-aware JPA,
  reactive tenant context, migrations, caching, jobs, or authorization in Spring Boot 3.
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- **解决的问题**：多租户系统串租户的根源几乎都是「租户身份被当成查询便利，而不是授权边界」。这份技能把租户解析、隔离执行、上下文清理、扩散面（唯一约束/缓存键/幂等键/对象存储路径）串成一条可检查的链。
- **红线（原文首句）**：*Treat tenant identity as an authorization boundary, not a query convenience.*——租户身份是**授权边界**，不是查询便利。
- **三条必守**：① 租户只能从已校验的令牌声明 / 可信主机映射 / 已认证 API key 推导；② **绝不单独信任公开的 `X-Tenant-Id` 请求头**；③ 在 `finally` 里清掉 servlet thread-local。
- **隔离模型三选一**：库级（最强隔离、成本最高）／模式级（强逻辑隔离、共享基础设施）／共享 schema + `tenant_id`（运维最简、每条访问路径都必须强制加范围）。选型必须写进文档，并禁止 repository 绕过它。
- **扩散面清单**：租户身份必须进唯一约束、缓存键、幂等键、对象存储路径；子表外键要带 `tenant_id`；禁止跨租户 join。
- **顺序要求**：先选租户，再开持久化会话或事务；否则路由可能选错库。
- **最狠的一句**：*No Java repository wrapper protects against arbitrary unscoped SQL*——没有哪层 Java 包装能挡住任意未加范围的 SQL，只能靠数据库凭据收敛 + 行级安全做纵深防御。
- **在 AWF 里的位置**：主战场是 **AGENTS.md 第 2.4 章租户模型**（当前「租户维度：待补」）、**S01 多租户隔离边界**、**S07 缓存键**、**I03 租户与主体传递**；「扩散面清单」可直接抄成 A3 的检查清单。

# 多租户（Multi-Tenancy）

把租户身份当作**授权边界**，而不是查询便利。

## 选择隔离模型

- 库级隔离（database per tenant）：隔离最强，运维成本最高。
- 模式级隔离（schema per tenant）：逻辑隔离强，共享基础设施。
- 共享 schema + `tenant_id`：运维最简单，但每条访问路径都必须强制加范围。
- 把选定的模型写进文档，并禁止 repository 绕过它。

## 解析租户身份

- 从已校验的令牌声明、可信主机映射或已认证的 API key 推导租户。
- 拒绝缺失的、未知的、已停用的、互相冲突的租户标识。
- **绝不单独信任公开的 `X-Tenant-Id` 请求头**（原文：Never trust a public `X-Tenant-Id` header by itself）。
- 在 `finally` 里清掉 servlet thread-local 上下文；响应式流程用 Reactor `Context`。

## 强制隔离

- 在打开持久化会话或事务**之前**应用租户选择。
- 把租户身份纳入唯一约束、缓存键、幂等键与对象存储路径。
- 阻止跨租户 join，阻止无范围限制的管理型 repository。
- 明确授权客服代客操作（impersonation），并审计每一次使用。

## 运维

- 按库 / 模式执行迁移，要求进度可续跑并报告版本。
- 把租户身份显式传递到定时任务、消息与异步任务里。
- 用配额限制吵闹租户，用有界标识符做按租户的可观测性。
- 测试**反向的跨租户访问**，而不只是测试正常租户查询成功。

## 示例

- 见 `examples/good-tenant-filter.java` 与 `examples/bad-tenant-filter.java`。

## 可执行的共享 schema 示例

`templates/TenantOrderStore.java` 与 `examples/tenant-orders.sql` 实现了带租户范围的读、建、改、删。该示例用阻塞式 JDBC、已校验的 resource-server JWT 与活跃租户登记表。它**不是**数据库/模式路由实现，也不是响应式实现。要保留应用既有的 ID 类型与隔离模型，而不是不加区分地照抄这个 UUID 模型。

把 `templates/TenantScopeFilter.java` 接到安全链里 `AuthorizationFilter` **之前**（在 bearer 认证与异常翻译之后）。提供一个只覆盖受租户保护路由的 `RequestMatcher`，以及一个在服务端校验租户登记表的谓词。在链配置内部实例化该过滤器，或者若它是 bean 则关闭其 servlet 自动注册，以免它跑两遍。缺少认证是 401；租户成员关系缺失、已停用或未知是 403。**不要读公开的租户请求头。**

已校验的 `tenant_id` 声明必须在可信的租户成员关系策略下签发；凡吊销必须早于令牌过期生效的场景，除了活跃租户登记表还要查询当前成员关系。后台任务同样必须在执行时重新校验租户的活跃性/成员关系。**捕获下来的 ID 是上下文传递，不是永久授权。**

`templates/TenantContext.java` 用 try/finally 清理来限定工作范围，保留嵌套作用域，并提供带租户限定的缓存键：

```java
TenantId tenant = TenantAccess.resolve(authentication, tenantRegistry::isActive);
try (var scope = TenantContext.open(tenant)) {
    store.find(orderId);
    String key = TenantContext.orderCacheKey(orderId);
    executor.execute(TenantContext.capture(() -> store.find(orderId)));
}
```

> 注释译文：先用 `TenantAccess.resolve(...)` 从已认证上下文解析租户，再在 `try (var scope = TenantContext.open(tenant))` 作用域内做数据访问；缓存键用 `TenantContext.orderCacheKey(...)` 自动带租户前缀；提交给线程池的任务用 `TenantContext.capture(...)` **在提交时**捕获租户，而不是在工作线程上再解析。

要在调用另一个事务型 service 代理**之前**打开租户作用域。该示例不会把事务或 `SecurityContext` 传播给工作线程；它自己开一个工作单元。不要在线程池化的工作线程上使用 `InheritableThreadLocal`。servlet 异步派发同样需要显式的上下文传递。给每个 list、join 与原生查询都加上范围，子表外键里要包含 `tenant_id`。没有哪层 Java repository 包装能挡住任意未加范围的 SQL：收敛数据库凭据，并考虑用 PostgreSQL 行级安全（row-level security）做纵深防御。

验证以下各项：两个租户中存在同 ID 记录、被禁止的跨租户读/改/删、缓存键各不相同、缺上下文被拒、异常路径清理、以及同一工作线程上的顺序任务。

## 验证范围

该 repository 测试夹具针对 Boot 3.5.16 与 Java 17/21，校验的是 PostgreSQL 16 的共享 schema 访问与阻塞式线程上下文；不覆盖 Hibernate 模式路由，也不覆盖 Reactor。在把另一个小版本或一段示意性片段当作已验证之前，先查[覆盖矩阵](https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/verification/MATRIX.md)。

## 常见坑

- 代理倾向于信任调用方给的租户请求头——从已认证上下文推导租户。
- 代理倾向于忘记清 servlet 的 `ThreadLocal`——线程池化会让一个租户泄漏到另一个请求里。
- 代理倾向于只给数据库查询加范围，不给缓存键加——缓存数据会跨租户。
- 代理倾向于在选租户之前就开事务——路由可能选错数据库。
- 代理倾向于跑不带租户上下文的后台任务——把租户做成显式的任务参数。
