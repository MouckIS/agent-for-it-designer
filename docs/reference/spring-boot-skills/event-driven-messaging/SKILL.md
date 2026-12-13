> **原文**：`rrezartprebreza/spring-boot-skills` @ `073e445f63d1` — `skills/spring-boot-3/event-driven-messaging/SKILL.md`
> **许可证**：`MIT`（合规义务见 [../../licenses.md](../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: event-driven-messaging
description: >
  Use when implementing Kafka, RabbitMQ, Pulsar, or JMS producers and consumers in Spring Boot 3.
  Covers event contracts, idempotency, retries, dead-letter handling, ordering, and outbox delivery.
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- **解决的问题**：代理默认假设「broker 支持事务 = 端到端恰好一次」，于是把「在数据库事务里发消息」「随机分区键」「反序列化直接进 JPA 实体」三件事一起做出来，结果是状态与事件分裂、顺序丢失、契约不可演进。
- **第一条假设（原文首句）**：*Design for at-least-once delivery unless the complete system proves stronger semantics.*——除非整个系统能证明更强语义，否则按至少一次投递设计。
- **事件契约四禁**：不可变信封（`eventId`/`eventType`/`occurredAt`/`schemaVersion`/payload）；已发布 schema 视为 API，只做兼容性加字段；带 correlation / causation ID；**不得发布 JPA 实体**。
- **生产端**：状态变更持久化之后才发布；数据库与 broker 必须一致时用发件箱（outbox）；需要按聚合排序时用确定性的分区键。
- **消费端**：处理幂等（持久化的「已处理事件」记录或天然幂等的写），事务边界包住状态变更**与**幂等标记；先区分瞬时/永久失败再配重试；有界退避后进死信。
- **末节 `Gotchas`** 五条是这份技能最可直接引用的部分，全部围绕「假设了不该假设的语义」。
- **在 AWF 里的位置**：主战场是 **I07 MQ 版本与顺序、I09 重试与死信、I10 事务与一致性**、**S05 MQ 契约与顺序性**，以及 AGENTS.md 1.4「跨服务用最终一致（本地消息表 / 事务消息）」。

# 事件驱动消息（Event-Driven Messaging）

除非整个系统能证明更强语义，否则按**至少一次**（at-least-once）投递来设计。

## 事件契约

- 使用不可变的事件信封，含 `eventId`、`eventType`、`occurredAt`、`schemaVersion` 与 payload。
- 把已发布的 schema 当作 API 对待。加字段要兼容，绝不静默改变既有语义。
- 把 correlation 与 causation ID 放进消息头或信封。
- 不要发布 JPA 实体，也不要发布与框架绑定的序列化形态。

## 生产端规则

- 只有在产生该事件的状态变更已持久化之后才发布。
- 当数据库状态与 broker 发布必须一致时，使用事务型发件箱（transactional outbox）。
- 当需要按聚合保证顺序时，使用确定性的分区键。
- 显式配置投递超时与确认（acknowledgements）。

## 消费端规则

- 用持久化的「已处理事件」记录，或用天然幂等的写，使处理逻辑幂等。
- 把事务边界包住状态变更与幂等标记。
- 配置重试之前先区分瞬时失败与永久失败。
- 用退避限定重试次数，然后把毒消息路由到死信目的地。
- 为便于重放，保留原始事件、失败原因与尝试次数。

## 测试

- 测试序列化兼容性与处理逻辑的幂等性。
- 用 Testcontainers 做 broker 集成测试。
- 测试重复、乱序、延迟与毒消息。

## 示例

- 见 `examples/good-consumer.java` 与 `examples/bad-consumer.java`。

## 验证范围

该工作流夹具直接编译 `good-consumer.java`，并针对 PostgreSQL 检查重复投递、并发调用以及「认领/效果」回滚。另有一个独立的嵌入式 KRaft 测试，通过程序化适配器把重复记录投递给随附的消费者，验证有界毒消息重试、死信发布与已提交位点（offsets）。该夹具验证的线上格式不覆盖生产环境的 JSON/schema，也不覆盖注解发现机制。钉住的版本与剩余缺口见[覆盖矩阵](https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/verification/MATRIX.md)。

## 常见坑

- 代理因为 broker 支持事务就假设恰好一次投递——端到端的副作用仍然需要幂等。
- 代理对校验失败永远重试——永久失败要尽快进死信。
- 代理在数据库事务内直接发布而不带 outbox——一次崩溃就能把状态与事件投递切成两半。
- 代理使用随机分区键——某个聚合的顺序就此丢失。
- 代理直接反序列化进 JPA 实体——用带版本的事件契约。
