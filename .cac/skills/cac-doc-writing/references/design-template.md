# ART-40 / ART-41 / ART-42 / ART-44 模板（A4 技术设计）

## ART-40 · `04-design/technical-design-package.yaml`

```yaml
artifact:
  id: ART-40
  bundle_id: A4-001
  type: design-package
  version: 1
  baseline_id: BASE-001
  content_hash: sha256:...

baseline_id: BASE-001
requirement_ref: A2-001:v1
impact_ref: A3-001:v1

designs:
  - id: DESIGN-002
    impact_refs: [IMPACT-007, IMPACT-008]
    description: "在 RefundService.applyRefund 入口增加余额校验，复用 AccountService.getAvailableBalance"
    status: confirmed
    rules: [R-004]
    section: "8.3"                 # 供 ART-43 的 section 定位
    approach: |
      1. 在 RefundService.applyRefund 参数校验后插入渠道判断
      2. 渠道=BALANCE 时调用 AccountService.getAvailableBalance(tenantId, userId)
      3. 金额 > 可用余额时抛 BizException(BALANCE_NOT_ENOUGH)
      4. 校验在事务外，避免长事务
    alternatives: "在 Controller 层校验（否决：多入口会漏）"

file_changes:
  - path: src/main/java/com/xxx/RefundService.java
    operation: modify               # add | modify | delete
    impact_refs: [IMPACT-007]
    design_refs: [DESIGN-002]
    reason: "增加余额校验分支"
  - path: src/main/java/com/xxx/RefundServiceTest.java
    operation: add
    impact_refs: [IMPACT-007]
    design_refs: [DESIGN-002]
    reason: "补充余额不足场景的单测"

migration:
  required: true
  reason: "refund_record 表增加 channel 字段"
  steps:
    - "ALTER TABLE refund_record ADD COLUMN channel VARCHAR(16) DEFAULT 'ORIGINAL'"
    - "回填历史数据（分批，每批 1000 条）"
  order: "先 DDL 后发版"
  rollback: "ALTER TABLE refund_record DROP COLUMN channel（确认无代码引用后）"
  risk_acceptance: null            # 不可逆 DDL 时必填 {accepted_by, accepted_at}

compatibility:
  required: true
  strategy: "新增字段可选，旧客户端不传时默认 ORIGINAL"
  contracts: [ "POST /api/refund/apply 增加可选参数 channel" ]
  legacy_behavior: [ "旧版本调用方不传 channel，行为不变" ]
  deviations: []
    # - component: "统一重试组件 RetryTemplate"
    #   reason: "退款需要幂等键 + 指数退避，现有组件不支持幂等键"
    #   adr_ref: ADR-005
    #   waiver_ref: null          # G3 架构师签署后填

observability:
  logging: "退款渠道、金额、校验结果写入业务日志"
  metrics: "refund_balance_check_fail_total（按租户标签）"
  tracing: "applyRefund 增加 span，标记 channel 与校验结果"
  audit: "退款操作写入审计表（既有 AuditAspect 覆盖）"

rollback:
  strategy: "应用回滚到上一版本，字段保留不删"
  data_rollback: "channel 字段默认值不影响旧逻辑，无需数据回滚"
  release_order: "DDL → 灰度 10% → 全量"
  gray_strategy: "按租户白名单，先 2 个内部租户"

checklist:
  - id: S05
    result: pass
    reason: null
  - id: D01
    result: not_applicable
    reason: "无 DDL 变更"
```

### 字段纪律

- 每个 `mandatory` 触点必须出现在某个 `designs[].impact_refs` **且** 某个 `file_changes[].impact_refs`（C05 两段）
- 每个 `file_changes[]` 必须同时挂 `impact_refs` 与 `design_refs`（C11）
- `migration`/`compatibility`/`observability`/`rollback` 四段不能空，`required: false` 也要写理由
- 不允许顺手重构；变更规模超阈值必须在 ADR 里说明

## ART-41 · `04-design/technical-design.md`

```markdown
---
artifact:
  id: ART-41
  bundle_id: A4-001
  type: technical-design
  version: 1
  source_hash: sha256:...
  render_revision: 1
  rendered_from: docs/awf/US-2026-001/04-design/technical-design-package.yaml
---

# 技术设计

## 1. 设计目标与范围
## 2. 需求与影响映射
## 3. 设计项（逐个 DESIGN-NNN 一节，标题必须含 DESIGN ID 供 ART-43 定位）
## 4. 关键决策（ADR 摘要）
## 5. 数据设计
## 6. 接口与消息契约
## 7. 迁移与兼容
## 8. 可观测性
## 9. 发布与回滚
## 10. 检查项结论
```

> §3 的小节标题必须包含 `DESIGN-NNN` 字样——ART-43 的 `section` 靠它在本文中定位（C17）。

## ART-42 · `04-design/adrs/ADR-<nnn>.yaml`（每个 ADR 一个文件）

```yaml
id: ADR-002
title: "余额校验放在 Service 层而非 Controller 层"
status: accepted                   # proposed | accepted | rejected | superseded
context:
  - "退款有 3 个入口：自助、客服、定时补单"
  - "Controller 层校验会漏掉客服与定时入口"
options:
  - name: "Controller 层校验"
    reason: "改动集中"
    selected: false
    rejected_because: "多入口漏校验"
  - name: "Service 层校验"
    reason: "所有入口收敛到同一方法"
    selected: true
consequences:
  - "RefundService 增加对 AccountService 的依赖"
  - "需要处理 AccountService 不可用时的降级"
references: [IMPACT-007, DESIGN-002, R-004]
```

**硬要求**：`options` ≥ 2，被否决的选项必须写 `rejected_because`。只有一个选项的 ADR 不是决策记录，是说明文。

## ART-44 · `04-design/expected-file-changes.yaml`

```yaml
artifact:
  id: ART-44
  bundle_id: A4-001
  type: expected-file-changes
  version: 1
  baseline_id: BASE-001
  content_hash: sha256:...

files:
  - path: src/main/java/com/xxx/RefundService.java
    operation: modify
    design_refs: [DESIGN-002]
    impact_refs: [IMPACT-007]
    reason: "增加余额校验分支"
    owner: null
    expires_at: null               # 占位登记的续期时间
```

## ART-43 · `04-design/design-coverage.yaml`（**只写 note**）

```yaml
artifact:
  id: ART-43
  bundle_id: A4-001
  type: design-coverage
  version: 1
  baseline_id: BASE-001

rows:
  # 只写 status=Missing 行的专业说明；矩阵由适配器机械生成
  - ref_id: IMPACT-009
    design_id: null
    note: "该触点属客服入口，本期不改；已在 G2 accepted_gaps 记录"
```

写入命令：`node .cac/lib/verify.mjs --us <US-ID> --stage A4 --write-coverage`

**A4 不自行计算或声明最终覆盖矩阵。** 适配器会保留你写的 `note`，其余行机械生成。
