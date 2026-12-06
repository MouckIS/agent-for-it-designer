# SQL 模板：建表 / 加字段 / 加索引 / 数据修正 / 回滚

> 读者与使用时机：A4 落 `04-design/schema/*.sql` 时直接套用；A5 判定 D08（脚本可执行性）与 D09（迁移与回滚）时按本文件的骨架逐条核对。

**占位符规则（硬性）**：`${SCHEMA}` 等占位符必须在使用前声明，不许猜。每个 `.sql` 文件头必须列出本文用到的全部占位符及其取值来源；ART-46 必须有「占位符声明」小节，逐条写「占位符 / 含义 / 取值来源 / 是否已确认」。

本文件示例中的表名与列名取自设计文档 §8.1 的示例语境，**仅作语法示范**；实际表名必须以 ART-30 `data_touchpoints[]` 与 `dbx schema describe` 的证据为准，未取证前写「待补（来源：A3 `table_field_usages`）」，不得直接照抄示例表名。

## 待补清单

| 待补项 | 影响条款 | 来源 |
| --- | --- | --- |
| 真实库名 / schema 名 | 全部模板的 `${SCHEMA}` | 待 DBA 提供（来源：ART-01 基线登记） |
| 真实表名与现有列名 | 3、4、5 模板 | 待 A3 提供（来源：`table_field_usages` + `dbx schema describe`） |
| 生产库方言与版本（决定 `ALGORITHM`/`LOCK` 语法） | 2 加字段、3 加索引 | 待 DBA 登记（来源：ART-01 基线） |
| 备份表命名与备份工单流程 | 4 数据修正的回滚 | 待 DBA 确认 |

## 0. 文件头注释块（每个 `.sql` 必备）

```sql
-- ============================================================
-- ART-45 / US-<US-ID> / DESIGN-<NNN> / IMPACT-<NNN>
-- 目标库: ${SCHEMA}      执行顺序: <n> of <m>     预计锁表: <时长或"无锁">
-- 回滚脚本: rollback.sql（或 data-fix-rollback.md：不可回滚 + 人工预案）
-- 占位符声明:
--   ${SCHEMA}  目标 schema      来源: ART-46 §占位符声明 / 待补（来源：DBA 基线）
-- 变更摘要: <一句话，改了什么、为什么>
-- 前置条件: <须先执行的脚本 / 须确认的环境状态>
-- ============================================================
```

缺任一行按 D08 判 fail。`预计锁表` 不得写「应该很快」，必须给量化值或「无锁（新建表）」。

## 1. 建表模板

```sql
-- ============================================================
-- ART-45 / US-2026-011 / DESIGN-003 / IMPACT-005
-- 目标库: ${SCHEMA}   执行顺序: 1 of 2   预计锁表: 无（新建表）
-- 回滚脚本: rollback.sql（DROP TABLE）
-- 占位符声明: ${SCHEMA} 来源: ART-46 §占位符声明（待补：DBA 基线）
-- 变更摘要: 新建关联交易明细表，承载交易行级数据与期次归属
-- 前置条件: 无
-- ============================================================
CREATE TABLE ${SCHEMA}.etp_trade_detail (
  id               BIGINT       NOT NULL AUTO_INCREMENT COMMENT '主键',
  tenant_id        BIGINT       NOT NULL                COMMENT '租户ID',
  tax_subject_id   BIGINT       NOT NULL                COMMENT '纳税主体ID',
  belong_year      SMALLINT     NOT NULL                COMMENT '业务归属年度',
  belong_period    VARCHAR(6)   NOT NULL                COMMENT '业务归属期次 YYYYMM',
  trade_no         VARCHAR(64)  NOT NULL                COMMENT '交易编号',
  party_code       VARCHAR(64)  NOT NULL                COMMENT '关联方编号',
  trade_type       VARCHAR(32)  NOT NULL                COMMENT '交易类型，取值见 ART-46 枚举表',
  trade_amount     DECIMAL(20,2) NOT NULL DEFAULT 0.00  COMMENT '交易金额（元，四舍五入到分）',
  currency_code    CHAR(3)      NOT NULL DEFAULT 'CNY'  COMMENT '币种',
  declare_batch_id VARCHAR(64)      NULL                COMMENT '所属申报批次号，未申报为 NULL',
  is_adjustment    CHAR(1)      NOT NULL DEFAULT 'N'    COMMENT '是否调整数据 Y/N',
  orig_belong_period VARCHAR(6)     NULL                COMMENT '调整数据的原归属期次',
  create_by        VARCHAR(64)  NOT NULL                COMMENT '创建人',
  create_time      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  update_by        VARCHAR(64)      NULL                COMMENT '修改人',
  update_time      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '修改时间',
  del_flag         CHAR(1)      NOT NULL DEFAULT 'N'    COMMENT '删除标记 Y/N',
  PRIMARY KEY (id),
  UNIQUE KEY uk_trade_detail_tenant_no (tenant_id, tax_subject_id, trade_no, del_flag),
  KEY idx_trade_detail_period (tenant_id, tax_subject_id, belong_year, belong_period),
  KEY idx_trade_detail_party (tenant_id, tax_subject_id, party_code, belong_period)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='关联交易明细';
```

对应 `rollback.sql`：

```sql
DROP TABLE ${SCHEMA}.etp_trade_detail;
```

## 2. 加字段模板

```sql
-- ============================================================
-- ART-45 / US-2026-011 / DESIGN-003 / IMPACT-007
-- 目标库: ${SCHEMA}   执行顺序: 1 of 2   预计锁表: <按 11-ddl-migration.md §2 分档填写>
-- 回滚脚本: rollback.sql
-- 占位符声明: ${SCHEMA} 来源: ART-46 §占位符声明（待补：DBA 基线）
-- 变更摘要: 关联方表新增"是否需同期资料"标记，默认 N，兼容存量
-- 前置条件: 无（可空/有默认值，存量行不受影响）
-- ============================================================
ALTER TABLE ${SCHEMA}.etp_related_party
  ADD COLUMN sync_doc_required CHAR(1) NOT NULL DEFAULT 'N' COMMENT '是否需同期资料 Y/N',
  ADD COLUMN sync_doc_version VARCHAR(32) NULL COMMENT '同期资料版本号，未生成时为空';
```

要点：

| 检查 | 要求 |
| --- | --- |
| 存量兼容（D10） | 新列必须 `NULL` 或带 `DEFAULT`；`NOT NULL` 无默认值 = fail |
| 注释（D01/§4） | 每列必须有 `COMMENT` |
| 一次一个 `ALTER` 还是合并 | 同表多个 `ADD COLUMN` 合并为一条（减少一次 DDL 开销），但锁影响要按合并后评估 |
| 大表 | 行数超阈值时不得直接 `ALTER`，改走 `11-ddl-migration.md` 的影子表方案 |

## 3. 加索引模板

```sql
-- ============================================================
-- ART-45 / US-2026-011 / DESIGN-003 / IMPACT-007
-- 目标库: ${SCHEMA}   执行顺序: 2 of 2   预计锁表: <按 11-ddl-migration.md §2 分档填写>
-- 回滚脚本: rollback.sql（DROP INDEX）
-- 占位符声明: ${SCHEMA} 来源: ART-46 §占位符声明（待补：DBA 基线）
-- 变更摘要: 为"按主体+期次查关联方"新增联合索引
-- 前置条件: 已确认无同前缀冗余索引（ART-46 冗余索引表）
-- ============================================================
CREATE INDEX idx_related_party_tenant_period
  ON ${SCHEMA}.etp_related_party (tenant_id, tax_subject_id, belong_period, party_code);
```

加唯一索引的前置（有重复数据时会失败）：

```sql
-- 前置校验：确认无重复（必须为 0 行才可加唯一索引）
SELECT tenant_id, tax_subject_id, party_code, COUNT(*) AS cnt
  FROM ${SCHEMA}.etp_related_party
 WHERE del_flag = 'N'
 GROUP BY tenant_id, tax_subject_id, party_code
HAVING COUNT(*) > 1;
```

要点：索引列序按 `40-index-and-perf.md` R2/R3；必须写「服务哪条查询」；必须先查冗余（见 §2 模板同表已建索引清单）。

## 4. 数据修正模板

```sql
-- ============================================================
-- ART-45 data-fix / US-2026-011 / DESIGN-005 / 修正依据: DEC-004
-- 目标库: ${SCHEMA}   执行顺序: 1 of 1   预计锁表: 行级锁，分批持有
-- 执行人: <待补（来源：执行工单）>   预计影响行数: <由步骤 1 的 COUNT 填入>
-- 回滚: 按备份表 etp_bak_related_party_<yyyymmdd> 恢复（见 data-fix-rollback.md）
-- 占位符声明: ${SCHEMA} 来源: ART-46 §占位符声明（待补：DBA 基线）
-- 变更摘要: 存量关联方同步资料标记为空的行补为 N
-- 前置条件: 已确认无实例读取 sync_doc_required 的空语义
-- ============================================================
-- 1) 前置校验（只读）：确认待修正行数
SELECT COUNT(*) AS affected
  FROM ${SCHEMA}.etp_related_party
 WHERE sync_doc_required IS NULL;

-- 2) 抽样确认（人工核对，不改数据）
SELECT id, tenant_id, tax_subject_id, party_code
  FROM ${SCHEMA}.etp_related_party
 WHERE sync_doc_required IS NULL
 LIMIT 20;

-- 3) 修正（分批 + 幂等 + 可重入，每批 500，按主键游标）
UPDATE ${SCHEMA}.etp_related_party
   SET sync_doc_required = 'N', update_by = 'DBA-FIX-20261204', update_time = NOW(3)
 WHERE id > :lastId
   AND id <= :lastId + 500
   AND sync_doc_required IS NULL
 ORDER BY id
 LIMIT 500;

-- 4) 执行后校验（应为 0）
SELECT COUNT(*) AS remaining
  FROM ${SCHEMA}.etp_related_party
 WHERE sync_doc_required IS NULL;
```

要点：

| 检查 | 要求 |
| --- | --- |
| 已有申报数据的修正 | 不得用本模板！改用冲正（`21-data-lifecycle.md` §3） |
| 前置与后置校验 | 缺任一按 `20-dml-norms.md` N9 判 fail |
| 幂等 | `WHERE ... IS NULL` 天然可重入；重跑命中 0 行 |
| 备份 | 修正前必须建备份表（`CREATE TABLE etp_bak_xxx_yyyymmdd AS SELECT * FROM ...`）或确认 DBA 备份点 |
| 执行人留痕 | 脚本必须能追溯到执行人与工单 |

## 5. 回滚模板

### 5.1 DDL 回滚（严格逆序）

```sql
-- ============================================================
-- ART-45 rollback / US-2026-011 / 逆序回滚
-- 目标库: ${SCHEMA}   前置: 确认无实例使用 idx_related_party_tenant_period 与 sync_doc_*
-- 不可回滚项: 无
-- 占位符声明: ${SCHEMA} 来源: ART-46 §占位符声明
-- ============================================================
-- 对应 schema.sql 第 2 条（后执行先回滚）
ALTER TABLE ${SCHEMA}.etp_related_party DROP INDEX idx_related_party_tenant_period;
-- 对应 schema.sql 第 1 条
ALTER TABLE ${SCHEMA}.etp_related_party
  DROP COLUMN sync_doc_version,
  DROP COLUMN sync_doc_required;
```

### 5.2 数据修正回滚（按备份恢复）

```sql
-- ============================================================
-- ART-45 data-fix-rollback / US-2026-011
-- 方式: 按备份表恢复（不是反向 UPDATE）
-- 前置: 备份表 etp_bak_related_party_<yyyymmdd> 存在且行数一致
-- ============================================================
-- 1) 确认备份表可用
SELECT COUNT(*) AS bak_rows FROM ${SCHEMA}.etp_bak_related_party_20261204;
-- 2) 按主键回写被修正的列（分批）
UPDATE ${SCHEMA}.etp_related_party t
  JOIN ${SCHEMA}.etp_bak_related_party_20261204 b ON b.id = t.id
   SET t.sync_doc_required = b.sync_doc_required,
       t.update_by = 'DBA-ROLLBACK-20261204',
       t.update_time = NOW(3)
 WHERE t.id > :lastId AND t.id <= :lastId + 500
   AND t.update_by = 'DBA-FIX-20261204';
```

### 5.3 不可回滚的写法

`DROP COLUMN`、类型缩窄、已删除数据都属于不可回滚。此时不写 `rollback.sql`，而是写 `data-fix-rollback.md` 或在 ART-46 的「迁移与回滚」小节给出：

| 项 | 必填内容 |
| --- | --- |
| 不可回滚项 | 具体到列/表 |
| 备份点 | 备份表名 / DBA 备份工单号（待补项须标注来源） |
| 恢复步骤 | 编号步骤，含校验 |
| 责任人 | 姓名/角色（待补须标注来源） |
| RTO | 可接受恢复时长 |

同时 `rollback.sql` 里写一行显式声明，避免 C20 机械校验误判：

```sql
-- 本变更含不可回滚项（DROP COLUMN legacy_party_code），回滚方案见 data-fix-rollback.md
```

## 6. 五类模板的检查映射

| 模板 | 主要检查项 |
| --- | --- |
| 0 文件头 | D08（占位符声明、锁表量化） |
| 1 建表 | D01、D02、D03、D04、D05、D12 |
| 2 加字段 | D10（存量兼容）、D01、D08 |
| 3 加索引 | D07、D02（唯一索引含租户） |
| 4 数据修正 | D11、D09、D06（不得用于已申报数据） |
| 5 回滚 | D09、C20 |

## 7. 常见不可执行写法

| 写法 | 为什么不可执行 | 改法 |
| --- | --- | --- |
| `-- 根据实际情况补充字段` | 不是语句 | 列全，未定项写占位 + 待补来源 |
| `${SCHEMA}` 未声明 | 执行即错，D08 fail | 文件头声明 |
| `ALTER TABLE xxx ADD COLUMN IF NOT EXISTS`（方言不支持） | 语法错误 | 按目标库版本写；回滚用 `IF EXISTS` 前先确认方言 |
| 同一文件里 `CREATE INDEX` 在 `ADD COLUMN` 之前，索引却引用新列 | 顺序错 | 按依赖排序，执行顺序字段标注 |
| `DELETE FROM t` 无 `WHERE` | 违 D11 | 加条件或改软删 |
| 用 `NOW()` 与 `CURRENT_TIMESTAMP(3)` 混用 | 精度不一致 | 全文件统一（建议 `NOW(3)`） |
