---
name: cac-data-schema
description: 数据架构设计规范：DDL/DML 规范、增量迁移与回滚、不可逆 DDL 的 risk_acceptance、申报数据生命周期与冲正、多租户与纳税主体维度、数据契约（含 contract=external）、索引与性能。A4 数据设计与 A5 数据专项评审必须读取。
---

# 数据设计规范

**读者**：A4（涉及表/字段/索引/批量数据/迁移时）、A5（L4 层数据专项）。项目持久层/审计约定优先参考命中的 `project-persistence` 技能（缺失按 `evidence-gap` 降级，不得作为 `static_analysis` 替代）。

## 1. 铁律

| # | 铁律 | 违反后果 |
| --- | --- | --- |
| 1 | **已申报数据不可 `UPDATE`/`DELETE`，只能追加冲正记录** | 历史申报被篡改，税务风险 |
| 2 | 必须区分「业务发生期」与「系统录入时」 | 期间归属错误，跨期数据错位 |
| 3 | 写库前必须校验租户上下文非空 | 串租户（BLOCKER） |
| 4 | 不可逆 DDL 必须人工签署 `risk_acceptance` | 数据丢失且无法恢复 |
| 5 | 迁移与回滚必须成对 | 上线后无法退回 |
| 6 | `contract=external` 字段只允许新增，禁止改语义（C23 / RSK-13） | 同一字段两套口径同时写，历史数据无法区分 |
| 7 | 合规、审计口径只能显式列给人，不由 A4 给结论 | 把不可自动化的判断写成默认值 |

## 2. DDL 规范

### 2.1 加字段

```sql
-- 可逆、非阻塞（默认值的字段在多数引擎上是 INSTANT/INPLACE）
ALTER TABLE refund_record
  ADD COLUMN channel VARCHAR(16) NOT NULL DEFAULT 'ORIGINAL'
  COMMENT '退款渠道 ORIGINAL=原路退回 BALANCE=退回余额';
```

要求：

- 必须给 `DEFAULT`，否则存量行无法回填且可能锁表
- 必须写 `COMMENT`，字段含义只写在代码里等于没写
- 枚举值在注释里列全，不靠「见代码」

### 2.2 改字段类型 / 删字段（不可逆）

```sql
-- 不可逆：必须先备份 + 人工签署 risk_acceptance
ALTER TABLE refund_record MODIFY COLUMN amount DECIMAL(18,2);
```

**必须在 `migration.risk_acceptance{accepted_by, accepted_at}` 登记**，并在 ADR 里写清：

- 备份方案
- 回滚方案（能否从备份恢复）
- 影响行数（用只读查询确认）

**C20 校验**：`migration.required=true` 时 `migration.rollback` 与 `rollback.data_rollback` 均非空；不可逆 DDL（DROP/TRUNCATE/改类型等）必须有人工签署的 `risk_acceptance`，未签署不得进入 G3（`G3-P09`）。

### 2.3 索引

```sql
-- 大表加索引必须评估锁：优先在线 DDL 或先在低峰执行
ALTER TABLE refund_record ADD INDEX idx_tenant_status (tenant_id, status);
```

要求：

- 多租户表的索引**必须以 `tenant_id` 打头**
- 联合索引顺序按「等值条件在前、范围条件在后」
- 新增索引数与需求规模匹配，不为单次查询加一堆索引

### 2.4 建表

```sql
CREATE TABLE refund_channel_log (
  id          BIGINT       NOT NULL AUTO_INCREMENT,
  tenant_id   VARCHAR(32)  NOT NULL COMMENT '租户 ID',
  subject_id  VARCHAR(32)  NOT NULL COMMENT '纳税主体 ID',
  refund_id   BIGINT       NOT NULL COMMENT '退款单 ID',
  channel     VARCHAR(16)  NOT NULL COMMENT '退款渠道',
  amount      DECIMAL(18,2) NOT NULL COMMENT '退款金额',
  occur_period CHAR(6)     NOT NULL COMMENT '业务发生期 YYYYMM',
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '系统录入时',
  PRIMARY KEY (id),
  KEY idx_tenant_period (tenant_id, occur_period)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='退款渠道流水';
```

必须包含：`tenant_id`、`subject_id`（纳税主体）、业务发生期、系统录入时。

## 3. DML 规范

### 3.1 冲正而非修改

```sql
-- ✅ 正确：追加冲正记录
INSERT INTO refund_record (tenant_id, original_id, amount, direction, reason)
VALUES (:tenantId, :originalId, -:amount, 'REVERSE', '渠道变更冲正');

-- ❌ 错误：直接改已申报数据
UPDATE refund_record SET amount = :newAmount WHERE id = :id;
```

### 3.2 批量回填

```sql
-- 分批、可重入：每批用主键范围，失败后从断点续跑
UPDATE refund_record SET channel = 'ORIGINAL'
WHERE id BETWEEN :fromId AND :toId AND channel IS NULL;
```

要求：

- **分批**（每批 1000 条左右），不长事务
- **可重入**：`WHERE channel IS NULL` 保证重复执行不覆盖已处理数据
- 记录进度（断点），失败后可续跑
- 给回滚方案（能否反查并清空）

## 4. 迁移与回滚模板

```yaml
migration:
  required: true
  reason: "refund_record 表增加 channel 字段"
  steps:
    - "ALTER TABLE refund_record ADD COLUMN channel VARCHAR(16) NOT NULL DEFAULT 'ORIGINAL' COMMENT '退款渠道'"
    - "分批回填历史数据：每批 1000 条，按主键范围，WHERE channel IS NULL 保证可重入"
  order: "先 DDL 后发版；回填在发版后执行（旧代码不读该字段）"
  rollback: "确认无代码引用后 ALTER TABLE refund_record DROP COLUMN channel"
  risk_acceptance: null

rollback:
  strategy: "应用回滚到上一版本，字段保留不删"
  data_rollback: "channel 字段默认值不影响旧逻辑，无需数据回滚"
  release_order: "DDL → 灰度 10% → 全量"
  gray_strategy: "按租户白名单，先 2 个内部租户"
```

**C20 校验**：`migration.required=true` 时 `migration.rollback` 与 `rollback.data_rollback` 都不能空。

### 4.1 数据契约与外部字段

- 变更触及语义的 `表.字段` 必须在 `ART-30.data_contracts[]` 有登记（C23），`contract` 取 `internal` 或 `external`。
- `contract=external` 的字段**语义改变**命中 RSK-13（BLOCKER）；必须给 `change_policy=add_only` 的替代方案（新增字段）或人工签署 `semantic_change_waiver`，否则 G2 不得通过（`G2-B08`）。
- 同一字段不得存在两个冲突的 `semantic` 声明；`reconciliation=true` 或存在对账作业的表要评估 RSK-16。
- 变更字段存在 binlog 观测到但未登记的写入账号时，登记进 `unmodeled[]` 并在 G2 逐条处置。

## 5. 数据检查项（D01–D12）

| ID | 检查什么 |
| --- | --- |
| D01 | 表结构变更是否给了可直接执行的 DDL |
| D02 | 是否给了回滚脚本或说明为何无需回滚 |
| D03 | 已申报数据是否避免了 `UPDATE`/`DELETE` |
| D04 | 是否区分业务发生期与系统录入时 |
| D05 | 多租户字段与索引是否到位 |
| D06 | 纳税主体维度是否正确 |
| D07 | 大表 DDL 是否评估了锁 |
| D08 | 回填是否分批且可重入 |
| D09 | 索引变更是否与查询模式匹配 |
| D10 | 是否评估了对既有查询性能的影响 |
| D11 | 不可逆操作是否有备份与人工签署 |
| D12 | 数据变更是否与发布顺序一致 |

逐条给 `pass`/`fail`/`not_applicable`，后者必须给理由（C15）。

## 6. A5 的数据专项

A5 独立复核时：

- 用只读查询比对现网表结构与设计的 DDL 是否一致
- 独立评估大表锁与回填可重入性
- 独立确认已申报数据未被 `UPDATE`/`DELETE`
- 独立核对 `data_contracts[]` 中 `contract=external` 字段未被改语义，且 `risk_acceptance` 与 `change_policy` 有据可查
- 合规/审计口径不得由 A4 自行判定；A5 只检查其是否被显式交付给人
- **不得复用 A4 的结论**；自己查、自己看
