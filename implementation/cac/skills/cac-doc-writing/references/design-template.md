# ART-40 模板（A4 技术设计 · V6）

> ART-40 是 A4 唯一的事实源：设计项、ADR、文件变更清单（含 `kind`/`seq`）、AC→测试落点映射 `ac_test_mapping[]`、迁移/兼容/可观测/回滚、检查项都在这一个文件里。
> ART-41（技术设计视图）由适配器 `--render ART-41` 生成，**不手工写**。
> ART-43（覆盖矩阵）由适配器机械生成/复算，A4 **不自行计算或声明**，只写 `Missing` 行的 `note`。

## ART-40 · `04-design/technical-design-package.yaml`

```yaml
artifact:
  id: ART-40
  bundle_id: A4-001
  type: design-package
  version: 1
  baseline_id: BASE-US-2026-001-01
  status: draft
  content_hash: sha256:...

baseline_id: BASE-US-2026-001-01
requirement_ref: A2-002:v2
acceptance_ref: A2-002:v2
impact_ref: A3-001:v1
baseline_ref: BASE-US-2026-001-01

designs:
  - id: DESIGN-002
    impact_refs: [IMPACT-007, IMPACT-008]
    ac_refs: [AC-004, AC-005]       # 这个设计覆盖哪些验收标准（TDD 链条中间环）
    description: "在 RefundService.applyRefund 入口增加余额校验，复用 AccountService.getAvailableBalance"
    status: confirmed
    rules: [R-004]
    section: "9.3 DESIGN-002"       # 供 ART-43 / C17 定位
    approach: |
      1. 在 RefundService.applyRefund 参数校验后插入渠道判断
      2. 渠道=BALANCE 时调用 AccountService.getAvailableBalance(tenantId, userId)
      3. 金额 > 可用余额时抛 BizException(BALANCE_NOT_ENOUGH)
      4. 校验在事务外，避免长事务
    alternatives: "在 Controller 层校验（否决：多入口会漏）"

adrs:
  - id: ADR-002
    title: "余额校验放在 Service 层而非 Controller 层"
    status: accepted                # proposed | accepted | rejected | superseded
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
    references: [IMPACT-007, DESIGN-002, R-004, AC-004]

file_changes:
  # seq 是本次变更内的执行顺序，从 1 开始连续、不可重复
  # kind ∈ production | test | migration | config
  - seq: 1
    path: src/test/java/com/xxx/RefundServiceBalanceTest.java
    operation: add                  # add | modify | delete
    kind: test
    impact_refs: [IMPACT-007]
    design_refs: [DESIGN-002]
    ac_refs: [AC-004, AC-005]       # kind=test 必须挂 ac_refs，至少一条
    reason: "先写失败测试：余额不足应拒绝（TDD 第一步）"
  - seq: 2
    path: src/main/java/com/xxx/RefundService.java
    operation: modify
    kind: production
    impact_refs: [IMPACT-007]
    design_refs: [DESIGN-002]
    reason: "增加余额校验分支（使 seq=1 的测试转绿）"
  - seq: 3
    path: src/main/resources/db/migration/V12__refund_record_channel.sql
    operation: add
    kind: migration
    impact_refs: [IMPACT-008]
    design_refs: [DESIGN-003]
    reason: "refund_record 增加 channel 字段"

# ── AC → 测试落点映射（TDD 契约的最后一环；UT 生成器输入） ──
ac_test_mapping:
  - ac_id: AC-004
    design_ref: DESIGN-002
    test_files:
      - path: src/test/java/com/xxx/RefundServiceBalanceTest.java
        method: applyRefund_balanceChannel_amountExceedsBalance_throwsBalanceNotEnough
        framework: junit5
        seq: 1
    coverage: full                  # full | partial | none
    note: null                      # partial/none 必填
    stub_requirements:
      - target: "AccountService.getAvailableBalance"
        strategy: mockito_stub
    fixtures: [AccountFixture]
  - ac_id: AC-005
    design_ref: DESIGN-002
    test_files:
      - path: src/test/java/com/xxx/RefundServiceBalanceTest.java
        method: applyRefund_balanceChannel_amountEqualsBalance_succeeds
        framework: junit5
        seq: 1
    coverage: full
    note: null
    stub_requirements: []
    fixtures: []

migration:
  required: true
  reason: "refund_record 表增加 channel 字段"
  steps:
    - "ALTER TABLE refund_record ADD COLUMN channel VARCHAR(16) DEFAULT 'ORIGINAL'"
    - "回填历史数据（分批，每批 1000 条）"
  order: "先 DDL 后发版"
  rollback: "ALTER TABLE refund_record DROP COLUMN channel（确认无代码引用后）"
  risk_acceptance: null             # 不可逆 DDL 时必填 {accepted_by, accepted_at}

compatibility:
  required: true
  strategy: "新增字段可选，旧客户端不传时默认 ORIGINAL"
  contracts: [ "POST /api/refund/apply 增加可选参数 channel" ]
  legacy_behavior: [ "旧版本调用方不传 channel，行为不变" ]
  deviations: []
    # - component: "统一重试组件 RetryTemplate"
    #   reason: "退款需要幂等键 + 指数退避，现有组件不支持幂等键"
    #   adr_ref: ADR-005
    #   waiver_ref: null            # G3 架构师签署后填
    # project_skill_missing 时：reason: "project_skill_missing"，必须新增 ADR 且 G3 签 waiver_ref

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

degradations: []                    # 超预算时记 {type: shard_merged, shards: [data, contract]}

checklist:
  - id: S05
    result: pass                    # pass | fail | not_applicable
    reason: null
  - id: D01
    result: not_applicable
    reason: "无 DDL 变更"
```

### 字段纪律

- 每个 `mandatory` 触点必须出现在某个 `designs[].impact_refs` **且** 某个 `file_changes[].impact_refs`（C05 两段）。
- 每个 `file_changes[]` 必须同时挂 `impact_refs` 与 `design_refs`（C11）；`kind=test` 必须挂 `ac_refs`（至少一条）。
- `file_changes[].seq` 从 1 开始连续、不可重复；同一 `DESIGN` 下覆盖其 AC 的测试文件 `seq` 必须小于首个 `kind=production` 变更的 `seq`（C25：先写测试后写实现）。
- 每条 `automatable=true` 的 AC 必须有测试文件落点（`file_changes[kind=test].ac_refs` 与 `ac_test_mapping[]` 闭合）；`ac_test_mapping[]` 的 `ac_id` 均存在于 ART-25；`coverage=partial/none` 必须有 `note`（C25）。
- `coverage=none` 合法情形只有两种：AC `automatable=false`，或该 AC 本期不实现（必须有 `note` 并由 G3 知悉）。
- 每个 `DESIGN` 至少被一个 ADR 的 `references[]` 覆盖；`migration.required=true` 时必须存在 ADR（C06）。
- 契约类触点存在时 `compatibility.required=true`、`strategy` 非空、`contracts[]` 覆盖（C07）。
- `migration`/`compatibility`/`observability`/`rollback` 四段不能空，`required: false` 也要写理由；`migration.required=true` 时 `migration.rollback` 与 `rollback.data_rollback` 都不能空（C20）；不可逆 DDL 必须有人工签署的 `risk_acceptance`。
- 不允许顺手重构；文件变更数超默认阈值 25 / 新增文件超 3 必须在 ADR 里说明（阈值以配置根/`constants.mjs` 为准）。
- 公共封装缺失（`project_skill_missing`）时：新增 ADR、`compatibility.deviations[]` 记 `reason: project_skill_missing`、`checklist` 对应项置 `not_applicable` 并写理由、G3 需架构师签署 `waiver_ref`。
- A4 不自行计算或声明 ART-43；只写 Missing 行的 `note`。

## ART-41 视图 · `04-design/technical-design.md`（**不手工写**）

由适配器 `node .cac/lib/verify.mjs --us <US> --render ART-41` 从 ART-40 现取现生成。视图不版本化、不参与判定。章节骨架：

```markdown
# 技术设计

## 1. 设计目标与范围
## 2. 需求与影响映射（含 AC 引用）
## 3. 设计项（逐个 DESIGN-NNN 一节，标题必须含 DESIGN ID 供 ART-43 定位）
## 4. 关键决策（ADR 摘要）
## 5. 数据设计
## 6. 接口与消息契约
## 7. AC → 测试落点映射（ac_test_mapping）
## 8. 迁移与兼容
## 9. 可观测性
## 10. 发布与回滚
## 11. 检查项结论
```

> 每个 DESIGN 的 `section` 字段要写成它在设计文档里的章号（如 `"9.3 DESIGN-002"`）——ART-43 的 `section` 由它投影而来，C17 会比对两者是否一致。

## 分片（仅数据/契约专项）

仅当数据契约触点数 ≥5 时启用数据专项与契约专项，分别写 `04-design/shards/data.yaml`、`04-design/shards/contract.yaml`，由主实例归并进 ART-40；超预算降级为 1 实例时由主实例吞并，并在 `ART-40.degradations[]` 记 `shard_merged: [data,contract]`。**专项实例不得写 `technical-design-package.yaml`；主实例不得改分片。** 归并属于 A4 主实例的 `purpose=merge`，在既有预算内，不额外增派。

## ART-43 · `04-design/design-coverage.yaml`（**只写 Missing 的 `note`**）

```yaml
artifact:
  id: ART-43
  bundle_id: A4-001
  type: design-coverage
  version: 1
  baseline_id: BASE-US-2026-001-01

rows:
  # 矩阵由适配器机械生成/复算；只写 status=Missing 行的专业说明 note
  - ref_id: IMPACT-009
    ref_type: IMPACT              # R | AC | IMPACT；V6 含 AC（来源 ART-25）
    design_id: null
    section: null
    status: Missing
    note: "该触点属客服入口，本期不改；已在 G2 accepted_gaps 记录"
```

写入命令：`node .cac/lib/verify.mjs --us <US-ID> --stage A4 --write-coverage`

**A4 不自行计算或声明最终覆盖矩阵。** 适配器会保留你写的 `note`，其余行机械生成；`status=Missing` 必须有 `note`（C17）。覆盖率不设统一阈值。
