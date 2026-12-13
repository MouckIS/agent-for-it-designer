---
name: cac-run
description: AWF 推进操作技能（仅主线程/A0 加载）。按当前状态决定启动 WF1 还是 WF2，传递冻结版本与门禁结论，把停点转达给人。不做专业分析，不改专业产物。
# A0 操作技能：写全局状态、记录门禁，只能由用户手动调用（/cac-awf:run）
disable-model-invocation: true
---

# cac-run · 推进工作流

**只有主线程（A0）加载。**

> **事实源声明**：本文的 17 状态集、状态→动作路由、C 规则编号与产物路径，**唯一事实源是
> `.cac/lib/constants.mjs`**（状态见 `STATES`/`STATE_TO_ORCHESTRATION`，规则见 `CHECKS`，
> 产物见 `ARTIFACTS`）。本文只解释「在这个状态该做什么」，改状态集或规则语义时改那里，不要在这里另立一份。

## 1. 这个技能做什么

读当前状态 → 决定启动哪个 Workflow → 传参数 → 把停点转达给人 → **A0 持久化状态**。

**它不做**：专业分析、解释业务规则、判断影响是否真实、选择技术方案、替人审批。

## 2. 先读状态

```bash
node .cac/lib/verify.mjs --us <US-ID> --manifest
```

## 3. 按状态决定动作

| 状态 | 动作 |
| --- | --- |
| `CREATED` | 停：先执行 `cac-start` 登记基线 |
| `BASELINE_CONFIRMED` / `A1_RUNNING` / `A2_RUNNING` | 启动 **WF1** |
| `WAITING_G1` | 停：执行 `cac-gate G1` |
| `A3_RUNNING` / `A4_RUNNING` / `A5_RUNNING` | 启动 **WF2** |
| `WAITING_G2` | 停：执行 `cac-gate G2` |
| `WAITING_G3` | 停：执行 `cac-gate G3` |
| `WAITING_RUNTIME_EVIDENCE` | 停：补运行时通道或数据后重跑 |
| `CONDITIONAL_RESOLUTION` | 停：条件由人逐条关闭后重跑 A5 |
| `DESIGN_REVISION` | 启动 **WF2**（带 `revision` 参数） |
| `WAITING_DEPENDENCY` | 停：等上游 US 或冲突裁决 |
| `COMPLETED_AUTO` | 停：`draft` 跑完，**禁交付**；需可交付时改 `--run-mode final` 重走门禁 |
| `COMPLETED` | 停：已冻结交付 |
| `BLOCKED` | 停：读 `blocked_reasons[]`，人工处理后恢复 |

## 4. 启动 WF1

```javascript
Workflow({
  name: 'awf-wf1',
  args: {
    usId: 'US-2026-001',          // 只需 US 编号；正文与附件由 lib/fetch.mjs 取回
    source: 'docs/requirements/US-2026-001.md',  // 可选，覆盖配置根 fetch.source
    runMode: 'final',            // 必填，无默认值
    changeTier: 'T1',
    maxActions: 8,
    // 恢复澄清时带上人工答复
    // answers: { 'OQ-002': '回滚库存，由补偿任务兜底' },
  },
})
```

### WF1 的停点

| 停点 | A0 该做什么 |
| --- | --- |
| `NEED_HUMAN` | 把 `openQuestions` / `needHuman` **转成用户问题**，记录真实答复，用 `args.answers` 恢复 WF1 |
| `WAITING_G1` | 加载 `cac-gate G1` |
| `DRAFT_READY` | 启动 WF2（标记未评审）；告知用户产物禁交付 |
| `NEED_REWORK` | 再次执行 `cac-run`（WF1 内部返工） |
| `BLOCKED` | 读阻断卡，组织补料或裁决 |
| `MAX_ACTIONS` | 再次执行 `cac-run` 继续（游标已保留） |

### 澄清循环的纪律

- **未回复、超时、沉默均不等于通过**。
- A0 **不直接修改 `ART-20`**——答复由 A2 转化为规则、AC 或 DEC。
- WF1 **不自行猜测答案**。

## 5. 启动 WF2

```javascript
Workflow({
  name: 'awf-wf2',
  args: {
    usId: 'US-2026-001',
    runMode: 'final',
    changeTier: 'T1',
    g1: { status: 'APPROVED', approver: '张工' },     // final 模式必填
    worktree: '/abs/path/wt-etp-US-2026-001',
    maxActions: 8,
    // 返工时带修订指令
    // revision: { id: 'REV-001', round: 1, source: 'A5', text: '...' },
  },
})
```

### `final` 模式的门禁前置

- `g1.status` 必须是 `APPROVED` **且** 有真实 `approver`
- `PARTIALLY_APPROVED` 不算——下游拿到的是半份需求

### WF2 的停点

| 停点 | A0 该做什么 |
| --- | --- |
| `WAITING_G2` | 加载 `cac-gate G2`；**BLOCKER 必须逐条处置**（`gateSignals.blocker > 0` 不是不进门的理由） |
| `WAITING_G3` | 加载 `cac-gate G3` |
| `CONDITIONAL_RESOLUTION` | 组织落实条件；人确认后重跑 A5 |
| `DESIGN_REVISION` | 再次执行 `cac-run`（WF2 内部定向返工） |
| `RETURN_TO_WF1` | **接收交接包**，恢复 WF1；完成后重新启动 WF2 |
| `NEED_REWORK` | 再次执行 `cac-run` |
| `BLOCKED` | 读阻断卡；`disputeRequired=true` 时写 `DISPUTE.md` |
| `MAX_ACTIONS` | 再次执行 `cac-run` 继续 |

### 跨 Workflow 交接（`RETURN_TO_WF1`）

交接包字段：`handoff_id` / `us_id` / `source_run_id` / `input_bundle_refs[]` / `reason` / `return_to` / `revision_refs[]` / `invalidated_artifacts[]` / `required_human_decisions[]`。

A0 负责传递：

1. 把 `invalidated_artifacts` 登记进 `ART-00.stale[]`
2. 重置受影响门禁
3. 迁到 `DESIGN_REVISION`（架构状态 `RETURN_TO_WF1`）
4. **显式恢复 WF1**（不得在 WF2 内嵌套 WF1）
5. WF1 完成后重新启动 WF2

## 6. A0 的状态写入

Workflow 只返回 `stateAfterSuggested`；**A0 通过操作技能写全局状态**：

- 迁移状态并写 `transitions[]`
- 更新 `counters`
- 登记 `stale[]` / `human_edits[]` / `blocked_reasons[]`
- 门禁结论由 `cac-gate` 写 `approvals`

### 迁移前重跑校验

不复用上一次的 `checks[]`：

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage <A1..A5>
```

## 7. BLOCKED 的处置

读 `blocked_reasons[]`，向人展示三样东西：

1. **阻断卡**：`{id, type, stage, summary, detail, return_to, needs, owner}`
2. **争议报告** `05-review/DISPUTE.md`（仅轮次用尽时）
3. **一句话摘要**

人解决后恢复：记录 `resolution` / `resolved_by` / `resolved_at`，按 `return_to` 迁到目标状态。

**只有 A0 通过操作技能能恢复**；专业 Subagent 无权恢复。

## 8. 十条反模式（不要做）

- A0 亲自补写规则、影响、设计或评审
- A0 代替 A2 向人作专业结论
- A0 在对话里临时编排多个专业 Agent（形成第三套隐式流程）
- 以「并行」为名提前执行下游
- A0 默认同意或自动关闭人工问题
- 把内部调度细节转嫁给用户

## 9. 每次执行后

向用户报告：

- 当前状态与架构状态
- 本轮做了什么（按 `log`）
- 停点原因与待办（**阻断项、待决策项、证据入口**）
- 下一步的明确指令
