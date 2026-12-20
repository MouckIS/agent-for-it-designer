---
name: awf-doc-writing
description: AWF 单事实源与 YAML 产物模板：ART-10/20/30/40/50 的公共头、字段结构、版本与渲染纪律，以及「图片识读卡」「规则/AC」「影响触点」「设计/ADR/文件变更/测试映射」「评审报告」的写法。写任何 AWF 事实源前必须先读。
---

# AWF Doc Writing

## 1. 单事实源纪律

- **每个阶段只有一个事实源 YAML**：ART-10、ART-20、ART-30、ART-40、ART-50；ART-00 由 A0 维护。
- Markdown 是**按需视图**：由 `node awf/lib/verify.mjs --us <US> --render <ART-ID>` 从事实源机械生成；**不手工写、不版本化、不参与判定**。
- 公共头（每个事实源必备）：

```yaml
artifact:
  id: ART-40
  type: technical-design-package
  status: 草稿        # 草稿 | 定稿 | 已替代 | 已过期
  version: 2
  bundle_id: A4-002   # 可选；同 bundle 同版本
```

- 编号纪律：`R-NNN`、`AC-NNN`、`IMPACT-NNN`、`EVIDENCE-NNN`、`GAP-NNN`、`OQ-NNN`、`DEC-NNN`、`CONFLICT-NNN`、`DESIGN-NNN`、`ADR-NNN`、`FILE-NNN`（文件用 seq）、`REVIEW-NNN`、`REV-NNN`、`COND-NNN`、`ASSET-NNN`、`BLK-NNN`、`SRC-NNN`、`DSP-NNN`、`EXT-NNN`、`DC-NNN`、`UM-NNN`、`CHK-xx`。编号一旦发布不得复用、不得改义；新增只能追加新编号。
- 新版本 = 旧版本 + 1，不跳号；不原地覆盖旧版本。

## 2. ART-00 · 工作流清单（A0 唯一写入口）

`00-workflow/workflow-manifest.yaml` 由 `awf/lib/state-cli.mjs` 写入，Subagent 不得修改。字段：`us_id / change_tier / status / environment_baseline / code_baseline / batch / baselines[] / baseline_freeze / approvals{G1,G2,G3} / answers[] / dispatches[] / degradations[] / checks[] / transitions[] / failed_transitions[] / stale[] / human_edits[] / blocked_reasons[] / counters{wf2_rework_round,g*_rejection_count} / termination`。

审批记录格式（§11.5）：

```yaml
approvals:
  G2:
    status: 通过                  # 未开始 | 通过 | 驳回
    decided_at: 2026-11-26T14:30:00Z
    notes: "影响面认可；IMPACT-011 的缺口按 mitigation 执行"
    decisions:
      - IMPACT-011: "接受缺口，上线前预发验证"
    accepted_gaps: [IMPACT-011]
    rejected_to: null
```

`accepted_gaps` 只装 `impact_id`，具体承诺写 `decisions`（或使用带 `mitigation` 的对象条目）；不记个人姓名。

## 3. ART-10 · 需求快照包（A1）

`01-source/source-package.yaml`，fetch.mjs 产出骨架（`source{}`/`assets[]`/`external_refs[]`，带 `pending_agent_completion`），A1 补齐判断字段后删除标记。

```yaml
artifact: { id: ART-10, type: source-package, status: 草稿, version: 1, bundle_id: A1-001 }
source: { source_url: "...", fetched_at: "2026-...Z", content_hash: "sha256:...", snapshot: 01-source/raw.md, provider: file }
assets:
  - id: ASSET-001
    path: 01-source/assets/refund-dialog.png
    type: 图片                   # 图片 | 文档 | 其他
    original_name: 退款弹窗.png
    kind: 原型                   # 原型 | 流程 | 表格 | 截图 | 错误页 | 其他
    parse_status: 已解析          # 已解析 | 部分解析 | 无法识别 | 格式不支持
    text: |
      【逐字照录】...
    description: |
      客观描述图的结构与可见关系，不推断业务意图。
    backend_signals: ["POST /api/refund/apply", "refundAmount", "refundChannel=ORIGINAL|BALANCE"]
    related_blocks: [BLK-003]
    confidence: 高               # 高 | 中 | 低
    missing_parts: []
blocks:
  - { id: BLK-001, title: 退款申请入口, location: "正文 §2.1 / 图 ASSET-001", scope: 后端, reason: null }
excluded:
  - { block_id: BLK-002, category: 前端, reason: "纯视觉交互；接口信息已单独成 BLK-003" }
gaps:
  - { id: GAP-003, block_id: BLK-007, type: 附件缺失, impact: "...", action: "...", renders_to: Q-001 }
external_refs: []
```

`scope` 五值：后端 / 共用 / 前端 / 本期不做 / 未知。图片数量 >10 时每张未读图登记 `GAP`（type=`图片数量超限`）。

## 4. ART-20 · 需求包（A2，含 AC）

`02-requirement/requirement-package.yaml`：

```yaml
artifact: { id: ART-20, type: requirement-package, status: 草稿, version: 1, bundle_id: A2-001 }
rules:
  - id: R-004
    description: "退款渠道为退回余额时，退款金额不得超过账户可用余额"
    source: { type: 显式, reference: "ASSET-001 text / BLK-004" }   # 显式|规范|现状|推断|未知|人工
    confidence: 高
    behavior_change: 是          # 是 | 否 | 未知
    confirmation_required: false
    decision_status: 已确认      # 已确认 | 待确认 | 已否决 | 假设
    category: 计费               # 功能|数据|接口|权限|租户|计费|非功能|兼容
    risk: 高
    source_block: BLK-004
    ac_refs: [AC-004]
acceptance_criteria:
  - id: AC-004
    rule_ids: [R-004]
    title: "余额渠道退款金额超过可用余额时拒绝"
    level: 单元                  # 单元 | 集成 | 契约
    preconditions:
      - { given: "账户可用余额", value: 100, unit: CNY, setup_hint: "AccountFixture.givenBalance(tenantId, userId, 100)" }
    steps:
      - action: "调用 RefundService.applyRefund"
        input: { tenantId: "T-001", userId: "U-001", amount: 150, channel: BALANCE }
        stub: [{ target: "AccountService.getAvailableBalance", returns: 100 }]
    then:
      - { assertion_kind: 异常, target: "BizException", expected: "BALANCE_NOT_ENOUGH" }
      - { assertion_kind: 数据, target: "account.available_balance", expected: 100, compare: equals }
    role_scope: "财务"
    tenant_scope: "所有租户"
    automatable: true
    test_hint: { class: "RefundServiceBalanceTest", method: "applyRefund_balanceChannel_amountExceedsBalance_throws", framework: "junit5" }
    non_automatable_reason: null
    manual_verification: null
decisions: []
open_questions: []
conflicts: []
baseline_behavior: []
scope_errors: []
```

`assertion_kind` 六值：异常 / 返回值 / 数据 / 调用次数 / 日志 / HTTP状态。
`automatable=false` 必须写 `non_automatable_reason` 与 `manual_verification`。
有 `uncertainty` 的 AC 不得标 `已确认`，`uncertainty.renders_to` 指一条 OQ。

## 5. ART-30 · 影响包（A3）

`03-impact/impact-package.yaml`，内容：`impacts[]`（触点 + evidence + evidence_gap）、`evidence_gaps[]`、`change_semantics{}`、`biz_functions[]`、`entry_points[]`、`biz_impact[]`、`external_actors[]`、`external_coverage`、`data_contracts[]`、`interface_table_edges[]`、`unmodeled[]`、`unmodeled_check`、`conflicts[]`、`degradations[]`、`cross_checks[]`、`platform_snapshots[]`（可选）。

```yaml
impacts:
  - id: IMPACT-007
    rule_refs: [R-004]
    acceptance_refs: [AC-004]
    impact_type: 必改                # 必改 | 可能 | 只读
    target: { module: refund, file: "src/main/java/com/xxx/RefundService.java", symbol: "RefundService.applyRefund", line: 142 }
    evidence:
      - { type: 静态分析, reference: "src/main/java/com/xxx/RefundService.java:142" }
    business:
      biz_function_refs: [BIZ-0001]
      knowledge_source: 业务图谱       # 业务图谱|知识层|代码入口映射|契约登记|项目技能|不可用
      confidence: 高
    horizontal_kinds: [api]
    external_refs: []
    data_contract_refs: [DC-001]
    sensitivity:
      value_domain: true
      precision: true
      timing: false
      historical_data: false
      performance: false
      idempotency: true
      insensitive_reason: { timing: "金额校验与时间无关", historical_data: "只作用于新单", performance: "无新增查询" }
      verdict: 敏感                 # 敏感 | 不敏感 | 未知
      reason: "余额渠道金额上限是新业务约束"
    risk: 高
    risk_rule_hits: [RSK-05]
    status: 已确认
evidence_gaps:
  - { gap_id: GAP-EV-001, impact_id: IMPACT-011, what: "...", why_static_insufficient: "...", would_mislead: "...", how_to_fill: "..." }
external_actors: []
external_coverage: { complete: true }
data_contracts:
  - id: DC-001
    table: refund_record
    field: channel
    semantic: "退款渠道：ORIGINAL=原路退回，BALANCE=退回余额"
    contract: 外部                  # 内部 | 外部
    writers: [RefundService]
    readers: [ReconciliationJob]
    reconciliation: true
    change_policy: add_only         # 外部字段只允许新增，禁止改语义
unmodeled: []
unmodeled_check:
  manual_dba: { checked: true, hit: false, note: "已核对 DBA 变更群近 90 天任务" }
  wild_script: { checked: true, hit: false, note: "..." }
  unregistered_consumer: { checked: true, hit: false, note: "..." }
  oral_agreement: { checked: true, hit: false, note: "..." }
cross_checks:
  - { type: requirement_code_match, finding: "R-004 与 RefundService:142 现有分支一致" }
```

## 6. ART-40 · 设计包（A4）

`04-design/technical-design-package.yaml`：`designs[]`、`adrs[]`、`file_changes[]`、`ac_test_mapping[]`、`migration{}`、`compatibility{}`、`observability{}`、`rollback{}`、`checklist[]`、`coverage_notes[]`。

```yaml
designs:
  - id: DESIGN-002
    impact_refs: [IMPACT-007]
    ac_refs: [AC-004]
    rules: [R-004]
    description: "在 RefundService.applyRefund 入口增加余额校验"
    status: 已确认
    approach: |
      1. 在 RefundService.applyRefund 参数校验后插入渠道判断
      2. 渠道=BALANCE 时调用 AccountService.getAvailableBalance(tenantId, userId)
      3. 金额 > 可用余额时抛 BizException(BALANCE_NOT_ENOUGH)
    alternatives: "在 Controller 层校验（否决：多入口会漏）"
    section: "退款服务 / 校验"
adrs:
  - id: ADR-001
    title: "余额校验放在 RefundService"
    status: 已采纳                  # 提议 | 已采纳 | 已否决 | 已替代
    context: ["多入口调用退款服务"]
    options:
      - { name: "Service 层统一校验", selected: true, rejected_because: null }
      - { name: "Controller 层校验", selected: false, rejected_because: "多入口会漏" }
    consequences: ["所有入口统一受约束"]
    references: [DESIGN-002]
file_changes:
  - seq: 1
    path: src/test/java/com/xxx/RefundServiceBalanceTest.java
    operation: 新增                  # 新增 | 修改 | 删除
    kind: 测试                       # 生产 | 测试 | 迁移 | 配置
    impact_refs: [IMPACT-007]
    design_refs: [DESIGN-002]
    ac_refs: [AC-004]
    reason: "先写失败测试（TDD 第一步）"
  - seq: 2
    path: src/main/java/com/xxx/RefundService.java
    operation: 修改
    kind: 生产
    impact_refs: [IMPACT-007]
    design_refs: [DESIGN-002]
    reason: "增加余额校验（使 seq=1 的测试转绿）"
ac_test_mapping:
  - ac_id: AC-004
    design_ref: DESIGN-002
    test_files:
      - { path: "src/test/java/com/xxx/RefundServiceBalanceTest.java", method: "applyRefund_balanceChannel_amountExceedsBalance_throws", framework: junit5, seq: 1 }
    coverage: 完整                   # 完整 | 部分 | 无
    note: null
    stub_requirements: [{ target: "AccountService.getAvailableBalance", strategy: mockito_stub }]
    fixtures: [AccountFixture]
migration: { required: false, reason: "不改表结构", steps: [], order: null, rollback: null }
compatibility: { required: false, strategy: "无对外契约变化", contracts: [], deviations: [] }
observability: { logging: "记录校验拒绝日志", metrics: "refund_reject_total", tracing: "沿用现有 traceId", audit: "退款拒绝审计" }
rollback: { strategy: "回滚应用版本即可", data_rollback: "不涉及数据回滚", release_order: "先发布应用", gray_strategy: "按租户灰度" }
checklist:
  - { id: CHK-LAYER, result: 通过, reason: null }
coverage_notes:
  - { ref_id: R-009, note: "本期不实现，已在 G1 确认" }
```

## 7. ART-50 · 评审报告（A5）

`05-review/review-report.yaml`：`conclusion`、`round`、`issues[]`、`conditions[]`、`revision_instructions[]`、`independent_verification{queries[],layers_reviewed[]}`、`ac_verification[]`、`checklist[]`。字段与判定见 `awf-design-review/SKILL.md` 与 `awf/lib/constants.mjs`。

## 8. 视图纪律

- 渲染件不带 `artifact` 头、不版本化、不参与任何 C 规则。
- 三条渲染纪律：由 `--render` 机械渲染；不手工补字段；渲染不改变 `version`、不触发下游失效。
- 人批的是事实源 YAML，不是 Markdown 视图。
