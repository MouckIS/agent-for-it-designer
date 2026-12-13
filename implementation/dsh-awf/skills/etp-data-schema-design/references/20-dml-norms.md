# DML 规范：禁止项、批量、幂等、软删除、审计留痕

> 读者与使用时机：A4 设计任何数据写入/修正逻辑、或产出 `data-fix.sql` 时读；A5 判定 D11（DML 禁止项）与 D06（已申报数据不可变）时作为口径。

## 待补清单

| 待补项 | 影响条款 | 来源 |
| --- | --- | --- |
| 软删除标记的既有列名（`del_flag` vs `is_deleted`） | 3 软删除 | 待 L2 模块文档确认（来源：A3 `table_field_usages`） |
| 审计拦截器/数据访问封装的入口 | 5 审计留痕 | 待 `etp-platform-capability` 的 `capability-index.md` 登记 |
| 批量写入的单批上限（按实例规格） | 2 分批 | 待 DBA 确认（来源：人工基线） |

## 1. 禁止项（机械可判，D11）

| # | 禁止 | 判定方式 | 等级 |
| --- | --- | --- | --- |
| N1 | 无 `WHERE` 的 `UPDATE` | SQL 规范化后 `UPDATE` 无 `WHERE` 子句 | **BLOCKER** |
| N2 | 无 `WHERE` 的 `DELETE` | 同上；`TRUNCATE` 视同 | **BLOCKER** |
| N3 | 生产代码 `SELECT *` | 代码/设计中的查询用 `*` 取列，而非显式列清单 | MEDIUM（进生产代码即 HIGH） |
| N4 | 循环内单条写（N+1 插入/更新） | 设计中出现 `for (...) { insert/update }` 且无批量说明 | MEDIUM |
| N5 | `UPDATE`/`DELETE` 命中已申报数据 | 语句目标表属于申报数据且 `WHERE` 未排除已申报状态 | **BLOCKER**（D06） |
| N6 | 应用层判重替代唯一约束 | 设计写「先查再插」且无唯一索引兜底 | HIGH（D02） |
| N7 | 隐式类型转换条件（`varchar_col = 123`） | 条件左侧列类型与字面量类型不一致 | MEDIUM（索引失效） |
| N8 | 前端/报表直连库执行写操作 | 设计中报表侧出现写语句 | HIGH |
| N9 | `data-fix.sql` 不带前置校验与影响行数预估 | 文件无校验段、无 `SELECT COUNT(*)` 预估 | HIGH（D09 联动） |

`WHERE` 的最低要求不是「有子句」，而是「有能限定到目标范围的等值/范围条件」。`WHERE 1=1`、`WHERE tenant_id IS NOT NULL` 视为无效 `WHERE`，等同 N1/N2。

## 2. 批量与分批

| 规则 | 做法 | 判定 |
| --- | --- | --- |
| 批量插入 | 单条语句多值 `INSERT ... VALUES (...),(...)`，或 `batchUpdate` | 是否有多值/批量 API，且批大小声明 |
| 单批上限 | 建议 ≤ 500–1000 行/批（按列数调整，单语句 ≤ 1MB 量级）；以 DBA 确认值为准 | ART-46 是否声明批大小 |
| 大范围修正 | 分页推进（按主键范围 `id > :lastId ORDER BY id LIMIT :n`），禁 `LIMIT offset` 深翻页 | `data-fix.sql` 是否按主键游标 |
| 限速 | 批间 sleep（可配），避免主从延迟与锁等待 | 是否给出 sleep 参数与来源 |
| 断点续跑 | 记录 `lastId` 到进度表或日志，重跑从断点继续 | 是否幂等可重入 |
| 事务边界 | 每批一个事务，禁止「千万行一个事务」 | 事务范围声明 |

```sql
-- data-fix.sql 分批模板（可重入）
-- 前置校验：确认待修正行数与抽样结果
SELECT COUNT(*) FROM ${SCHEMA}.etp_related_party
 WHERE tenant_id = :tenantId AND sync_doc_required IS NULL;

-- 分批推进（每批 500，按主键游标）
UPDATE ${SCHEMA}.etp_related_party
   SET sync_doc_required = 'N', update_by = :operator, update_time = NOW(3)
 WHERE id > :lastId
   AND id <= :lastId + 500
   AND sync_doc_required IS NULL
 ORDER BY id
 LIMIT 500;
```

## 3. 幂等写法

数据修正与可重试写入必须可重入：同一脚本/同一消息执行两次，结果与执行一次相同。

| 手段 | 写法 | 适用 |
| --- | --- | --- |
| 条件更新（推荐） | `UPDATE ... WHERE <目标态仍成立的条件>`，第二次执行命中 0 行 | 状态推进、字段置值 |
| 存在性守卫 | `INSERT ... WHERE NOT EXISTS (...)` 或 `INSERT IGNORE`（含唯一键时） | 补数据、补字典 |
| 唯一键兜底 | 依赖 `UNIQUE KEY` 捕获重复，捕获后视为成功 | 消息消费、单号生成 |
| 版本号乐观锁 | `UPDATE ... SET version = version + 1 WHERE version = :v` | 并发更新同一行 |
| 幂等表 | 单独表记录 `idempotent_key`，先插入再处理 | MQ 消费（见 `etp-api-mq-design`） |

反例：`UPDATE ... SET status = 'DONE'` 无前置条件——重跑会把后续状态覆盖回 `DONE`。

## 4. 软删除

| 规则 | 说明 |
| --- | --- |
| 默认软删，业务数据禁物理删 | 申报、交易、关联方类数据一律 `del_flag='Y'`；物理删仅限临时表/中间表 |
| 软删必须同时写审计 | `del_flag`、`update_by`、`update_time` 同一条语句更新 |
| 软删后唯一性 | 唯一索引必须容纳删除后的重建（见 `10-ddl-norms.md` §3） |
| 查询默认过滤 | 所有查询带 `del_flag='N'`；需要查已删（审计/恢复）必须显式条件并说明用途 |
| 软删不替代冲正 | **已申报数据的「删」不是软删，是冲正**（见 `21-data-lifecycle.md`） |

```sql
-- 软删除正例
UPDATE ${SCHEMA}.etp_related_party
   SET del_flag = 'Y', update_by = :operator, update_time = NOW(3)
 WHERE tenant_id = :tenantId AND tax_subject_id = :taxSubjectId AND id = :id;
```

反例：

```sql
DELETE FROM ${SCHEMA}.etp_related_party WHERE id = :id;   -- 无审计痕迹，且违反软删约定
```

## 5. 审计留痕

| 场景 | 必须留 | 判定 |
| --- | --- | --- |
| 业务数据变更 | `update_by`/`update_time`；关键字段变更前后值 | ART-46 是否说明前后值留痕方式（审计表 / 变更日志 / 字段快照） |
| 数据修正（`data-fix.sql`） | 执行人、执行时间、修正依据（US/DESIGN/工单）、影响行数、修正前后值 | 脚本头是否含这些字段 |
| 批量操作 | 批次号、批大小、总批数、失败重试记录 | 是否可定位某一批 |
| 已申报数据修正 | 冲正记录（`reversal_of`）+ 原因 + 审批人 | 见 `21-data-lifecycle.md` |
| 权限/授权变更 | 操作人、对象、前后权限 | 若本次涉及 |

审计留痕的最小实现（按优先级）：① 表内审计字段；② 独立审计表；③ 变更日志组件。三者选一并在 ART-46 写明，不得「依赖数据库 binlog」作为唯一留痕（binlog 有保留期，不足以应对稽查追溯）。

## 6. 数据修正脚本的固定结构

`data-fix.sql` 必须按此结构书写（顺序不可调换）：

```sql
-- ============================================================
-- ART-45 data-fix / US-2026-011 / DESIGN-005 / 修正依据: DEC-004
-- 目标库: ${SCHEMA}   执行人: <待补（来源：工单）>   预计影响行数: <必填，来自下方 COUNT>
-- 回滚: 按备份表 etp_bak_<表>_<yyyymmdd> 恢复
-- ============================================================
-- 1) 前置校验（只读，不改数据）
SELECT COUNT(*) AS affected FROM ${SCHEMA}.etp_xxx WHERE <修正条件>;
-- 2) 抽样确认（人工核对）
SELECT id, trade_amount, belong_period FROM ${SCHEMA}.etp_xxx WHERE <修正条件> LIMIT 20;
-- 3) 修正（分批 + 幂等）
UPDATE ${SCHEMA}.etp_xxx SET ... WHERE <条件仍成立> AND id > :lastId ORDER BY id LIMIT 500;
-- 4) 执行后校验（应为 0）
SELECT COUNT(*) AS remaining FROM ${SCHEMA}.etp_xxx WHERE <修正条件>;
```

缺少 1) 或 4) 的修正脚本按 N9 判 fail。

## 7. 正反例对照

| 场景 | 错误做法 | 为什么错 | 正确做法 |
| --- | --- | --- | --- |
| 批量置默认值 | `UPDATE t SET flag='N'` | 无 `WHERE`，全表误操作（N1/BLOCKER） | 带租户/主体/范围条件 + 分批 |
| 循环插入明细 | `for` 里逐条 `insert` | N+1，慢且有半成功风险 | 多值 `INSERT` 或批量 API |
| 状态推进重试 | 无条件 `SET status='PAID'` | 重跑覆盖后续状态，破坏状态机 | `WHERE status='UNPAID'` 条件更新 |
| 修正已申报金额 | `UPDATE` 申报表金额 | 破坏 P1/D06 | 追加冲正记录 |
| 删除历史交易 | 物理 `DELETE` | 审计断裂 | 软删 + 审计字段；已申报则冲正 |
| 查询列表 | `SELECT *` 进代码 | 加列即变契约，传输浪费 | 显式列清单 |
| 分页修正 | `LIMIT 500 OFFSET 200000` | 深翻页越跑越慢 | 主键游标 |
| 修正脚本 | 无前置校验直接 `UPDATE` | 无法判断影响范围，出错无回退依据 | 校验 + 抽样 + 修正 + 后校验 |
