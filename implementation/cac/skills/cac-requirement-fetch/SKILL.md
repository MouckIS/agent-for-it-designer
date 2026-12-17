---
name: cac-requirement-fetch
description: 按 US 编号取回 US 原始内容（正文、附件、图片、外部参考资料）。取数由确定性取数器 .cac/lib/fetch.mjs 执行——纯 IO，不需要模型判断；产物骨架以 pending_agent_completion 标记未完成，A1 只补判断字段。本技能定义取数契约、产物格式、gaps[].blocking 语义与失败处置，供 A1 与 A0 使用。
---

# US 获取

**读者**：A1（读产物做判断）、A0（配置取数源、处理取数失败）。

## 1. 为什么是代码而不是 Agent

「按编号取回正文与附件、落盘、算哈希、分配资产编号」没有任何判断成分——它是 IO。交给模型做的代价是真实存在的：

| 交给模型 | 交给代码 |
| --- | --- |
| 同一个 US 两次运行可能得到不同的 asset 编号 | 编号按文件名排序分配，必然一致 |
| 可能漏下载某个附件，C14 只能事后发现「文件不存在」 | 每个附件逐个校验，任一失败即整体失败 |
| `fetched_at` 语义可能漂移 | 统一为一次取数的实际时刻 |
| 快照可能被顺手改写 | 内容哈希不一即拒绝，必须 `--force` |
| 重跑可能抹掉已做的识图成果 | 判断字段原样保留 |

所以取数归 `fetch.mjs`，**A1 只做需要判断的部分**（读图、划块、判归属）。

## 1.1 V6 边界（不停点）

- `fetch.mjs` 产出 `01-source/raw.md`、`01-source/assets/` 与 `ART-10` 骨架；骨架里 `source{}`、`assets[]`、`external_refs[]` 已填好，**`blocks[]`、`excluded[]`、`gaps[]` 与图片 `parse_status` 留空待 A1 判断**，并以 `pending_agent_completion` 显式标记「本阶段未完成」。A1 补齐后删除该字段。
- **A1 只补判断**：不重新取数、不改快照与附件（只读），不解释业务规则（那是 A2）。
- **`gaps[].blocking` 阻断 G1，不阻断 WF1**：任何缺口（图片不可识别、附件缺失、正文歧义、外链不可达）都**记 `GAP` 继续**，由适配器渲染进 `ART-26` 第一节，由人在 G1 回答；不因缺口 `BLOCKED`，也不中途停点问人。
- **`scope=unknown` 的块**：A1 落盘后适配器自动为每个 `scope=unknown` 生成一条 `OQ`（`blocking: true`，`suggested_options` 含「归后端/归前端/本期不做」），不阻断 A1 退出；「unknown 都有主」才算完整。
- 只有取数或预检**硬失败**（取不到源、正文为空、附件下载失败、缺 ART-01/`baseline_id`）才 `BLOCKED`——「缺少信息」不停，「缺少能力」才停。

## 2. 输入

只有一个：**US 编号**（如 `US-2026-001`），加上取数源。

取数源三种给法，优先级从高到低：

1. 命令行 `--source <路径或 URL>`
2. Workflow 参数 `args.source`
3. 配置根 `fetch.source`（支持 `{us_id}` 占位）

**不向人索要链接**：平台地址与鉴权属于部署配置，登记在配置根，不写在 prompt 里。

## 3. 执行

```bash
# 本地文件（同目录下同名文件夹内的文件全部作为附件）
node .cac/lib/fetch.mjs --us US-2026-001 --source docs/requirements/US-2026-001.md

# HTTP 端点
node .cac/lib/fetch.mjs --us US-2026-001 --source https://platform.internal/api/us/US-2026-001

# 只报告不写盘
node .cac/lib/fetch.mjs --us US-2026-001 --source ... --dry-run

# 内容已变、确认要重新获取（生成新版本，不原地覆盖）
node .cac/lib/fetch.mjs --us US-2026-001 --source ... --force
```

退出码：`0` 成功（含「内容未变」）、`1` 取数失败、`2` 参数或基线缺失。

## 4. 取数源的两种形态

### 4.1 本地文件

给一个 `.md` 路径。附件按约定放在**同名目录**下：

```text
docs/requirements/
├── US-2026-001.md            ← 正文
└── US-2026-001/              ← 附件目录（去掉扩展名）
    ├── 退款弹窗.png
    └── 附件表.xlsx
```

目录内全部文件按文件名排序后依次分配 `ASSET-001`、`ASSET-002`……编号可复算。

### 4.2 HTTP 端点

`GET <url>` 返回 JSON：

```json
{
  "body": "# US 正文 markdown",
  "attachments": [
    { "name": "退款弹窗.png", "url": "https://.../a.png" }
  ],
  "external_refs": [
    { "url": "https://...", "title": "外部参考" }
  ]
}
```

附件按 `url` 逐个下载。**任何一个下载失败都是整体失败**——不静默跳过，因为「少一张图」在 A1 之后无法被发现。

## 5. 产出

### 5.1 落盘文件

- `01-source/raw.md` —— 正文逐字快照，**只读**
- `01-source/assets/` —— 附件原件，**只读**
- `01-source/source-package.yaml` —— ART-10 骨架

### 5.2 ART-10 骨架：哪些是「已确定」，哪些是「待判断」

```yaml
artifact:
  id: ART-10
  bundle_id: A1-001
  version: 1
  content_hash: sha256:...        # 已算好

baseline_id: BASE-001              # 从 ART-01 读，缺失时退出码 2

source:                            # 已确定（事实）
  source_url: file:///.../US-2026-001.md
  fetched_at: 2026-12-13T07:51:48Z
  content_hash: sha256:...         # 正文快照的哈希
  snapshot: 01-source/raw.md
  provider: file                   # file | http

blocks: []                         # 待 A1 判断
excluded: []                       # 待 A1 判断
assets:                            # id/path/type/size/sha256 已确定
  - id: ASSET-001
    path: 01-source/assets/附件表.xlsx
    type: document                 # image | document | other
    original_name: 附件表.xlsx
    size: 3
    sha256: sha256:...
external_refs: []                  # 已确定（来自取数源）
gaps: []                           # 待 A1 判断

pending_agent_completion:          # 未完成标记
  - blocks[] 内容块与 scope 归属
  - assets[].parse_status / text / description（仅 image）
```

**`pending_agent_completion` 是设计意图，不是遗留问题。** 没有它，一个只有骨架的 ART-10 会被误读成「取回来了但内容为空」，而实际上它只是还没被理解。A1 补齐后必须删除该字段。

`gaps[]` 每条含 `id`/`block_id`/`type`/`impact`/`action`/`blocking`/`renders_to`；`blocking: true` 的缺口不阻断 WF1 推进，但**阻断 G1 通过**（`G1-B10`/`G1-B11`：`ART-26` 未答阻断项由 C27 拦截）。

`type=image` 的资产**不写** `parse_status`：代码判不出图上写了什么，编一个 `parsed` 就是伪造。这个字段只能由 A1 读过图后填。

## 6. 幂等与版本

| 场景 | 行为 |
| --- | --- |
| 首次取回 | 写快照与附件，ART-10 `version: 1` |
| 内容未变、重跑 | 不写盘、不升版本，返回 `unchanged: true` |
| 内容已变、无 `--force` | **拒绝**（快照只读），退出码 1 |
| 内容已变、有 `--force` | 覆盖快照，`version + 1` |
| 重跑且 A1 已补判断 | 保留 `blocks[]` / `excluded[]` / `gaps[]` / 各资产的 `parse_status` 等 |

**为什么内容变了要拒绝而不是自动覆盖**：快照是整条追溯链的起点（`content_hash` 进 C14，变更触发 `source` 类重跑）。自动覆盖会让「需求是什么时候变的」这件事消失在历史里。必须有人显式决定重新获取。

## 7. 失败处置

| 失败 | 退出码 | 处置 |
| --- | --- | --- |
| 取数源不存在 / 不可达 | 1 | `BLOCKED`：确认配置根 `fetch.source` 或 `args.source` |
| 正文为空 | 1 | `BLOCKED`：空快照不算取回成功，不生成 |
| 某个附件下载失败 | 1 | `BLOCKED`：整体失败，不跳过 |
| 快照已存在且内容不同 | 1 | 需人确认后用 `--force` 重新获取 |
| 缺 ART-01（或 `baseline_id`） | 2 | 先跑 `cac-start` 登记基线。A0 不猜基线 |
| 没有取数源 | 2 | 配置根登记 `fetch.source`，或本轮给 `--source` |

## 8. 铁律

- **取数不由模型做**：模型读图、判断、留痕；取回、落盘、算哈希归代码
- **取全**：图片不是「附件」，是第一等需求来源
- **固化**：快照与 assets 落盘后只读，任何修正必须重新获取并生成新版本
- **留痕**：`source{source_url, fetched_at, content_hash}` 三项非空（C14）
- **不猜**：取不到就失败，不用空快照、不编 `parse_status` 顶替
- **不解释**：A1 不解释业务规则，那是 A2 的事
