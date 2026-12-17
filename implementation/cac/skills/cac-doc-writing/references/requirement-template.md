# ART-20 模板（A2 需求结构化 · V6）

> ART-20 是 A2 规则与决策的事实源：规则、存量行为、待确认问题、冲突、决策与待定项都在这个文件里。
> **验收标准不在本文件**：全部 AC 在独立事实源 **ART-25**（`02-requirement/acceptance-criteria.yaml`，模板见 `acceptance-template.md`）。
> ART-21（需求澄清视图）与 ART-26（问题文档视图）均由适配器 `--render` 生成，**不手工写**。

## ART-20 · `02-requirement/requirement-package.yaml`

```yaml
artifact:
  id: ART-20
  bundle_id: A2-001
  type: requirement-package
  version: 1
  baseline_id: BASE-US-2026-001-01   # B0 冻结时回填/核对
  status: draft
  content_hash: sha256:...

baseline_id: BASE-US-2026-001-01
source_ref: A1-002:v2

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
    decision_refs: []             # 推断转 confirmed 时必须指向 DEC 或 human 来源
    category: billing             # functional|data|api|permission|tenant|billing|non_functional|compatibility
    risk: HIGH
    source_block: BLK-003
    ac_refs: [AC-004]             # 反向引用（指向 ART-25 的 AC），便于 C01 复算

baseline_behavior:                # 存量行为是事实，必须与 rules 分开
  - id: BB-002
    description: "现有退款接口不做余额校验，超额会透支"
    evidence: { type: static_analysis, reference: "file:src/main/java/com/xxx/RefundService.java:142" }
    change: false

open_questions:
  - id: OQ-002
    question: "退款失败后是否需要回滚库存？"
    blocking: true                # true = 阻断 G1，不阻断 Workflow
    status: open                  # open | resolved | deferred
    raised_from: BLK-007
    owner: "产品-李工"             # 必填
    suggested_options:            # 必填：三选一，降低作答成本
      - "回滚，消费失败重试"
      - "不回滚，由人工补偿"
      - "其他（请说明）"
    consequence_if_unanswered: "无法产出 AC-006；A4 事务边界设计缺少依据"
    resolution: null
    renders_to: Q-002             # ART-26 条目编号，由适配器渲染分配

conflicts:
  - id: CONFLICT-001
    between: ["正文 §2.1", "ASSET-001"]
    subject: "退款渠道是否含余额"
    text_a: "渠道仅支持原路退回"
    text_b: "退款渠道 [下拉：原路退回 / 退回余额]"
    status: open                  # open | resolved
    resolution: null
    renders_to: Q-003

decisions:
  - id: DEC-001
    question: "退款失败是否回滚库存？"
    options:
      - "回滚"
      - "不回滚，由补偿任务处理"
    selected: null
    status: pending               # pending | decided | deferred
    decided_by: null              # 真实姓名；由 A0 根据人工决定记录
    decided_at: null
    affects_rules: [R-005]

deferred:                         # 允许 G1 通过，但必须记「由谁决定延期、延期到什么时候」
  - rule_id: R-010
    owner: 李工                    # 必填；无责任人的 deferred 不算延期
    due: 2026-12-20               # 必填
    reason: "等下个迭代的产品口径"

scope_errors: []                  # ART-10 归属判断与需求实质不符时上报；由 WF1 内部退回 A1（不停点）

references: [SPEC-003]            # 引用的规范，必须 ACTIVE（C19）
```

### 字段纪律

1. `source.type=existing` 只能配 `behavior_change: NO`。
2. `inferred` + `confirmation_required=true` 不得 `confirmed`（除非有 DEC 或 `source.type=human`）。
3. `behavior_change` 是三值枚举，`UNKNOWN` 强制 `confirmation_required=true`。
4. `confidence=low` 不得 `confirmed`；须转成 OQ 或 DEC 待定项。
5. `description` 必须是可判定的陈述。
6. 每条非 `rejected` 规则必须被 ART-25 中某条 AC 的 `rule_ids` 覆盖（C01）；规则上的 `ac_refs` 是反向引用。
7. **不得在本文件写 `acceptance_criteria`**；AC 独立成 ART-25，与 ART-20 同 bundle、同版本。
8. OQ 必填 `owner` / `consequence_if_unanswered` / `suggested_options`；`blocking=true` 且 open 的 OQ 阻断 G1，不阻断 Workflow。
9. `conflicts[]` 必须写两方原文 `text_a` / `text_b`；`deferred` 必填 `owner` 与 `due`。
10. 人工答复唯一写入口是 `ART-00.answers[]`（由 A0 记录）；A2 消费后生成新版本，旧版本标 `SUPERSEDED`。

## 关联事实源 · ART-25（独立 AC 契约）

全部验收标准在 `02-requirement/acceptance-criteria.yaml`，格式见 `acceptance-template.md`。ART-20 不包含 AC，ART-25 与 ART-20 同属 `A2-001`、版本一致。

## ART-21 视图 · `02-requirement/requirement-clarification.md`（**不手工写**）

由适配器 `node .cac/lib/verify.mjs --us <US> --render ART-21` 从 ART-20 现取现生成。视图不版本化、不参与判定。章节骨架：

```markdown
# 需求澄清

## 1. 澄清范围
## 2. 规则清单（按 category 分组）
## 3. 验收标准（投影自 ART-25）
## 4. 存量行为（不改的）
## 5. 待确认问题（OQ，按 blocking 分节）
## 6. 冲突
## 7. 术语校验
```

## ART-26 视图 · `02-requirement/open-questions.md`（**不手工写**）

由适配器 `node .cac/lib/verify.mjs --us <US> --render ART-26` 机械渲染，来源为 `ART-10.gaps[]`、`ART-10.blocks[scope=unknown]`（自动生成 OQ）、`ART-20.open_questions[]`、`ART-20.conflicts[]`、`ART-20.rules[confidence=low]`、`ART-20.decisions[status=pending]` 与 `ART-00.answers[]`。每条问题必须有责任人与「不答的后果」；答复只认 `ART-00.answers[]`，人直接改 Markdown 不生效。
