---
name: awf-rerun
description: AWF 增量重跑操作技能（仅 A0 主线程，仅用户手动调用）：按变化分类判定重跑范围、失效产物、需重置门禁与是否重过 B0，记录 human_edits 与 stale，交接 State 与 Workflow。不改变门禁数量，不默认跑全量。
disable-model-invocation: true
---

# awf-rerun · 增量重跑

**只有 A0 主线程加载；只有用户能调用。** A0 不猜语义变化、不直接改专业产物；分类由适配器做字段级 diff，判不了交人确认。

## 1. 变化分类（§13.6，唯一口径）

| 变化 | 类型 | 重跑范围 | 重置门禁 | 重过 B0 |
| --- | --- | --- | --- | --- |
| US 正文/附件变更 | `原文变更` | A1→A5 | G1,G2,G3 | ✅ |
| 内容块归属/剔除项 | `范围变更` | A1→A5 | G1,G2,G3 | ✅ |
| 规则/范围 | `规则变更` | A2→A5 | G1,G2,G3 | ✅ |
| AC 变更（断言/边界） | `AC变更` | A2→A5 | G1,G2,G3 | ✅ |
| 决策记录 | `决策变更` | A2→A5 | G1,G2,G3 | ✅ |
| 需求仅措辞 | `需求措辞` | 不重跑，重渲染 | 不重置 | ❌ |
| 触点/证据 | `触点变更` | A3→A5 | G2,G3 | ❌ |
| 影响仅措辞 | `影响措辞` | 不重跑，重渲染 | 不重置 | ❌ |
| 设计/ADR/文件清单/AC 映射 | `设计变更` | A4,A5 | G3 | ❌ |
| 评审结论/问题 | `评审变更` | A5 | G3 | ❌ |
| 检查项清单版本变化 | `检查项版本` | 按检查项适用阶段 | 对应阶段 | ✅ |
| 代码基线变化且命中触点 | `代码基线命中` | A3→A5 | G2,G3 | ❌ |
| 代码基线变化但未命中 | `代码基线未命中` | 无 | 不重置 | ❌ |

**AC 变更必须重过 B0**（`ART-20.acceptance_criteria` 在冻结清单里）。

## 2. 字段级 diff 分类（适配器）

```bash
node awf/lib/changes.mjs --artifact ART-20 --before <old.yaml> --after <new.yaml> [--config awf/awf-config.yaml]
```

输出 `{change_type, rerun_from, gates, semantic, rebaseline, render_only, changed_fields}`。

「仅措辞」三条标准全满足才算：① 结构化字段（description/title 以外的 id、类型、状态、引用、数值、then[]）无变化；② 覆盖矩阵行数与 ref_id 不变；③ diff 只涉及 `description`/`notes`/`reason`/`title`。任一条不满足即按语义变更处理。**无法机械判定时停点交 A0 请人确认，不得 Workflow 猜语义，也不得默认全量重跑。**

## 3. 失效处理八步

1. 适配器基于 diff、文件版本与版本引用计算受影响范围，不做业务语义猜测。
2. 专业 Subagent 生成内容变化后的新 bundle（旧版本留 Git，不覆盖）。
3. 下游 bundle 置 `artifact.status: 已过期`，并在 `ART-00.stale[]` 记录。
4. A0 追加 `{stage, ref, reason, at, run_id}`。
5. `*_text` 类型只重渲染；语义变化必须重派对应专业 Subagent。
6. A0 按事实源规则重置受影响门禁（清空/改回 `未开始` 并记录原因），Workflow 不自行清除审批。
7. 命中 A1/A2 时 A0 恢复 WF1；命中 A3–A5 时恢复 WF2；从**最早受影响阶段**继续。
8. 批次模式下若影响其他 US，A0 只在 `ART-00.batch` 登记 `需复核`。

## 4. 人工修改产物的处理（§13.7）

默认约定用户不会修改产物；若发生手工修改：

1. A0 运行字段级 diff（`changes.mjs`）判断变化类型（见上表）。
2. A0 记录人工修改：`state-cli --action human-edit --type <变化类型> --path <文件> --at <ISO> --fields <字段>`。
3. 门禁重验：C10（门禁后规则）要求对应门禁重新确认且 `decided_at` 晚于修改时间；未复核不得推进（M8 观察项 = 0）。
4. 按变化类型走重跑与重置门禁；需求/AC 类型必须重过 B0。

## 5. A0 执行顺序（示例：AC 变更）

```text
1) 用 changes.mjs 判定 -> AC变更、gates=G1/G2/G3、rebaseline=true
2) A0 记 human_edit（若为人工修改）/ stale[]，下游 ART-30/40/50 标 已过期
3) A0 重置 approvals.G1/G2/G3 为 未开始（保留历史在 transitions/notes），状态迁回 需求结构化中（经 A0）
4) 恢复 WF1：args.revision={return_to:"A2", ...} 或 answers；A2 生成新版本 ART-20（AC 变化）
5) 修复完成后重新执行 B0（baseline.mjs --apply，新 baseline_id，supersedes 指向旧值）
6) 状态 基线已冻结 → 影响分析中，启动 WF2（A3→A5 重新跑）
7) 三道门禁重新确认
```

## 6. 纪律

- 不跳过门禁、不「先过去再补」；版本不覆盖；变化分类唯一按上表。
- 影响仅措辞/需求仅措辞只重渲染视图，不重置门禁、不触发下游失效。
- 无法分类 → 停点请人确认；不得由模型「感觉」。
