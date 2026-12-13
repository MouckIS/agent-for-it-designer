---
name: etp-runtime-evidence
description: 运行时证据四通道（R1 数据库只读 dbx、R2 JVM 实值 ij-debugger、R3 中间件平台数据、R4 可观测数据）的启用判定、调用模板、授权红线与证据写法。A3 影响分析、A5 独立复核取运行时事实时必须读取。
---

# 运行时证据四通道

读者与使用时机：A3 需要回答"配置实际值/分支是否走到/调用是否发生/表结构真实形态"，或 A5 要独立复核这些事实时读本技能。本技能只做**通道声明、调用模板与证据格式**，不重复 `dbx`、`ij-debugger`、`ide-index-mcp` 三个底层技能的用法细节。

## 1. 四通道总览

| 通道 | 工具 | 能回答的问题 | 证据写法 |
| --- | --- | --- | --- |
| **R1 数据库只读查询** | `dbx` CLI（`dbx connections list` / `dbx schema describe` / `dbx query --limit --timeout --json`） | 配置表实际值、字典表、开关表、历史数据的真实形态、表结构真实 DDL | `runtime:dbx/<connection>/<sql_hash>@<rowcount>` |
| **R2 JVM 运行时实值** | `ij-debugger`（非挂起 logpoint、`xdebug_set_breakpoints`、`xdebug_get_stack`、`xdebug_get_frame_values`） | 某配置项实际取到什么值、某分支是否走到、某调用是否真的发生、调用顺序 | `runtime:logpoint/<类#方法>:<行>@<时间戳>` |
| **R3 中间件平台数据** | `etp-platform-capability` 声明的平台查询入口（配置中心、注册中心、MQ 控制台、调度平台） | 配置中心实际下发值（含租户级覆盖）、注册实例、MQ 订阅关系与堆积、Job 注册与启用状态 | `runtime:platform/<capability_id>/<key>@<read_at>` |
| **R4 可观测数据** | 链路追踪、SQL 审计、API 访问日志（若团队提供查询入口） | 线上真实调用路径、耗时、异常、慢 SQL、访问方 | `runtime:trace/<trace_id>` 或 `runtime:sql-audit/<id>` |

**入口登记是硬前提**：

- R1 需 `dbx` 连接在 `dbx connections list` 中可见；连接名写进 ART-01 `runtime_channels.R1_dbx.connections`。
- R2 需 IntelliJ 中项目可调试（见 `ij-debugger` 的 Activation Gate）。
- **R3/R4 的每个平台入口必须在 `etp-platform-capability/references/capability-index.md` 中拥有 `capability_id`，并在 `references/platform-query.md` 登记 `access_mode` 与权限要求。未登记即视为不可用，不得即席"试试能不能查"。**

## 2. 通道启用的确定性判定（不由模型判断）

触点命中即必须启用，判定者是 **A0**（按 `change_tier` 与检查项命中表）：

| 触发条件 | 必须启用的通道 | 判定者 |
| --- | --- | --- |
| 触点命中 `S09`（配置中心 / Feature Flag / 条件装配） | 至少 R3；若配置值影响分支且 R3 无入口，则 R2 | A0 |
| 触点命中 `S06`（DB Schema 与批量数据） | R1（`schema describe` 现网结构 + 目标结构比对） | A0 |
| 触点命中 `S05`（MQ 契约与顺序性） | R3（订阅关系与消费组）；无法获得则 `needs_runtime_confirm` | A0 |
| 触点命中 `S08`（特殊租户与兼容开关） | R1 或 R2 | A0 |
| 触点命中 `S11`（反射与动态 SQL 盲区） | R2 或 R4 | A0 |
| 证据只能由人给出（业务口径、历史决策） | 无工具通道 → 转 G1/G2/G3 人工确认 | 门禁 |

模型**无权**自行判定"这个触点不用查"。A3/A5 若认为触发表判定有误，只能提 `ISSUE` 交 A0/G 门禁，不得跳过。

## 3. 通道不可用时的三步处置

1. **进入 `WAITING_RUNTIME_EVIDENCE`**，写 `blocked_reasons[]`，SLA 1 个工作日。
2. **超时后**：若无 `BLOCKER` 命中，允许打 `needs_runtime_confirm` 继续，并在 ART-30 `open_confirmations[]` 登记，G3 前必须由人工关闭或显式接受。
3. **若有 `BLOCKER` 命中**（资金/权限/租户隔离），转 `BLOCKED`，**不得**以"暂未确认"放过。

降级不是失败，但必须留痕：ART-01 `runtime_channels.R3_platform.available=false` 时，产物必须写明 `reason`，不得静默省略该通道。

## 4. 授权红线

| 红线 | 具体要求 |
| --- | --- |
| **`dbx` 只读** | 不加 `--allow-writes`；不加 `--allow-dangerous-sql`。只加 `--allow-writes` 而不获用户对该确切操作的批准即为违规。**本工作流禁止任何写操作**：即使获批准也不执行 DDL/DML。 |
| **不得换客户端绕过** | DBX 返回 `SQL_BLOCKED`、生产限制或只读错误时，不得用其它数据库客户端、驱动、桌面工具或 shell 重定向绕过。 |
| **不进密码与密文** | 不输出连接密码、token、加密载荷；`dbx connections list` 本身不含密文，不要另行索取。 |
| **`logpoint` 无副作用** | `logExpression` 与 `condition` 只允许无副作用读取（字段/局部变量/参数/非变更 getter/算术/`toString()`）。禁止改状态、IO、推进迭代器、触发有副作用懒加载。要改变状态必须人工明确授权并接受行为可能变化——**本工作流不授权**。 |
| **收尾必须清理** | 删除 agent 断点（`xdebug_remove_breakpoints` 带 `owner: agent`），恢复被改动的 user 断点基线；不再需要的会话 `xdebug_control_session --action STOP`。 |
| **不落原始 PII / 租户明文** | 见 `references/evidence-format.md` §4。 |

## 5. 按需读的 reference

| 我需要什么 | 读哪个 |
| --- | --- |
| 常用只读查询模板（列连接、describe、配置表、字典表、开关表、结构比对、验证命中行数） | `references/dbx-queries.md` |
| logpoint 场景配方（配置取值 / 分支可达 / 调用是否发生及顺序 / 租户分支走向） | `references/logpoint-recipes.md` |
| R3/R4 入口登记表模板与"未登记即不可用"的判定 | `references/platform-query.md` |
| 四类证据的写法、必填字段、脱敏要求 | `references/evidence-format.md` |

## 6. 与其它技能的边界

| 需要什么 | 去哪 | 不要在这里做 |
| --- | --- | --- |
| 某能力是哪个 `capability_id`、是否绕过封装 | `etp-platform-capability` | 不要在本技能里重定义能力目录 |
| 定位代码位置、找引用/实现/调用链 | `etp-code-graph-query`（L1 语义层） | 不要用 R2 代替静态定位 |
| `dbx` 完整命令表、执行模式、失败码 | `Skills/dbx/references/commands.md`、`safety.md` | 不要在此抄命令全表 |
| `xdebug_*` 工具的完整参数、会话绑定、断点归属 | `Skills/ij-debugger/SKILL.md` | 不要在此重复参数表 |
| 证据类型总表与置信度 | `etp-code-graph-query` §4 与 `etp-legacy-saas-analysis/references/evidence-rules.md` | 本技能只细化 `runtime_proven` |

## 7. A5 独立复核的额外要求

A5 取运行时证据时必须满足独立检索预算（设计文档 §7.6「A5 独立评审」）：`dbx` 只读 ≥1 次（若 R1 可用）、`ij-debugger` logpoint ≥1 次（若 R2 可用）。检索清单、检索词、命中结果写进 ART-50 `independent_verification.findings[]`，**不得复用 A3 的检索结果**。

A5 复核 R3/R4 证据时，第一步是核对该 `capability_id` 是否在 `platform-query.md` 已登记；未登记的证据直接判 `reference_unverified`，不得采信。
