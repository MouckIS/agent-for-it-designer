---
name: awf-status
description: AWF 只读查询操作技能（仅 A0 主线程，仅用户手动调用）：显示当前状态、基线冻结、门禁、计数、派发、阻塞与下一步；支持按 R-NNN / AC-NNN / 文件 / 未覆盖行做追溯查询。不写任何文件。
disable-model-invocation: true
---

# awf-status · 只读状态与追溯

**只有 A0 主线程加载；只读，不修改任何文件或状态。**

## 1. 状态总览（首行给人一句话摘要）

```bash
node awf/lib/verify.mjs --us <US-ID> --manifest
```

输出：`status / change_tier / baseline_id / baseline_freeze / approvals{G1,G2,G3 只含 status, decided_at, notes} / counters / answers / dispatches / degradations / blocked_open / termination / human_edits / stale / known_states=18`。

按状态给出「当前停在哪、下一步是什么、需要谁做什么」，不转嫁内部调度细节。

## 2. 机械校验与门禁预览

```bash
node awf/lib/verify.mjs --us <US-ID> --stage <A1|A2|A3|A4|A5|B0|G1|G2|G3|ALL>
node awf/lib/verify.mjs --us <US-ID> --gate <G1|G2|G3>
```

`failures[]` 列出 C 规则失败；`pendingHuman[]` 是判不了、必须由人在门禁逐条给结论的项；`vacuous: true` 是空集通过（不是「检查过」。

## 3. 覆盖矩阵（不落盘）

```bash
node awf/lib/verify.mjs --us <US-ID> --coverage
```

从 ART-20/ART-30/ART-40 机械复算；行状态 `已覆盖|部分覆盖|未覆盖`；`未覆盖` 不自动阻断，但必须有 `coverage_notes` 并由 G3 明确知悉。

## 4. 追溯查询（§12.3）

读取 `docs/awf/<US-ID>/` 下 6 个事实源即可（只读）：

- **给定 `R-NNN`**：查 `ART-20.rules[].ac_refs` / `acceptance_criteria[].rule_ids` → `ART-30.impacts[].rule_refs` → `ART-40.designs[].impact_refs|rules` → `file_changes[]`（design_refs/impact_refs）→ `kind=测试` 的 `ac_refs` → `checklist[]`。任一环断链不一定是错，但必须有 note 说明（C11/C17/C25 拦无说明断链）。
- **给定 `AC-NNN`**：`ART-20.acceptance_criteria[].test_hint` 与 `ART-40.ac_test_mapping[].test_files[]` 是否一致；`file_changes[kind=测试].ac_refs` 是否覆盖；`ART-50.ac_verification[]` 结论。
- **给定文件**：反向查 `file_changes[]` 的 `design_refs` → impact_refs → rule_refs / acceptance_refs。
- **给定 `未覆盖` 覆盖行**：看它挂在规则还是 AC 上，以及 `ART-40.coverage_notes[]` 的说明。
- 可组合命令：
  ```bash
  node awf/lib/verify.mjs --us <US-ID> --coverage
  node awf/lib/verify.mjs --us <US-ID> --render ART-41 --json
  node awf/lib/verify.mjs --us <US-ID> --render ART-51 --json
  ```

## 5. 终止与阻塞

- `termination` 非空：首行说明「已终止（原因：…），交付物是 ART-53 与保留产物清单，不是已完成」。
- `blocked_open` 非空：列出 BLC-ID、类型、summary、needs、return_to，交人处理。

## 6. 人读视图（按需输出，不落盘）

```bash
node awf/lib/verify.mjs --us <US-ID> --render ART-26   # 问题清单（G1）
node awf/lib/verify.mjs --us <US-ID> --render ART-31   # 影响分析
node awf/lib/verify.mjs --us <US-ID> --render ART-41   # 技术设计
node awf/lib/verify.mjs --us <US-ID> --render ART-51   # 评审报告
node awf/lib/verify.mjs --us <US-ID> --render ART-53   # 终止报告（仅 已终止）
```

显式 `--out <file>` 才写文件（终止报告必须落 `05-review/termination-report.md`）；不要手工改视图。
