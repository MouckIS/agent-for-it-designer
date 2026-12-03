# ETP 领域正反例：关联方 / 交易明细 / 申报批次

> 读者与使用时机：A4 设计时对照取形；A5 判 fail 时引用作为「本系统里这类错长什么样」的样例。本文件的表名与列名为语法示范，实际以 ART-30 证据为准。

每组固定三段：**错误做法 / 为什么错 / 正确做法**，并标注联动的检查项。

## 待补清单

| 待补项 | 影响条款 | 来源 |
| --- | --- | --- |
| 关联方表现有字段清单 | 例 1 | 待 A3 提供（来源：`dbx schema describe`） |
| 交易明细表是否已存在及现有粒度 | 例 2 | 待 A3 提供（来源：`table_field_usages`） |
| 申报批次表的真实状态枚举 | 例 3 | 待 L2 `etp-declaration` 登记 |

## 例 1：关联方表加字段（「是否需同期资料」标记）

### 1.1 错误做法

```sql
-- 一次性加两个 NOT NULL 无默认值列，并顺手把"是否需同期资料"塞进备注字段
ALTER TABLE ${SCHEMA}.etp_related_party
  ADD COLUMN sync_doc_required CHAR(1) NOT NULL COMMENT '是否需同期资料',
  ADD COLUMN party_name VARCHAR(255) COMMENT '关联方名称';

-- 查询时靠备注推断
SELECT id, party_name, remark
  FROM ${SCHEMA}.etp_related_party
 WHERE remark LIKE '%需同期资料%';

-- 存量数据"补一下"
UPDATE ${SCHEMA}.etp_related_party SET sync_doc_required = 'N';
```

### 1.2 为什么错

| 问题 | 违反 | 后果 |
| --- | --- | --- |
| `NOT NULL` 无 `DEFAULT` 加列 | D10 / P5 | 存量行在严格模式下写入/加列失败；即使成功，旧代码插入也会报错 |
| 语义靠 `remark` 文本匹配推断 | D01、D05 | 无法索引、无法统计，文本变体即漏数；改文案就改变业务口径 |
| 无 `WHERE` 的 `UPDATE` | D11（BLOCKER） | 全表重写，锁表 + 误伤；且把「未知」覆写成「N」丢失信息 |
| 无回滚脚本 | D09 / C20 | 上线失败无法回退 |
| 无注释说明取值 | D01 | `Y/N` 之外的脏值无人能判 |

### 1.3 正确做法

```sql
-- schema.sql（文件头见 50-sql-template.md §0）
ALTER TABLE ${SCHEMA}.etp_related_party
  ADD COLUMN sync_doc_required CHAR(1) NOT NULL DEFAULT 'N' COMMENT '是否需同期资料 Y/N',
  ADD COLUMN sync_doc_required_src VARCHAR(32) NULL COMMENT '该标记的来源，取值见 ART-46 枚举表';
```

```sql
-- data-fix.sql：只对"需要标为 Y"的行做定向修正，分批 + 幂等
UPDATE ${SCHEMA}.etp_related_party
   SET sync_doc_required = 'Y', sync_doc_required_src = 'MIGRATION-20261204',
       update_by = :operator, update_time = NOW(3)
 WHERE id > :lastId AND id <= :lastId + 500
   AND del_flag = 'N'
   AND sync_doc_required = 'N'
   AND party_code IN (:confirmedPartyCodes);   -- 名单来自 DEC 或业务确认单
```

```sql
-- rollback.sql（逆序）
ALTER TABLE ${SCHEMA}.etp_related_party
  DROP COLUMN sync_doc_required_src,
  DROP COLUMN sync_doc_required;
```

ART-46 需补：字段表（含 `Y/N` 取值含义与来源枚举）、存量行的默认语义说明（`N` 是否等价于「未评估」——若不等价，必须区分 `N` 与 `NULL`，不能靠默认值兜底）、索引（是否需要按该列筛选）。

联动检查项：D01、D08、D09、D10、D11。

## 例 2：交易明细新建表（+ 申报批次关联）

### 2.1 错误做法

```sql
CREATE TABLE ${SCHEMA}.etp_trade_detail (
  id BIGINT PRIMARY KEY,
  trade_no VARCHAR(64),
  party_name VARCHAR(255),
  amount DOUBLE,                                  -- 金额用浮点
  trade_date VARCHAR(19),                         -- 时间存字符串
  declare_month VARCHAR(6),                       -- 语义含糊，且只到月
  remark TEXT,
  KEY idx_trade_no (trade_no)                     -- 无租户前缀的唯一/普通索引
);
```

### 2.2 为什么错

| 问题 | 违反 | 后果 |
| --- | --- | --- |
| `amount DOUBLE` | D04 / P3（BLOCKER） | 明细合计与申报表差几分到几元，稽查对不上账 |
| 无 `tenant_id` / `tax_subject_id` | D03 / P2（BLOCKER） | 串租户；集团报表无法按主体出数 |
| `trade_date VARCHAR(19)` | D01、D07 | 无法范围查询与索引，跨年比较变字符串比较 |
| `declare_month` 语义含糊 | D05 / P4 | 「交易发生月」还是「录入月」无法判定，跨年错期 |
| 索引无租户前缀 | D03、D07 | 跨租户扫描 + 越权读风险 |
| 无审计字段 | D12 | 无法追责 |
| `remark TEXT` 承载业务语义 | D01 | 见例 1 |
| 无注释、无字符集 | D01 | 维护与迁移风险 |

### 2.3 正确做法

```sql
CREATE TABLE ${SCHEMA}.etp_trade_detail (
  id                BIGINT        NOT NULL AUTO_INCREMENT COMMENT '主键',
  tenant_id         BIGINT        NOT NULL COMMENT '租户ID',
  tax_subject_id    BIGINT        NOT NULL COMMENT '纳税主体ID',
  belong_year       SMALLINT      NOT NULL COMMENT '业务归属年度',
  belong_period     VARCHAR(6)    NOT NULL COMMENT '业务归属期次 YYYYMM',
  trade_no          VARCHAR(64)   NOT NULL COMMENT '交易编号',
  party_code        VARCHAR(64)   NOT NULL COMMENT '关联方编号（关联方主键或业务码）',
  trade_type        VARCHAR(32)   NOT NULL COMMENT '交易类型，取值见 ART-46 枚举表',
  trade_amount      DECIMAL(20,2) NOT NULL DEFAULT 0.00 COMMENT '交易金额（元，四舍五入到分）',
  currency_code     CHAR(3)       NOT NULL DEFAULT 'CNY' COMMENT '币种',
  trade_occurred_at DATETIME(3)   NOT NULL COMMENT '交易实际发生时刻（业务事实）',
  declare_batch_id  VARCHAR(64)       NULL COMMENT '所属申报批次号，未申报为 NULL',
  is_adjustment     CHAR(1)       NOT NULL DEFAULT 'N' COMMENT '是否调整数据 Y/N',
  orig_belong_period VARCHAR(6)       NULL COMMENT '被调整数据的原归属期次',
  create_by         VARCHAR(64)   NOT NULL COMMENT '创建人',
  create_time       DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  update_by         VARCHAR(64)       NULL COMMENT '修改人',
  update_time       DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '修改时间',
  del_flag          CHAR(1)       NOT NULL DEFAULT 'N' COMMENT '删除标记 Y/N',
  PRIMARY KEY (id),
  UNIQUE KEY uk_trade_detail_tenant_no (tenant_id, tax_subject_id, trade_no, del_flag),
  KEY idx_trade_detail_period (tenant_id, tax_subject_id, belong_year, belong_period, trade_type),
  KEY idx_trade_detail_batch  (tenant_id, tax_subject_id, declare_batch_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='关联交易明细';
```

ART-46 需补：`trade_occurred_at` 与 `belong_period` 的关系定义（发生时刻如何映射到归属期次，跨年场景如何处理）、金额精度与舍入在哪一步、`declare_batch_id` 与申报批次表的关联方式（软关联还是外键）、索引对应哪几条主查询、容量估算（行数 × 年增长）。

联动检查项：D01、D02、D03、D04、D05、D07、D12。

## 例 3：申报批次数据修正（已申报数据的错数怎么改）

### 3.1 错误做法

```sql
-- 发现 2026 年 1 月申报的关联交易总额录错了，直接改
UPDATE ${SCHEMA}.etp_declaration_batch
   SET declared_amount = 987654.32,
       update_by = 'ops',
       update_time = NOW(3)
 WHERE tenant_id = 1001 AND batch_id = 'B2026-0001';

-- 顺手把明细也"对齐"
UPDATE ${SCHEMA}.etp_trade_detail
   SET trade_amount = trade_amount * 1.02
 WHERE declare_batch_id = 'B2026-0001';
```

### 3.2 为什么错

| 问题 | 违反 | 后果 |
| --- | --- | --- |
| 直接改已申报批次的金额 | D06 / P1（BLOCKER） | 原值永久丢失，审计链断裂；稽查时无法证明「当时申报了什么、后来怎么改的」 |
| 改明细金额而不留反向记录 | D06、D04 | 明细与已报送申报表不再对应，任何时点的重构都失败 |
| 无审批、无原因、无依据单据 | D06、D12 | 无法追责，也无法判断这次修正是否合规 |
| 用比例 `* 1.02` 批量改 | D04 | 舍入误差按行累积；且比例本身无业务依据 |
| 无回滚 | D09 | 改错了无法恢复 |

### 3.3 正确做法

前置：确认该批次状态（`SUBMITTED` 或 `ARCHIVED`），取得人工审批与口径决策记录。

```sql
-- 1) 冲正：新增冲正记录，反向金额，归属期取原归属期（不是当前期）
INSERT INTO ${SCHEMA}.etp_declaration_reversal
  (reversal_id, tenant_id, tax_subject_id, belong_year, belong_period,
   reversal_of, reversal_amount, reversal_reason, approval_ref, created_by, created_at)
SELECT :reversalId, tenant_id, tax_subject_id, belong_year, belong_period,
       id, -declared_amount, :reversalReason, :approvalRef, :operator, NOW(3)
  FROM ${SCHEMA}.etp_declaration_batch
 WHERE tenant_id = :tenantId AND tax_subject_id = :taxSubjectId AND batch_id = :batchId;

-- 2) 仅标记原批次的冲正状态，业务字段一个不动
UPDATE ${SCHEMA}.etp_declaration_batch
   SET reversed_flag = 'Y', update_by = :operator, update_time = NOW(3)
 WHERE tenant_id = :tenantId AND tax_subject_id = :taxSubjectId
   AND batch_id = :batchId AND reversed_flag = 'N';

-- 3) 重报：基于冲正生成新批次与新明细（明细是新增行，不是改旧行）
INSERT INTO ${SCHEMA}.etp_declaration_batch (batch_id, tenant_id, tax_subject_id, ...)
VALUES (:newBatchId, :tenantId, :taxSubjectId, ...);
```

配套 ART-46 必写：

| 项 | 内容 |
| --- | --- |
| 冲正原因与依据 | `reversal_reason` + 审批单号（`human:` 或工单） |
| 重报链路 | 原批次 → 冲正记录 → 新批次，三段可闭合 |
| 二次冲正防护 | `UNIQUE KEY (reversal_of)`，重复冲正被拒 |
| 冲正后的报表口径 | 原期次报表如何呈现「一正一负」；是否需要重出申报表 |
| 明细处理 | 错误明细是「冲正 + 新增正确明细」，不是比例调整 |
| 时间点 | 冲正记录的 `created_at` 是当前时间，但归属期是原期次（P4 的典型用法） |

联动检查项：D06（BLOCKER）、D05、D09、D11、D12。

## 三例的共同判据（可快速复用）

| 判据 | 命中即 |
| --- | --- |
| 出现「就在原记录上改一改」 | D06 检查加严：确认是否已申报数据 |
| 出现 `NOT NULL` 加列且无 `DEFAULT` | D10 fail |
| 出现浮点金额或比例调整 | D04 fail |
| 出现无 `WHERE` 或 `WHERE 1=1` | D11 fail（BLOCKER） |
| 出现「靠备注/文本匹配」表达业务语义 | D01 fail |
| 出现「先查再插」判重 | D02 fail |
| 出现「补一下就对齐」的批量改数 | D06 + D09 + D12 三项联查 |
