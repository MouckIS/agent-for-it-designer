---
name: etp-awf-review
description: 强制重新执行 A5 独立设计评审。适用于人工修改设计后、关闭 CONDITIONAL_RESOLUTION 条件后、或 COMPLETED_AUTO 升级为 iterative/final 后的补审。
---

# 强制重新评审（etp-awf-review）

## 使用前须具备的工具

本流程需要 `Read`、`Write`、`Edit`、`Glob`、`Grep`、`Bash`、`Workflow`，用于调用 `Workflow` 重跑 A5，并写 `05-review/`。

若当前会话缺少上述工具，**停下来向用户说明缺哪一个**，不要用替代手段绕过（例如用 `Bash` 拼 `git` 命令去模拟写 manifest）。

**禁止**：改写 `01-source/raw.md` 与 `assets/`；改动 `--worktree` 下的业务代码；把 `dbx` 用于写操作。

## 参数

`[US-ID]`

## 1. 前置检查

- 必须存在 A1～A4 产物，且 A4 不是 `STALE`。
- 若 `review-report.yaml` 已存在：把当前 `05-review/*` 复制到 `05-review/revision-history/round-<n>/` 留档，再生成新版本。
- 依据当前 `status` 决定起点（下表），不满足则拒绝：

| 当前 status | 本流程的行为 |
| --- | --- |
| `A5_RUNNING` | 正常重跑 A5（人工修改设计后要独立复核） |
| `CONDITIONAL_RESOLUTION` | **关闭条件后的重跑**：确认 `review-report.yaml` 的 `conditions[]` 已全部 `closed`（`closed_at`/`note` 齐全）→ 置 `A5_RUNNING` → 重跑 A5 复核原条件是否真的关闭 → 重新执行 C08 |
| `COMPLETED_AUTO` | **升级后的补审**：需用户先执行 `etp-awf-run --verify iterative`（或 `final`）把 `verify_mode` 升级；本流程把状态从 `WAITING_G1` 开始补审（**不直接跳到 A5**，`quick` 从未评审 G1/G2，直接补 A5 会让 A5 建在没有人工裁决过的需求上）。若 `verify_mode` 仍是 `quick`，直接拒绝并说明。 |
| 其他 | 拒绝，提示先 `etp-awf-status` 或 `etp-awf-rerun` |

- 更新 `workflow-manifest.yaml`：状态 → `A5_RUNNING`，`review_rounds` 保持不变（由 A5 返回后递增）。

## 2. 执行 A5

调用 Workflow 工具执行 `.claude/workflows/awf.js`，用 `forceStage` 把本轮限定到 A5（前置检查已把状态置为 `A5_RUNNING`，脚本会校验二者一致）：

```text
Workflow({
  name: "awf",
  args: {
    usId: "US-2026-011",
    verifyMode: "iterative",
    worktree: "/home/dev/wt/etp-wt-US-2026-011",
    forceStage: "A5",
    maxActions: 1
  }
})
```

`agentType` 由脚本内部按阶段指定为 `etp-design-reviewer`，prompt 由脚本按 `orchestration-rules.md` §2 子代理派发协议装配（含 12 项），额外要求（本流程在回收结果时逐条核对）：

- 必须做独立检索，记录**检索词与次数**：L1 ≥10、L2 ≥3、R1 ≥1（若可用）、R2 ≥1（若可用）；未达标即 `C15` fail。
- 必须**独立复算覆盖矩阵**（不读 A4/ART-43 的结论），并与 `04-design/design-coverage.yaml` 比对差异。
- 必须**独立跑 D01–D12 与 I01–I12**，并与 ART-40 `check_results[]` 比对差异。
- 数据专项必须用 `dbx schema describe` 比对现网表结构。
- 逐条复查上一轮未关闭问题与 `conditions[]`。
- 复核适用检查项是否执行完整，有无虚假 `not_applicable`。
- 批次模式下检查跨 US 冲突。
- 输出结论、问题、条件、修订指令。

## 3. 校验与记录

1. 读 ART-50/51/52，校验字段、`return_to`、轮次、引用闭合、检查项统计、`independent_verification.budget` 与 `actual`。
2. 更新 `artifact-manifest.yaml` 与 `workflow-manifest.yaml`。
3. 追加 `00-workflow/workflow-report.md`：评审轮次、结论、阻断数、独立检索次数（分级）、重算差异数、回流目标。
4. 状态推进（按 `verify_mode` 分支）：

| 结论 | `iterative` / `final` | `quick` |
| --- | --- | --- |
| `PASS` | `WAITING_G3` | `COMPLETED_AUTO`（禁交付） |
| `CONDITIONAL_PASS` | `CONDITIONAL_RESOLUTION` | `CONDITIONAL_RESOLUTION` |
| `FAIL` 且轮次 ≤2 | `DESIGN_REVISION` | `DESIGN_REVISION` |
| `FAIL` 且轮次 >2 | 写 `05-review/DISPUTE.md`，`BLOCKED` | 同左 |

`CONDITIONAL_RESOLUTION` 不得直接进 `WAITING_G3`：条件必须由人逐条关闭后再次执行本流程。

## 4. 输出

```text
评审轮次: 2
verify_mode: iterative
结论: CONDITIONAL_PASS
阻断: 0 | 条件: 1（COND-001 证据缺口待确认）
独立检索: l1=14/10, l2=5/3, r1=2/1, r2=1/1, degraded=[]
重算差异: 覆盖矩阵 1 处（IMPACT-007 无 FILE 归属）| D: 0 处 | I: 1 处（I08 消费方漏 1 个）
检查项: D=12/12 独立执行, I=12/12 独立执行, S=15/15
下一步: 条件由人关闭后 etp-awf-review（状态 CONDITIONAL_RESOLUTION）
```

## 5. 禁止

- 不修改 A4 设计内容来「帮助通过」。
- 不跳过独立检索直接复用旧结论。
- 不在轮次超限后继续自动循环。
- 不在 `CONDITIONAL_RESOLUTION` 里替用户关闭条件。
- 不在 `verify_mode=quick` 下把 `PASS` 说成可交付（只能是 `COMPLETED_AUTO`）。
- 不在 `COMPLETED_AUTO` 还未升级 `verify_mode` 时直接补跑 A5 并声称已补审。
