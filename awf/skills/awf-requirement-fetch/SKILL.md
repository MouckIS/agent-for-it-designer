---
name: awf-requirement-fetch
description: AWF US 取数契约：fetch.mjs 的输入、产物、幂等与保留判断规则、失败处置。A1 只读它落盘的产物，不自己取数。
---

# AWF Requirement Fetch

**执行体**：`node awf/lib/fetch.mjs --us <US-ID> [--source <本地文件|http(s) URL>] [--root docs/awf] [--force] [--dry-run]`

## 输入

- 取数源优先级：`--source` > 配置根 `fetch.source`（支持 `{us_id}` 占位）。都没有 → 退出码 2。
- 取数源契约：
  - 本地文件：`.md` 文件即 US 全文；附件放在同名目录下（`US-2026-001.md` → `US-2026-001/`），目录内全部文件按文件名排序取回。
  - HTTP：约定端点返回 JSON `{ body: "<markdown>", attachments: [{name, url}], external_refs: [{url, title}] }`；任一附件下载失败即整体失败。
- 基线必须已登记：`ART-00` 存在且 `environment_baseline` 非空，否则退出码 2（参数或基线缺失）。

## 产物（确定性部分）

```text
01-source/raw.md                US 原文逐字快照（只读）
01-source/assets/<file>         附件原件（只读）
01-source/source-package.yaml   ART-10 骨架：
                                source{source_url, fetched_at, content_hash, snapshot, provider}
                                assets[]{id, path, type, size, sha256}
                                external_refs[]
                                blocks[] / excluded[] / gaps[] 为空
                                pending_agent_completion 标记未完成
```

- `assets[]` 按文件名排序分配 `ASSET-001…`；`type` ∈ `图片` / `文档` / `其他`。
- `path` 形如 `01-source/assets/<name>`。
- 骨架不做判断：不写 `parse_status` / `text` / `description` / `scope`。

## 幂等、只读与保留判断

- 同一份内容重复运行：不写盘、不升版本，返回 `unchanged: true`。
- 快照只读：内容已变且无 `--force` → 拒绝（退出码 1），必须显式 `--force` 生成新版本（`artifact.version` +1，不原地覆盖）。
- `--force` 重取时保留已有判断字段：`blocks[]`、`excluded[]`、`gaps[]`、`backend_scope` 与各资产的 `kind` / `parse_status` / `text` / `description` / `confidence` / `missing_parts` / `backend_signals` / `related_blocks`。
- `--dry-run` 只返回计划，不写文件。

## 输出（FETCH_SCHEMA）

`{ok, us_id, provider, source_url, fetched_at, content_hash, snapshot, assets_total, assets[], version, written[], unchanged, preserved_judgment[], errors[]}`

退出码：0 成功（含内容未变）；1 取数失败；2 参数或基线缺失。

## A1 的职责边界

- A1 **只做判断**：读 `source-package.yaml`、`raw.md`、`assets/`，补图片识读卡、内容块、排除项与缺口，然后删除 `pending_agent_completion`。
- 不重新下载、不改快照与 assets、不改 id/path；取不到就登记 `GAP` 并继续，不停点。
