# HIS 平台能力清单（capability-index）

读者与使用时机：A3 判定"某能力被使用"、A4 做复用判定、A5 独立复核之前，以及 A0 建立分析基线（`platform_capabilities` 项）时读本文件。它是 `etp-platform-capability` 的唯一事实表，`SKILL.md` 只做索引与路由。

本文件同时是运行时通道 **R3/R4 的登记前提**：一个能力只有在表中存在，才可能拥有可用的平台查询入口；未登记即视为不可用（详见 `etp-runtime-evidence/references/platform-query.md`）。

---

## 1. 填写规范

### 1.1 硬性纪律

1. **未核实不得写成事实**。`entry_point`、`module`、`constraints[]` 三列凡未经源码或官方文档确认，一律写字面量 `待补`，`evidence_source` 同步写 `待补（来源：HIS 平台文档 / his-starter-* 源码）`。
2. **不得编造类名**。`detect_keywords[]` 里出现的标识符是**检索建议**（用于 `ide_find_symbol`/`ide_search_text`/`rg` 的第一轮试探），不是"已核实的 API"。核实前不得在 A3/A4/A5 产物里把它当作 `entry_point` 证据。
3. **只信任基线 commit**。核实到的入口必须能复核到 `path:line`，并按 §1.4 标注 `source_grade`。既有实现只能引用为「现状如此，非推荐做法」。
4. **一条能力一个 ID**，不复用、不重编号。拆分与合并只允许新增 ID 并把旧 ID 置 `deprecated`。
5. **能力目录是基线产物**。`version` 与 `content_hash` 进入 ART-01 `platform_capabilities`；目录变化触发定向重跑（设计文档 §10.3）。

### 1.4 `source_grade` 判定（来源等级）

每条能力用法必须标一个 `source_grade`，它决定这条证据**能支撑多强的结论**：

| `source_grade` | 含义 | 可复核形态 | 能支撑什么 | 不能支撑什么 |
| --- | --- | --- | --- | --- |
| `docs` | 官方平台文档或使用规范里明确写了该入口 | `doc:<doc-id>#<clause>` 或 `path:line`（文档仓） | 「平台提供的入口是这个」 | 现网代码是否真的用了它 |
| `starter_source` | 二方/三方包源码里可见该封装实现（`his-starter-*` 等） | `<jar/源码路径>:<line>` | 「封装的行为是这样」 | 业务代码有没有走这条路径 |
| `existing_impl` | 仅从本产品既有业务代码里看到有人这么用 | `path:line`（业务代码） | 「现状如此，可作为影响面依据」 | **不能当推荐做法**；也不能证明这是官方入口 |

**判定纪律**：

1. `source_grade` 三值**只取其一**，不得组合（如 `docs+starter_source`）；需要多重依据时给多条 `platform_capability_usage[]`。
2. `existing_impl` 单独出现时，结论最多写到「现状如此」，A4 **不得**据此判定「复用平台封装」，A5 可据此判 `HIGH`（存在绕封装风险）。
3. 三者都拿不到 → 不写 `source_grade`，改写 `needs_runtime_confirm` 或 `待补`，不得猜。

### 1.2 判定"能力被使用"的最低证据

只写"用了 MQ"不合格。合格形态（三选一，均须可复核）：

- `ide:<符号全名>@<path>:<line>` + 关系 — 语义检索确认的入口符号（推荐）；
- `<path>:<line>` — 代码里可见的封装入口调用；
- `graph:<node-id>` — 图谱确认，且已复核到 `file:line`。

同时必须回答一个问题：**这段代码是走封装入口，还是绕过了封装直接连中间件？**两个答案都要写进 `platform_capability_usage[].bypassed`（见 `SKILL.md` §4）。

### 1.3 待补清单（本文件当前状态）

| # | 待补主题 | 涉及列 | 补齐来源 | 阻塞什么 |
| --- | --- | --- | --- | --- |
| P-01 | MQ 生产/消费/事务/顺序/死信五类入口的真实类与注解 | entry_point、module | `his-starter-mq` 源码 + HIS 消息平台文档 | A3 判"走了封装"、A4 复用判定 |
| P-02 | 缓存管理器的实现类、Key 前缀与序列化约定 | entry_point、constraints | `his-starter-cache` 源码 | 缓存 key 是否带租户的判断 |
| P-03 | 配置中心客户端、命名空间与动态刷新机制 | entry_point、constraints | `his-starter-config` 源码 | B3 条件装配、S09 触点 |
| P-04 | 调度注册方式（注解/配置/平台登记）与分片键 | entry_point、constraints | `his-starter-scheduler` 源码 | B6 Job 启用状态判断 |
| P-05 | 网关鉴权链、令牌解析、租户上下文注入口 | entry_point、module | 网关文档 + `his-starter-web`/`his-starter-security` 源码 | S01/S04 触点、B10 隐式行为 |
| P-06 | 数据访问封装的事务边界、分页与批量 API | entry_point、constraints | `his-starter-dao` 源码 | 事务与租户条件判断 |
| P-07 | 日志/指标/链路上报的强制字段与查询入口 | entry_point、evidence_source | HIS 可观测性文档 | R4 通道可用性 |
| P-08 | 每个能力的 `constraints[]` 硬性约束条目 | constraints | 平台文档"使用规范"章 | A4 复用判定、CE-08 |
| P-09 | `trap` 列的历史故障案例 | trap | 工单/故障复盘（仅作 trap 来源） | 风险等级判定的定性依据 |
| P-10 | `effective_from` / `status` | 条目状态表 | 平台文档版本记录 | C12"未引用已废弃条目" |

**待补项总量：本文件当前 20 条能力 × 3 列（entry_point / module / constraints）共 60 个字段待补，加 10 个主题级缺口（P-01…P-10）。** 补齐方式：按 §1.1 逐条核实后原地替换 `待补`，并在"条目状态"表登记变更时间与登记人；不得以"看起来像"的方式先填再核。

---

## 2. 列定义

| 列 | 语义 | 合格写法 | 不合格写法 |
| --- | --- | --- | --- |
| `capability_id` | 稳定标识，`HIS-<域>-<序号>` | `HIS-MQ-01` | `mq-tx`、`MQ1` |
| `name` | 能力名（业务语言） | 事务消息（本地消息表） | "消息" |
| `entry_point` | 封装入口：类/注解/配置前缀 | `<包名>.<类>#<方法>` 或 `@<注解>` 或 `<配置前缀>`（核实后才写实名） | `send(` |
| `module` | 二方/三方包坐标 | `his-starter-mq` | `MQ` |
| `constraints[]` | 硬性使用约束（违反即 CE-08） | 必须在事务提交后发送 | "注意顺序" |
| `detect_keywords[]` | 检索建议关键词 | `@HisMessageListener`、`his.mq.` | 只写"消息" |
| `trap` | 常见误用 + 历史故障形态 | 绕过封装导致消息丢失 | "小心" |
| `evidence_source` | 依据；未核实写 `待补（来源：…）` | `his-starter-mq/docs/tx-message.md:12` | `经验` |

`constraints[]` 是 A4 复用判定的判据：设计若违反任一约束，必须产出 ADR 并在 ART-40 `framework_deviations[]` 登记，由 G3 架构师签 `waiver_ref`（设计文档 §9.4 门禁、CE-08）。

---

## 3. 能力清单表

> 阅读约定：`entry_point`/`module`/`constraints` 全部 `待补`，表示该能力**已知存在但入口未核实**；此时只能用 `detect_keywords[]` 做试探性检索，并在产物中把该条标 `needs_runtime_confirm`，不得据此下"已复用/未复用"的结论。

| capability_id | name | entry_point | module | constraints[] | detect_keywords[]（建议，未核实） | trap | evidence_source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| HIS-MQ-01 | 事务消息发送（本地消息表） | 待补 | 待补 | 待补 | `HisTransactionProducer`、`sendInTransaction`、`his.mq.`、`@Transactional` | 绕过封装直接 `new` Producer，事务回滚后消息已发出/未补偿 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-MQ-02 | 消息消费（统一监听容器） | 待补 | 待补 | 待补 | `@HisMessageListener`、`HisMessageHandler`、`onMessage`、`consume(` | 自行起监听容器导致消费组漂移、超时与重试策略失控 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-MQ-03 | 顺序消息与分区键 | 待补 | 待补 | 待补 | `orderKey`、`partitionKey`、`shardingKey`、`ordered`、`顺序` | 用业务主键当分区键但同一实体多键写入，顺序保证形同虚设 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-MQ-04 | 重试与死信处置 | 待补 | 待补 | 待补 | `maxRetry`、`retryTimes`、`deadLetter`、`DLQ`、`死信` | 无限重试打爆消费组；死信无人认领导致业务静默丢失 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-CACHE-01 | 分布式缓存读写 | 待补 | 待补 | 待补 | `HisCacheManager`、`his.cache.`、`CacheKey`、`redisTemplate`、`setex` | Key 未带租户前缀，跨租户串读；绕过管理器自建连接导致策略失效 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-CACHE-02 | 多级缓存与失效广播 | 待补 | 待补 | 待补 | `localCache`、`Caffeine`、`multiLevel`、`invalidat`、`refresh` | 只清本地缓存不清分布式缓存，多实例读到旧值 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-CONFIG-01 | 配置中心读取（含默认值） | 待补 | 待补 | 待补 | `@Value`、`@ConfigurationProperties`、`his.config.`、`Environment.getProperty` | 硬编码默认值与配置中心不一致；`@Value` 不走动态刷新 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-CONFIG-02 | 动态开关与灰度 | 待补 | 待补 | 待补 | `featureFlag`、`gray`、`toggle`、`switch`、`@ConditionalOn`、`@RefreshScope` | 按开关分支写死默认值；灰度只按百分比不按租户，导致同一租户行为抖动 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-CONFIG-03 | 租户级配置覆盖 | 待补 | 待补 | 待补 | `tenantConfig`、`tenantOverride`、`--tenant`、`按租户`、`namespace` | 只取全局值，忽略租户覆盖，特殊租户行为被静默改变 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-SCHED-01 | 定时任务注册 | 待补 | 待补 | 待补 | `@HisJob`、`@Scheduled`、`@XxlJob`、`QuartzJobBean`、`JobHandler` | 注解声明即认为"在跑"；实际启用状态在库（盲区 B6） | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-SCHED-02 | 分片与分布式调度 | 待补 | 待补 | 待补 | `shardingTotal`、`shardIndex`、`shardingItem`、`分片` | 分片参数未透传，全部实例处理全量数据造成重复执行 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-SCHED-03 | 调度侧分布式锁与幂等 | 待补 | 待补 | 待补 | `tryLock`、`DistributedLock`、`idempotent`、`幂等` | 锁粒度粗导致串行化；锁未设过期时间，异常后永不释放 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-AUTH-01 | 网关鉴权与令牌解析 | 待补 | 待补 | 待补 | `gateway`、`token`、`Authorization`、`@IgnoreAuth`、`filter` | 业务侧自行解析令牌，与网关结论不一致；内部调用绕过网关导致鉴权缺失 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-AUTH-02 | 权限点校验 | 待补 | 待补 | 待补 | `@RequirePermission`、`@PreAuthorize`、`hasPermission`、`permissionCode` | 新增接口未登记权限点即上线，等价于无鉴权（I02 BLOCKER） | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-GW-01 | 统一网关路由与限流 | 待补 | 待补 | 待补 | `route`、`@RequestMapping`、`rateLimit`、`网关`、`zuul`/`gateway` | 服务内直连内部服务绕过网关，限流与审计同时失效 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-DAO-01 | 数据访问与事务边界 | 待补 | 待补 | 待补 | `@Transactional`、`HisRepository`、`BaseMapper`、`JdbcTemplate`、`TransactionTemplate` | 自建事务与平台事务管理器混用，嵌套回滚不生效 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-DAO-02 | 分页与批量处理 | 待补 | 待补 | 待补 | `PageHelper`、`Page`、`batchSize`、`saveBatch`、`forEachBatch` | 手写 `limit offset` 深分页；批量未分批导致大事务与锁表 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-OBS-01 | 日志与链路埋点 | 待补 | 待补 | 待补 | `traceId`、`MDC`、`@Log`、`HisLogger`、`Tracer` | 自建 logger 丢失 traceId 与租户字段，线上无法串链路 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-OBS-02 | 指标、告警与审计日志 | 待补 | 待补 | 待补 | `meterRegistry`、`Counter`、`auditLog`、`告警`、`Audit` | 审计字段缺操作人/租户/前后值，事后无法归责 | 待补（来源：HIS 平台文档 / his-starter-* 源码） |
| HIS-STORE-01 | 对象存储与文件访问 | 待补 | 待补 | 待补 | `FileClient`、`oss`、`ObjectStorage`、`upload(`、`download(` | 业务自行拼 URL 绕过平台鉴权，产生越权下载（权限旁路） | 待补（来源：HIS 平台文档 / his-starter-* 源码） |

---

## 4. 条目状态（`effective_from` / `deprecated`）

设计文档 §3.2 要求能力条目带时效，C12 校验"未引用已废弃条目"。上表不占列，状态登记在此：

| capability_id | effective_from | status | deprecated_at | 替代条目 | 备注 |
| --- | --- | --- | --- | --- | --- |
| 全部 20 条 | 待补 | `pending_verification` | — | — | 入口未核实前，任何条目不得标 `active` |

规则：

- `status ∈ {pending_verification, active, deprecated}`。`pending_verification` 的条目**可以用作检索线索，不可用作复用判定的依据**。
- 引用 `deprecated` 条目时必须在产物中显式标注，并按 `HIGH` 风险处理（设计文档 §3.2）。
- 状态变更必须同时更新 ART-01 `platform_capabilities.version` 与 `content_hash`。

---

## 5. 平台查询入口登记（R3/R4 前提）

本表只登记"哪个 capability_id 有平台查询入口"。入口的完整属性（`access_mode`、权限要求、返回字段、脱敏要求、登记人、登记时间）在 `etp-runtime-evidence/references/platform-query.md` 登记，**两处不一致时以 `platform-query.md` 为准**，且该能力视为未登记。

| capability_id | 有平台查询入口 | 通道 | 登记位置 |
| --- | --- | --- | --- |
| HIS-CONFIG-01 / -02 / -03 | 待补（配置中心） | R3 | platform-query.md |
| HIS-MQ-01 / -02 / -03 / -04 | 待补（MQ 控制台/API） | R3 | platform-query.md |
| HIS-SCHED-01 / -02 / -03 | 待补（调度平台） | R3 | platform-query.md |
| HIS-AUTH-01 / -02 | 待补（网关/权限中心） | R3 | platform-query.md |
| HIS-OBS-01 / -02 | 待补（Trace / 日志平台 / SQL 审计） | R4 | platform-query.md |
| HIS-CACHE-01 / -02、HIS-DAO-01 / -02、HIS-GW-01、HIS-STORE-01 | 待补 | R3 或 R1 | platform-query.md |

**未登记即不可用**：不得即席"试试能不能查"，也不得用浏览器/CLI 猜测控制台地址。此时按 `etp-runtime-evidence` 的"通道不可用三步处置"处理。

---

## 6. A5 独立复核用法

A5 必须用本表的 `detect_keywords[]` **独立检索一次**，不读 A3 的检索清单，用来核对 A3 是否漏了同能力的其它用法：

1. 对每个 A3 已判"使用"的能力，逐关键词跑 `ide_find_symbol`（或 `ide_search_text`）→ 得到候选入口集合；
2. 对每个 A3 标 `not_used` 的能力，抽样跑一次关键词，确认本 US 触点范围内确实没有调用；
3. 与 A3 的 `platform_capability_usage[]` 比对，差异写入 ART-50 `independent_verification.findings[]`；
4. 检索词、命中数、差异结论必须落 `path:line`，不得只写"已复核"。
