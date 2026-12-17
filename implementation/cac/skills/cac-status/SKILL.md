---
name: cac-status
description: AWF 状态查询操作技能（仅主线程/A0 加载，只读）。查看当前 18 状态、门禁记录、ART-05 基线冻结、派发计数（M19）与降级、失效与遗漏、C 规则结果、未建模影响源、阻断原因与终止报告。不修改任何文件。
# A0 操作技能：写全局状态、记录门禁，只能由用户手动调用（/cac-awf:status）
disable-model-invocation: true
---

# cac-status · 状态查询

**只有主线程（A0）加载。完全只读，不修改任何文件。**

> **唯一事实源声明**：本文列出的 18 状态、C01–C29 规则与阶段归属、产物与视图路径，**唯一事实源是
> `.cac/lib/constants.mjs`**（`STATES` / `CHECKS` / `STAGE_PRE_GATE` / `ARTIFACTS` / `RENDERS` / `LIMITS`）与
> `.cac/lib/checks.mjs`、`.cac/lib/gates.mjs`。本文只解释怎么读、怎么报告，不定义这些集合。
> V6 **没有运行模式与架构状态层**；状态本身即表达所属环节。

## 1. 用法

```text
cac-status [--us <US-ID>]
```

## 2. 第一步：读 manifest

```bash
node .cac/lib/verify.mjs --us <US-ID> --manifest
```

输出摘要包含：`status` / `change_tier` / `baseline_id` / `approvals` / `counters` / `stale` / `blocked` / `dispatches` 计数 / `degradations` / `termination`。

## 3. 首行：用户可见的一句话摘要

- `BLOCKED` 时首行必须是**一句话摘要**，例如：

```text
BLOCKED（A3）：ART-05 声明的 ART-25 哈希与磁盘不一致 —— 需要确认误改还是需求变更（若为变更重新过 B0）。
```

- `TERMINATED` 时首行必须明确**终态**并指向终止报告：

```text
TERMINATED（wf2_rework_round=3）：这条路走不通，终止报告见 05-review/termination-report.md（ART-53）；重做需新建实例。
```

- `COMPLETED` 时首行说明已冻结交付（`frozen_at`）。

## 4. 报告内容

### 4.1 状态与所属环节

| 项 | 来源 |
| --- | --- |
| 流程状态（18 状态） | `manifest.status`（`STATES` 唯一事实源） |
| 所属环节 | 由状态推出：WF1（`BASELINE_CONFIRMED`/`A1_RUNNING`/`A2_RUNNING`）、B0（`WAITING_G1` 后执行，产物状态 `BASELINE_FROZEN`）、WF2（`A3_RUNNING`–`WAITING_G3`/`DESIGN_REVISION`）；`REBASELINE` 等待 A0 交接回 WF1 |
| 变更分级 | `manifest.change_tier`（`T0`/`T1`/`T2`） |

### 4.2 产物与版本

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage <A1..A5>
```

报告每个 bundle 的 `bundleId` / `version` / `status`（`draft`/`final`/`STALE`/`SUPERSEDED`），重点标出 `ART-20`/`ART-25`（同属 `A2-*` 同版本）与 `STALE`/`SUPERSEDED`。视图（`ART-11/21/26/31/41/51/53`）不是事实源，不参与版本与判定。

### 4.3 C 规则结果

按阶段报告（以 `STAGE_PRE_GATE` / `POST_GATE` / `TRANSITION_SWEEP` 为准）：

| 阶段 | 规则 |
| --- | --- |
| A1 | C13 / C14 |
| A2 | C01 / C02 / C19 / C26 |
| G1 | C27 |
| B0 / WF2 入口 | C28 / C09 / C12 |
| A3 | C03 / C21 / C22 / C23 / C24 |
| A4 | C05 / C06 / C07 / C11 / C15 / C17 / C19 / C20 / C25 |
| A5 | C08 / C09 / C12 / C15 |
| post_gate | C04 / C10 |
| 迁移前 sweep | C12 / C29（+ 批次模式 C16） |

- **标出 `vacuous: true` 的项**——「空集通过」不等于「检查通过」。
- **标出 `pendingHuman`**——这些是机器判不了、必须由人在门禁里逐条给结论的项。
- 已退役的规则编号保留不复用，不在 `--list-checks` 输出中。

### 4.4 覆盖情况（ART-43）

```bash
node .cac/lib/verify.mjs --us <US-ID> --coverage
```

报告 `Covered` / `Partial` / `Missing` 行数，**逐条列出 `Missing` 及其 `note`**（含 AC 行）。

### 4.5 门禁记录

| 门禁 | 审批对象 | 状态 | 审批人 | 决定时间 |
| --- | --- | --- | --- | --- |
| G1 | `ART-20` / `ART-25` / `ART-26` | `not_started` / `APPROVED` / `REJECTED` | 真实姓名 | ISO |
| G2 | `ART-30` | 同上 | 真实姓名 | ISO |
| G3 | `ART-40` / `ART-43` / `ART-50` | 同上 | 真实姓名 | ISO |

- 非阻断项 `deferred[]` 列出条目、责任人与期限（并说明已记入 `approvals.G1.decisions`）。
- 审批状态没有「部分通过」；超过 SLA 时提示已超期与升级对象，但**不自动通过**。

### 4.6 基线冻结 `ART-05`

报告 `00-workflow/baseline-freeze.yaml`：

- `baseline_id`、`passed`、`frozen_at`、`supersedes` / `superseded_by`
- `inputs[]` 逐项 `artifact` / `path` / `version` / `content_hash`
- `g1_approval.approval_hash` 与 `approvals.G1.prev_approval_hash` 是否衔接
- `launch_manifest` 是否已生成
- 若 WF2 入口 C28 失败：展示**哪个文件**的声明哈希与实算值不符（通常是 `BLOCKED` 的 `baseline_mismatch`）

### 4.7 派发计数（M19）与降级

- `ART-00.dispatches[]` 计数：总数 / 各阶段（A1–A5）实例数，对照预算（A1 ≤4、A2 1、A3 ≤6、A4 ≤3、A5 1、B0 0；单 US 总数 ≤24）。
- **M19 = 单 US 派发次数**（闸门 ≤24）；超过或即将超时标出**超在哪个阶段**、是否有 `degradations[]` 的 `instance_merged` / `budget_trimmed` 留痕。
- `ART-00.degradations[]` 逐条：什么能力/预算不可用、影响了哪些结论、置信度如何变化（例如项目技能未加载、图谱不可用、维度合并）。

### 4.8 失效、人工修改与答复

- `stale[]`：哪个阶段、哪个产物、为什么、什么时候
- `human_edits[]`：哪个文件、什么类型、什么时候、要求重验哪个门禁；**M8**：`recheck_gate` 已过但未重新确认的条数必须为 0
- `answers[]`：已回收的答复条目数（`q_id` / `answered_by` / `answered_at`）；未答复的阻断项数（`G1-B11`）
- `artifacts` 中 `STALE` 产物数（G3-P06 要求为 0）

### 4.9 阻断原因与终止报告

`blocked_reasons[]` 逐条：

```yaml
- id: BLK-001
  type: baseline_mismatch     # human_decision | missing_input | dependency | limit_exceeded | baseline_invalid | baseline_mismatch
  stage: A3
  summary: "ART-05 声明的 ART-25 哈希与磁盘不一致"
  detail: "..."
  return_to: A2
  needs: "确认误改还是需求变更；若为变更，重新过 B0"
  owner: 李工
  resolution: null
```

- `BLOCKED`：显示阻断卡 + 一句话摘要（**没有 `ART-53`**）。
- `TERMINATED`：显示 `termination.reason` 与保留产物可用性，并提示终止报告已渲染在 `05-review/termination-report.md`（`ART-53`，仅 `TERMINATED` 时必有且需显式 `verify.mjs --render ART-53`）；**终态不可恢复**，重做需 `cac-start` 新建实例并在 `ART-01.prior_termination_ref` 引用旧 `ART-53`。

### 4.10 未建模影响源

展示 `ART-30.unmodeled[]` 与 `unmodeled_check`：

- 「未建模/未确认的影响源：N 个」以及四类检查（`manual_dba` / `wild_script` / `unregistered_consumer` / `oral_agreement`）是否均已 `checked: true`
- 逐条列出 `kind` / `what` / `why_unavailable` / `impact_if_wrong` / `how_to_clarify`；为空数组也要说明「已查四类、无命中」的留痕

### 4.11 计数器

`wf2_rework_round` / `g1_rejection_count` / `g2_rejection_count` / `g3_rejection_count` / `evidence_retry_count`，与上限对比（唯一事实源 `LIMITS`）：

| 计数器 | 上限 | 超限后果 |
| --- | --- | --- |
| `wf2_rework_round` | 3（达 3 且再触发） | `TERMINATED` + `ART-53` |
| `g1_rejection_count` | 3 | `TERMINATED` + `ART-53` |
| `g2_rejection_count` | 3 | `TERMINATED` + `ART-53` |
| `g3_rejection_count` | 2 | `TERMINATED` + `ART-53` |
| `evidence_retry_count` | 2 | A3 自环；同阶段第 3 次自环计入 `wf2_rework_round` |

### 4.12 项目技能加载情况

展示本次命中的 `project-*` 槽位与被跳过项（`skills_skipped[]`）；若未加载项目技能，提醒 G3 `notes` 必须出现「本次未加载 N 个项目技能，公共封装一致性未机械核对」。

## 5. 追溯查询

### 给定规则，查它被谁覆盖

在 `ART-20` 找 `R-NNN` → 在 `ART-25` 找 `rule_ids` 含它的 `AC-NNN` → 在 `ART-30` 找 `rule_refs`/`acceptance_refs` 含它们的 `IMPACT-NNN` → 在 `ART-40` 找 `impact_refs` 含该 IMPACT 的 `DESIGN-NNN` → 找 `design_refs` 含该 DESIGN 的 `file_changes` 与 `kind=test` 的 `ac_refs`。

### 给定 AC，查测试落点

`ART-25.acceptance_criteria[].test_hint` → `ART-40.ac_test_mapping[]` 的 `test_files[]` → `ART-40.file_changes[kind=test].ac_refs`（含 `seq` 先后顺序）→ `ART-50.ac_verification[]`。

### 给定文件，反查它服务哪些需求

`file_changes[].design_refs` → `designs[].impact_refs` 与 `ac_refs` → `impacts[].rule_refs` → `rules[].source_block` → `blocks[]` → `ART-25` AC。

### 给定 `Missing` 行，查它挂在哪条规则或 AC 上

`ART-43.rows[].ref_id`（`R` / `AC` / `IMPACT`）+ `note`。

**断链必须有 `note` 说明**；无说明的断链 = 漏覆盖。

## 6. 下一步建议

| 状态 | 下一步 |
| --- | --- |
| `CREATED` | `cac-start` 登记基线 |
| `BASELINE_CONFIRMED` / `A1_RUNNING` / `A2_RUNNING` | `cac-run`（启动 WF1，不停点） |
| `WAITING_G1` | `cac-gate G1`（先 `--render ART-26` 交问题文档并录入 `answers[]`） |
| `BASELINE_FROZEN` | `cac-run`（启动 WF2；先确认 `verify.mjs --stage B0` 通过） |
| `A3_RUNNING` / `A4_RUNNING` / `A5_RUNNING` | `cac-run`（启动 WF2 / 继续） |
| `WAITING_G2` / `WAITING_G3` | `cac-gate G2` / `cac-gate G3` |
| `CONDITIONAL_RESOLUTION` | 条件逐条关闭后重跑 A5 |
| `DESIGN_REVISION` | `cac-run`（带 `revision`）；目标为 A1/A2 时转 `REBASELINE` |
| `REBASELINE` | `cac-run` 恢复 WF1 修复需求，完成后重新过 B0 |
| `WAITING_DEPENDENCY` | 等上游或冲突裁决 |
| `COMPLETED` | 已冻结交付（终态） |
| `BLOCKED` | 按 `blocked_reasons[].needs` 处理后恢复 |
| `TERMINATED` | 终态：交付 `ART-53` 与保留产物可用性清单，**不可恢复**；重做需新建实例 |

## 7. 不要做

- 修改任何文件（本技能只读）
- 代替人作审批结论
- 把 `BLOCKED` 说成 `TERMINATED`，或把 `TERMINATED` 说成「暂停后还能继续」
- 把 `draft` 产物说成「已完成可交付」
- 展示不存在的运行模式 / 架构状态字段
