# 运行时证据的写法与脱敏

读者与使用时机：A3 落 ART-32 `evidence-manifest.yaml`、A5 复核证据真实性、A0 做引用存在性校验时读本文件。它细化 `runtime_proven` 这一类证据的书写格式。

---

## 1. 四类证据的标准写法

| 通道 | 写法 | 示例 |
| --- | --- | --- |
| R1 数据库只读 | `runtime:dbx/<connection>/<sql_hash>@<rowcount>` | `runtime:dbx/etp_dev_readonly/a3f19c2b8e41@3` |
| R2 JVM 运行时实值 | `runtime:logpoint/<类#方法>:<行>@<时间戳>` | `runtime:logpoint/com.acme.etp.ConfigHolder#load:88@2026-12-04T10:12:33+08:00` |
| R3 中间件平台数据 | `runtime:platform/<capability_id>/<key>@<read_at>` | `runtime:platform/HIS-CONFIG-02/decl.gray.enabled@2026-12-04T10:20:00+08:00` |
| R4 可观测数据 | `runtime:trace/<id>` 或 `runtime:sql-audit/<id>` | `runtime:trace/7f3c9a1e5b204d86` |

各段的含义：

- `<connection>`：`dbx connections list` 返回的精确名，不得简写。
- `<sql_hash>`：SQL 规范化（去换行与多余空白、统一小写）后的 `sha256` 前 12 位。用于"这句话查过什么"，不用于内容防伪。
- `<rowcount>`：返回行数（聚合查询为 1）。**它不是"命中数"的替代品**，是"这次查询的结果规模"。
- `<类#方法>:<行>`：logpoint 所在的类全名、方法名与 **1-based 行号**；行号必须是可执行行。
- `<时间戳>`：事件时间，带时区（ISO8601）。不带时区的时间戳无效。
- `<capability_id>`：`capability-index.md` 中的稳定 ID。
- `<key>`：被查询对象的键（配置 key、消费组名、Job 名等）；不得含 PII。
- `<read_at>`：读取时间，带时区。

**位置类证据（`path:line`）仍是主证据**：`runtime:*` 说明"事实是什么"，`path:line` 说明"这段事实对应哪段代码"。两件都要有，缺 `path:line` 的运行时证据不得单独支撑结论。

## 2. 必填字段

每条运行时证据在 `evidence-manifest.yaml` 中至少包含：

| 字段 | 必填 | 取值 | 说明 |
| --- | --- | --- | --- |
| `evidence_id` | 是 | `EVIDENCE-NNN` | 产物内唯一 |
| `channel` | 是 | `R1` / `R2` / `R3` / `R4` | 四通道之一 |
| `evidence_type` | 是 | `runtime_proven` | 运行时证据的类型值 |
| `reference` | 是 | 上表写法 | 必须可解析 |
| `read_at` | 是 | ISO8601 带时区 | 读取/观测时间 |
| `source` | 是 | 连接名 / 类#方法 / `capability_id` + 入口登记号 / trace 或审计 ID | 追溯来源 |
| `masked` | 是 | `true` / `false` | 是否已脱敏；`false` 仅当结果本身不含敏感数据 |
| `confidence` | 是 | `high` / `medium` / `low` | 见 §3 |
| `conclusion` | 是 | 一句话 | 这条证据支持什么结论，不得写成"已确认"这种无宾语的断言 |
| `code_ref` | 是 | `<path>:<line>` | 对应的代码位置（L1/L3 已定位） |
| `environment` | 是 | `dev` / `test` / `staging` / `prod` | 取数环境；**跨环境推断必须在 `conclusion` 里显式说明** |
| `detail` | 否 | 脱敏后的结果摘要 | 见 §4 |

示例：

```yaml
- evidence_id: EVIDENCE-014
  channel: R1
  evidence_type: runtime_proven
  reference: runtime:dbx/etp_dev_readonly/a3f19c2b8e41@3
  read_at: 2026-12-04T10:05:11+08:00
  source: etp_dev_readonly / schema describe decl_config
  masked: true
  confidence: high
  conclusion: 现网 decl_config 表存在 tenant_scope 列且可为空，目标结构新增非空列将破坏存量插入
  code_ref: module-declaration/src/main/java/com/acme/etp/decl/DeclConfig.java:42
  environment: dev
  detail: 共 3 个 key 命中；config_value 已脱敏为 ***（长度 12）
```

## 3. 置信度口径

| confidence | 何时给 | 禁止场景 |
| --- | --- | --- |
| `high` | 直接观测到目标事实（logpoint 命中的值、`schema describe` 的字段、平台返回的开关值），且环境与目标一致、有 `code_ref` | 跨环境推断；只看到间接痕迹 |
| `medium` | 观测到的是旁证（如日志里出现某业务号）或环境不一致但结构一致 | 用于支撑 `BLOCKER` |
| `low` | 只有间接推断，或数据不完整（如只查到部分 key） | **不得单独支撑 `HIGH` 及以上风险** |

置信度与风险等级的联动沿用 `etp-legacy-saas-analysis/references/saas-checklist.md` 的分级表：`heuristic` 与 `low` 不能单独支撑 `HIGH`/`BLOCKER`。

## 4. 脱敏硬要求：不得包含原始 PII 与租户明文

**绝对禁止进入产物、证据摘要、日志片段的内容**：

| 类别 | 举例 | 处理 |
| --- | --- | --- |
| 自然人身份 | 姓名、身份证号、手机号、邮箱、地址 | 替换为 `***` 或哈希前 8 位 |
| 企业/纳税人敏感标识 | 统一社会信用代码全码、银行账号 | 保留前 4 后 4（`9111****1234`）或哈希 |
| 租户/主体明文 | `tenant_id` 原值、纳税主体全称 | 哈希化或序号化（`tenant#3`）；同一产物内映射关系单独存放且不入库 |
| 凭据 | 密码、token、密钥、连接串、证书 | 一律不返回；必要时只写"存在，长度 N" |
| 报文原文 | 税局报文全文、附件内容 | 只写结构与关键字段名，不抄内容 |
| 资金信息 | 交易金额明细与账户对应关系 | 只写量级或区间 |

**哈希化约定**：`sha256(<salt> + <原值>)` 取前 8 位，salt 由项目基线统一提供且不写进公开产物。**不得使用无 salt 的裸哈希**（易被彩虹表反查）。

**租户序号化约定**：本次产物内首次出现的租户记为 `tenant#1`、`tenant#2`……映射表由 A3 保存于 `00-workflow/`（受基线权限保护），**不写进 ART-31/ART-51 等交付文档**。

**`masked: false` 的条件**：结果集本身不含上述任何类别（如 `SELECT COUNT(*)`、结构元数据）。一旦包含，必须 `masked: true` 且给出脱敏方式说明。

## 5. 引用存在性校验（A0 职责）

A0 执行层按设计文档 §4.4 对每条运行时证据做**确定性**校验（允许 `Read`/`git show`，不允许调模型）：

| 证据类型 | 校验什么 | 不通过时 |
| --- | --- | --- |
| `runtime:dbx/...` | 连接名在 ART-01 `R1_dbx.connections` 中；`sql_hash` 与产物附带的 SQL 一致；`rowcount` 与 `detail` 描述的规模不矛盾 | `reference_unverified` |
| `runtime:logpoint/...` | 类#方法在基线 commit 中存在；行号为可执行行（可用 `Read` 核对）；时间戳带时区 | `reference_unverified` |
| `runtime:platform/...` | `capability_id` 在 `capability-index.md` 存在且 `active`；`/` 后的入口在 `platform-query.md` 已登记 | `reference_unverified`（视为通道未登记） |
| `runtime:trace/...`、`runtime:sql-audit/...` | ID 格式合法；入口已登记；`masked: true` | `reference_unverified` |
| 全部 | `code_ref` 的 `path:line` 真实存在 | `reference_unverified` |

被标 `reference_unverified` 的证据**不得进入 A3/A5 的结论链**（阻断该证据，而不是阻断整个产物）。

## 6. 常见写法错误

| 错误 | 问题 | 改法 |
| --- | --- | --- |
| `runtime:dbx/查配置表` | 不可解析 | 用连接名 + `sql_hash` + `rowcount` |
| `runtime:logpoint/ConfigHolder:88` | 缺方法、缺时区 | `.../com.acme.X#load:88@<ISO8601>` |
| `runtime:platform/config/开关` | `capability_id` 不存在 | 用 `HIS-CONFIG-02` 并写 key |
| `runtime:dbx/.../5` 但 `detail` 写"全表" | 数字与描述矛盾 | 二者必须一致 |
| 只有 `runtime:*` 没有 `code_ref` | 无法定位代码 | 补 `path:line` |
| `conclusion: 已确认无影响` | 不是可核对的结论 | 写"在<范围>下未观测到 X，缺 Y 数据" |
| 证据里出现 `tenant_id=91320000XXXX` | 租户明文 | 序号化 `tenant#3` |
| 抄了整段异常堆栈含请求参数 | 可能含 PII | 只写异常类型 + 关键帧 |
