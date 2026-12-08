---
name: cac-requirement-fetch
description: 从内部需求平台获取 US 原始内容（正文、附件、图片、外部参考资料），供 AWF 的 A1 需求获取使用。当前为占位实现，平台对接待补充。
---

# US 获取

**读者**：A1（需求获取）。

## 当前状态：占位

平台对接待补充。接入前，A1 按下面的人工提供路径工作。

## 1. 目标

取回 US 的**全部**原始内容：

- 正文
- 附件（文档、表格）
- **图片**（原型图、流程图、截图、错误页）
- 外部参考资料链接

## 2. 人工提供路径（当前可用）

由人提供以下之一：

- US 平台链接（A1 用 WebFetch 取回）
- 本地文件路径（A1 用 Read 读取）

A1 固化快照到 `01-source/raw.md`，附件原件放 `01-source/assets/`，并登记：

```yaml
source:
  source_url: <链接或本地路径>
  fetched_at: <ISO 时间>
  content_hash: sha256:<快照内容哈希>
  snapshot: 01-source/raw.md
```

## 3. 接入平台后的契约

```yaml
fetch:
  us_id: US-2026-001
  platform_url: https://platform.internal/us/2026-001
  returns:
    body: <markdown>
    attachments:
      - name: 退款弹窗.png
        type: image
        url: ...
    external_refs:
      - url: ...
        title: ...
```

### 失败处置

| 失败 | 处置 |
| --- | --- |
| US 取不到 | `BLOCKED`：缺哪个 URL/权限，需要谁开通 |
| 附件缺失 | 记 `GAP`，A1 继续：缺哪个附件，影响哪些块 |
| 外部链接不可达 | 记 `GAP`（`external_ref_unreachable`） |

## 4. 铁律

- **取全**：图片不是「附件」，是第一等需求来源
- **固化**：快照与 assets 落盘后**只读**，任何修正必须重新获取并生成新版本
- **留痕**：`source{source_url, fetched_at, content_hash}` 三项非空（C14）
- **不解释**：A1 不解释业务规则，那是 A2 的事
