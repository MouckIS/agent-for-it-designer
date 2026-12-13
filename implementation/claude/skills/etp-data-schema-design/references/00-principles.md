# P1–P5 五条不可违反原则

> 读者与使用时机：A4 落第一条 DDL 之前读；A5 复算 D01–D12 时，本文件是「为什么 fail」的判据来源。

每条原则固定四段：**原则 / 判定方式 / 违反后果 / 反例**。判定方式必须能落到「看哪个字段、跑哪个检查」。

## 待补清单

| 待补项 | 影响条款 | 来源 |
| --- | --- | --- |
| 真实库名与 schema 名 | D08 占位符声明 | 待 DBA 提供（来源：ART-01 基线登记） |
| 申报状态字典的真实枚举值 | P1、D06 的 WHERE 判据 | 待 L2 模块文档 `etp-declaration` 登记（来源：A3 `data_touchpoints[]`） |
| 审计字段的最终列名与类型 | P2、D12 | 待平台数据访问封装约定（来源：`etp-platform-capability` 的 `capability-index.md`） |

## P1 已申报数据不可 UPDATE/DELETE，只能追加冲正记录

**原则**：一旦数据进入「已申报」（已报送税局或已生成正式申报表）状态，原始记录的任何业务字段都不得被原地改写。修正只能通过新增一条冲正记录（反向金额/反向数量 + `reversal_of` 指向原记录 + 冲正原因 + 冲正人 + 冲正时间）实现，原记录保留且可被追溯。

**判定方式**（三条全查）：

1. 在 ART-45 与 ART-44 中检索写语句：`UPDATE <申报相关表>`、`DELETE FROM <申报相关表>`。存在即逐条确认其 `WHERE` 是否显式排除已申报状态（如 `AND status NOT IN (<已申报枚举>)`）。
2. 冲正实现是否存在独立记录：必须有 `reversal_of`（或等价的原记录外键）+ `reversal_reason` + 反向金额字段，且原记录状态字段不被改写。
3. 冲正记录与重报的关联是否可闭合：ART-46 必须写出「冲正 → 重报 → 新申报单号」的链路。

机械可判部分：语句关键字 + 表名 + 状态枚举是否出现在 `WHERE` 中；不可判部分：业务上是否真的属于「已申报数据」，由 A5 用 ART-30 `data_touchpoints[].is_declared_data` 核对。

**违反后果**：审计不可追溯，税务稽查无法自证；`etp-awf-workflow/references/gates-and-checks.md` §4.1 风险规则表判定为 **BLOCKER**（④已申报数据被 UPDATE/DELETE），G2/G3 均不得通过。

**反例**：

```sql
-- 错误：直接改已申报批次的金额，原值永久丢失
UPDATE ${SCHEMA}.etp_declaration_batch
   SET declared_amount = 1234.56, updated_by = 'ops'
 WHERE batch_id = 'B2026-0001';
```

**正例**（冲正 + 重报）：

```sql
INSERT INTO ${SCHEMA}.etp_declaration_reversal
  (reversal_id, tenant_id, tax_subject_id, belong_year, belong_period,
   reversal_of, reversal_amount, reversal_reason, created_by, created_at)
VALUES
  ('R2026-0001', :tenantId, :taxSubjectId, 2026, '202601',
   'B2026-0001', -1234.56, '关联方交易金额录入错误，按冲正重报', :operator, NOW(3));
```

## P2 业务表必须带租户/纳税主体维度，写入强制填充、查询强制过滤

**原则**：任何承载业务数据的表必须有 `tenant_id`（租户）与 `tax_subject_id`（纳税主体）两列，且均为 `NOT NULL`。写入路径由统一封装填充，不允许业务代码手工拼；查询路径必须带这两个条件（或走统一拦截器，且拦截器行为有证据）。

**判定方式**：

1. 表结构：ART-45 的每个 `CREATE TABLE` 是否含这两列、是否 `NOT NULL`、是否有索引前缀覆盖（与 `40-index-and-perf.md` 的联合索引规则一致）。
2. 写入路径：ART-46 是否写明填充方式（统一拦截器 / HIS 数据访问封装 / 显式赋值），并给出封装入口的 `capability_id` 或「待补」登记。手工赋值的必须说明为何不走封装。
3. 查询路径：ART-46 的「查询与索引」小节是否逐条列出主查询的 `WHERE`，且每条含租户与主体条件。
4. 例外：跨主体查询（集团合并、代理机构代账）必须在 ART-46 单列「例外与审批」，写明审批人与审计留痕点。

**违反后果**：串租户导致数据泄露、串主体导致申报数据错挂；**BLOCKER**。

**反例**：

```sql
-- 错误：新表无租户/主体列，且查询只按业务号
CREATE TABLE ${SCHEMA}.etp_trade_detail (
  id BIGINT PRIMARY KEY,
  trade_no VARCHAR(64),
  amount DECIMAL(20,2)
);
SELECT * FROM ${SCHEMA}.etp_trade_detail WHERE trade_no = ?;
```

**正例**：

```sql
CREATE TABLE ${SCHEMA}.etp_trade_detail (
  id BIGINT NOT NULL AUTO_INCREMENT COMMENT '主键',
  tenant_id BIGINT NOT NULL COMMENT '租户ID',
  tax_subject_id BIGINT NOT NULL COMMENT '纳税主体ID',
  trade_no VARCHAR(64) NOT NULL COMMENT '交易编号',
  amount DECIMAL(20,2) NOT NULL COMMENT '交易金额（元）',
  PRIMARY KEY (id),
  KEY idx_trade_tenant_subject (tenant_id, tax_subject_id, trade_no)
) COMMENT='关联交易明细';
```

## P3 金额字段用定点数，禁止 FLOAT/DOUBLE，精度与舍入必须明确

**原则**：金额、税额、占比一律 `DECIMAL`；禁止 `FLOAT`/`DOUBLE`/`REAL`。每一列必须在 ART-46 声明精度（precision, scale）与舍入规则（四舍五入 / 截断 / 银行家舍入）以及计算链路上在哪一步舍入。同一业务口径的多张表，精度必须一致。

**判定方式**：

1. 类型检索：ART-45 中出现 `FLOAT`/`DOUBLE`/`REAL` 即 fail（名称含「金额/税额/占比/rate/amount/tax」的列尤其要查）。
2. 精度声明：ART-46 的字段表每一列是否有 `precision/scale`，且与 DDL 一致。
3. 舍入声明：ART-46 是否写明舍入方式与舍入发生的位置（入库前 / 汇总时 / 展示时）。只写「保留两位」不算声明。
4. 一致性：跨表比对同名字段精度是否一致；不一致必须有 ADR 或口径说明。

机械可判：类型关键字、`DECIMAL(p,s)` 的 p/s 存在性。不可判：舍入口径是否与财务口径一致，需 `human:<decision-id>`。

**违反后果**：浮点累计误差在汇总/占比计算中放大，导致申报表金额与账面差异；**BLOCKER**（涉及金额/税额/占比计算）。

**反例**：

```sql
-- 错误：浮点存金额；占比也无精度声明
ALTER TABLE ${SCHEMA}.etp_related_party_trade
  ADD COLUMN trade_amount DOUBLE COMMENT '交易金额';
```

**正例**：

```sql
ALTER TABLE ${SCHEMA}.etp_related_party_trade
  ADD COLUMN trade_amount DECIMAL(20,2) NOT NULL DEFAULT 0.00 COMMENT '交易金额（元，四舍五入到分）',
  ADD COLUMN trade_ratio   DECIMAL(10,6) NOT NULL DEFAULT 0.000000 COMMENT '占同类交易比例';
```

> 精度示例值须在 ART-46 标注「已与财务口径确认」或「待确认（来源：财务口径确认单）」。未确认的精度属于待补项，不得当成既有事实。

## P4 时间语义必须区分「业务发生期」与「系统录入时」

**原则**：任何与申报、期间、年度归属有关的表，必须有独立的归属列（如 `belong_year` + `belong_period`），与系统录入时间（`created_at`）分离。所有按期的查询、汇总、报表、跨期调整一律使用归属列，不得用 `created_at` 推导归属期。

**判定方式**：

1. 归属列是否存在且非空（`belong_year` 至少 `SMALLINT NOT NULL`，`belong_period` 至少 `VARCHAR(6) NOT NULL`，格式 `YYYYMM`）。
2. 是否存在把 `created_at`/`update_time` 当归属期的查询、视图或计算（ART-46 中检索 `MONTH(created_at)`、`YEAR(created_at)`、按 `created_at` 分组的语句）。
3. 跨年调整是否有表达：`is_adjustment`/`adjust_reason`/`orig_belong_period` 至少其一，且 ART-46 写明跨年调整的归属规则（计入本期、追溯调整、还是调整期单列）。
4. 归属期间与状态的组合是否合法（与 `21-data-lifecycle.md` 的矩阵一致）。

机械可判：列名与 `NOT NULL`、归属列是否进索引。不可判：跨年归属的业务口径，需决策记录。

**违反后果**：跨期归属错误、报表错期、跨年调整被记到错误年度；**HIGH**（涉及申报口径时升 **BLOCKER**）。

**反例**：

```sql
-- 错误：按录入时间汇总本期交易额
SELECT SUM(amount) FROM ${SCHEMA}.etp_related_party_trade
 WHERE DATE_FORMAT(created_at, '%Y%m') = '202601';
```

**正例**：

```sql
SELECT SUM(amount) FROM ${SCHEMA}.etp_related_party_trade
 WHERE tenant_id = :tenantId
   AND tax_subject_id = :taxSubjectId
   AND belong_year = 2026
   AND belong_period = '202601';
```

## P5 DDL 必须可回滚

**原则**：每个变更配 `rollback.sql`，且回滚语句与变更语句严格逆序、语义可执行。确实不可回滚的（如 `DROP COLUMN` 会丢数据、`MODIFY` 缩窄类型会截断），必须在 ART-46 显式写「不可回滚」+ 人工预案（备份点、恢复步骤、责任人、RTO）。

**判定方式**：

1. `rollback.sql` 是否存在（C20 机械校验）。
2. 回滚语句是否覆盖 `schema.sql` 的每一条 DDL（逐条映射表，见 `50-sql-template.md` 的五类模板）。
3. 顺序是否逆序：后加的先删；后建索引的先删索引再删列。
4. 不可回滚项是否在 ART-46 有专节，含备份点与责任人；只写「无法回滚」不算。

**违反后果**：上线事故无法回退，只能带故障发版；**BLOCKER**（⑦批量数据迁移无回滚）。

**反例**：

```sql
-- schema.sql 有 3 条变更，rollback.sql 只有 1 条，且顺序相同
-- rollback.sql（错误）
ALTER TABLE ${SCHEMA}.etp_related_party DROP COLUMN sync_doc_required;
-- 缺：DROP INDEX idx_etp_rp_tenant_period；缺：恢复被 MODIFY 的列宽
```

**正例**：

```sql
-- rollback.sql：与 schema.sql 严格逆序
ALTER TABLE ${SCHEMA}.etp_related_party DROP INDEX idx_etp_rp_tenant_period;
ALTER TABLE ${SCHEMA}.etp_related_party DROP COLUMN sync_doc_required;
```

> 数据修正类脚本的回滚不是「反向 UPDATE」，而是「按备份表恢复」或「用冲正记录抵消」，见 `20-dml-norms.md`。

## 原则之间的优先级

冲突时的裁决顺序：**P1 > P2 > P3 > P4 > P5**。

- P1 与 P5 冲突（冲正让「删列」不可回滚）：保留 P1，回滚方案改为「停写 + 保留列 + 标记废弃」，并在 ART-46 声明。
- P2 与性能诉求冲突：保留 P2，性能问题用联合索引与查询改写解决，不得省略租户条件。
- 任何以「临时」「先上线再补」为理由的豁免，必须走 ADR + G3 `waiver_ref`，不得由 A4 自行决定。
