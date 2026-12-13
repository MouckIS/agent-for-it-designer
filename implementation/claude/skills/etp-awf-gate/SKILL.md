---
name: etp-awf-gate
description: 执行 AWF 人工门禁 G1/G2/G3：按 verify_mode 分层展示阻断项与待决策项，记录用户决定并推进状态。绝不自动通过。
---

# 执行人工门禁（etp-awf-gate）

## 使用前须具备的工具

本流程需要 `Read`、`Write`、`Edit`、`Glob`、`Grep`、`Bash`，用于写 manifest 的 `approvals` 段并改状态。

若当前会话缺少上述工具，**停下来向用户说明缺哪一个**，不要用替代手段绕过（例如用 `Bash` 拼 `git` 命令去模拟写 manifest）。

**禁止**：改写 `01-source/raw.md` 与 `assets/`；改动 `--worktree` 下的业务代码；把 `dbx` 用于写操作。

## 参数

`<G1|G2|G3> [US-ID]`

## 1. 读取

1. `.claude/skills/etp-awf-workflow/references/gates-and-checks.md`（C01–C24、G1/G2/G3 阻断项、DoD）
2. `.claude/skills/etp-awf-workflow/references/orchestration-rules.md` §3 门禁
3. `00-workflow/workflow-manifest.yaml`（含 `verify_mode`）、`artifact-manifest.yaml`、`analysis-baseline.yaml`
4. 对应阶段产物；批次模式加读 `docs/awf/portfolio.yaml`

## 2. 计算阻断项

按 `gates-and-checks.md` 逐条判定，每条输出 `通过/未通过 + 依据（文件与字段）`。

- G1：规则来源、AC 覆盖、推断项状态、blocking 问题、pending 决策、范围、冲突、后端范围划分、获取缺口、`boundary_notes[]` 与 `scope_error`、`terminology_checks[]`。
- G2：BLOCKER 风险、高风险证据缺口、mandatory 无证据、证据缺口清单、跨 US 同表/同契约冲突是否合并评审、`risk_rule_hits[]` 与 C19 一致性。
- G3：A5 结论与问题状态、条件关闭、G1/G2 记录、C01/C02/C03/C05/C06/C07/C11/C15、发布回滚完整性、D01–D12、I01–I12、STALE、批次冲突是否关闭。

状态不匹配（例如在 `A3_RUNNING` 调 G1）时直接拒绝，不做任何修改。

## 3. 按 `verify_mode` 分支展示

先读 `workflow-manifest.yaml.verify_mode`，再决定展示口径。

### `quick`

**不展示门禁通过流程**，直接拒绝进入审批，并明确输出：

```text
门禁：G1
本 US 为快速验证模式，门禁未评审，产物为 DRAFT，不得作为开发交接依据。
approval_status 只能是 AUTO_SKIPPED（由 A0 在推进时写入），本流程不允许在此模式下写任何审批记录。
要真实评审：etp-awf-run --verify iterative（或 final），状态会从 WAITING_G1 开始补审。
```

若 `workflow-manifest.yaml` 里 `status` 是 `WAITING_G*` 但 `verify_mode=quick`，说明 manifest 被人工改坏：报错指出不一致，要求先 `etp-awf-rerun` 或用 `--verify` 升级，**不得**顺手写一个 `APPROVED`。

### `iterative`

只列**核心要素 CE-01…CE-09** 清单：

| ID | 要素 | 本 US 是否命中 | 相关条目 | 需人确认的点 |
| --- | --- | --- | --- | --- |
| CE-01 | 资金/计费口径 | 是/否 | IMPACT-003 | … |
| … | … | … | … | … |

同时列出 `decision-log.yaml` 的 `deferred[]`（非核心要素，G3 一次性确认；G1/G2 只提示"将来会在 G3 处理"）。

非核心的 AE 类问题**不列为阻断项**，避免把门槛抬到 `final` 的水平。

### `final`

列全部阻断项 + 全部模糊要素 AE-01…AE-09，逐条要求裁决，**不允许 `deferred`**。存在 `deferred[]` 时直接指出这是 `final` 模式违规，要求 A2 重新生成。

## 4. 展示

输出表格：

```text
门禁：G2
verify_mode：iterative
结论候选：APPROVED / PARTIALLY_APPROVED / REJECTED
核心要素清单：
  CE-01 资金/计费口径  命中  IMPACT-003（关联交易金额占比计算）
  CE-04 对外契约兼容   命中  CONTRACT-002（申报回执接口）
  CE-07 必改触点缺证据 未命中
阻断项：
1. ...
待决策：
DEC-001 部分退款是否需要按比例扣减会员积分
  选项：保持现有逻辑（推荐）/ 按比例扣减 / 不处理积分
后端范围：
BLK-002 退款页交互 → frontend，理由：页面组件与交互态
获取缺口：
GAP-001 图片无法识别，影响金额展示口径
风险命中（由 A0 按规则表判定，不由模型定级）：
BLOCKER-③ 租户隔离边界变更 → IMPACT-005
```

然后**提问并等待用户回答**：结论、审批人（真实姓名）、说明、逐条决策选择、接受的风险缺口、本次评审过的要素（`elements_reviewed[]`）。

## 5. 记录与执行

用户明确回答后：

### G1 通过

1. 把用户选择写入 `decision-log.yaml`（`status: decided`、`decision`、`decided_by`、`decided_at`）。
2. 对应规则改为 `decision_status: confirmed`、`source.type: human`、`confirmation_required: false`。
3. 关闭相关 blocking 问题。
4. 生成 A2 新版本（递增 version，重渲染 ART-21，更新 sha256）。
5. 重新执行 C01、C02，确认决策回写后仍通过。
6. 写 `approvals.G1`，状态 → `A3_RUNNING`。

### G1 退回

- 业务规则/范围问题：写 `REJECTED`，状态 → `A2_RUNNING`，记录退回原因。
- 后端范围判断错误：写 `REJECTED` + `rejected_to: A1`，状态 → `A1_RUNNING`，要求 A1 重新过滤。

### G2 通过

记录 `accepted_gaps`（用户逐项接受的 IMPACT），写 `approvals.G2`，状态 → `A4_RUNNING`。
用户不接受且要求补证：状态保持 `A3_RUNNING`，列出需补证据项。

### G3 条件关闭

若 A5 结论为 `CONDITIONAL_PASS` 且存在 `conditions[].status=open`：

1. 逐条向用户确认是否完成，记录 `closed_at` 与 `note`。
2. 更新 `review-report.yaml` 的 `conditions[]`，生成 A5 新版本并重渲染 ART-51。
3. 重新执行 C08；仍有 open 条件时不得进入 G3 通过流程，状态保持 `CONDITIONAL_RESOLUTION`，提示 `etp-awf-review` 重跑 A5。

### G3 通过

写 `approvals.G3`；各 bundle 的 `status` 与文件内 `artifact.status` 改为 `final`；写 `frozen_at`；状态 → `COMPLETED`；输出交付摘要（产物清单、版本、覆盖情况、检查项统计 D/I/S、未关闭条件为零、批次冲突为零）。

### G3 退回

按用户指定的 `return_to` 迁移（默认 `A4_RUNNING`），列出需修改项；A1/A2/A3/A4 均可指定。

## 6. 审批记录的写入格式

`approvals.<Gx>` 必须含 `mode` 与 `elements_reviewed[]`：

```yaml
approvals:
  G2:
    status: APPROVED                  # APPROVED | PARTIALLY_APPROVED | REJECTED | NOT_STARTED | AUTO_SKIPPED
    mode: iterative                   # 写入时 manifest 的 verify_mode
    approver: 张工                     # 用户明确给出的真实姓名
    decided_at: 2026-12-05T14:20:00+08:00
    notes: 关联交易金额计算口径已与产品确认；迁移脚本 DBA 已复核
    elements_reviewed: [CE-01, CE-04, CE-07]
    decisions: {DEC-003: option_b}
    accepted_gaps: [IMPACT-011]
    rejected_to: null
```

写入约束：

- `status: AUTO_SKIPPED` **只允许**出现在 `verify_mode: quick`；本流程在 `quick` 下不写任何审批记录（该值由 A0 推进时写入，含义是「未评审」）。
- `verify_mode: final` 时**必须拒绝** `AUTO_SKIPPED`：发现即报错并要求改成真实结论。
- `status` 与 `mode` 必须自洽：`iterative` 下 `elements_reviewed[]` 至少覆盖本 US 命中的全部 CE 项。
- `rejected_to` 只有 `status ∈ {REJECTED, PARTIALLY_APPROVED}` 时才可非空。

## 7. 禁止

- 用户未明确回答时不得写入审批记录。
- 不得用「默认同意」「视为通过」推进。
- 不得修改审批人姓名，不得代替用户填写 `approver`。
- 不得在存在阻断项时给 `APPROVED`；只能 `REJECTED` 或让用户先补证。
- 不得在 `quick` 下写 `APPROVED`/`PARTIALLY_APPROVED`（该模式没有评审对象）。
- 不得在 `final` 下写 `AUTO_SKIPPED`。
- 不得省略 `mode` 与 `elements_reviewed[]`。
