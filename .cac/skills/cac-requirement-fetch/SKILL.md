---
name: cac-requirement-fetch
description: 从内部需求平台按 US 编号获取 US 原始内容（正文、附件、图片、外部参考资料），供 AWF 的 A1 需求获取使用。输入只有 US 编号，平台地址与鉴权由本技能内部持有。当前为占位实现，命令行待补充。
---

# US 获取

**读者**：A1（需求获取）。

## 当前状态：占位

平台对接待补充（命令行实现由维护者补充）。本文件只固定 A1 依赖的契约。

## 1. 目标

取回 US 的**全部**原始内容：

- 正文
- 附件（文档、表格）
- **图片**（原型图、流程图、截图、错误页）
- 外部参考资料链接

## 2. 输入

只有一个：**US 编号**（如 `US-2026-001`）。

A1 **不接收** US 链接或本地文件路径——平台地址与鉴权由本技能内部持有，不由人提供，也不得向人索要。

## 3. 取数与固化

用 US 编号取回正文、附件、图片与外部参考，立即固化：

- `01-source/raw.md` —— US 原文**逐字快照**，只读
- `01-source/assets/` —— 图片与文件原件，只读

并登记：

```yaml
source:
  source_url: <平台侧 US 地址，由本技能给出>
  fetched_at: <ISO 时间>
  content_hash: sha256:<快照内容哈希>
  snapshot: 01-source/raw.md
```

## 4. 最小输出契约

```yaml
fetch:
  us_id: US-2026-001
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
| US 取不到 | `BLOCKED`：缺哪个编号对应的权限/配置，需要谁开通 |
| 附件缺失 | 记 `GAP`，A1 继续：缺哪个附件，影响哪些块 |
| 外部链接不可达 | 记 `GAP`（`external_ref_unreachable`） |

## 5. 铁律

- **取全**：图片不是「附件」，是第一等需求来源
- **固化**：快照与 assets 落盘后**只读**，任何修正必须重新获取并生成新版本
- **留痕**：`source{source_url, fetched_at, content_hash}` 三项非空（C14）
- **不解释**：A1 不解释业务规则，那是 A2 的事
