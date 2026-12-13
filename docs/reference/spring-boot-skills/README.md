# spring-boot-skills · 中文参考与研究笔记

> **原文**：`rrezartprebreza/spring-boot-skills` @ `073e445f63d1`（完整 commit `073e445f63d1566cc93a8152b33521abeab345a5`，2026-12-12）
> **许可证**：`MIT`，`Copyright (c) 2026 Rrezart Prebreza`（合规义务见 [../licenses.md](../licenses.md)）
> **本文件性质**：本项目自撰的分析产物（研究笔记），不是译文。其中引用的上游原句仍受 MIT 约束，已注明出处。
> **校对状态**：`AI 初译，待人工校对`

固定链接前缀：`https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/`

---

## 1. 这是什么

一句话：**把「Spring Boot 的正确做法是什么」写成 46 份可加载技能（Boot 3 / Boot 4 各一套，共 92 份），让编码代理在动手写 Java 代码之前先读到它们。**

| 项 | 值 |
| --- | --- |
| 上游 | `rrezartprebreza/spring-boot-skills` |
| Star | 383（2026-12-13 核验） |
| 许可证 | MIT，`Copyright (c) 2026 Rrezart Prebreza` |
| 核验 commit | `073e445f63d1`（完整 `073e445f63d1566cc93a8152b33521abeab345a5`，2026-12-12，`chore(ci): upgrade Java setup action`） |
| 规模 | `skills/spring-boot-3/` 46 个技能 × `skills/spring-boot-4/` 46 个技能（内容基本对应）；每个技能目录含 `SKILL.md` + `examples/` + `templates/` + `agents/openai.yaml` |
| 已译 | 7 份（见 §4） |

上游自述的立论（README「Why this exists」）：

> AI coding agents are great at Python. They hallucinate in Spring Boot.

它列的四类幻觉正是本项目评审里反复出现的问题形态：用 `@Autowired` 字段注入、在有统一返回结构的项目里用 `ResponseEntity<?>`、无视既有异常体系自造一套、手工写 schema SQL。上游的判断是「技能能修好这个」——技能是代理在碰你代码之前先读的 markdown。

---

## 2. 上游结构

只列与本项目相关的部分：

```text
skills/
├── spring-boot-3/                    ← 46 个技能（本目录译稿全部取自这里）
│   ├── layered-architecture/
│   │   ├── SKILL.md                  ← 已译
│   │   ├── examples/{good,bad}-service.java
│   │   ├── templates/{CreateOrderRequest,OrderMapper,OrderResponse}.java
│   │   └── agents/openai.yaml
│   ├── domain-driven-design/         ← 已译（+ examples/{good,bad}-aggregate.java）
│   ├── multi-tenancy/                ← 已译（+ TenantContext/TenantScopeFilter/TenantOrderStore 等 5 个模板）
│   ├── idempotency-patterns/         ← 已译（+ good-idempotency.sql / bad-idempotency.java）
│   ├── event-driven-messaging/       ← 已译（+ good/bad-consumer.java）
│   ├── rest-api-conventions/         ← 已译（+ ApiResponse/GlobalExceptionHandler/PageResponse 模板）
│   ├── flyway-migrations/            ← 已译（+ good/bad-migration.sql、DevDataSeeder）
│   └── … 其余 39 个（problem-details-rfc9457、api-versioning、openapi-first、spring-data-jpa…）
└── spring-boot-4/                    ← 与 Boot 3 一一对应的另一套
```

| 目录/文件 | 职责 | 本项目怎么用 |
| --- | --- | --- |
| `skills/spring-boot-3/<name>/SKILL.md` | 该主题的「规则 + 反例 + Gotchas」 | 读了当对照基线；**已译 7 份** |
| `examples/` | 可对比的 `good-*` / `bad-*` 代码 | **不译**，在各译稿的代码块说明与 §5 里点评 |
| `templates/` | 可编译的参考实现（如 `PageResponse`、`TenantContext`） | **不译**；只借其「形状」判断设计是否遗漏某条约束 |
| `agents/openai.yaml` | 给 Codex 类代理的路由提示 | 不用；本项目代理由 AWF 编排，不做技能自动路由 |
| `verification/MATRIX.md` | 「哪些片段是真跑过测试的」覆盖矩阵 | 值得学的**证据分级做法**——它自己声明「示意性片段不算已验证」 |

一个值得注意的元事实：上游把「哪些被验证过、哪些没有」单独做成矩阵（`verification/MATRIX.md`），并在 `multi-tenancy`、`event-driven-messaging` 两份技能的 `Verification scope` 节里明确写「该夹具不覆盖 X」。这与本项目「证据分级、`evidence_gap` 不得升级为断言」是同一种自觉。

---

## 3. 为什么选它

### 3.1 对应需求表里的哪一条

`docs/reference/README.md` §1 的第五行需求是「**Java 技术实现（Spring Boot 专业知识封装）**」。五个候选仓库里，只有这一份是**按 Spring Boot 主题切分、每条都给出可判定规则与反例**的技能集合；其余四份解决的是流程（澄清/分析/设计/评审），不解决「Spring Boot 里什么算对」。

### 3.2 核心理由：它是**私有封装之前的地基**，也是「是否绕过框架」的对照基线

本项目 AGENTS.md 第 4 章列出了五个公司级封装：

- `common-core`：MQ 消费的封装、数据字典、用户、权限
- `common-web-support`：统一返回结构、分页入参、异常等 web 开发封装
- `common-iexcel`：Excel 通用导入导出
- `common-redis`：Redis 缓存封装
- `common-workflow`：通用审批流能力

**这五个是项目私有约定，上游不可能覆盖，也不需要它覆盖。** 上游 46 个技能提供的是另一层东西——**Spring Boot 原生的正确做法**。这层东西对本项目有两个不可替代的用途：

1. **地基判断**：私有封装是「在原生能力之上加约束」。如果设计本身已经违反原生语义（例如把事务边界放在 Controller、把实体当响应体、在事务里直接发 MQ 消息），那么无论封装多完善，方案都是错的。上游技能给的正是这条底线。
2. **绕封装识别**：`etp-platform-capability` 要回答「这段代码走封装入口，还是绕过封装直连中间件」。判断「绕过」需要知道**原生写法长什么样**——因为绕过封装的代码一定长得像上游的 `bad-*` 示例。没有原生基线，`bypassed` 这一列就无从判定。

也就是说：**上游技能不替代 `capability-index.md`，但它给 `capability-index.md` 的 `bypassed` 判定提供了「原生 API 侧」的参照物。** 两者是互补关系，不是竞争关系。

### 3.3 同类仓库里为什么是它

| 候选 | 为什么不选 |
| --- | --- |
| 无（本项目参考集内没有第二个 Java/Spring Boot 主题仓库） | 五份上游中另四份是流程类（superpowers / ECC / mattpocock / trail-of-bits），都不提供 Spring Boot 语义层面的对错判定 |
| 通用 Spring 官方文档 | 是**规范**不是**可加载技能**：没有 `Gotchas`（代理倾向犯的错）、没有 `good/bad` 对照、没有「违反后果」的判定式写法 |
| 一般博客/教程 | 无版本边界、无许可证、无 commit 可核验，无法作为基线登记 |

它最贴合本项目的一点是**措辞形态**：每条规则都写成「代理倾向于做 X —— 应做 Y」或「不做 X 的后果是 Z」，这与 AWF 的检查项（`pass/fail/not_applicable` + 理由）是同一种可判定语法。

---

## 4. 关键资产清单

### 4.1 已译 7 份

行数为**译稿行数 / 原文行数**（原文按 `.refsrc/rrezartprebreza_spring-boot-skills` 实测 `wc -l`）。

| 译稿 | 行数（译/原） | 字节（译/原） | 讲了什么 | 上游原文 |
| --- | --- | --- | --- | --- |
| [`layered-architecture/SKILL.md`](layered-architecture/SKILL.md) | 188 / 153 | 9366 / 6493 | 四层职责白名单；Controller 三条红线；构造器注入；DTO/Mapper 归位；六条代理退化清单 | [链接](https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/skills/spring-boot-3/layered-architecture/SKILL.md) |
| [`domain-driven-design/SKILL.md`](domain-driven-design/SKILL.md) | 228 / 212 | 11957 / 8580 | 聚合边界由不变量推导；值对象用 record 紧凑构造器校验；领域事件与 `AFTER_COMMIT`；防腐层；保留既有对外 ID | [链接](https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/skills/spring-boot-3/domain-driven-design/SKILL.md) |
| [`multi-tenancy/SKILL.md`](multi-tenancy/SKILL.md) | 97 / 100 | 7864 / 5382 | 租户=授权边界；三种隔离模型选型；`X-Tenant-Id` 红线；thread-local 清理；唯一约束/缓存键/幂等键/存储路径的扩散面 | [链接](https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/skills/spring-boot-3/multi-tenancy/SKILL.md) |
| [`idempotency-patterns/SKILL.md`](idempotency-patterns/SKILL.md) | 64 / 69 | 6082 / 4064 | 幂等契约六要素；单事务「认领→业务写→存结果→提交」；outbox 处理外部效果；TTL 不等于 exactly-once | [链接](https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/skills/spring-boot-3/idempotency-patterns/SKILL.md) |
| [`event-driven-messaging/SKILL.md`](event-driven-messaging/SKILL.md) | 71 / 60 | 4829 / 2902 | 按至少一次投递设计；事件信封五字段；生产端 outbox；消费端幂等 + 死信；五条「假设了不该假设的语义」 | [链接](https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/skills/spring-boot-3/event-driven-messaging/SKILL.md) |
| [`rest-api-conventions/SKILL.md`](rest-api-conventions/SKILL.md) | 213 / 193 | 10661 / 7336 | 「先看既有契约」总纲；HTTP 状态映射表；URL/分页约定与页大小封顶；`GlobalExceptionHandler` 必须继承基类 | [链接](https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/skills/spring-boot-3/rest-api-conventions/SKILL.md) |
| [`flyway-migrations/SKILL.md`](flyway-migrations/SKILL.md) | 208 / 178 | 13782 / 8158 | 命名与版本纪律；三种安全变更模式；expand→migrate→contract 五步；`CONCURRENTLY` 的两个必要条件；既有库 baseline 流程 | [链接](https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/skills/spring-boot-3/flyway-migrations/SKILL.md) |

**自查结论（可复核）**：7 份译稿的 markdown 代码块数量与原文逐份相等（5/5、5/5、1/1、0/0、0/0、8/8、5/5），且**每个代码块的内容与原文逐字节相同**（脚本比对 `unified_diff` 为空）；原文行内代码标识符按文件去重后共 93 个，在译稿中 100% 保留；小节数量与顺序逐份一一对应（译稿恒比原文多 1 节，即 `## 要点速览`）。

行数增减的原因：按 `translation-spec.md` §2，代码块下方必须补「注释译文」、`要点速览` 是强制增量（使小节数 +1），因此多数译稿比原文长；`multi-tenancy`（97 vs 100）与 `idempotency-patterns`（64 vs 69）略短，是因为原文多为长段落英文句子，中文压缩后自然行数减少，**节序、条目数、段落数均未减少**（逐节核对：`multi-tenancy` 9 节、bullet 22→22；`idempotency-patterns` 8 节、bullet 8+3→8+3）。**无删节。**

### 4.2 未译 8 份

| 技能目录 | 行数 | 一句话价值 | 与本项目的关系 |
| --- | --- | --- | --- |
| `problem-details-rfc9457` | 88 | RFC 9457 `ProblemDetail` 错误体：类型 URI、`title`/`detail`/`instance`、异常到问题的映射 | **有冲突**：本项目用 HIS 统一返回结构，不能换响应体；只借它的**错误分类**思想（见 §5.5） |
| `api-versioning` | 45 | URL / header / media-type 三种版本策略与弃用处理 | 与 C2「显式版本」同向；本项目对外报文另有「保留一个申报周期」的硬要求，优先级更高 |
| `production-observability` | 53 | Actuator + Micrometer + 链路 + 结构化日志 + 健康探针 | 对应 HIS-OBS-01/02 与 S15；「只埋用户可见操作与运维边界，不埋每个方法」值得吸收 |
| `resilience-retry` | 78 | Spring Retry / Resilience4j 选型、代理行为、事务限制 | 对应 I09 重试；「不要静默替换既有实现」这条纪律与 A4 兼容要求一致 |
| `scheduled-tasks` | 75 | `@Scheduled` cron/时区、重叠执行与多实例调度 | 对应 HIS-SCHED-01/02、S10；多实例重复执行是本项目常见故障形态 |
| `security-audit-logging` | 78 | 审计事件、脱敏、持久存储、完整性与失败策略 | 对应 HIS-OBS-02 与「审计字段缺操作人/租户/前后值」的 trap |
| `openapi-first` | 210 | `openapi.yaml` + generator + `ApiDelegate` 的契约优先开发 | 与 ART-47「文档即事实」方向一致；但本项目不生成 controller，只借「契约先于实现」 |
| `api-contract-testing` | 76 | 消费者/提供者契约测试、版本化 stub、防破坏性变更 | 对应 I04；本项目只产出文档不写测试，仅作「兼容性该怎么验证」的判据参考 |

> 另有 2 个目录经评估与本项目无关，不列入待译：`null-safety`（33 行，`@Nullable`/`@NonNullApi` 与 JSpecify 边界——低优先，仅作代码阅读辅助）与 `multi-module-maven`（189 行，父 POM 与构建顺序——本项目构建由平台管，见 §6.1）。上游合计 46 个技能（Boot 3 一套），本目录覆盖 7 译 + 8 待译 + 2 已判不相关 = 17 个，其余 29 个（`spring-data-jpa`、`spring-batch`、`webflux-reactive-patterns`、`spring-ai-*`、`mcp-server`、`hateoas`、`spring-cloud-gateway` 等）按 §6.3 判为冲突或无关，未逐一登记。

---

## 5. 学习重点：逐条落到 AWF

### 5.1 `layered-architecture` 的分层红线 → AGENTS.md 第 1.4 章 + A5 第三层

AGENTS.md 1.4 已经写了「分层：Controller / Service / Repository 三层，业务逻辑不进 Controller → 违反后果：评审阻断」。这是一条**结论**，但缺**可判定的形态**：什么叫「业务逻辑进了 Controller」？

上游把它拆成了可机械核对的三条：

1. Controller 里出现非 HTTP 的语义（校验业务规则、拼装聚合、判断库存）；
2. Controller 的响应类型里出现 `@Entity`；
3. Controller 注入了 `@Repository`。

对应到 AWF：这三条正好填进 `etp-design-review` 第三层「设计正确性」的第一条（「是否沿用现有分层与封装」），把「沿用」从形容词变成三个可勾选项。更关键的是上游的 `Gotchas` 写法——「代理倾向于把 `@Transactional` 打在 Controller 上」——这是**对代理行为的预测**，可以直接变成本项目对 A4 产物的定向审查清单：只要 ART-40 的文件清单里出现「Controller 承载事务边界」，就是已知的退化模式，不必逐案判断。

**吸收方式**：不新增检查项编号，作为 A5 第三层的判定细则写入评审依据；A4 写文件清单时用「这个类落在哪一层、为什么」自检。

### 5.2 `multi-tenancy` 的隔离模型选型 → AGENTS.md 第 2.4 章 + S 类检查项

AGENTS.md 2.4 的「租户维度」当前是 **`待补`**（租户字段名、隔离级别、数据过滤方式三项全空）。这意味着 S01 无法判定，`multi-tenancy` 这份技能可以直接当**填写模板**：

| AGENTS.md 2.4 待填项 | 上游给出的候选答案 |
| --- | --- |
| 隔离级别 | 库级（最强隔离/最高成本）／模式级（强逻辑隔离/共享基础设施）／共享 schema + `tenant_id`（运维最简/每条路径都要强制加范围）——三选一，且**必须写进文档** |
| 租户字段名 | 共享 schema 模型下是 `tenant_id`；上游还要求它出现在**子表外键**里 |
| 数据过滤方式 | 在打开持久化会话或事务**之前**选定租户；禁止 repository 绕过 |

上游还有一句比 AGENTS.md 现有措辞更硬的定性：**「租户身份是授权边界，不是查询便利」**。这句话解释了为什么 `待补` 不能长期留着——它不是「文档没写完」，而是「授权边界没定义」，S01 实际处于无判据状态。这条应当作为 §6 待补清单的阻塞理由登记（**本任务不改 AGENTS.md**，仅在本笔记里点明）。

### 5.3 `multi-tenancy` 的扩散面清单 → A3 检查清单（本项目最容易漏的一块）

上游把租户的扩散面写成了一条可枚举的清单，其中两项是本项目最常漏的：

- **`finally` 里清 thread-local**（原文：`Clear servlet thread-local context in finally`）。漏了它的后果被写得很具体：`pooled threads can leak one tenant into another request`——线程池化会把一个租户泄漏到另一个请求。这是排查成本极高的故障形态。
- **租户进「唯一约束 / 缓存键 / 幂等键 / 对象存储路径」**。这四类全都是「不在 SQL 里」的位置，所以**查 SQL 查不出来**：
  - 唯一约束漏租户 → 两个租户的同号单据互相冲突（或反过来说，本该唯一的反而不唯一）；
  - 缓存键漏租户 → HIS-CACHE-01 的 trap 原文就是「Key 未带租户前缀，跨租户串读」；
  - 幂等键漏租户 → 幂等记录跨租户命中，A 的重放结果给了 B；
  - 对象存储路径漏租户 → 附件越权下载（对接 HIS-STORE-01 的 trap）。

**吸收方式**：把这张四元清单直接变成 A3 的检索清单——凡触点涉及唯一约束、缓存、幂等记录、文件上传，各追加一次「有没有租户维度」的检查，且要求 `path:line`。同时对接 S07（缓存键与失效）与 I03（租户与主体传递）。

上游还有一句必须原样保留的判断：**「没有哪层 Java repository 包装能挡住任意未加范围的 SQL」**。它推翻了一种常见的安全感——「我们封装了 `HisRepository`，所以一定有租户条件」。这条应成为 A5 的第二层「租户路径」复核理由：必须独立检索，不能因为「有封装」就跳过。

### 5.4 `idempotency-patterns` + `event-driven-messaging` 的 outbox → AGENTS.md 1.4 + I 类 MQ 检查项

AGENTS.md 1.4 写的是「跨服务用最终一致（**本地消息表 / 事务消息**）→ 违反后果：数据不一致」。上游把这件事讲到了可实现的粒度：

| 上游条款 | 对应本项目规则 |
| --- | --- |
| 只有在产生状态变更**持久化之后**才发布 | I10「先发消息后落库」是 BLOCKER 的反面 |
| 数据库状态与 broker 必须一致时用 transactional outbox | 1.4 的「本地消息表」；HIS-MQ-01 的 trap |
| 消费端用「已处理事件」记录保证幂等，事务同时包住状态变更**与**幂等标记 | I06 幂等 + C3「幂等是刚性要求」 |
| **只有提交之后才 ack** | I10 |
| 按至少一次设计，除非整个系统能证明更强语义 | 推翻了「broker 支持事务 = 恰好一次」的默认假设 |
| 随机分区键会丢失单聚合顺序 | I07 MQ 版本与顺序；HIS-MQ-03 的 trap |

这里最有价值的一条是**「`save()` 不等于 commit」**（`domain-driven-design` 里也重复了一次）。它是本项目 MQ 设计评审里最容易被含混过去的一处：设计文档写「保存后发送消息」，评审者无法判断「保存」是 `save()` 还是事务提交。上游要求把它写成两种不同的语义选择。

**吸收方式**：把 ART-48（MQ Spec）的必填项从「幂等说明」细化为「幂等键组成 + 存储位置 + 冲突处理 + ack 时机」；`alpha` 判定用「事务提交点」而不是「保存点」作为分界。

### 5.5 `rest-api-conventions` + `problem-details-rfc9457` → `etp-api-mq-design` 的 REST 规范（**含冲突**）

这一条必须分清「能借的」与「不能混的」。

**能借的**（与 `etp-api-mq-design` 同向，无冲突）：

- HTTP 状态映射表（10 行）——直接对应 I01 接口命名与路径规范的机械可判部分；
- URL 约定：复数名词、kebab-case、路径版本、嵌套最多两层；
- **页大小必须封顶**：裸 `Pageable` 会让 `?size=100000` 把整表拖进内存。本项目的分页入参由 `common-web-support` 封装，但「封装里有没有封顶」是 A4 必须回答的问题（对应 HIS-DAO-02 的 trap「手写 `limit offset` 深分页；批量未分批」）；
- **`GlobalExceptionHandler` 必须继承 `ResponseEntityExceptionHandler`**：否则 `Exception.class` 兜底会把畸形 JSON、405、类型不匹配的路径变量、未知 URL 全变成 500。这是一条纯技术事实，与本项目封装无关，属于地基。
- 「加一条路由时不要顺带迁移无关端点」——对应 A4「不扩大范围」的纪律（CLAUDE.md 硬性规则 8/9）。

**必须指出的冲突**（照抄即违规）：

| 维度 | 本项目（HIS 封装） | 上游 `rest-api-conventions` / `problem-details-rfc9457` |
| --- | --- | --- |
| 响应体 | **统一返回结构，不自造响应体**（AGENTS.md 1.4，违反后果「契约不一致」） | 提供一个可选的 `ApiResponse<T>` 信封；另提供 RFC 9457 `ProblemDetail`（`type`/`title`/`detail`/`instance`）作为另一套错误体 |
| 谁定义形状 | 平台封装（`common-web-support`） | 项目自行决定，上游只保证「同一项目内一致」 |
| 错误分类 | 由平台错误码体系承载 | RFC 9457 的 `type` URI 分类 + `problem+json` media type |

**结论**：RFC 9457 与「统一返回结构」是**两套互斥的响应体**，混用会产生第三种形状，正好落在 AGENTS.md 1.4「不自造响应体」的反面。因此：

- **不可借**：`ProblemDetail` 的响应体、`application/problem+json` 媒体类型、`ApiResponse` 信封的具体字段。
- **可以借**：它的**错误分类思想**——「错误要按可区分的类型归类，而不是一坨 message」——用来检查本项目的错误码设计是否把「校验失败 / 未找到 / 冲突 / 权限不足 / 服务端错误」区分开了（对应 I05 错误码是契约的一部分、C4「既有语义不许改」）。
- 上游自己在 `rest-api-conventions` 里也写了「成功与错误格式相互独立；**错误策略只能有一套**」——这句话恰好支持本项目的立场：既然封装已经定了唯一一套，就不该在它旁边再长出一套 RFC 9457。

### 5.6 `flyway-migrations` → A4 的 `schema.sql`/`rollback.sql` 与 D 类检查项

先讲清**产物形态的差异**，这是本条的关键：

| 维度 | 本项目 ART-45 | 上游 Flyway |
| --- | --- | --- |
| 产物 | **可执行的 SQL 文件**（`04-design/schema/schema.sql` + `rollback.sql`） | **迁移脚本的版本管理机制**（`V{n}__desc.sql` + 元数据表 + 执行器） |
| 谁保证顺序 | 脚本内的语句顺序 + ART-46 的迁移说明 | Flyway 的版本号与 `flyway_schema_history` |
| 谁保证幂等/可重入 | 需在脚本里显式写（本项目 D09） | Flyway 保证「已跑过的不再跑」；但**回填**仍需自己写可重入 |

所以**不能把 Flyway 的机制照搬进来**（本项目不引入 Flyway），但可以 borrow 三件事：

1. **可回滚要求**：`rollback.sql` 必须与 `schema.sql` 成对且逆序（本项目 P5/D09 已要求，上游的 `U{version}__` 给了「成对」的具体形态）；上游还指出 **`DROP COLUMN` 不能是第一步**，必须先加新列、部署代码、再在之后的迁移删旧列——这是本项目「渐进式变更」缺少的一条时序纪律。
2. **安全变更模式**：加可空列 / 加带默认值的列 / expand→migrate→contract 五步。直接对应 D10 数据兼容（「新增字段无默认值且 `NOT NULL` → 存量行写入失败」）与 D07（索引）。
3. **把「已存在的大表」当作默认场景**：上游的 `NOT VALID` 约束 + `VALIDATE CONSTRAINT` + 复用已校验约束跳过扫表的写法，是「大表加约束不锁表」的标准解。本项目 `schema.sql` 是给人执行的设计产物，这类时序细节必须写进 ART-46 的迁移说明，否则开发照抄会锁表。

**另外一条对本项目特别相关**：上游「接入既有数据库」一节（备份 → 比对 → 显式选版 → 一次性 baseline → 只迁移之后的版本 → **绝不为了消除启动报错就对未知库做 baseline**）。本项目的存量系统正是「已有表、没有迁移历史」的形态，这条纪律可以直接写成 ART-46 的一条「迁移起点确认」必填项。

### 5.7 `domain-driven-design` → A4 领域对象设计 + `docs/knowledge/etp/glossary.md`

`glossary.md` 现在把术语分成「业务实体 / 状态机 / 计算口径 / 多租户 / 外部口径」五类，但**没有区分「实体、聚合根、值对象」**——这导致 A4 描述「关联方」「纳税主体」时，无法判断哪些是聚合根、哪些只是被引用的值。上游给了三条可直接落地的划分判据：

| 上游判据 | 落到哪 |
| --- | --- |
| 聚合边界由「必须原子提交的不变量 + 预期并发」决定，**不是**由子实体数量决定 | `glossary.md` §1 补一列「聚合根/值对象」时的判定依据；也防止 A4 按「一张表一个类」机械划分 |
| 一个聚合根一个 repository；跨聚合按 ID 引用 | 对应 D02 主键与唯一约束、以及「禁止跨聚合对象图级联」的设计要求 |
| 值对象=不可变 + 无标识 + 按值相等，构造期校验不变量 | 直接对应「金额/税额」——`Money` 的紧凑构造器校验（非负、币种一致）与 P3「金额用 `DECIMAL`、精度与舍入必须写明」是同一件事的两种表述 |
| **不要用值对象替换既有 Long/UUID 对外 ID** | A4 硬约束：保留既有公开标识符。这条已写入 I04 向后兼容的精神里，但上游把它讲得更直接——「保留公开契约；内部类型要显式映射」 |

另外 `Domain Events` 一节对「聚合内收集、提交后发布」的写法，与 §5.4 的 outbox 结论互相印证：**两种发布机制都不保证持久投递**，要求必达就用 outbox。这句话把「领域事件」和「集成事件」的界限划清了——本项目 A4 常把两者混写。

---

## 6. 不要照搬的地方

### 6.1 版本与依赖管理不适用

上游是 **Boot 3 / Boot 4 双份**，整个仓库的隐含前提是「绿地项目 + 可以自由选版本」。本项目是 **Jalor 封装的存量系统**，因此下列内容一律不适用：

- `multi-module-maven` 的父 POM 约定与构建顺序（构建由平台管，不由设计阶段决定）；
- `spring-ai-integration` / `mcp-server` / `mcp-java-sdk` 相关技能（本项目无 AI 能力）；
- 所有「升级 Boot 版本即可获得某能力」的叙述（如 `api-versioning` 里「Boot 3 没有 Boot 4 的内建 `version` 属性」）——本项目的版本由 Jalor 决定，A4 不得据此提出升级建议。

### 6.2 上游假设「可以直接改业务代码并跑测试」——本项目只产出文档

这是最根本的差异。上游的技能全部围绕「代理即将写/改 Java 代码」：

- `layered-architecture` 的 description 直接写 `Use when generating or modifying any Spring Boot class`；
- `flyway-migrations` 的产出是真实迁移文件；
- `idempotency-patterns` / `event-driven-messaging` 都带可编译的 `good-*` 示例与测试夹具。

而本项目 AWF 的硬性规则是「**不写业务代码**：只产出文档与结构化产物」（CLAUDE.md 硬性规则 5），被分析的代码在 `--worktree` 里**只读**。

**因此这些技能在本项目里的用法只有两种**：

1. **A3 判定影响面**——用它们的「违反后果」清单去反推「这段代码属于哪种已知退化模式」，从而定风险等级；
2. **A4 写设计的依据**——用它们的「正确形态」去检查设计方案是否漏了某条约束（事务边界、幂等键、租户维度、可回滚）。

**不是**「照着写代码」。任何在 ART-40/45/47/48 里出现「新增类 `OrderMapper`」这类实现步骤的写法，都超出了 A4 的职责边界。

### 6.3 RFC 9457、HATEOAS、Spring AI、MCP server 与财经云 HIS 封装冲突或无关

- **RFC 9457 Problem Details**：与「统一返回结构」是两套互斥响应体，不可混用（详见 §5.5）。只能借错误分类思想。
- **HATEOAS**（`hateoas` 技能）：财经云对外契约是固定报文/固定返回结构，超媒体链接既不必要也与封装冲突。
- **Spring AI / MCP server / `ai-observability`**：本项目无此能力，且属「新增依赖」，A4 提出来即扩大范围。
- **`spring-cloud-gateway` / `oauth2-resource-server` / `spring-security-jwt`**：本项目由网关与 HIS 统一鉴权（HIS-AUTH-01/02、HIS-GW-01），业务侧不自行解析令牌，也不自建安全链——上游这些技能描述的正是「绕过封装」的形态，只能当**反例库**用。

### 6.4 上游技能明确要求 agent「生成代码」，与 A3/A4 职责边界冲突

上游技能的 description 里大量出现生成意图：

| 技能 | description 里的生成类措辞 | 与本项目的冲突 |
| --- | --- | --- |
| `layered-architecture` | `Use when generating or modifying any Spring Boot class` | A3 不给方案、A4 不写实现 |
| `rest-api-conventions` | `Use when generating REST controllers, DTOs…` | A4 只产出 ART-47 契约文档，不产出 controller |
| `flyway-migrations` | `Use when creating database migrations…` | A4 产出**可执行 SQL 文件**，不产出 Flyway 迁移脚本 |
| `domain-driven-design` | `when evolving aggregate invariants…` | A4 只描述领域对象设计与边界，不改实体类 |

**处置方式**：不要让这些技能进入 A3/A4 的「如何做」语境，只让它们进入「什么算错」语境。具体说——A3 读它们是为了**多问几个问题**（事务边界在哪？幂等键是什么？租户在哪几处扩散？），不是为了**给出答案**。这与 CLAUDE.md 硬性规则 9「A3 不给方案、A4 不写实现」是同一条约束的正面表述。

### 6.5 `examples` 里的具体选型不可照抄（上游自己也写了这句警告）

上游在 `multi-tenancy` 的「可执行的共享 schema 示例」一节明确警告：

> It is not a database/schema-routing or reactive implementation. **Preserve the application's existing ID types and isolation model rather than copying this UUID model indiscriminately.**

也就是：**保留应用既有的 ID 类型与隔离模型，不要不加区分地照抄这个 UUID 模型。** 上游自己承认它给的是「共享 schema + 阻塞 JDBC + resource-server JWT + 活跃租户登记表」的一种实现，不是通用解。

同类警告在上游多处出现：

- `domain-driven-design`：「除非任务里包含迁移，保留既有的公开标识符与持久化映射」；
- `rest-api-conventions`：「保留项目的 ID、响应形状与版本策略」；「UUID 是选项，不是授权机制」；
- `event-driven-messaging` 的 `Verification scope`：明确列出「该夹具不验证生产 JSON/schema，也不验证注解发现机制」。

**本项目的对应结论**：`examples/` 目录下的代码在本目录里**一律不译**，只在译稿的代码块说明与本笔记里点评。任何「上游这么做所以我们也这么做」的推断都无效——正确的说法是「上游指出这个位置有约束，本项目的既有选型是 X，X 是否满足该约束需要证据」。

---

## 7. 术语补充（回填 `translation-spec.md` §3 用）

本目录 7 份译稿用到、但 `translation-spec.md` §3 表中未列的术语：

| 英文 | 本目录统一译法 | 备注 |
| --- | --- | --- |
| aggregate / aggregate root | 聚合 / 聚合根 | DDD 语境 |
| value object | 值对象 | |
| anti-corruption layer (ACL) | 防腐层（ACL） | 首次出现给全称 |
| domain event | 领域事件 | |
| outbox | 发件箱（outbox） | 正文用「发件箱」，代码/标识符保留 outbox |
| poison message | 毒消息 | 无法被正常处理、需进死信的消息 |
| dead-letter | 死信 | |
| at-least-once / exactly-once | 至少一次 / 恰好一次 | |
| idempotency key | 幂等键 | 与 spec 表「idempotency=幂等」一致 |
| envelope | 信封 | 响应信封 / 事件信封 |
| expand → migrate → contract | 扩展 → 迁移 → 收缩 | 数据库改名三步法 |
| backfill | 回填 | |
| advisory lock | advisory lock | PostgreSQL 专有概念，不译 |
| row-level security | 行级安全 | |
| hop-by-hop headers | 逐跳头 | HTTP 代理语义 |
| impersonation | 代客操作（impersonation） | 客服代租户操作场景 |

<!-- 修订：2026-12-13 初版，AI 初译，待人工校对 -->
