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
    dimensions: [D2, D3]            # 报出它的维度（整合者填）
    horizontal_kinds: [db]           # 属哪些横向类别；不属任何类别写 []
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
  analysis_mode: dimensions         # single | dimensions；single 必须写 single_mode_reason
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
    horizontal: { db: 1, cache: 0, mq: 0, api: 1, permission: 0, tenant: 0 }  # 必须是触点的投影
  dimensions:                       # 维度集合、必做步骤与横向归属见 constants.mjs 的 A3_DIMENSIONS
    D1:
      status: produced              # produced | degraded | failed
      steps: { entry_point_mapping: true, static_review: true, baseline_compare: true }
      horizontal: {}
      knowledge_source: code_entry_mapping   # business_graph | l0_l1 | code_entry_mapping | unavailable
      business_chain_confidence: medium      # 非 business_graph 不得写 high
    D2: { status: produced, steps: { blast_radius: true, static_review: true }, horizontal: {} }
    D3: { status: produced, steps: { static_review: true, horizontal_check: true }, horizontal: { db: 1, cache: 0, mq: 0, api: 1 } }
    D4: { status: produced, steps: { static_review: true, baseline_compare: true, horizontal_check: true }, horizontal: { permission: 0, tenant: 0 } }

cross_checks:                       # 整合者必填；每条必须有 finding，且必须含 requirement_code_match
  - type: requirement_code_match
    finding: "R-004 的余额校验缺口在 applyRefund:142 有静态证据，需求与代码证据一致"
  - type: business_graph_gap
    finding: "业务知识图谱未建：上下游业务链路与历史行为结论降级为 potential"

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
- `retrieval.stats.horizontal` 六项必须都有值（0 也要写），且必须等于从 `impacts[].horizontal_kinds` 重算的计数
- `evidence_gaps[]` 四要素齐全
- 每个触点必须写 `dimensions` 与 `horizontal_kinds`（不属任何类别写 `[]`）
- 横向六类归属唯一：`db`/`cache`/`mq`/`api` 归 D3，`permission`/`tenant` 归 D4；维度不得写别人的类别
- 顶层 `static_reviewed` / `stats.*` 不得掩盖任一维度未做（适配器逐维度复算）
- `status=degraded` 必须写 `degraded_reason` + `evidence_gap`；`status=failed` 直接判 FAIL
- `cross_checks[]` 每条必须有 `finding`，且必须含 `requirement_code_match`

## 分片格式（维度实例写 `03-impact/shards/D<N>.yaml`）

```yaml
dimension: D2
role: code
status: produced              # produced | degraded | failed
steps:
  blast_radius: true
  static_review: true
horizontal: {}                # 只写本维度独占的类别；无则 {}
degraded_reason: null         # status=degraded 必填
evidence_gap: null            # status=degraded/failed 必填四要素
entry_points: []              # 仅 D1
knowledge_source: null        # 仅 D1
business_chain_confidence: null   # 仅 D1
impacts:
  - temp_id: D2-001           # 临时 ID，正式 IMPACT-NNN 由整合者分配
    rule_refs: [R-004]
    acceptance_refs: [AC-004]
    horizontal_kinds: []
    target: { module: refund, file: src/..., symbol: applyRefund, line: 142 }
    impact_type: mandatory
    evidence: [ ... ]
    reason: "..."
    constraints: []
    risk_rule_hits: [RSK-05]  # 不填 risk
    evidence_gap: null
```

**分片实例不得写 `impact-package.yaml`；整合者不得改分片。**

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
## 2. 检索过程（七步逐项留痕 + 四维度状态）
## 2.1 维度状态与知识来源（D1–D4 逐个写 status / degraded_reason / knowledge_source）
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
