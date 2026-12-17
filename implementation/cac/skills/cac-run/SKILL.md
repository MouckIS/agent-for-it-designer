---
name: cac-run
description: AWF 推进操作技能（仅主线程/A0 加载）。按 18 状态决定启动 WF1、执行 B0、启动 WF2、处理 REBASELINE 交接或进入终止路径；把停点转达给人并持久化全局状态。不做专业分析，不改专业产物。
# A0 操作技能：写全局状态、记录门禁，只能由用户手动调用（/cac-awf:run）
disable-model-invocation: true
---

# cac-run · 推进工作流

**只有主线程（A0）加载。**

> **唯一事实源声明**：本文的 18 状态集、状态→动作路由、C 规则编号与产物路径，**唯一事实源是
> `.cac/lib/constants.mjs`**（状态见 `STATES`/`STATE_OWNER`/`TERMINAL_STATES`，规则见 `CHECKS`，
> 产物见 `ARTIFACTS`/`RENDERS`，计数上限见 `LIMITS`）。本文只解释「在这个状态该做什么」；改状态集或规则语义时改那里，不要在这里另立一份。
> V6 **没有运行模式，也没有架构状态层**；双 Workflow 归属由状态本身表达。

## 1. 这个技能做什么

读当前状态 → 决定启动哪个环节（WF1 / B0 / WF2）→ 传参数 → 把停点转达给人 → **A0 持久化状态**。

**它不做**：专业分析、解释业务规则、判断影响是否真实、选择技术方案、替人审批。

## 2. 先读状态

```bash
node .cac/lib/verify.mjs --us <US-ID> --manifest
```

## 3. 按 18 状态路由

| 状态 | 动作 |
| --- | --- |
| `CREATED` | 停：先执行 `cac-start` 登记基线 |
| `BASELINE_CONFIRMED` / `A1_RUNNING` / `A2_RUNNING` | 启动 **WF1**（WF1 不停点，除非取数/预检硬失败或 `MAX_ACTIONS`） |
| `WAITING_G1` | 停：执行 `cac-gate G1`（交付 `ART-26` 并回收答复） |
| `BASELINE_FROZEN` | 启动 **B0 校验已通过**后进入 **WF2**（启动前重跑 `verify.mjs --stage B0` 确认 C28+C12+C09） |
| `A3_RUNNING` / `A4_RUNNING` / `A5_RUNNING` | 启动 **WF2**（带当前阶段与修订指令） |
| `WAITING_G2` | 停：执行 `cac-gate G2` |
| `WAITING_G3` | 停：执行 `cac-gate G3` |
| `CONDITIONAL_RESOLUTION` | 停：条件由人逐项关闭（写 `closed_by`/`closed_note`）后重跑 A5 |
| `DESIGN_REVISION` | 启动 **WF2**（带 `revision` 参数，`wf2_rework_round` 已由 Workflow/A0 计数）；若 `return_to ∈ {A1,A2}` 则置 `REBASELINE`，不在 WF2 内嵌套修复 |
| `REBASELINE` | 停：A0 显式恢复 **WF1** 修复需求；完成后**必须重新过 B0**（新 `baseline_id`，`supersedes` 旧值），再到 `BASELINE_FROZEN` |
| `WAITING_DEPENDENCY` | 停：等上游 US 或冲突裁决 |
| `COMPLETED` | 停：已冻结交付（终态，无出边） |
| `BLOCKED` | 停：读 `blocked_reasons[]`，人工处理后按 `return_to` 恢复 |
| `TERMINATED` | 停：终态。确认已显式渲染 `ART-53` 并交付；**不可恢复**，重做必须新建实例 |

### `BLOCKED` 与 `TERMINATED` 的区别

- **`BLOCKED`**：缺东西（输入/人工决定/依赖/C28 哈希不符等），补上就能继续；A0 记录 `resolution`/`resolved_by`/`resolved_at` 后按 `return_to` 恢复；交付物是阻断卡 + `cac-status` 一句话摘要，**不产出 `ART-53`**。
- **`TERMINATED`**：这条路走不通（返工轮次达 3 再触发 / 门禁退回超限 / 派发预算耗尽且无可砍维度）；**终态、无出边**；必须 `node .cac/lib/verify.mjs --us <US> --render ART-53` 渲染终止报告；保留产物并标注可用性；**没有任何角色（包括 A0 与人）有权「再试一次」**。

## 4. 启动 WF1（不停点）

```javascript
Workflow({
  name: 'awf-wf1',
  args: {
    usId: 'US-2026-001',          // 只需 US 编号；正文与附件由 lib/fetch.mjs 取回
    source: 'docs/requirements/US-2026-001.md',  // 可选，覆盖配置根 fetch.source
    changeTier: 'T1',
    maxActions: 8,
    // 恢复澄清时带上人工答复（A0 从 ART-00.answers[] 传入）
    // answers: { 'Q-001': '回滚库存，由补偿任务兜底' },
  },
})
```

**WF1 不停点**（V6 核心）：A1/A2 的疑问（图片无法识别、附件缺失、`blocking: true` 的 OQ、低置信规则、正文与图冲突）**一律落盘继续**——写进 `ART-10.gaps[]` / `ART-20.open_questions[]` / `conflicts[]`，由适配器 `--render ART-26` 机械渲染成问题文档，在 G1 一次问完。**A1/A2 不得中途返回问人**。

### WF1 的停点与出口

| 停点 | A0 该做什么 |
| --- | --- |
| `WAITING_G1` | 加载 `cac-gate G1`；先 `--render ART-26` 交付问题文档，回收答复后录入 `ART-00.answers[]`，再重渲染并恢复 WF1 让 A2 更新产物，最后走 G1 |
| `BLOCKED` | 仅取数失败 / Preflight 硬失败 / 子代理两次空返回等「缺能力」故障；读阻断卡组织补料或裁决 |
| `MAX_ACTIONS` | 再次执行 `cac-run` 继续（游标已保留） |
| `NEED_REWORK` | WF1 内部返工：再执行 `cac-run`（如果 / A1 范围问题 / A2 规则-AC 问题） |

### G1 通过后：必须执行 B0

`APPROVED` 后**不得直接启动 WF2**：

```bash
node .cac/lib/baseline.mjs --us <US-ID> --root <root>
```

B0 入口校验 G1/C27/C01/C02/C19/C26/C12 → 分配 `baseline_id`（序号递增 `BASE-<US>-<NN>`）→ 回填 `ART-20/ART-25` `baseline_id` 并递增版本 → 逐文件哈希写 `ART-05` → 生成 `launch_manifest`。成功后状态 `WAITING_G1 → BASELINE_FROZEN`；B0 失败时**状态不变**（仍 `WAITING_G1`，G1 结论保留），修复后重跑 B0。

**WF2 入口校验 C28+C12+C09**：

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage B0
```

哈希不符立即 `BLOCKED`（`type: baseline_mismatch`）；由 A0 人工判定是「误改」还是「需求真变」——后者置 `REBASELINE` 经 WF1 修复并重新过 B0。

## 5. 启动 WF2

```javascript
Workflow({
  name: 'awf-wf2',
  args: {
    usId: 'US-2026-001',
    changeTier: 'T1',
    baselineId: 'BASE-US-2026-001-01',   // 来自 ART-05 / launch_manifest
    g1: { status: 'APPROVED', approver: '张工' },
    worktree: '/abs/path/wt-etp-US-2026-001',
    maxActions: 8,
    // 返工时带修订指令
    // revision: { id: 'REV-001', round: 1, source: 'A5', text: '...' },
  },
})
```

**WF2 前置（不是可有可无）**：

- `ART-05` 存在且 `passed=true`；`verify.mjs --stage B0` 通过（C28+C12+C09）；`baseline_id` 与 `launch_manifest` 一致
- WF2 不得自行「补一个基线」：`ART-05` 缺失、哈希不符或 `baseline_id` 不一致 → 立即 `BLOCKED`

### WF2 的停点

| 停点 | A0 该做什么 |
| --- | --- |
| `WAITING_G2` | 加载 `cac-gate G2`；**BLOCKER 必须逐条处置**（`gateSignals.blocker > 0` 不是不进门的理由） |
| `WAITING_G3` | 加载 `cac-gate G3` |
| `CONDITIONAL_RESOLUTION` | 组织落实条件；人确认关闭后重跑 A5 |
| `DESIGN_REVISION` | 再次执行 `cac-run`（WF2 内部定向返工 A3/A4，随后必须重跑 A5）；**设计/影响问题走 A3/A4 返工**，**需求/AC 问题则置 `REBASELINE`** |
| `REBASELINE` | **接收交接包**，显式恢复 WF1 修复需求；完成后重新过 B0，再启动 WF2（不得在 WF2 内嵌套 WF1） |
| `BLOCKED` | 读阻断卡；C28 失败时判「误改」或置 `REBASELINE`；`MAX_ACTIONS` 时再执行 `cac-run` 继续 |
| `TERMINATED` | 执行终止路径（见 §7） |

### 返工、需求问题与 REBASELINE

- **A5 `FAIL`**：WF2 按 `ART-50.revision_instructions[]` 定向回 A3/A4，`wf2_rework_round += 1`；需求/AC 问题 `return_to ∈ {A1,A2}` 时置 `REBASELINE`，由 A0 显式恢复 WF1（**跨环节必须经 A0**）。
- **G3 退回 A1/A2**：置 `REBASELINE`，恢复 WF1；修复完成后**必须重新过 B0**（新 `baseline_id`，`supersedes` 旧值，不覆盖旧历史），再回 `BASELINE_FROZEN`/WF2。
- **`REBASELINE` 回 A1/A2 之后**：不重走 G1 的话 `approvals.G1` 仍有效；但凡改动了需求/AC（`source`/`a1_scope`/`a2_rules`/`a2_ac`/`a2_decision`/`checklist`），必须按 `cac-rerun` 重跑并**重过 B0**；需要重新审批时走 `cac-gate G1`。
- **G2/G3 退回**同时使 `wf2_rework_round += 1`，并把门禁退回计数（`g2_rejection_count`/`g3_rejection_count`）递增。
- Workflow 只提交迁移建议与返工建议；**A0 通过操作技能持久化全局状态**（`transitions[]`、`counters`、`stale[]`、`degradations[]`）。

### 跨环节交接（`REBASELINE`）

交接包最小字段：`handoff_id` / `us_id` / `source_run_id` / `to`（`WF1|B0|WF2`）/ `reason`（`requirement_defect|baseline_invalid|g1_rejected|g3_rejected`）/ `baseline_id` / `input_refs[]` / `return_to`（`A1|A2|A3|A4`）/ `revision_refs[]` / `invalidated_artifacts[]` / `required_human_decisions[]`。

A0 负责传递：

1. 把 `invalidated_artifacts` 登记进 `ART-00.stale[]`
2. 重置受影响门禁（按 `CHANGE_CLASSES`）
3. 状态置 `REBASELINE`（`REBASELINE` 回 A1/A2 必须重新过 B0）
4. **显式恢复 WF1**（不得在 WF2 内嵌套 WF1；也不得由 A5 直接调用 A1/A2）
5. WF1 完成后**重新执行 B0**（新 `baseline_id`），经 `BASELINE_FROZEN` 后重新启动 WF2

## 6. A0 的状态写入

Workflow 只返回 `stateAfterSuggested`；**A0 通过操作技能写全局状态**：

- 迁移状态并写 `transitions[]`
- 更新 `counters`（`wf2_rework_round` / `g1_rejection_count` / `g2_rejection_count` / `g3_rejection_count` / `evidence_retry_count`）
- 登记 `stale[]` / `degradations[]` / `human_edits[]` / `blocked_reasons[]` / `dispatches[]` / `answers[]`
- 门禁结论由 `cac-gate` 写 `approvals`
- `dispatches[]` 可经 Workflow 写入，或由 `node .cac/lib/dispatch.mjs --us <US> ... --record` 记录（写入 `ART-00.dispatches[]`）

### 迁移前重跑校验

不复用上一次的 `checks[]`：

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage <A1..A5|B0>
```

## 7. 终止路径（TERMINATED）

触发条件（阈值以 `constants.mjs` 的 `LIMITS` 为准）：

- `wf2_rework_round` 达 3 且再次触发返工（含 A5 FAIL 回流、G2/G3 退回后重跑、`REBASELINE` 修复后重进 WF2、A3 同阶段第 3 次自环）
- `g1_rejection_count` 达 3 / `g2_rejection_count` 达 3 / `g3_rejection_count` 达 2
- 派发预算耗尽（单 US 总数将超 24 且无可砍维度 / 返工使总预算超限）

处置：

1. Workflow 提交终止建议；**没有任何角色有权再试一次**。
2. A0 写 `ART-00.status = TERMINATED`、`termination: {reason, at, report_ref, preserved[]}`，写 `transitions[]`。
3. **必须显式渲染终止报告**：
   ```bash
   node .cac/lib/verify.mjs --us <US-ID> --render ART-53
   ```
   产出 `05-review/termination-report.md`（`ART-53`）；`--render-all` 不含它。`BLOCKED` 不产出 `ART-53`。
4. 保留全部已完成产物并标注可用性（`ART-20`/`ART-25` 标 `draft` 并注明「需求基线已确认，可直接复用」；`ART-30` 按维度标注；`ART-40`/`ART-43` 标 `draft` + 失效范围；`ART-50` 保留全部轮次）。
5. 向人交付 `ART-53` 与可用性清单，**不输出「已完成」，也不输出「待补料」**。
6. 终态无出边。**重做**：执行 `cac-start` 新建实例（新 `run_id`，从 `CREATED` 开始），在新实例的 `ART-01.prior_termination_ref` 引用旧 `ART-53`；若复用旧 `ART-20`/`ART-25` 必须重新过 B0；旧实例目录保留，不删除、不覆盖。

## 8. BLOCKED 的处置

读 `blocked_reasons[]`，向人展示：

1. **阻断卡**：`{id, type, stage, summary, detail, return_to, needs, owner}`
2. **一句话摘要**（`cac-status` 首行）
3. （仅在 `TERMINATED` 时）`ART-53` 终止报告——`BLOCKED` 不写争议报告

人解决后恢复：记录 `resolution` / `resolved_by` / `resolved_at`，按 `return_to` 迁到目标状态。

**只有 A0 通过操作技能能恢复**；专业 Subagent 无权恢复。

## 9. 异常出口

| 出口 | 含义 | A0 处置 |
| --- | --- | --- |
| `MAX_ACTIONS` | 单次调用动作上限（默认 8，上限 20） | 再次执行 `cac-run` 继续，游标保留；不丢已完成结果 |
| 预算不足 | `budget.remaining() < 50000` | 主动停，报告剩余预算与建议 |
| 空返回 | 子代理 `null` | 同输入重试 1 次（计入预算）；两次仍空 → `BLOCKED` |
| 越界写入 | 改了未授权文件 | C 规则 FAIL，产物回滚到上一版本 |
| 派发超预算 | C29 或预算将超 | 先按配置降级并写入 `degradations[]`；降级后仍超 → 终止路径 |
| 审批超时 | 门禁 SLA 到期 | 提醒 + 升级，**不自动通过** |

## 10. 十条反模式（不要做）

- A0 亲自补写规则、影响、设计或评审
- A0 代替 A2 向人作专业结论
- A0 在对话里临时编排多个专业 Agent（形成第三套隐式流程）
- 专业阶段中途返回问人（疑问落盘 `ART-26`，G1 一次问完）
- 派 Agent 做校验、门禁、渲染或归集
- 为「更仔细」而多派实例 / 绕过派发预算
- G1 通过后直接启动 WF2（必须先过 B0 到 `BASELINE_FROZEN`）
- 在 WF2 内嵌套 WF1 / 由 A5 直接调用 A1/A2
- 以「并行」为名提前执行下游
- A0 默认同意或自动关闭人工问题；把 `TERMINATED` 当可恢复的暂停

## 11. 每次执行后

向用户报告：

- 当前状态与所属环节（WF1 / B0 / WF2）
- 本轮做了什么（按 `log`）
- 停点原因与待办（**阻断项、待决策项、证据入口、问题文档编号**）
- 下一步的明确指令
