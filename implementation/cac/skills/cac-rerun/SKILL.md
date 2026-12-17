---
name: cac-rerun
description: AWF 增量重跑操作技能（仅主线程/A0 加载）。按变化类别判定失效范围、标记 STALE、重置受影响门禁、必要时经 REBASELINE 回 WF1 并重新过 B0，回到最早受影响阶段。分类口径统一引用 constants.mjs 的 CHANGE_CLASSES 与 cac-workflow 的 gates-and-checks §10，不另立一套。
# A0 操作技能：写全局状态、记录门禁，只能由用户手动调用（/cac-awf:rerun）
disable-model-invocation: true
---

# cac-rerun · 增量重跑

**只有主线程（A0）加载。**

> **唯一事实源**：变化分类与重跑口径是 `.cac/lib/constants.mjs` 的 `CHANGE_CLASSES`（含 `rebaseline` 标记）与 `TEXT_ONLY_FIELDS`；计数上限见 `LIMITS`。本文只解释操作流程。V6 没有运行模式与架构状态字段。

## 1. 用法

```text
cac-rerun <US-ID> <变化类别> [--dry-run]
```

变化类别见 §3。**判不了类别时停下问人**，不得默认「一律全量重跑」，也不得由模型「感觉」。

## 2. 先判定变化类别

### 2.1 机械判定优先

```bash
git diff --stat                      # 哪些文件变了
git diff <base_commit>..HEAD -- docs/awf/<US-ID>/
```

读 `ART-00.human_edits[]` 的 `field_summary`；`*_text` 与语义变化由适配器给出的字段级 diff 判定。

### 2.2 「仅措辞」的三条标准（全部满足才算）

1. 规则/AC/影响/设计的**结构化字段**（`description`/`title` 以外的 id、类型、状态、引用、数值、`then[]`）无变化；
2. 覆盖矩阵的行数与 `ref_id` 不变；
3. 变更 diff 只涉及 **`description` / `notes` / `reason` / `title`** 四类自然语言字段（`TEXT_ONLY_FIELDS`）。

任一条不满足即按**语义变更**处理。

字段级 diff 由适配器给出；**无法机械判定的语义变化交 A0 请人确认**。

## 3. 变化分类 → 重跑范围、重置门禁与是否重过 B0

| 变化 | 类型 | 重跑范围 | 重置门禁 | **重过 B0** |
| --- | --- | --- | --- | --- |
| US 正文/附件变更 | `source` | A1→A5 | G1, G2, G3 | ✅ |
| 内容块归属/剔除项 | `a1_scope` | A1→A5 | G1, G2, G3 | ✅ |
| 规则/范围 | `a2_rules` | A2→A5 | G1, G2, G3 | ✅ |
| **AC 变更（断言/边界）** | **`a2_ac`** | **A2→A5** | **G1, G2, G3** | ✅ |
| 决策记录 | `a2_decision` | A2→A5 | G1, G2, G3 | ✅ |
| 需求仅措辞 | `a2_text` | **不重跑，仅重渲染** | 不重置 | ❌ |
| 触点/证据 | `a3_impacts` | A3→A5 | G2, G3 | ❌ |
| 影响仅措辞 | `a3_text` | 不重跑，仅重渲染 | 不重置 | ❌ |
| 设计/ADR/文件清单/**AC 映射** | `a4_design` | A4, A5 | G3 | ❌ |
| 评审结论/问题 | `a5_review` | A5 | G3 | ❌ |
| 检查项清单版本变化 | `checklist` | 按检查项适用阶段 | 对应阶段 | ✅ |
| 代码基线变化且命中触点 | `code` | A3→A5 | G2, G3 | ❌ |
| 代码基线变化但未命中 | `none` | 无 | 不重置 | ❌ |

### 为什么 `a2_ac` 必须重过 B0

`ART-25`（验收标准）在 B0 冻结清单里。若把 AC 变更当「需求措辞」处理，会出现「设计基于旧断言、测试验证新断言」的错位；AC 变更的重跑范围与 `a2_rules` 相同，但必须重新冻结基线（新 `baseline_id`，`supersedes` 旧值，不覆盖旧历史）。

**需要重过 B0 的类别**：`source`、`a1_scope`、`a2_rules`、`a2_ac`、`a2_decision`、`checklist`。
**不需要重过 B0 的类别**：`a3_impacts`、`a3_text`、`a4_design`、`a5_review`、`code`、`none`。

## 4. 失效处理八步

1. **适配器算受影响范围**：基于 diff、文件 hash 与版本引用，**不做业务语义猜测**。
2. **专业 Subagent 生成新 bundle**：旧版本留 git（不覆盖）；只校验登记不伪增专业版本。
3. **下游 bundle 置 `STALE`**：并在 `ART-00.stale[]` 记录。
4. **A0 追加 `ART-00.stale[]`**：`{stage, ref, reason, at, run_id}`。
5. **`*_text` 类型只重渲染**：更新 `render_revision`（视图不版本化）并写 `human_edits[]`；**语义变化必须重派对应专业 Subagent**（`a2_text` 仅重渲染字段为 `description`/`notes`/`reason`/`title`）。
6. **A0 重置受影响门禁**：按 §3 表；**Workflow 不自行清除审批**。
7. **恢复对应环节**：命中 A1/A2 → 恢复 WF1；命中 A3–A5 → 恢复 WF2；从**最早受影响阶段**继续。
8. **批次模式登记** `ART-04.needs_review`：不由 Subagent 直接改排程。

### 重过 B0 与 `REBASELINE`

- 命中 `source` / `a1_scope` / `a2_rules` / `a2_ac` / `a2_decision` / `checklist` 时，需求或 AC 变化 → 状态置 **`REBASELINE`**（经 A0 显式交接回 WF1），不得在 WF2 内部直接改需求。
- WF1 / A2 修复并落盘新版本后，**必须重新执行 B0**：
  ```bash
  node .cac/lib/baseline.mjs --us <US-ID> --root <root>
  ```
  入口校验 G1/C27/C01/C02/C19/C26/C12 → 分配新 `baseline_id`（`BASE-<US>-<NN>` 序号递增，`supersedes` 指旧值）→ 回填 `ART-20`/`ART-25` 的 `baseline_id` 并递增版本 → 逐文件哈希写 `ART-05` → 生成 `launch_manifest`。**不得覆盖旧基线历史**（旧 `ART-05` 版本保留并标 `superseded_by`）。
- 进入 `BASELINE_FROZEN` 前/启动 WF2 前重跑 **C28+C12+C09**：
  ```bash
  node .cac/lib/verify.mjs --us <US-ID> --stage B0
  ```
  哈希不符立即 `BLOCKED`，由 A0 人工判定「误改」或置 `REBASELINE`，**WF2 不得自行补基线**。
- 若改动涉及 G1 审批对象（`ART-20`/`ART-25`/`ART-26`）内容，按表重置 G1，需重新 `cac-gate G1`；G1 `APPROVED` 后仍要先 B0 再启动 WF2。
- 重过 B0 后 `wf2_rework_round += 1`（若已进入过 WF2）；`baseline_id` 变化使下游版本引用需按 C09 重对齐。

## 5. 写 `human_edits[]`

人工修改也要登记，并按类型定重验门禁（与 §3 同一口径；**G1 审批后的人工修改同理**）：

| 修改了什么 | 类型 | 重验门禁 | 处置 |
| --- | --- | --- | --- |
| 内容块归属/剔除项 | `a1_scope` | G1, G2, G3 | 从 A1 起重跑，重过 B0 |
| 需求规则 | `a2_rules` | G1, G2, G3 | 从 A2 起重跑，重过 B0 |
| **验收标准** | **`a2_ac`** | G1, G2, G3 | 从 A2 起重跑，**重过 B0** |
| 决策记录 | `a2_decision` | G1, G2, G3 | 从 A2 起重跑，重过 B0 |
| 需求文案（不改语义） | `a2_text` | 无 | 重渲染 + 记 `human_edits`（字段仅 `description`/`notes`/`reason`/`title`） |
| 影响触点/证据 | `a3_impacts` | G2, G3 | 从 A3 起重跑 |
| 设计/ADR/文件清单/AC 映射 | `a4_design` | G3 | 从 A4 起重跑 |
| 评审结论/问题 | `a5_review` | G3 | 从 A5 起重跑 |

```yaml
human_edits:
  - file: 03-impact/impact-package.yaml
    type: a3_impacts
    at: 2026-12-05T10:00:00Z
    field_summary: "新增 IMPACT-012（客服入口）"
    recheck_gate: G2
```

**C10 校验（post_gate）**：`recheck_gate` 已过但未重新确认的条数必须为 0，且 `decided_at` 必须**晚于**修改时间。

## 6. 代码基线变化

工作树 `head_commit` 变了：

1. 比对 `git diff <old_base>..<new_base>` 与 `ART-30.impacts[].target.file`
2. **命中触点** → 类型 `code`，从 A3 起重跑，重置 G2/G3（不重过 B0）
3. **未命中** → 类型 `none`，不重跑不重置
4. 同时更新 `ART-01.worktree.head_commit`

## 7. 恢复执行

```text
命中 A1/A2 → cac-run（恢复 WF1，resumeFrom: <A1|A2>；完成后重新过 B0）
命中 A3–A5 → cac-run（启动 WF2，resumeFrom: <A3|A4|A5>）
```

迁移前**重跑适用 C 规则**（`verify.mjs --stage <A1..A5|B0>`），不复用上一次的 `checks[]`。

## 8. 不要做

- 由 Workflow 猜测变化类别
- 默认「一律全量重跑」
- 由模型「感觉」是不是仅措辞
- 把 `a2_ac` 归入 `a2_rules` 却不重过 B0
- 只在 WF2 内改需求/AC，不置 `REBASELINE`
- Workflow 自行清除审批
- 覆盖旧版本产物或旧基线历史
- 原地修改 `final` 产物（必须新版本，旧版本保持 `final` 与 `frozen_at`）
- 在 WF2 内嵌套 WF1
