---
name: cac-doc-writing
description: AWF（V5）产物写作规范与五类产物模板：需求获取包、需求澄清包、影响分析包、技术设计包、评审报告。落盘 Markdown 前必须读取，保证章节、状态标记、证据引用与双产物一致。
---

# 产物写作规范

**读者**：A1–A5 落盘产物前。

## 1. 双产物纪律

| 项 | 规定 |
| --- | --- |
| 事实源 | YAML。**所有机器判定读 YAML**。 |
| 渲染件 | Markdown。由你按模板渲染，人可以读，**不作为判定依据**。 |
| 一致性 | C18：`version` 相等、`source_hash == source.content_hash`、`artifact.id` 相等 |
| 渲染时机 | 每次 YAML 版本变更后立即重渲染 |
| 人工修改 | 写 `human_edits[]`，记 `{file, type, at, field_summary, recheck_gate}` |

### 三条渲染纪律

1. Markdown **只能**由 YAML 渲染，**不得手工编辑正文**（手工改会被 C18 的 `source_hash` 失配抓到）。
2. 改 YAML 必须重渲染并把 `version` 递增；只重渲染不改内容时 `render_revision` 递增、`version` 不变。
3. `01-source/raw.md` 与 `01-source/assets/` **只读**。

## 2. 事实源公共头

```yaml
artifact:
  id: ART-40
  bundle_id: A4-001
  type: design-package
  version: 2
  baseline_id: BASE-001
  content_hash: sha256:9f2a...   # 本文件去掉 content_hash 后的规范化哈希
```

**`content_hash` 覆盖整个文件**（公共头 + 全部正文）。计算方式：

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage A4 --write-coverage   # 适配器会算
```

手工计算：把文件去掉 `artifact.content_hash` 字段后按键字典序规范化（2 空格缩进、LF 行尾、无注释），再取 sha256。

## 3. 渲染件公共头

```markdown
---
artifact:
  id: ART-40
  bundle_id: A4-001
  type: design-package
  version: 2                    # 必须与事实源相同
  source_hash: sha256:9f2a...   # 等于事实源的 content_hash
  render_revision: 3            # 仅文字性重渲染时递增
  rendered_from: docs/awf/US-2026-001/04-design/technical-design-package.yaml
---
```

## 4. 写作通则

### 4.1 状态标记

- `run_mode=draft` 时，Markdown **首行必须有 DRAFT 横幅**：`> **DRAFT** —— 本产物未评审，不得作为开发交接依据。`
- 产物 `status=STALE` 时首行标 `> **STALE** —— 上游已变化，本产物需重算。`

### 4.2 证据引用格式

| 类型 | 格式 |
| --- | --- |
| 代码位置 | `file:src/main/java/com/xxx/RefundService.java:142` |
| 图谱节点 | `graph:<node-id>`（**必须复核到 `file:line`**） |
| 运行时 | `runtime:<source>` + 时间窗 |
| 配置 | 配置键 + 来源环境 |
| 需求源 | `BLK-NNN` / `ASSET-NNN` |

**`symbolId` 会过期，不得写进产物当证据**，一律转成 `path:line`。

### 4.3 编号纪律

编号一旦发布**不得复用、不得改义**。新增只能追加段号，**不得插号**。

### 4.4 不写散文

产物是给机器判定与给人核对用的，不是文章：

- 不写「我们认为」「显然」「应该没问题」
- 写可判定的陈述：规则、字段、位置、条件
- 缺证据就写 `evidence_gap`，不写「未发现问题」

## 5. 五类模板

| 阶段 | 模板 | 产物 |
| --- | --- | --- |
| A1 | `references/source-template.md` | ART-10 / ART-11 |
| A2 | `references/requirement-template.md` | ART-20 / ART-21 / ART-22 |
| A3 | `references/impact-template.md` | ART-30 / ART-31 / ART-32 |
| A4 | `references/design-template.md` | ART-40 / ART-41 / ART-42 / ART-44 |
| A5 | `references/review-template.md` | ART-50 / ART-51 / ART-52 |

模板缺失时用内建最小骨架，并在 `workflow-report.md` 记 `template_missing`。
