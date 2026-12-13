# 可观测性能力识别（HIS 日志 / 指标 / 链路 / 审计）

读者与使用时机：A3 碰到 `S11`（反射与动态 SQL 盲区）需要 R4 数据、A4 设计日志指标告警与审计、A5 复核"改动的可观测性是否够"时读本文件（对应检查项 `S15` 可观测性与灰度）。

**本文只判识别与是否绕过。** 具体查询入口（Trace 平台、SQL 审计、访问日志）的 `access_mode`、权限、返回字段、脱敏要求，必须在 `etp-runtime-evidence/references/platform-query.md` 登记；**未登记即不可用**。

---

## 1. 判断要点

| 能力 | 判定"被使用"的迹象 | 判定"绕过封装"的迹象 |
| --- | --- | --- |
| 统一日志格式 | 走平台 logger/埋点，日志自动带 `traceId` 与租户字段 | 自建 logger、自写 appender、日志里手工拼 traceId |
| 链路透传 | traceId 通过 MDC/上下文跨线程、跨服务传递 | 新开线程/线程池未传递上下文，链路断在异步边界 |
| 指标上报 | 走平台指标组件上报业务指标 | 自建计数器、只打日志不上报 |
| 告警 | 有明确阈值、接收人、静默策略 | 只有日志没有告警；告警无人认领 |
| 审计日志 | 平台统一记录操作人/租户/对象/前后值 | 业务表里手写"操作记录"，字段不全 |

### 1.1 强信号

1. **异步边界断链路**：`@Async`、线程池、MQ 消费里 traceId 丢失，是线上排障最常见的坑。设计新增异步链路必须显式说明如何传递上下文。
2. **审计字段缺一即无效**：缺操作人、缺租户、缺前后值任一，事后无法归责，等于没审计。
3. **日志里出现原始 PII/租户明文**：既是合规问题，也会污染运行时证据（见 `etp-runtime-evidence/references/evidence-format.md`）。

## 2. 该去代码里找什么关键词

检索建议（未核实前不得当 API 事实）：

| 用途 | 关键词建议 |
| --- | --- |
| 日志入口 | `HisLogger`、`log.info`、`@Slf4j`、`LoggerFactory`、`logback`、`appender` |
| 链路 | `traceId`、`trace_id`、`MDC`、`Tracer`、`Span`、`@WithSpan`、`Tracing` |
| 异步透传 | `@Async`、`ThreadPoolTaskExecutor`、`ExecutorService`、`CompletableFuture`、`TaskDecorator` |
| 指标 | `meterRegistry`、`Counter`、`Timer`、`Gauge`、`metrics.` |
| 告警 | `alert`、`告警`、`threshold`、`alarm`、`silence` |
| 审计 | `auditLog`、`Audit`、`@AuditLog`、`operator`、`beforeValue`、`afterValue` |
| 绕过迹象 | `new FileAppender`、自定义 `PatternLayout`、`System.out.println`、`e.printStackTrace` |

## 3. 常见误用

| 误用 | 危险 | 识别方式 |
| --- | --- | --- |
| 新线程未传 MDC | 异步链路无 traceId，线上无法定位 | 看线程池装饰器 |
| 用 `printStackTrace` 代替日志 | 无结构、无 traceId、无告警 | 检索 |
| 日志打印完整报文/身份证/银行账号 | 合规风险 + 证据不可用 | 看日志参数 |
| 审计只记"成功"不记失败 | 越权尝试无痕迹 | 看审计覆盖分支 |
| 业务指标只靠日志聚合 | 无法做阈值告警与趋势 | 看是否有指标上报 |
| 新增关键路径无告警 | 故障只能靠用户投诉发现 | 看告警清单 |

## 4. 设计时要问的问题

1. 新增/修改的链路，日志里能回答"谁、对哪个租户、对哪个业务对象、做了什么、结果如何"吗？
2. 异步与 MQ 消费处，traceId 与租户上下文怎么传？
3. 需要哪些业务指标？阈值与告警接收人是谁？
4. 审计字段是否完整（操作人、租户、对象、前后值、时间）？保留多久？
5. 日志里会不会出现 PII 或租户明文？脱敏在哪一层做？
6. 该链路的线上真实调用量/异常率能否查到？（→ R4；入口未登记则 `needs_runtime_confirm`）
7. 灰度期间怎么观测新旧逻辑的差异？

## 5. 待补项清单

| # | 待补内容 | 补齐来源 | 影响 |
| --- | --- | --- | --- |
| OBS-1 | 平台 logger/埋点的真实入口与强制字段 | `his-starter-observability`（或等价）源码 | HIS-OBS-01 |
| OBS-2 | MDC key 名称与跨线程传递机制 | 源码 | 异步链路判断 |
| OBS-3 | 指标组件与命名规范 | 平台文档 | 指标设计 |
| OBS-4 | 审计日志表结构与必填字段 | R1 `dbx schema describe` + 平台文档 | 审计完整性 |
| OBS-5 | 告警平台与接收人配置方式 | 平台文档 | 告警设计 |
| OBS-6 | Trace 查询入口（`access_mode`、权限、字段、脱敏） | Trace 平台 | R4 可用性 |
| OBS-7 | SQL 审计查询入口 | 平台/DB 审计系统 | R4、B2 盲区 |
| OBS-8 | API 访问日志查询入口 | 网关/日志平台 | R4、B8 盲区 |
| OBS-9 | `constraints[]` 原文（如禁止打印敏感字段） | 平台"使用规范"章 | A4 复用判定 |

**当前状态：9/9 待补；HIS-OBS-01/02 各列待补。**
