# R1 只读查询模板（`dbx`）

读者与使用时机：A3/A5 需要取数据库侧的运行时事实（配置表实际值、字典、开关、表结构、命中行数）时读本文件。命令形态来自 `Skills/dbx/references/commands.md`；安全边界来自 `Skills/dbx/references/safety.md`，本文只给可直接套用的模板。

---

## 0. 三条总则

1. **默认只读，本工作流禁止写**。`dbx` 查询默认只读；`--allow-writes` 与 `--allow-dangerous-sql` 一律不加。**本工作流任何情况下不执行 DDL/DML**——写操作即使获得用户对确切语句的明确批准，也不在本工作流范围内，应移交研发/DB 变更流程。
2. **必带行数上限与超时**。探索性查询固定 `--limit 50 --timeout 10s`；结构化校验最多 `--limit 200`。无上限的查询视为违规。
3. **`SQL_BLOCKED` 不绕过**。被安全门拒绝时，说明哪道门拒绝，改为更窄的只读查询或转 R3/R4，绝不换客户端、换驱动、改语句形态规避分类。

`sql_hash` 的算法：把 SQL 去掉换行与多余空白、统一小写后取 `sha256` 前 12 位。它是"这句话查过什么"的稳定指纹，用于证据引用与重复核对。

---

## 1. 模板清单

### T1 列出可用连接

| 项 | 内容 |
| --- | --- |
| 命令 | `dbx connections list --json` |
| 入参 | 无 |
| 期望输出 | 连接名列表（不含密码/密文）。ETP 只读连接名需与 ART-01 `runtime_channels.R1_dbx.connections` 一致 |
| 行数上限 | 不适用（连接数） |
| 失败处理 | `CONNECTION_NOT_FOUND` → 用精确返回名；`DBX_NOT_RUNNING` → `dbx capabilities --json` 判断是否需要 Desktop |

**用途**：确认"有没有可用的只读连接"，这是 R1 是否可用的第一判据。连接名必须照抄返回值，不得自行拼写。

### T2 查看表结构（现网 DDL）

| 项 | 内容 |
| --- | --- |
| 命令 | `dbx schema describe <connection> <table> --json`（跨 schema 时加 `--schema <schema> --database <database>`） |
| 入参 | 连接名、表名；可选 schema/database |
| 期望输出 | 字段名、类型、长度、是否可空、默认值、注释、索引/主键信息 |
| 行数上限 | 不适用（元数据），单表字段数以 200 为界；超出说明表设计异常，记入 `ISSUE` |
| 用途 | `S06` 触点的"现网结构 + 目标结构比对"证据 |

**比对方法**：把 `schema describe` 结果与 ART-45 `schema.sql` 的目标结构逐列比对，重点看：字段类型/长度是否兼容、是否新增非空无默认列、索引是否覆盖新查询条件、字符集/排序规则是否一致。差异逐条写进 ART-31。

### T3 查配置表

| 项 | 内容 |
| --- | --- |
| 命令 | `dbx query <connection> "SELECT id, config_key, config_value, tenant_id, status, update_time FROM <config_table> WHERE config_key IN ('<k1>','<k2>') AND tenant_id = '<tenant_id_value>'" --limit 50 --timeout 10s --json` |
| 入参 | 连接、表名、精确 key 列表、（若表有租户列）租户条件。**`dbx query` 接收的是整条 SQL 字符串，不提供绑定参数语法**：值以字面量内联，`<...>` 是占位符，执行前替换成真实值 |
| 期望输出 | 每个 key 的实际值、生效租户、状态、更新时间 |
| 行数上限 | 50；key 数 >20 时分批 |
| 用途 | `S09`/`S08` 触点：配置实际值、租户级覆盖 |

**纪律**：
- 必须列显式字段，不用 `SELECT *`（避免带出整行敏感列）。
- 必须带 key 精确匹配，不用 `LIKE '%...%'` 做探索——那是全表扫描。
- `config_value` 若含 token/密钥/连接串，**证据里只写"已脱敏，长度 N"**，不得原样抄进产物。

### T4 查字典表

| 项 | 内容 |
| --- | --- |
| 命令 | `dbx query <connection> "SELECT dict_type, dict_code, dict_label, status FROM <dict_table> WHERE dict_type = '<dict_type_value>' ORDER BY sort_no" --limit 200 --timeout 10s --json` |
| 入参 | 连接、字典类型（一个类型一批） |
| 期望输出 | 码值、标签、启用状态、排序 |
| 行数上限 | 200；单类型超 200 条需收窄或加 `status='ENABLED'` |
| 用途 | 枚举含义、状态机取值、报文码值映射的证据 |

**注意**：字典表只证明"码值存在"，**不证明业务代码用了它**。代码侧命中仍需 L1/L3 证据。

### T5 查开关表

| 项 | 内容 |
| --- | --- |
| 命令 | `dbx query <connection> "SELECT switch_code, switch_value, scope_type, scope_value, enabled, update_time FROM <switch_table> WHERE switch_code IN ('<s1>','<s2>')" --limit 50 --timeout 10s --json` |
| 入参 | 连接、开关编码、可选作用域（租户/主体/期间） |
| 期望输出 | 开关值、作用域、启用状态、最后变更时间 |
| 行数上限 | 50 |
| 用途 | `S08`（历史开关）、B5（租户差异）、B6（Job 启用状态） |

**判定要点**：开关表存在 ≠ 开关生效。必须同时确认①代码是否读这个开关（L1/L3）②是否有缓存（→ HIS-CACHE-01 的 TTL 会影响生效延迟）。两者缺一，标 `needs_runtime_confirm`。

### T6 表结构比对（现网 vs 目标）

| 项 | 内容 |
| --- | --- |
| 命令 | 对每张变更表：`dbx schema describe <connection> <table> --json`（现网）→ 与 ART-45 `schema.sql`（目标）做人工/脚本比对 |
| 入参 | 连接、表清单（一次一张，避免大响应） |
| 期望输出 | 列级差异表：列名、现网类型、目标类型、兼容性结论、需要的迁移动作 |
| 行数上限 | 单表一页；变更表数 >10 时分批并在产物里给清单 |
| 用途 | `S06`、`D01–D12`（A4 自检 / A5 独立复算） |

**不允许的做法**：用 `information_schema` 手写查询代替 `schema describe`（等价但更易漏索引与注释信息，且绕过 DBX 的元数据封装）。

### T7 验证某条 SQL 的 WHERE 是否命中预期行数

| 项 | 内容 |
| --- | --- |
| 命令 | `dbx query <connection> "SELECT COUNT(*) AS cnt FROM <table> WHERE <predicate>" --limit 1 --timeout 10s --json` |
| 入参 | 连接、与业务 SQL 相同的 WHERE 谓词（参数用真实值，或 `EXPLAIN` 形态的占位值） |
| 期望输出 | 命中行数；与设计预期（0 行 / 少量行 / 全量行）比对 |
| 行数上限 | 1（聚合结果） |
| 用途 | 验证迁移脚本的影响面、验证回填范围、验证唯一约束是否会冲突（`GROUP BY ... HAVING COUNT(*)>1`） |

**纪律**：
- 只查 `COUNT(*)` 或按分组计数，不拉明细行。
- 谓词必须与生产 SQL **完全一致**（含租户条件）；不一致的计数不能作为证据。
- 深分页/全表扫描类 SQL 只验证谓词命中，不验证性能；性能结论需要 `EXPLAIN` 或 R4 慢 SQL。

### T8 查历史数据形态（用于兼容性评估）

| 项 | 内容 |
| --- | --- |
| 命令 | `dbx query <connection> "SELECT <status_col>, COUNT(*) AS cnt FROM <table> WHERE <range_predicate> GROUP BY <status_col> ORDER BY cnt DESC" --limit 50 --timeout 10s --json` |
| 入参 | 连接、状态列、时间范围（必须有界） |
| 期望输出 | 状态分布；用于判断"旧状态是否还存在"、"是否需要兼容分支" |
| 行数上限 | 50 |
| 用途 | 存量行为兼容（`etp-legacy-saas-analysis` §2） |

---

## 2. 模板通用约束

| 约束 | 说明 |
| --- | --- |
| 显式列 | 禁止 `SELECT *`；不确定列时先跑 T2 |
| 有界谓词 | 必须有等值/范围谓词；范围必须有界，禁止无谓词全表 |
| 行数上限 | 探索 50 / 结构校验 200 / 聚合 1–50；超限即收窄 |
| 超时 | 固定 `--timeout 10s`；若超时说明查询不适配现网数据量，记 `ISSUE` 并改为更窄的查询 |
| 不做写 | 不加 `--allow-writes`、不加 `--allow-dangerous-sql`；DDL/DML 一律移交研发流程 |
| 字面量内联 | 值以字面量写进 SQL（无绑定参数）。租户/主体等敏感值执行时内联，**但证据里必须脱敏**，不得把真实值抄进 `detail` |
| 不读敏感列 | 密码、token、证件号、银行账号类列不进入结果集；必须确认时只查是否存在（`COUNT(*) WHERE col IS NOT NULL`） |
| 不进证据的原文 | 结果摘要要脱敏（见 `evidence-format.md` §4） |

## 3. 失败与降级

| 现象 | 处置 |
| --- | --- |
| `CONNECTION_NOT_FOUND` | 用 T1 的精确返回名重试；仍无则 R1 不可用 |
| `SQL_BLOCKED` | 说明被哪道安全门拒绝；改为更窄的只读查询，或用 R3/R4 替代；**不得换客户端** |
| `DBX_NOT_RUNNING` | `dbx capabilities --json` 判断该操作是否需要 Desktop；需要则由用户启动 |
| 只读连接报写错误 | 正常（连接是只读的）；不要试图提权 |
| 查询超时 | 收窄谓词/加索引提示（仅查询侧）；仍超时 → `needs_runtime_confirm` |
| 环境诊断异常 | `dbx doctor --json`，报告返回错误，处理原因后再重试 |
