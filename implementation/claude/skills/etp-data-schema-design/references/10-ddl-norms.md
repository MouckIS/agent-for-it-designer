# DDL 规范：命名、类型、约束、注释、字符集、分区、审计字段

> 读者与使用时机：A4 写 `CREATE TABLE` / `ALTER TABLE` 前读；A5 复算 D01/D02/D04/D12 时作为判定表。

## 待补清单

| 待补项 | 影响条款 | 来源 |
| --- | --- | --- |
| 生产库类型与版本（决定方言与在线 DDL 能力） | 2 类型选择、7 分区 | 待 DBA 登记（来源：ART-01 基线） |
| 现有表名前缀的既有约定（是否统一 `etp_`） | 1.1 表命名 | 待 L2 模块文档确认（来源：A3 `table_field_usages`） |
| 审计字段的既有列名与填充封装 | 8 审计字段 | 待 `etp-platform-capability` 的 `capability-index.md` 登记 |

## 1. 命名规范

### 1.1 表

| 规则 | 说明 | 正例 | 反例 |
| --- | --- | --- | --- |
| 全小写 + 下划线，单词间单下划线 | 不接受驼峰、连字符、双下划线 | `etp_related_party_trade` | `EtpRelatedPartyTrade`、`etp_related-party` |
| 前缀 = 子产品前缀 | ETP 统一 `etp_`；中间表 `etp_tmp_`；备份表 `etp_bak_<原表>_<yyyymmdd>` | `etp_tmp_rp_migration_20261204` | `tmp_related_party` |
| 长度 ≤ 32 | 兼容标识符长度限制 | `etp_declaration_batch` | `etp_declaration_batch_detail_history_v2` |
| 名词复数或单数**全库统一** | 不允许同一库两种风格混用；新表跟随既有约定 | 既有若为单数，新表也用 `etp_related_party` | 既有单数却新加 `etp_trades` |
| 不用保留字与业务术语缩写歧义 | `order`/`group`/`desc` 禁用；缩写须在 ART-46 名词表登记 | `etp_trade_detail` | `etp_order`、`etp_rp_dtl_tx` |

### 1.2 字段

| 规则 | 正例 | 反例 |
| --- | --- | --- |
| 全小写 + 下划线 | `declare_status` | `declareStatus` |
| 主键统一 `id` | `id BIGINT` | `pk_id`、`trade_id` 当主键 |
| 外键带 `_id` 后缀 | `tax_subject_id` | `taxSubject` |
| 布尔用 `is_`/`has_` 前缀 + `CHAR(1)` 或 `TINYINT`，全库统一一种 | `is_deleted CHAR(1)` | `deleted_flag TINYINT` 与 `is_delete CHAR(1)` 并存 |
| 时间列 `_at`（时刻）或 `_date`（日期）/`_period`（期次） | `created_at`、`belong_period` | `createTime`、`period2` |
| 金额列 `_amount`，税额 `_tax_amount`，占比 `_ratio` | `trade_amount`、`vat_tax_amount` | `money`、`tax` |
| 枚举列名表达语义而非值域 | `declare_status` | `status1`、`type_a` |
| 不使用 `data`/`info`/`value` 这类无信息量名 | `sync_doc_required` | `data`、`info` |
| 长度 ≤ 30 | `related_party_code` | `related_party_external_sync_document_required_flag` |

### 1.3 索引

| 类型 | 命名 | 例 |
| --- | --- | --- |
| 普通索引 | `idx_<表名去前缀>_<列缩写>` | `idx_related_party_tenant_period` |
| 唯一索引 | `uk_<表名去前缀>_<列缩写>` | `uk_trade_detail_tenant_trade_no` |
| 主键 | 不显式命名，或 `pk_<表名去前缀>` | `pk_trade_detail` |
| 外键索引 | 跟随被引用列 | `idx_trade_detail_subject` |

反例：`index1`、`idx_1`、`IDX_RP`、与列无关的名字。

## 2. 类型选择

| 语义 | 必须用 | 禁止用 | 判定要点 |
| --- | --- | --- | --- |
| 金额 / 税额 | `DECIMAL(20,2)`（精度以 ART-46 声明为准） | `FLOAT`、`DOUBLE`、`REAL`、`MONEY` 现状不一致时需 ADR | D04：类型关键字 + ART-46 精度声明 |
| 占比 / 税率 | `DECIMAL(10,6)` 或按口径声明 | 浮点 | 同上，须写舍入规则 |
| 主键 | `BIGINT`（自增或雪花） | `INT`（增长风险）、`VARCHAR` 业务号当主键 | 每表必须有主键（D02） |
| 业务编号 | `VARCHAR(64)` | `INT` | 编号规则与长度在 ART-46 声明 |
| 时间点 | `DATETIME(3)`（毫秒）全库统一 | `TIMESTAMP`（时区语义）、`VARCHAR` 存时间 | 全库统一，新表跟随既有 |
| 日期 | `DATE` | `VARCHAR(10)` | — |
| 归属期 | `belong_year SMALLINT` + `belong_period VARCHAR(6)`（`YYYYMM`） | 用 `created_at` 推导 | P4 / D05 |
| 枚举 / 状态 | `VARCHAR(32)`（可读）或 `TINYINT`（紧凑），**全库统一一种** | 两种并存且需映射表 | 取值必须进 ART-46 枚举表 |
| 布尔 | `CHAR(1)`（`Y/N`）或 `TINYINT(1)`，全库统一 | 两种并存 | D01 |
| 短文本 | `VARCHAR(n)`，n 按真实上限给，不无脑 255 | `VARCHAR(4000)` 兜底 | 长度与业务约束一致 |
| 大文本 / 报文 | `TEXT`/`MEDIUMTEXT`/`LONGTEXT`，或按库能力用 `JSON` | 大文本放主表热路径 | 大文本必须评估是否拆表（见 `40-index-and-perf.md`） |
| 二进制 / 附件 | 不落库，存对象存储 + 存 `VARCHAR` 路径 | `BLOB` 进业务表 | 需要时给 ADR |

## 3. 主键与唯一约束

| 规则 | 判定 | 失败等级 |
| --- | --- | --- |
| 每张表必须有主键（单列 `id`，不接受复合主键的业务表） | `CREATE TABLE` 中是否有 `PRIMARY KEY` | HIGH（D02） |
| 业务唯一键必须有唯一索引（不是靠应用层判重） | 找出业务唯一标识（单号/编号），检查是否有 `UNIQUE KEY` | HIGH（D02） |
| 唯一索引必须含租户与主体维度，否则跨租户冲突 | `uk` 的列前缀是否包含 `tenant_id`（+ `tax_subject_id` 若同租户内主体间也需唯一） | **BLOCKER**（D03 联动） |
| 软删除表的唯一索引必须把删除标记纳入（避免删除后无法重建同号） | `uk (..., is_deleted)` 或删除标记用时间戳/ID 替代 | MEDIUM |
| 不允许「靠数据库自增推断业务唯一」 | — | MEDIUM |

正例：

```sql
UNIQUE KEY uk_trade_detail_tenant_no (tenant_id, tax_subject_id, trade_no, is_deleted)
```

反例：

```sql
UNIQUE KEY uk_trade_no (trade_no)   -- 跨租户冲突，且软删除后无法重建
```

## 4. 注释必填

| 对象 | 要求 | 判定 |
| --- | --- | --- |
| 表 | `COMMENT='中文业务含义'` 必填 | `CREATE TABLE` 末尾是否有 `COMMENT` |
| 每个字段 | `COMMENT '含义'` 必填，枚举列必须列出取值含义 | 逐列检查；枚举列的注释是否含取值 |
| 索引 | 视库能力给注释；不支持时在 ART-46 表格登记用途 | ART-46 索引表是否每行有「用途」列 |

规则：注释写**业务含义**，不写「字段」「类型」这类废话；金额列注释必须带单位与舍入。

```sql
trade_amount DECIMAL(20,2) NOT NULL DEFAULT 0.00 COMMENT '关联交易金额（元，四舍五入到分）'
```

反例：`trade_amount DECIMAL(20,2) COMMENT '交易金额'`（无单位、无舍入）、`flag CHAR(1) COMMENT '标志'`（未列取值）。

## 5. 字符集与排序规则

| 项 | 要求 |
| --- | --- |
| 库/表/列字符集 | `utf8mb4`（MySQL 族）；新建表必须显式声明或继承库默认且 ART-46 记录 |
| 排序规则 | 跟随库默认并记录；不得新表自造一套 |
| 大小写敏感性 | 业务编号列若依赖大小写，必须显式声明 `_bin`/`_as_cs`，否则说明「不敏感可接受」 |

判定：ART-45 是否有 `DEFAULT CHARSET`（或 ART-46 声明「继承库默认 X」）；不得出现 `utf8`（3 字节）新表。

## 6. 分区

| 规则 | 说明 |
| --- | --- |
| 默认不分区 | 分区是性能手段，不是规范；无量化依据不分区 |
| 允许分区的触发条件 | 单表预估 > 5000 万行 且 查询天然带分区键（通常是 `belong_year`/`tenant_id`） |
| 分区键选择 | 必须进主查询 `WHERE`，否则全分区扫描 |
| 分区 + 唯一索引 | 唯一索引必须包含分区键，否则库会拒绝或退化为不可建 |
| 分区必须写进 ART-46 | 分区键、分区粒度（年/月）、保留策略（归档/删除），与 `21-data-lifecycle.md` 一致 |

判定：ART-45 出现 `PARTITION BY` 时，ART-46 必有分区小节与量化依据；缺则 D07 fail。

## 7. 审计字段（D12）

| 列 | 类型 | 规则 |
| --- | --- | --- |
| `create_by` | `VARCHAR(64)` | 操作人标识（工号/账号），不是姓名 |
| `create_time` | `DATETIME(3)` | 系统录入时 |
| `update_by` | `VARCHAR(64)` | 最近修改人 |
| `update_time` | `DATETIME(3)` | 最近修改时 |
| `del_flag` | `CHAR(1)` | `N` 默认，`Y` 已删；与 `is_deleted` 命名二选一，全库统一 |

要求：

1. 关键业务表（申报、交易明细、关联方）五项齐全；纯配置/字典表可只留 `create_*` 与 `update_*`，但**必须在 ART-46 说明豁免理由**。
2. 填充方式：由统一封装在写路径填充，禁止业务代码逐个 `setCreateBy`（除非封装不可用且有登记）。填充方式写进 ART-46，不给封装入口证据视为未确认。
3. `update_time` 不得用作归属期（P4）。
4. 已申报数据的 `update_*` 字段本身也不应被业务改写（P1）；冲正记录是新增行，其 `create_*` 即冲正留痕。

## 8. 正反例对照总表

| 维度 | 错误做法 | 为什么错 | 正确做法 |
| --- | --- | --- | --- |
| 命名 | `etp_RP_Trade` | 大小写混用，Linux 库表名大小写敏感，迁移即报错 | `etp_related_party_trade` |
| 类型 | `amount FLOAT` | 浮点误差（P3/D04） | `amount DECIMAL(20,2)` |
| 类型 | 时间存 `VARCHAR(19)` | 无法比较与索引，聚合变字符串排序 | `DATETIME(3)` |
| 主键 | 无主键表「反正只 insert」 | 无法定位行，主从复制与在线变更都受影响 | 加 `id BIGINT` 主键 |
| 唯一 | 应用层 `SELECT` 判重 | 并发下必然重复 | `UNIQUE KEY`（含租户/主体） |
| 注释 | 全表无注释 | 半年后无人能判字段语义，A5 无法核对 | 表 + 列注释必填 |
| 字符集 | 新表 `utf8` | 生僻字/emoji 写入失败 | `utf8mb4` |
| 归属 | 只存 `created_at` | 跨期归属错（P4/D05） | `belong_year` + `belong_period` |
| 审计 | 只留 `create_time` | 无法追责（D12） | 五项审计字段 |
| 默认值 | `NOT NULL` 无 `DEFAULT` 加列 | 存量行写入失败（D10） | `DEFAULT` 或先可空后回填 |

## 9. 与 ART-46 的对应

ART-46 必须逐条回应本文件：

| ART-46 章节 | 必须覆盖本文 |
| --- | --- |
| 表清单 | §1.1、§3 |
| 字段级说明 | §1.2、§2、§4 |
| 索引与容量 | §1.3、§6（若分区） |
| 审计与租户维度 | §7、`30-tenant-and-subject.md` |
