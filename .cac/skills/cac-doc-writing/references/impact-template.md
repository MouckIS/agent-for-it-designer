# ART-30 / ART-31 / ART-32 模板（A3 影响分析）

## ART-30 · `03-impact/impact-package.yaml`

```yaml
artifact:
  id: ART-30
  bundle_id: A3-001
  type: impact-package
  version: 1
  baseline_id: BASE-001
  content_hash: sha256:...

baseline_id: BASE-001
requirement_ref: A2-001:v1

impacts:
  - id: IMPACT-007
    rule_refs: [R-004]
    acceptance_refs: [AC-004]
    target:
      module: refund
      file: src/main/java/com/xxx/RefundService.java
      symbol: applyRefund
      line: 142
    impact_type: mandatory          # mandatory | potential | read_only
    evidence:
      - type: static_analysis
        reference: "file:src/main/java/com/xxx/RefundService.java:142"
        confidence: high
      - type: static_analysis
        reference: "file:src/main/java/com/xxx/CsRefundController.java:31"
        confidence: high
    affected_features: [退款申请, 余额校验]
    reason: "现有实现不校验余额，需求要求校验"
    constraints: [ "退款流程已在生产运行 3 年，不得改变成功路径的行为" ]
    risk: HIGH
    risk_rule_hits: [RSK-05]        # 只允许 RSK-NN
    status: confirmed               # confirmed | pending | unconfirmed
    evidence_gap: null              # 四要素或 null

retrieval:
  mode: semantic                    # semantic | static
  static_reviewed: true             # 第 3 步静态复核，必须 true
  degraded: []                      # mode=static 时必填
  stats:
    entry_point_mapping: true
    blast_radius: true
    static_review: true
    horizontal_check: true
    baseline_compare: true
    risk_and_conflict: true
    horizontal: { db: 2, cache: 0, mq: 1, api: 3, permission: 1, tenant: 2 }

conflicts:
  - id: CONFLICT-002
    type: cross_us                   # in_flight | cross_us | contract
    us_ids: [US-2026-002]
    description: "US-2026-002 也改 RefundService.applyRefund"
    disposition: "与 US-2026-002 串行，先做本 US"

evidence_gaps:
  - gap_id: GAP-007
    impact_id: IMPACT-011
    what: "退款失败后是否回滚库存"
    why_static_insufficient: "库存扣减在 MQ 消费端，静态无法确定消费失败是否重试"
    would_mislead: "若不回滚而设计成幂等重试，会造成库存少扣"
    how_to_fill: "查预发环境 refund-fail 主题的消费日志，或由业务确认"
    owner: 张工
    due: 2026-12-01
    handled: false

checklist:
  - id: S05
    result: pass                     # pass | fail | not_applicable
    reason: null
```

### 字段纪律

- `mandatory` 至少一条 `graph_proven`/`static_analysis`/`runtime_proven`/`configuration_proven`
- `risk` 必须等于 `risk_rule_hits` 算出的最高等级；无命中不得低于 `MEDIUM`
- `risk_rule_hits` 只写 `RSK-NN`，写中文标签即 FAIL
- `retrieval.stats.horizontal` 六项必须都有值（0 也要写）
- `evidence_gaps[]` 四要素齐全

## ART-31 · `03-impact/impact-analysis.md`

```markdown
---
artifact:
  id: ART-31
  bundle_id: A3-001
  type: impact-analysis
  version: 1
  source_hash: sha256:...
  render_revision: 1
  rendered_from: docs/awf/US-2026-001/03-impact/impact-package.yaml
---

# 影响分析

## 1. 分析范围与输入版本
## 2. 检索过程（七步逐项留痕）
## 3. 必改触点（mandatory）
## 4. 可能触点（potential）与不改的理由
## 5. 只读触点
## 6. 六类横向检查结论
## 7. 存量行为约束
## 8. 风险分级（RSK 命中）
## 9. 冲突
## 10. 证据缺口
```

## ART-32 · `03-impact/evidence-manifest.yaml`

```yaml
artifact:
  id: ART-32
  bundle_id: A3-001
  type: evidence-manifest
  version: 1
  baseline_id: BASE-001
  content_hash: sha256:...

evidence:
  - id: EVIDENCE-001
    impact_id: IMPACT-007
    type: static_analysis
    reference: "file:src/main/java/com/xxx/RefundService.java:142"
    confidence: high
    retrieved_by: L1
    query: "applyRefund"
    note: null
```
