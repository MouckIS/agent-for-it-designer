---
name: awf-batch
description: AWF 多 US 批次操作技能（仅 A0 主线程，仅用户手动调用）：维护 ART-00.batch 的 US 清单、触点重叠、depends_on 与 conflicts_with 登记，组织并发上限与冲突裁决；每个 US 仍独立走完整 WF1→B0→WF2 与三道门禁。
disable-model-invocation: true
---

# awf-batch · 多 US 批次

**只有 A0 主线程加载；只有用户能调用。** 批次只解决「多个 US 之间」的依赖与冲突，不绕过任何门禁。

## 1. 原则

- 一次执行只处理一个 US（K10）；跨 US 由 A0 分别启动独立 Workflow 实例，每实例一个 `us_id` + `run_id`。
- 批次模式下**触点重叠的 US 均须在 `ART-00.batch` 登记**，并以 `depends_on` 或 `conflicts_with` 处理（C16）。
- 冲突裁决属于人；A0 只组织并记录，不在对话里自行决定先后。
- 批次冲突未全部关闭，不得进 G3（G3-P07）。

## 2. `ART-00.batch` 结构

```yaml
batch:
  portfolio: PORTFOLIO-2026-Q4
  us:
    - us_id: US-2026-001
      title: "退款渠道余额校验"
      state: 影响分析中
      touches: [refund_record.channel, RefundService.applyRefund]
      depends_on: []
      conflicts_with: [US-2026-004]
    - us_id: US-2026-004
      title: "对账报表渠道维度"
      touches: [refund_record.channel]
      depends_on: []
      conflicts_with: [US-2026-001]
  conflicts:
    - { id: CONFLICT-B-001, between: [US-2026-001, US-2026-004], topic: "refund_record.channel 语义", status: 未关闭, resolution: null }
  depends_on: []
  conflicts_with: []
```

- `claims[]`/`us[]` 的 `touches`/`files` 用于与当前 US 的触点文件比较重叠；交付/排程结果写回 `state`。
- 冲突状态：`未关闭` / `已关闭`（必须有 resolution 与人确认记录）。

## 3. 操作

1. **登记**：A0 把本批次候选 US、触点、依赖写入 `ART-00.batch`（`state-cli` 目前通过 manifest 编辑/脚本维护；不得改专业产物）。
2. **重叠检测**：C16 在 A3 阶段自动检查：触点重叠但未以 `depends_on`/`conflicts_with` 处理 → 校验失败。
3. **排程**：
   - 无依赖/无冲突的 US 可并行（不同 `run_id`）；受 `budgets.dispatch.per_us` 各自约束。
   - `depends_on` 依赖未解除的 US 进入 `等待依赖`；依赖解除后 A0 迁回原状态。
   - `conflicts_with` 的 US 集合交人做合并审批/排期裁决；需要时同一个 G2 合并审批并写 `ART-00.batch`。
4. **跨 US 变更**：若一个 US 的变更影响其他 US（同触点/同字段/共享契约），A0 只在 `ART-00.batch` 登记其他 US 为 `需复核`，不自动改其产物。
5. **收口**：G3-P07 要求批次模式 `ART-00.batch.conflicts` 全部关闭；然后在 `awf-gate G3` 的 `notes` 写明跨 US 冲突处理与排期。

## 4. 纪律

- 不为并行跳过门禁/校验；不跨 US 并行写同一产物；不让一个 US 的 Subagent 改另一个 US 的目录。
- 跨 US 冲突未登记即阻断（C16 / A5 L8）。
- 每个 US 各自保留 `docs/awf/<US-ID>/` 目录、基线冻结与评审报告，互不覆盖。
