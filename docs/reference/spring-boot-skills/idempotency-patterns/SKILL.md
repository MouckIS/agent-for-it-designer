> **原文**：`rrezartprebreza/spring-boot-skills` @ `073e445f63d1` — `skills/spring-boot-3/idempotency-patterns/SKILL.md`
> **许可证**：`MIT`（合规义务见 [../../licenses.md](../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: idempotency-patterns
description: >
  Use when making retried HTTP commands or message processing safe against duplicate effects, including database-backed request keys, payload conflicts and concurrent retries. Do not apply caching as a substitute for business idempotency.
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- **解决的问题**：重试必然发生（客户端重发、网络超时、worker 崩溃），代理却常用「先查再写」或「JVM Map / Redis TTL」来挡重复，两者在并发与崩溃下都会失效。这份技能要求把幂等性落到数据库约束与事务里。
- **契约六要素**：已认证的租户/主体、操作、幂等键、规范化请求哈希、保留窗口、可重放结果。唯一性按「主体/租户 + 操作」限定，**原始客户端键绝不允许读到别人的结果**。
- **数据库本地效果的铁律**：在同一事务里「认领键 → 执行业务写 → 存结果状态/体/选定头 → 提交」，失败时认领与业务变更一起回滚。用 `INSERT ... ON CONFLICT DO NOTHING RETURNING` 判定是否认领成功，而不是先查后插。
- **外部效果**：数据库事务无法原子地包含 HTTP 支付或邮件——写 outbox 记录，由可重试的 worker 借服务商的幂等支持去执行；不可逆效果重试前先对账。
- **TTL 不是 exactly-once**：删掉键就等于允许之后再来一次执行；不要把 TTL 说成「恰好一次」的保证。
- **最容易被漏的一句**：`A captured ID is context propagation, not perpetual authorization`（见 multi-tenancy）与本节「不要用缓存替代业务幂等」——都是同一种错：用便宜的手段假装解决了正确性问题。
- **在 AWF 里的位置**：主战场是 **I06 幂等（BLOCKER）**、**I10 事务与一致性（BLOCKER）**、**S10 定时任务与异步幂等**；「幂等键组成 + 存储位置 + 冲突处理」三件套可直接变成 ART-47/48 的必填字段。

# 幂等模式（Idempotency Patterns）

## Spring Boot 3 基线

示例使用 Java 17 与该 Boot 版本支持的 Jakarta API。依赖交由项目的 Boot BOM 管理。

## 定义契约

识别已认证的租户/主体、操作、幂等键、规范化请求哈希、保留窗口与可重放的结果。把唯一性按主体/租户与操作限定；**原始客户端键绝不允许让调用方读到另一个用户的结果**。首次执行与重放之前都要做认证与授权。限定键的长度与所存响应的大小。把「同键不同载荷」请求与「仍在处理中」请求分别返回什么写进文档。

## 数据库本地效果

对 PostgreSQL，[schema 与认领示例](examples/good-idempotency.sql)使用复合主键与 `INSERT ON CONFLICT DO NOTHING RETURNING`。在单个数据库事务内：认领键、执行业务写、存下结果的状态/响应体/选定的响应头，然后提交。失败时把认领与业务变更一起回滚。

如果插入没有返回任何行，就在**下一条语句**里于 READ COMMITTED 隔离级别下读取既有结果，比较规范化哈希，仅在匹配时才重放。并发插入会在唯一约束上等待；要限定锁等待时间，并在超时时返回一个有文档说明的可重试结果。在快照隔离（snapshot isolation）下，序列化失败要求重试整个事务。**不要**捕获唯一约束冲突之后继续在一个已经中止的事务里执行。

结果行与业务写必须使用同一个事务管理器与同一个数据库。返回所存的结果，而不是从当前可变实体状态重建它。重放的响应头要走允许清单；不要持久化 cookie、bearer 令牌或逐跳（hop-by-hop）头。

## 外部效果与消息

数据库事务无法原子地包含一笔 HTTP 支付或一封邮件。把一条 outbox 记录与业务变更一起写入，让可重试的 worker 借服务商的幂等支持去执行外部效果。重试不可逆效果之前先对账不确定的结果。对消息而言，记录唯一的「消费方/事件」对，并在一个事务里应用投影；**只有提交之后才确认（ack）**。重试失败的事务，并刻意地对毒消息（poison message）做路由处置。

保留期要从真实的客户端重试窗口来定义。删掉一个键就允许之后再来一次重复执行；不要把 TTL 当成「恰好一次」（exactly-once）的保证。把所存响应按应用数据来保护，并按项目的保留策略删除。

## 验证

测试同时到达的相同请求、冲突载荷、租户隔离、认领后回滚、连接丢失后的响应重放、以及 worker 崩溃后的重试。锁与隔离级别的测试要用生产同款数据库引擎，不要用 H2 兼容模式。[反例](examples/bad-idempotency.java)演示「先查后写」的竞态。

## 常见坑

- 代理倾向于先查存在性再插入——把唯一性交给数据库强制。
- 代理倾向于只用 JVM map 或 Redis TTL 当业务守卫——要与真实的写事务协同。
- 代理倾向于重放另一个租户的结果——给键加租户范围并重新授权。
- 代理倾向于在超时后盲目重试外部效果——先对账，或用服务商的幂等能力。
- 代理倾向于过早删除键——把重试窗口与过期语义写进文档。

## 官方来源

- [PostgreSQL INSERT and ON CONFLICT](https://www.postgresql.org/docs/current/sql-insert.html)
- [PostgreSQL transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html)
- [Spring transaction management](https://docs.spring.io/spring-framework/reference/data-access/transaction.html)
