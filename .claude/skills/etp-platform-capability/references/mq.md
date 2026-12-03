# MQ 能力识别（HIS 消息平台）

读者与使用时机：A3 碰到 `S05`（MQ 契约/顺序性）触点、A4 要判定"消息改用平台封装还是自建"、A5 复核"是否绕过封装"时读本文件。

**本文只回答两件事：这段代码用了哪种 MQ 能力、它是走封装入口还是绕过封装。** 规范细节不在这里：

| 想要 | 去哪 |
| --- | --- |
| topic 命名、消息体字段、分区键、重试与死信策略、幂等实现规范 | `etp-api-mq-design/references/20-mq-norms.md` |
| 订阅关系、消费组、堆积量的**平台入口**与登记要求 | `etp-runtime-evidence/references/platform-query.md`（R3） |
| 消息生产/消费方关系的图谱广度查询 | `etp-code-graph-query` L2 `message_producers` / `message_consumers` |

---

## 1. 判断要点

### 1.1 四类可识别能力

| 能力 | 判定"被使用"的迹象 | 判定"绕过封装"的迹象 |
| --- | --- | --- |
| 事务消息/本地消息表 | 业务写过库后才投递；有消息表或发送记录 | 先发消息后落库；业务自己开事务包住 `send`；无补偿/对账 |
| 统一监听容器消费 | 消费者类由平台容器托管（注解或基类） | 自己起 listener/线程池消费；自己实现重试计数 |
| 顺序消息 | 声明了分区/顺序键且同一实体写同一键 | 只声明"顺序"但键取随机值/时间戳 |
| 重试与死信 | 有重试次数、退避、死信处置与告警 | 无限重试；死信无人处理；异常吞掉返回成功 |

### 1.2 边界条件

- **事务提交与发送的先后**是判定绕过封装的强信号：事务回滚后消息已经发出，说明没有走事务消息能力。
- **消费组名**是否由人手写字符串决定"是否仍在平台的统一管理下"；手写常量且跨服务重复，容易导致订阅漂移。
- 一个模块同时存在平台封装与自建客户端时，**两者都要登记**，不得只登记封装那一条。

## 2. 该去代码里找什么关键词

以下为**检索建议**（用于 `ide_find_symbol` / `ide_search_text` / `rg` 第一轮试探），未核实前不得当作 API 事实：

| 用途 | 关键词建议 |
| --- | --- |
| 生产端入口 | `HisTransactionProducer`、`HisMessageProducer`、`send`、`sendInTransaction`、`sendOrderly`、`syncSend` |
| 消费端入口 | `@HisMessageListener`、`HisMessageHandler`、`onMessage`、`consume`、`@RocketMQMessageListener`、`@KafkaListener`、`@RabbitListener` |
| 配置前缀 | `his.mq.`、`mq.namesrv`、`mq.consumer.group`、`rocketmq.` |
| 顺序与分区 | `orderKey`、`partitionKey`、`shardingKey`、`ordered` |
| 事务与幂等 | `@Transactional`、`idempotent`、`idempotentKey`、`messageId`、`dedup` |
| 重试死信 | `maxRetry`、`retryTimes`、`deadLetter`、`DLQ`、`backoff` |
| 绕过迹象 | `new DefaultMQProducer`、`new KafkaProducer`、`new RabbitTemplate`、`ConnectionFactory`、`createProducer` |

## 3. 常见误用

| 误用 | 为什么危险 | 识别方式 |
| --- | --- | --- |
| 先发消息后落库 | 落库失败时下游已产生副作用，无法回补 | 看事务边界与 `send` 的相对位置 |
| 绕过封装自建 Producer | 丢失统一命名空间、统一租户头、统一重试与监控 | 检索上面的"绕过迹象"关键词 |
| 用业务主键当顺序键，但同一实体多键写入 | 顺序保证形同虚设 | 看键的取值来源是否唯一 |
| 无限重试或无死信告警 | 消费组被一条消息堵死，业务静默积压 | 看重试配置与异常处理分支 |
| 异常被 catch 后 return 成功 | 消息被确认但业务未完成 | 读 catch 块 |
| 消息里没有租户/主体字段 | 消费端无法恢复上下文，可能串租户 | 读消息体定义 |

## 4. 设计时要问的问题

1. 这次新增/修改的消息，走的是平台的哪一条能力？入口在 `capability-index.md` 里是哪个 `capability_id`？
2. 生产与落库的顺序是什么？如果落库回滚，消息会怎样？补偿由谁做？
3. 消费组名与订阅关系是配置的还是手写的？跨环境是否一致？
4. 重试次数、退避策略、死信处置与告警接收人分别是什么？
5. 幂等键是什么？（业务单号 + 事件类型 + 版本？）
6. 旧消费者要兼容多久？退出条件是什么？
7. 若必须绕过封装，理由是什么？ADR 编号与 `waiver_ref` 谁签？

## 5. 待补项清单

| # | 待补内容 | 补齐来源 | 影响 |
| --- | --- | --- | --- |
| MQ-1 | 生产端封装入口的真实类与发送方法签名 | `his-starter-mq` 源码（基线 commit） | HIS-MQ-01 的 `entry_point` |
| MQ-2 | 消费端注解/基类的真实名称与注册方式 | `his-starter-mq` 源码 | HIS-MQ-02 |
| MQ-3 | 顺序消息的分区键 API 与保证范围 | HIS 消息平台文档 | HIS-MQ-03 |
| MQ-4 | 重试次数、退避、死信队列的默认值与可覆写方式 | 平台文档 + 源码 | HIS-MQ-04 |
| MQ-5 | 事务消息/本地消息表的具体实现形态（是平台表还是业务表） | 平台文档 + 线上表结构（R1） | 判定"是否真走事务消息" |
| MQ-6 | 消息头必填字段（租户、主体、期间）与默认填充方 | 平台文档 | 是否绕过统一填充 |
| MQ-7 | 订阅关系/消费组的平台查询入口（R3） | 平台控制台或 API | B4 盲区、S05 触点证据 |
| MQ-8 | 每个能力的 `constraints[]` 条目原文 | 平台"使用规范"章 | A4 复用判定、CE-08 |

**当前状态：8/8 待补；`capability-index.md` 中 HIS-MQ-01…04 的 `entry_point`/`module`/`constraints` 均为待补。**
