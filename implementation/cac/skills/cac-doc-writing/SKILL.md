---
name: cac-doc-writing
description: AWF（V6）产物写作规范与模板：需求获取包 ART-10、结构化需求包 ART-20、独立验收标准包 ART-25（TDD 契约）、影响分析包 ART-30、技术设计包 ART-40、独立评审报告 ART-50，以及按需渲染的视图。落盘 YAML 事实源或阅读视图前必须读取，保证字段、状态标记与证据引用符合 V6 单一事实源纪律。
---

# 产物写作规范（V6）

**读者**：A1–A5 落盘产物前。**事实源是 YAML，机器判定只读事实源；Markdown 视图由适配器按需渲染，不手工写。**

> 状态集、C 规则、RSK 规则、证据类型、AC 枚举与预算的唯一事实源是 `.cac/lib/constants.mjs` 与配置根 `.cac/cac-config.yaml`（路径/默认值）。本文只讲写作规范，不复写完整状态表、C 规则表或 RSK 表。

## 1. 单一事实源与渲染纪律

| 项 | 规定 |
| --- | --- |
| 事实源 | 11 个版本化 YAML：`ART-00 / 01 / 04 / 05 / 10 / 20 / 25 / 30 / 40 / 43 / 50`。**所有机器判定只读它们。** |
| 人读视图 | 7 份：`ART-11 / 21 / 26 / 31 / 41 / 51 / 53`。由适配器 `--render ART-XX` 按需生成，**不版本化、不参与判定、不带入判定链**。 |
| 视图生成 | **不手工写、不手工编辑**视图；改了下次渲染就没了。 |
| 视图与事实源 | 原 C18 已退役（视图不再参与判定）；事实源防篡改由自检项 `SRC-HASH` 与 `C28`（B0/WF2 入口比对冻结哈希）承接。 |
| 修改方式 | 改内容只能改事实源并把事实源 `version` 递增；改版本不得原地覆盖。 |
| 只读输入 | `01-source/raw.md` 与 `01-source/assets/` **只读**；任何修正都必须重新获取并生成新版本。 |
| 人工修改 | 按变化类别走重跑/重渲染；语义变化必须由对应专业 Subagent 产出新 bundle，旧版本保留 `SUPERSEDED`/`STALE`。 |

### 三条渲染纪律

1. 视图由 `--render` 生成，禁止手工编辑正文。
2. 改内容只能改事实源，并把事实源的 `version` 递增；仅文字性重渲染时 `render_revision` 递增、`version` 不变。
3. `01-source/raw.md` 与 `01-source/assets/` **只读**。

### 产物状态（写在事实源 `artifact.status`）

- 取值只有：`draft` / `final` / `SUPERSEDED` / `STALE`。
- `draft`/`final` **只是产物生命周期状态**，不表达流程的松紧；不存在独立的模式切换。
- `SUPERSEDED` 表示被新版本替代；`STALE` 表示上游已变化、本产物需重算。
- `final` 是终态，不可原地修改；要改必须新版本。

## 2. 事实源公共头

```yaml
artifact:
  id: ART-40
  bundle_id: A4-001
  type: design-package
  version: 2
  baseline_id: BASE-US-2026-001-01   # B0 分配/回填；ART-25 在 A2 阶段可为 null，B0 冻结时回填
  status: draft                      # draft | final | SUPERSEDED | STALE
  content_hash: sha256:9f2a...       # 本文件去掉 content_hash 后的规范化哈希
```

**`content_hash` 覆盖整个文件**（公共头 + 全部正文）。计算方式：

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage A4 --write-coverage   # 适配器会算
```

手工计算：把文件去掉 `artifact.content_hash` 字段后按键字典序规范化（2 空格缩进、LF 行尾、无注释），再取 sha256。B0 冻结的哈希口径与 `SRC-HASH` 完全一致。

`baseline_id` 与 `version` 是两个维度：`version` 是该文件改了几次，`baseline_id` 是这一批输入被一起冻结成了哪份基线（由 B0 写 `ART-05`）。**A1–A5 不得改写 `ART-05` 或其他冻结文件。**

## 3. 视图的渲染

视图由适配器 `--render ART-XX` 从事实源生成（`--render-all` 生成七份；`ART-53` 仅在 `TERMINATED` 时显式渲染）。**视图不是版本化产物，不参与任何 C 规则，缺了不算缺陷**（`ART-53` 在 `TERMINATED` 时除外）。模板里的视图章节骨架只用于安排事实源字段顺序，**不要手工写到视图文件里**。

## 4. 写作通则

### 4.1 编号与引用

- 编号一旦发布**不得复用、不得改义**。新增只能追加段号，**不得插号**。
- 跨阶段引用一律写 `bundle:vN`（如 `A2-001:v2`）或 `ART-25:v2`；产物自身用 `ART-XX`。
- 被精简/合并的编号保留历史含义（如原 ART-32/44/52 已并入上游；ART-21/31/41/51 降级为视图；C18 已退役）。

### 4.2 证据引用格式

| 类型 | 格式 |
| --- | --- |
| 代码位置 | `file:src/main/java/com/xxx/RefundService.java:142` |
| 图谱节点 | `graph:<node-id>`（**必须复核到 `file:line`**） |
| 运行时 | `runtime:<source>` + 时间窗 |
| 配置 | 配置键 + 来源环境 |
| 契约登记 | `registry:<registry_id>`（`contract_declared` 必须附 `verified` 与平台快照 `snapshot_ref`） |
| 需求源 | `BLK-NNN` / `ASSET-NNN` |

**`symbolId` 会过期，不得写进产物当证据**，一律转成 `path:line`。

`contract_declared` 证据**不能单独支撑 `mandatory`**，必须与 `configuration_proven`（平台快照核对）配对；`evidence_gap` 四要素缺一即无效。

### 4.3 不写散文

产物是给机器判定与给人核对用的，不是文章：

- 不写「我们认为」「显然」「应该没问题」
- 写可判定的陈述：规则、字段、位置、条件
- 缺证据就写 `evidence_gap`，不写「未发现问题」
- 所有疑问必须落盘到字段（`gaps[]` / `open_questions[]` / `conflicts[]` / `evidence_gaps[]` / `issues[]`），**不在执行中途停点问人**

### 4.4 V6 新增字段纪律

- **AC 独立成包**：全部 AC 在 `ART-25`（`acceptance-criteria.yaml`），**不写在 ART-20 内**；字段见 `references/acceptance-template.md`。
- **AC 可断言**：`then[]` 每项含 `assertion_kind`（`exception`/`return`/`data`/`call_count`/`log`/`http_status`）、`target`、`expected`（可选 `compare`）；`automatable=true` 需 `test_hint{class, method, framework}`；`automatable=false` 需 `non_automatable_reason` + `manual_verification`。
- **OQ 可作答**：`owner`、`consequence_if_unanswered`、`suggested_options` 必填；`deferred` 必填 `owner` 与 `due`。
- **A3 业务/外部字段**：`change_semantics`、`biz_functions`、`biz_impact`、`external_actors`、`data_contracts`、`interface_table_edges`、`unmodeled`、`unmodeled_check`、`owner_rollup`；`sensitivity` 六维度逐项布尔且 `false` 有 `insensitive_reason`，`verdict=unknown` 挂 `evidence_gap`。
- **A4 TDD 字段**：`file_changes[]` 的 `seq`（从 1 连续）与 `kind`（`production`/`test`/`migration`/`config`）；`kind=test` 必挂 `ac_refs`；`ac_test_mapping[]` 的 `coverage=partial/none` 必须有 `note`；测试 `seq` 早于同设计的首个生产 `seq`。
- **A5**：`ac_verification[]` 覆盖全部 `automatable=true` AC 且无 `wrong`；`wf2_rework_round`（US 级累计，上限 3）。

## 5. 模板清单

| 阶段 | 模板 | 产物 |
| --- | --- | --- |
| A1 | `references/source-template.md` | ART-10（唯一事实源）；ART-11 视图（适配器渲染） |
| A2 | `references/requirement-template.md` | ART-20（规则、决策、待定、冲突、存量行为）；ART-21 视图（适配器渲染） |
| A2 | `references/acceptance-template.md` | **ART-25（独立事实源，TDD 契约）** |
| A2 | （无手工模板） | ART-26 问题文档视图（适配器从 ART-10/20 与 ART-00.answers 渲染） |
| A3 | `references/impact-template.md` | ART-30（触点、证据、缺口、冲突、业务/外部/契约/未建模/owner 汇总）；ART-31 视图（适配器渲染） |
| A4 | `references/design-template.md` | ART-40（设计项、ADR、文件清单、`ac_test_mapping[]`、迁移回滚）；ART-41 视图；ART-43 仅写 Missing `note`（适配器生成） |
| A5 | `references/review-template.md` | ART-50（结论、问题、条件、独立检索、`ac_verification[]`、修订指令）；ART-51 视图；ART-53 终止视图（仅 `TERMINATED`，适配器渲染） |

模板缺失时用内建最小骨架，并在产物的 `gaps[]` / `degradations[]` 记 `template_missing`。

> 本目录只维护 6 份模板：`source-template.md`、`requirement-template.md`、`acceptance-template.md`、`impact-template.md`、`design-template.md`、`review-template.md`。任何模板都只是骨架示例，不要求每个字段都已填值，但必须体现 V6 字段。
