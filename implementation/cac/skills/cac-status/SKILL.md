---
name: cac-status
description: AWF 状态查询操作技能（仅主线程/A0 加载，只读）。查看当前状态、产物版本、失效与遗漏、C01–C20 结果、门禁记录、阻断原因与下一步建议。不修改任何文件。
# A0 操作技能：写全局状态、记录门禁，只能由用户手动调用（/cac-awf:status）
disable-model-invocation: true
---

# cac-status · 状态查询

**只有主线程（A0）加载。完全只读，不修改任何文件。**

> **事实源声明**：本文列出的 17 状态、C01–C20 规则与阶段归属、产物路径，**唯一事实源是
> `.cac/lib/constants.mjs`**（`STATES` / `CHECKS` / `STAGE_PRE_GATE` / `ARTIFACTS`）与
> `.cac/lib/checks.mjs`、`.cac/lib/gates.mjs`。本文只解释怎么读、怎么报告，不定义这些集合。

## 1. 用法

```text
cac-status [--us <US-ID>]
```

## 2. 第一步：读 manifest

```bash
node .cac/lib/verify.mjs --us <US-ID> --manifest
```

输出：`status` / `orchestration` / `run_mode` / `change_tier` / `baseline_id` / `approvals` / `counters` / `stale` / `blocked`。

## 3. 首行：用户可见的一句话摘要

`BLOCKED` 时首行必须是**一句话摘要**，例如：

```text
BLOCKED（A5）：评审轮次用尽，需求与影响存在根本分歧 —— 需要产品确认退款渠道范围。
```

`draft` 模式首行必须带 DRAFT 横幅：

```text
DRAFT（未评审，不得作为开发交接依据）—— A5 已跑完，等升级为 final 后重走门禁。
```

## 4. 报告内容

### 4.1 状态与归属

| 项 | 来源 |
| --- | --- |
| 流程状态（17 状态） | `manifest.status` |
| 架构状态（归属哪个 Workflow） | `manifest.orchestration` |
| 运行模式 / 变更分级 | `manifest.run_mode` / `change_tier` |
| 活跃 Workflow | 由架构状态推出 |

### 4.2 产物与版本

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage <A1..A5>
```

报告每个 bundle 的 `bundleId` / `version` / `status`，标出 `STALE` 与 `SUPERSEDED`。

### 4.3 C 规则结果

按阶段报告：

| 阶段 | 规则 |
| --- | --- |
| A1 | C13 / C14 |
| A2 | C01 / C02 |
| A3 | C03 |
| A4 | C05 / C06 / C07 / C11 / C15 / C17 / C18 / C19 / C20 |
| A5 | C08 / C09 / C12 / C15 |
| post_gate | C04 / C10 |
| 迁移前 sweep | C12（+ 批次模式 C16） |

**标出 `vacuous: true` 的项**——「空集通过」不等于「检查通过」。

**标出 `pendingHuman`**——这些是机器判不了、必须由人在门禁里逐条给结论的项。

### 4.4 覆盖情况（ART-43）

```bash
node .cac/lib/verify.mjs --us <US-ID> --coverage
```

报告 `Covered` / `Partial` / `Missing` 行数，**逐条列出 `Missing` 及其 `note`**。

### 4.5 门禁记录

| 门禁 | 状态 | 审批人 | 决定时间 |
| --- | --- | --- | --- |
| G1 | `not_started` / `APPROVED` / `PARTIALLY_APPROVED` / `REJECTED` | 真实姓名 | ISO |

`PARTIALLY_APPROVED` 要列出待定清单（条目、责任人、期限）。

### 4.6 失效与人工修改

- `stale[]`：哪个阶段、哪个产物、为什么、什么时候
- `human_edits[]`：哪个文件、什么类型、什么时候、要求重验哪个门禁
- **M8**：`recheck_gate` 已过但未重新确认的条数必须为 0

### 4.7 阻断原因

`blocked_reasons[]` 逐条：

```yaml
- id: BLK-001
  type: human_decision        # human_decision | missing_input | dependency | limit_exceeded | baseline_invalid
  stage: A5
  summary: "评审轮次用尽，需求与影响存在根本分歧"
  detail: "..."
  return_to: A2
  needs: "产品确认渠道范围"
  owner: 李工
  resolution: null
```

### 4.8 计数器

`baseline_rerun_count` / `impact_rerun_count` / `revision_round` / `evidence_retry_count`，与上限对比：

| 计数器 | 上限 |
| --- | --- |
| `baseline_rerun_count` | 1 |
| `impact_rerun_count` | 1 |
| `revision_round` | 2 |
| `evidence_retry_count` | 2 |

## 5. 追溯查询

### 给定规则，查它被谁覆盖

在 `ART-20` 找 `R-NNN` → 在 `ART-30` 找 `rule_refs` 含它的 `IMPACT-NNN` → 在 `ART-40` 找 `impact_refs` 含该 IMPACT 的 `DESIGN-NNN` → 找 `design_refs` 含该 DESIGN 的 `file_changes`。

### 给定文件，反查它服务哪些需求

`file_changes[].design_refs` → `designs[].impact_refs` → `impacts[].rule_refs` → `rules[].source_block` → `blocks[]`。

### 给定 `Missing` 行，查它挂在哪条规则上

`ART-43.rows[].ref_id` + `note`。

**断链必须有 `note` 说明**；无说明的断链 = 漏覆盖。

## 6. 下一步建议

| 状态 | 下一步 |
| --- | --- |
| `CREATED` | `cac-start` 登记基线 |
| `BASELINE_CONFIRMED` / `A1_RUNNING` / `A2_RUNNING` | `cac-run`（启动 WF1） |
| `WAITING_G1` / `WAITING_G2` / `WAITING_G3` | `cac-gate <G>` |
| `A3_RUNNING` / `A4_RUNNING` / `A5_RUNNING` | `cac-run`（启动 WF2） |
| `WAITING_RUNTIME_EVIDENCE` | 补通道或数据后 `cac-run` |
| `CONDITIONAL_RESOLUTION` | 条件逐条关闭后重跑 A5 |
| `DESIGN_REVISION` | `cac-run`（带 `revision`） |
| `WAITING_DEPENDENCY` | 等上游或冲突裁决 |
| `COMPLETED_AUTO` | 改 `--run-mode final` 重走门禁 |
| `COMPLETED` | 已交付 |
| `BLOCKED` | 按 `blocked_reasons[].needs` 处理后恢复 |

## 7. 不要做

- 修改任何文件（本技能只读）
- 代替人作审批结论
- 把 `DRAFT`/`COMPLETED_AUTO` 说成「已完成可交付」
