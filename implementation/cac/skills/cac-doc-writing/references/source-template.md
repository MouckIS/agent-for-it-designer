# ART-10 / ART-11 模板（A1 需求获取 · V6）

> ART-10 是 A1 唯一的事实源：快照元数据、内容块、附件识读卡、缺口与后端范围都在这一个文件里。
> `pending_agent_completion` 由 `fetch.mjs` 写入，A1 补齐判断字段后删除。
> ART-11（后端范围视图）由适配器 `--render ART-11` 生成，**不手工写**（视图不参与判定，原 C18 已退役）。

## ART-10 · `01-source/source-package.yaml`

```yaml
artifact:
  id: ART-10
  bundle_id: A1-001
  type: source-package
  version: 1
  baseline_id: BASE-US-2026-001-01
  status: draft                 # draft | final | SUPERSEDED | STALE
  content_hash: sha256:...      # 覆盖整个文件；由适配器或规范化哈希算出

baseline_id: BASE-US-2026-001-01

pending_agent_completion: true  # fetch.mjs 写入；A1 补齐判断字段后删除本字段
# pending_items: [blocks, excluded, gaps, assets.parse_status, assets.text, assets.description, assets.backend_signals]

source:
  source_url: https://platform.internal/us/2026-001
  fetched_at: 2026-12-01T09:30:00Z
  content_hash: sha256:...      # 快照内容哈希
  snapshot: 01-source/raw.md

blocks:
  - id: BLK-001
    title: 退款申请入口
    location: "正文 §2.1 / 图 ASSET-001"
    scope: backend              # backend | shared | frontend | out_of_scope | unknown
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
  - id: BLK-007
    title: 退款失败后的库存处理
    location: "正文 §3.2 待补"
    scope: unknown              # 判不了；适配器据此自动生成一条 OQ（blocking=true）
    reason: null
    related_assets: []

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
    type: missing_asset           # missing_asset | unreadable_image | ambiguous_text | missing_link | external_ref_unreachable
    impact: "无法确认退款失败是否需回滚库存，影响后端事务边界设计"
    action: "请产品补充失败场景流程图，或由业务在 A2 确认"
    blocking: true                # true = 阻断 G1 通过（不是阻断 Workflow / 不是阻断 A1 退出）
    renders_to: Q-001             # ART-26 问题编号，由适配器渲染时分配

external_refs:
  - url: https://...
    title: ...
    summary: ...
```

### 字段纪律

- `pending_agent_completion` 存在即表示本阶段未完成；A1 补完判断字段后**必须删除**。
- `text` 逐字照录，`description` 客观描述，**两者必须分开**；`confidence=low` 的识读卡不得被 A2 直接作为 `explicit` 来源。
- 图内后端信号必须被某个 `backend`/`shared` 块引用（否则 C13 FAIL）。
- `scope=frontend|out_of_scope` 必须在 `excluded[]` 有理由；`scope=unknown` 必须有 `GAP`，并由适配器自动生成 OQ（不是 A1/A2 判断）。
- `gaps[].blocking=true` 表示「不答则 G1 不得通过」（C27 / G1-B11 拦截），**不阻断 Workflow，也不阻断 A1 退出**；A1 不中途停点问人。
- 每张图 `parse_status` ∈ 四态；非 `parsed` 有 `missing_parts` 且已登记 `GAP`（C14）。
- 内容块覆盖全部正文段落，无孤儿段落；剔除必须有理由（C13）。

## ART-11 视图 · `01-source/backend-scope.md`（**不手工写**）

由适配器 `node .cac/lib/verify.mjs --us <US> --render ART-11` 从 ART-10 生成。视图不版本化、不参与判定。固定 10 章：

```markdown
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
