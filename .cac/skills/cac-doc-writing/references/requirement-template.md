# ART-20 / ART-21 / ART-22 模板（A2 需求澄清）

## ART-20 · `02-requirement/requirement-package.yaml`

```yaml
artifact:
  id: ART-20
  bundle_id: A2-001
  type: requirement-package
  version: 1
  baseline_id: BASE-001
  content_hash: sha256:...

baseline_id: BASE-001
source_ref: A1-001:v1

rules:
  - id: R-004
    description: "退款渠道为退回余额时，退款金额不得超过账户可用余额"
    source:
      type: explicit              # explicit|specification|existing|inferred|unknown|human
      reference: "ASSET-001 text / BLK-003"
    confidence: high              # high | medium | low
    behavior_change: YES          # YES | NO | UNKNOWN —— 枚举，不许布尔
    confirmation_required: false
    decision_status: confirmed    # confirmed | pending | rejected | assumption
    decision_refs: []             # 推断转 confirmed 时必须指向 DEC
    category: billing             # functional|data|api|permission|tenant|billing|non_functional|compatibility
    risk: HIGH
    source_block: BLK-003

baseline_behavior:                # 存量行为是事实，必须与 rules 分开
  - id: BB-002
    description: "现有退款接口不做余额校验，超额会透支"
    evidence: { type: static_analysis, reference: "src/main/java/com/xxx/RefundService.java:142" }
    change: false

acceptance_criteria:
  - id: AC-004
    rule_ids: [R-004]
    preconditions: "账户可用余额 100 元"
    steps:
      - "发起退款，渠道=退回余额，金额=150"
    expected: "接口返回 400，错误码 BALANCE_NOT_ENOUGH，账户余额不变"
    role_scope: "财务"
    tenant_scope: "所有租户"

open_questions:
  - id: OQ-002
    question: "退款失败后是否需要回滚库存？"
    blocking: true
    status: open                  # open | resolved | deferred
    raised_from: BLK-007
    resolution: null

conflicts:
  - id: CONFLICT-001
    type: spec_vs_us
    description: "..."
    status: open
    disposition: null

scope_errors: []                  # ART-10 归属判断与需求实质不符时上报，由 WF1 退回 A1

references: [SPEC-003]            # 引用的规范，必须 ACTIVE（C19）
```

### 五条硬规则

1. `source.type=existing` 只能配 `behavior_change: NO`
2. `inferred` + `confirmation_required=true` 不得 `confirmed`（除非有 DEC 或 `source.type=human`）
3. `behavior_change` 是三值枚举，`UNKNOWN` 强制 `confirmation_required=true`
4. `confidence=low` 不得 `confirmed`
5. `description` 必须是可判定的陈述

## ART-21 · `02-requirement/requirement-clarification.md`

```markdown
---
artifact:
  id: ART-21
  bundle_id: A2-001
  type: requirement-clarification
  version: 1
  source_hash: sha256:...
  render_revision: 1
  rendered_from: docs/awf/US-2026-001/02-requirement/requirement-package.yaml
---

# 需求澄清

## 1. 澄清范围
## 2. 规则清单（按 category 分组）
## 3. 验收标准
## 4. 存量行为（不改的）
## 5. 待确认问题（OQ）
## 6. 冲突
## 7. 术语校验
```

## ART-22 · `02-requirement/decision-log.yaml`

```yaml
artifact:
  id: ART-22
  bundle_id: A2-001
  type: decision-log
  version: 1
  baseline_id: BASE-001
  content_hash: sha256:...

decisions:
  - id: DEC-001
    question: "退款失败是否回滚库存？"
    options:
      - "回滚"
      - "不回滚，由补偿任务处理"
    selected: null
    status: pending               # pending | decided | deferred
    decided_by: null              # 真实姓名
    decided_at: null
    affects_rules: [R-005]

deferred:                         # 允许通过 G1，但必须记「由谁决定延期」
  - rule_id: R-010
    owner: 李工
    due: 2026-12-20
    reason: "等下个迭代的产品口径"
```
