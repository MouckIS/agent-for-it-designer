# ART-50 / ART-51 / ART-52 模板（A5 独立评审）

## ART-50 · `05-review/review-report.yaml`

```yaml
artifact:
  id: ART-50
  bundle_id: A5-001
  type: review-report
  version: 1
  baseline_id: BASE-001
  content_hash: sha256:...

baseline_id: BASE-001
design_ref: A4-001:v1

conclusion: CONDITIONAL_PASS       # PASS | CONDITIONAL_PASS | FAIL
round: 1

independent_verification:
  queries:
    - query: "applyRefund"
      scope: "RefundService 调用方"
      reused_from_a3: false        # 必须 false
    - query: "csRefund"
      scope: "客服入口 IMPACT-009"
      reused_from_a3: false
    # …≥10 条
  layers_reviewed: [L1, L2, L3, L4, L5, L6, L7, L8]
  missed_impacts:
    - id: IMPACT-012
      note: "定时补单入口也调用 applyRefund，A3 未识别"
      evidence: "file:src/main/java/com/xxx/RefundJob.java:57"
  coverage_recomputed: true
  checklist_recomputed: true

issues:
  - id: REVIEW-003
    category: impact_coverage
    description: "客服入口的退款也会走 RefundService.applyRefund，A3 未识别"
    references: [IMPACT-007]
    evidence: [ "file:src/main/java/com/xxx/CsRefundController.java:31" ]
    recommendation: "补充 IMPACT-012 并在设计里覆盖"
    return_to: A3                 # A1 | A2 | A3 | A4
    status: open                   # open | closed | accepted
    blocking: true
    severity: blocker              # blocker | high | medium | low
    check: L2

conditions:
  - id: COND-001
    description: "补充客服入口影响点与设计"
    close_condition: "ART-30 新增 IMPACT-012 且 ART-40 覆盖它"
    owner: 张工
    status: open                   # open | closed
    closed_at: null
    closed_by: null
    closed_note: null

checklist:
  - id: S05
    result: pass
    reason: null
```

### 字段纪律

- `conclusion` 必须与 `issues` 自洽：`FAIL` 必有 blocking open；`PASS` 必无
- `independent_verification.queries` ≥10 条，`reused_from_a3` 必须 false
- `layers_reviewed` 八层齐全
- 每个 issue 必须有 `evidence`、`return_to`、`check`
- `CONDITIONAL_PASS` 的每个条件必须有 `close_condition` 与 `owner`

## ART-51 · `05-review/review-report.md`

```markdown
---
artifact:
  id: ART-51
  bundle_id: A5-001
  type: review-report-md
  version: 1
  source_hash: sha256:...
  render_revision: 1
  rendered_from: docs/awf/US-2026-001/05-review/review-report.yaml
---

# 设计评审报告

## 1. 评审结论
## 2. 独立检索记录
## 3. 八层评审逐层结论
## 4. A3 未识别的触点
## 5. 问题清单
## 6. 条件与关闭要求
## 7. 覆盖矩阵独立复算
## 8. 检查项复核
```

## ART-52 · `05-review/revision-instructions.yaml`（FAIL 时必写）

```yaml
artifact:
  id: ART-52
  bundle_id: A5-001
  type: revision-instructions
  version: 1
  baseline_id: BASE-001
  content_hash: sha256:...

round: 1
target_agent: A3                   # A1 | A2 | A3 | A4
return_to: A3
issues: [REVIEW-003]
invalidated_artifacts: [ART-30, ART-31, ART-32]
preserved_artifacts: [ART-10, ART-20, ART-40]
required_response:
  - "逐条回应 REVIEW-003：补充 IMPACT-012 的证据与风险"
```

## DISPUTE.md（仅返工轮次用尽时）

```markdown
# 争议报告

## 分歧点
（各方原话，不改写）

## 双方证据
- A2：...
- A5：...

## 已尝试的处置
## 需要谁裁决
（角色 + 具体人）
```
