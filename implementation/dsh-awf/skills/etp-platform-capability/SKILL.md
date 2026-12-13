---
name: etp-platform-capability
description: HIS 平台能力目录（Jalor/HIS 中间件封装）与"某能力被使用/是否绕过封装"的判定规范。A3 判定能力使用、A4 做复用判定、A5 独立复核前必须读取。
---

# HIS 平台能力目录

读者与使用时机：A3 影响分析要回答"这次改动碰了哪种中间件能力"、A4 要回答"能否复用平台封装"、A5 要独立复核"有没有绕过封装"时读本技能。本技能只做**能力识别与复用判定**，不负责定位具体代码位置。

## 1. 这个技能解决什么问题

HIS 平台把注册中心、配置中心、MQ、缓存、调度、网关鉴权、数据访问、可观测性都做了统一封装。Agent 若不知道封装入口，会犯两类错，而且两类都不容易被评审发现：

| 错误 | 表现 | 后果 |
| --- | --- | --- |
| **绕过封装直连中间件** | 自己 `new` Producer、自建缓存客户端、自己解析令牌 | A4 设计违规（CE-08 平台封装被绕过），线上出系统性故障 |
| **把框架行为当业务逻辑** | 把 Jalor 拦截器统一加的租户条件读成"业务代码里查了租户" | A3 影响误判，B10 盲区 |

本技能的产出是**可复核的能力使用清单**，不是"用了某某中间件"这类断言。

## 2. 何时用 / 何时不用

| 场景 | 用不用 | 说明 |
| --- | --- | --- |
| A3 判定"某能力被使用" | **用** | 必须给出封装入口证据，不能只写"用了 MQ" |
| A4 复用判定 | **用** | 逐条比对 `constraints[]`；违反即产出 ADR + `framework_deviations[]` |
| A5 独立复核 | **用** | 用 `detect_keywords[]` 独立检索，核对 A3 漏项 |
| A0 建基线 | **用** | `platform_capabilities` 项取自 `capability-index.md` 的 `version`/`content_hash` |
| 查某方法定义、找调用方、找实现 | **不用** | 那是 `etp-code-graph-query` 的三级检索阶梯 |
| 查现网配置真实值、表结构真实 DDL | **不用** | 那是 `etp-runtime-evidence` 的 R1/R3 通道 |
| 写 MQ/接口规范细节 | **不用** | 指向 `etp-api-mq-design`；本技能只判"识别与是否绕过" |

## 3. 输入

| 输入 | 来源 | 缺了怎么办 |
| --- | --- | --- |
| 触点清单（`S01–S15`） | ART-30 | 先补触点，再做能力判定 |
| 代码基线 commit | ART-01 `repository.base_commit` | 不得用当前 HEAD 猜 |
| 能力目录版本 | ART-01 `platform_capabilities` | 缺则 `evidence_gap`，并阻断 A4 复用判定 |
| 模块范围 | ART-21 / ART-01 `applicable_modules` | 只判范围内模块 |

## 4. 输出

产物中写 `platform_capability_usage[]`，每条：

```yaml
platform_capability_usage:
  - capability_id: HIS-MQ-01          # 必须存在于 capability-index.md
    entry_point: <类/注解/配置前缀>    # 未核实写 待补
    evidence: "ide:...@path:line"     # 或 path:line / graph:<node-id>
    bypassed: false                   # true = 直接用中间件原生 API
    bypass_evidence: null             # bypassed=true 时必填
    constraints_violated: []          # 违反的 constraints 条目
    source_grade: docs | starter_source | existing_impl   # 来源等级，判定见 capability-index.md §1.4
    confidence: high | medium | low
```

`bypassed` 的两种处理：

- `bypassed: true` 且是**本次设计**引入 → CE-08，必须 ADR + `framework_deviations[]` + G3 `waiver_ref`；
- `bypassed: true` 且是**现存代码** → 单独登记（它不是本次改动，但会改变风险等级），不得静默并入影响点。

## 5. 查询路由表

先读 `references/capability-index.md` 找到 `capability_id`，再按域读对应的 reference：

| 我要查什么 | 读哪个 reference |
| --- | --- |
| MQ：生产/消费/事务消息/顺序/重试/死信 | `references/mq.md` |
| 缓存：Key 规范、序列化、失效、多租户前缀、多级缓存 | `references/cache.md` |
| 配置：命名空间、默认值、动态刷新、开关灰度、租户级覆盖 | `references/config.md` |
| 调度：注册方式、分片、幂等、补偿、启用状态在库 | `references/scheduler.md` |
| 网关与鉴权：令牌、权限点、租户上下文注入、路由限流 | `references/gateway-auth.md` |
| 数据访问：事务边界、分页、批量、审计字段、对象存储 | `references/storage.md` |
| 可观测性：日志字段、MDC/traceId、指标、告警、审计 | `references/observability.md` |
| 能力全表、待补清单、条目状态、R3/R4 登记前提 | `references/capability-index.md` |

## 6. 使用规则（设计文档 §8.3 四条，逐条落地）

1. **A3 判定"某能力被使用"必须给出封装入口证据**（`file:line` 或 `graph:<node>`），不能只写"用了 MQ"。合格形态见 `capability-index.md` §1.2；不合格即视为未证据化，A5 可判 `ISSUE`。
2. **A4 若设计的方案绕过封装入口**，必须同时产出 ADR 并在 ART-40 `framework_deviations[]` 登记，由 G3 架构师签 `waiver_ref`（设计文档 §9.4）。没有 `waiver_ref` 的偏差是 CE-08 阻断项。
3. **A5 评审时用 `detect_keywords[]` 独立检索一次**，核对 A3 是否漏了同能力的其它用法。这是 A5 独立性的具体落法之一；检索词与命中必须落 `path:line`。
4. **能力目录本身纳入分析基线**（`platform_capabilities` 项），版本变化触发定向重跑（设计文档 §10.3）。目录 `content_hash` 与磁盘不一致时，A0 不得推进。

## 7. 硬性纪律

1. **不编造入口**。`capability-index.md` 中 `entry_point`/`module`/`constraints` 为 `待补` 的条目，只能作检索线索，不得作为"已复用/未复用"的依据；此时写 `needs_runtime_confirm`。
2. **关键词是检索建议，不是 API 事实**。`detect_keywords[]` 用于第一轮试探；确认入口必须复核到 `path:line` 并标 `source_grade`（三值定义见 `capability-index.md` §1.4，`existing_impl` 不得当推荐做法）。
3. **区分"平台做的"和"业务做的"**。框架行为（如统一租户条件、统一鉴权）不写在业务代码里，不要算成业务逻辑；也不要因为业务代码没写就断言"没做隔离"。
4. **只判能力，不写实现**。本技能不产出设计方案、不改代码；A4 的复用结论由 A4 自己写进 ART-40。
5. **来源时效优先**。HIS 官方文档 > 二方包源码（基线 commit）> 本产品既有实现（"现状如此，非推荐做法"）> 工单复盘（只作 `trap`）> 口述（转 `human:<decision-id>`）。

## 8. 与其它技能/文档的交叉引用

| 需要什么 | 去哪 |
| --- | --- |
| 定位入口符号、找引用、找实现、调用链 | `etp-code-graph-query`（L1 `intellij-index` MCP） |
| 现网配置真实值、表结构、开关状态 | `etp-runtime-evidence`（R1 `dbx` / R2 `ij-debugger` / R3 平台 / R4 可观测） |
| MQ 规范细节（topic 命名、消息体、幂等、重试策略） | `etp-api-mq-design/references/20-mq-norms.md` |
| R3/R4 平台入口登记 | `etp-runtime-evidence/references/platform-query.md` |
| 多租户与 SaaS 专项检查 | `etp-legacy-saas-analysis` |
| 证据类型与置信度 | `etp-code-graph-query` §4、`etp-legacy-saas-analysis/references/evidence-rules.md` |

**边界**：`mq.md` 与 `config.md` 只写"如何识别、是否绕过封装"；规范细节（消息体字段、topic 命名、配置命名空间约定）指向 `etp-api-mq-design` 与 `etp-runtime-evidence/references/platform-query.md`，不在此重复。
