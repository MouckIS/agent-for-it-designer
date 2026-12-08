# ART-10 / ART-11 模板（A1 需求获取）

## ART-10 · `01-source/source-package.yaml`

```yaml
artifact:
  id: ART-10
  bundle_id: A1-001
  type: source-package
  version: 1
  baseline_id: BASE-001
  content_hash: sha256:...        # 覆盖整个文件；由适配器或规范化哈希算出

baseline_id: BASE-001

source:
  source_url: https://platform.internal/us/2026-001
  fetched_at: 2026-12-01T09:30:00Z
  content_hash: sha256:...        # 快照内容哈希
  snapshot: 01-source/raw.md

blocks:
  - id: BLK-001
    title: 退款申请入口
    location: "正文 §2.1 / 图 ASSET-001"
    scope: backend                # backend | shared | frontend | out_of_scope | unknown
    reason: null
    related_assets: [ASSET-001]
  - id: BLK-002
    title: 退款弹窗交互样式
    location: "图 ASSET-001"
    scope: frontend
    reason: "纯视觉与交互，无接口/字段信息；接口信息已单独成 BLK-003"
    related_assets: [ASSET-001]
  - id: BLK-003
    title: 退款接口与渠道枚举
    location: "图 ASSET-001"
    scope: shared
    reason: null
    related_assets: [ASSET-001]

excluded:
  - block_id: BLK-002
    category: frontend
    reason: "纯视觉交互；ASSET-001 中的接口与字段已单独成 BLK-003"

assets:
  - id: ASSET-001
    path: 01-source/assets/refund-dialog.png
    type: image
    original_name: 退款弹窗.png
    kind: prototype               # prototype | flow | table | screenshot | error_page | other
    parse_status: parsed          # parsed | partial | unreadable | unsupported
    text: |
      【逐字照录，不改写、不概括】
      退款金额 [输入框]
      退款渠道 [下拉：原路退回 / 退回余额]
      按钮：确认退款 / 取消
    description: |
      退款申请弹窗，含金额与渠道两个输入项。渠道下拉有两个选项。
    backend_signals:
      - "POST /api/refund/apply"
      - "refundAmount"
      - "refundChannel=ORIGINAL|BALANCE"
    related_blocks: [BLK-003]
    confidence: high              # high | medium | low
    missing_parts: []             # 非 parsed 时必填
    gap_ids: []

gaps:
  - id: GAP-003
    block_id: BLK-007
    type: unreadable_image        # missing_asset | unreadable_image | ambiguous_text | missing_link | external_ref_unreachable
    impact: "无法确认退款失败是否需回滚库存，影响后端事务边界设计"
    action: "请产品补充失败场景流程图，或由业务在 A2 确认"
    affects_backend: true
    handled: false

external_refs:
  - url: https://...
    title: ...
    summary: ...
```

### 字段纪律

- `text` 逐字照录，`description` 客观描述，**两者必须分开**（§5.3.3）
- `confidence=low` 的识读卡不得被 A2 直接作为 `explicit` 来源
- 图内后端信号必须被某个 `backend`/`shared` 块引用（否则 C13 FAIL）
- `scope=frontend|out_of_scope` 必须在 `excluded[]` 有理由
- `gaps[].affects_backend=true` 且未处理 → A1 不得标记完成，必须 `BLOCKED`

## ART-11 · `01-source/backend-scope.md`（固定 10 章）

```markdown
---
artifact:
  id: ART-11
  bundle_id: A1-001
  type: backend-scope
  version: 1
  source_hash: sha256:...         # 等于 ART-10 的 content_hash
  render_revision: 1
  rendered_from: docs/awf/US-2026-001/01-source/source-package.yaml
---

# 后端范围说明

## 1. 需求来源
## 2. 快照信息
## 3. 内容结构与归属
## 4. 后端范围清单
## 5. 共用约定（接口/字段/错误码的跨块约定）
## 6. 前端范围（仅背景，不展开）
## 7. 剔除项与理由
## 8. 外部参考摘要
## 9. 附件与图片解析（识读卡汇总）
## 10. 获取缺口与建议
```
