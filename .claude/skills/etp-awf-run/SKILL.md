---
name: etp-awf-run
description: 按 AWF 状态机推进工作流，派发 A1-A5 子代理，直到遇到人工门禁、运行时等待或阻断。
---

# 推进 AWF 工作流（etp-awf-run）

## 使用前须具备的工具

本流程需要 `Read`、`Write`、`Edit`、`Glob`、`Grep`、`Bash`、`Workflow`，用于调用 `Workflow` 派发 A1–A5 子代理，并写 manifest 状态。

若当前会话缺少上述工具，**停下来向用户说明缺哪一个**，不要用替代手段绕过（例如用 `Bash` 拼 `git` 命令去模拟写 manifest）。

**禁止**：改写 `01-source/raw.md` 与 `assets/`；改动 `--worktree` 下的业务代码；把 `dbx` 用于写操作。

## 0. 定位工作流

若未给 US ID：扫描 `docs/awf/*/00-workflow/workflow-manifest.yaml`，只有一个则使用；多个则列出让用户选择；没有则提示先 `etp-awf-start`。

## 1. 读取

1. `.claude/workflows/awf.js`（可执行 workflow 脚本，本流程通过 Workflow 工具执行它）
2. `.claude/skills/etp-awf-workflow/SKILL.md` 与 `.claude/skills/etp-awf-workflow/references/state-machine.md`、`.claude/skills/etp-awf-workflow/references/artifact-protocol.md`、`.claude/skills/etp-awf-workflow/references/gates-and-checks.md`、`.claude/skills/etp-awf-workflow/references/context-assembly.md`、`.claude/skills/etp-awf-workflow/references/orchestration-rules.md`
3. `docs/awf/<US-ID>/00-workflow/workflow-manifest.yaml`、`artifact-manifest.yaml`、`analysis-baseline.yaml`、`workflow-report.md`、`omissions.md`（存在则读）
4. 批次模式（`portfolio_id` 非空）：`docs/awf/portfolio.yaml`
5. 仓库根 `AGENTS.md` 的第 3 章「检索纪律」（派发 A3/A4/A5 前必须确认自己理解了它）

## 2. 参数

| 参数 | 说明 |
| --- | --- |
| `--verify <mode>` | 可选，**仅允许升级**：`quick → iterative → final`。降级直接拒绝并说明（降级等于把已有结论的可信度往下调）。升级写入 `workflow-manifest.yaml.verify_mode` 与 ART-03 审计，并重新走对应门禁（`AUTO_SKIPPED` 变为真实审批）。 |
| `--worktree <路径>` | 可选，本 US 的代码工作树绝对路径。缺省读 `analysis-baseline.yaml.worktree.path`；两者不一致时**拒绝**（工作树是基线，不能在推进过程中漂移），提示先 `etp-awf-rerun` 或重建工作树。 |

## 3. 循环推进

循环在 `.claude/workflows/awf.js` 脚本内执行，本流程只负责读 manifest 定位阶段、调用 Workflow 工具、回收结果并更新状态。A1–A5 由脚本派发的子代理执行，A0（状态推进、产物八步校验、门禁停点）由脚本 + `etp-awf-controller` 承担。

一次调用最多执行 8 个阶段动作，状态由 manifest 决定（17 状态口径）：

| status | 动作 |
| --- | --- |
| `CREATED` | 停下，提示 `etp-awf-start`（基线或工作树未就绪） |
| `BASELINE_CONFIRMED` / `A1_RUNNING` | 派发 `etp-requirement-collector` |
| `A2_RUNNING` | 派发 `etp-requirement-analyst` |
| `A3_RUNNING` | 派发 `etp-impact-analyst` |
| `WAITING_RUNTIME_EVIDENCE` | 停下，见 §4.3 |
| `A4_RUNNING` | 派发 `etp-technical-designer` |
| `A5_RUNNING` | 派发 `etp-design-reviewer` |
| `CONDITIONAL_RESOLUTION` | 停下，条件由人关闭后 `etp-awf-review` |
| `DESIGN_REVISION` | 按 `revision-instructions.yaml.target_agent` 派发 A1/A2/A3/A4（带 revision） |
| `WAITING_DEPENDENCY` | 检查上游 US 是否冻结、冲突是否串行解除；未完成则停下 |
| `WAITING_G1` / `WAITING_G2` / `WAITING_G3` | 停下，输出门禁摘要（`quick` 下不会出现） |
| `COMPLETED_AUTO` | 停下，见 §4.4 |
| `COMPLETED` / `BLOCKED` | 停下，输出结果 |

派发对象与退出条件见 `orchestration-rules.md` §1 状态与派发；增量失效判定见 §4 增量重跑。批次模式规则见 §5 多 US 批次：

- `depends_on` 的上游 US 未冻结时，不派发 A4；停在 `WAITING_DEPENDENCY`。
- 无关 US 之间不读取对方产物。
- A4 完成后由 A0 执行一次跨 US 冲突扫描，命中则回写 `portfolio.yaml` 并转人工。
- 冲突对 `resolution: serial` 的，同一轮只允许一个 US 进入 A4。

### 3.1 调用方式

调用 Workflow 工具执行脚本，参数只传事实，不传 prompt 正文：

```text
Workflow({
  name: "awf",
  args: {
    usId: "US-2026-011",
    usRef: "<链接或文件路径>",
    verifyMode: "iterative",
    worktree: "/home/dev/wt/etp-wt-US-2026-011",
    maxActions: 8
  }
})
```

| 参数 | 说明 |
| --- | --- |
| `usId` | 必填，US 标识 |
| `usRef` | 可选，US 平台链接或本地文件路径，透传给 A1 |
| `verifyMode` | 可选，`quick` / `iterative` / `final`；缺省读 manifest 的 `verify_mode`，再缺省按 `iterative`。**只能是 manifest 值或更高一级** |
| `worktree` | 可选，工作树绝对路径；缺省读 ART-01 的 `worktree.path` |
| `maxActions` | 可选，本轮最多推进几个阶段动作，默认 8，上限 20 |
| `dryRun` | 可选，`true` 只做 Preflight 返回，不派发子代理 |
| `forceStage` | 可选，显式指定起始阶段；与 manifest 状态不一致时脚本拒绝 |

- 派发哪个 `agentType` 由脚本按 manifest 状态决定，子代理 prompt 由脚本按 `orchestration-rules.md` §2 派发协议装配（12 项：子代理名与阶段号、必读绝对路径、输入产物路径与版本、基线四项+工作树、L0/L1 路径与哈希、输出目录、适用检查项、运行时通道状态、批次依赖冲突、修订指令、硬约束、返回格式）。
- 脚本不在 `name: "awf"` 的默认查找路径时，改用 `{scriptPath: ".claude/workflows/awf.js", args: {...}}`。
- 返回 `status` 为 `stopped` / `max_actions` / `error`；遇到门禁时带 `gate`，遇到阻断时带 `reason` 与 `next`。
- 本流程只消费返回摘要，仍要自己读文件复核。

### 3.2 返回后

1. 读取本阶段全部文件，核对字段、ID、版本、引用闭合（protocol 第 5 节）。
2. 更新 `artifact-manifest.yaml`：bundle、version、files、sha256、dependencies、status。
3. 更新 `workflow-manifest.yaml` 的 `artifacts`、`status`、`current_stage`。
4. 执行该阶段适用的 C 检查，结果写入 `00-workflow/workflow-report.md`：
   - A1 → C13、C14
   - A2 → C01、C02
   - A3 → C03、C04、C19
   - A4 → C05、C06、C07、C11、C15、C20
   - A5 → **C08、C09、C12、C15、C16、C17、C18**
   本清单与 `orchestration-rules.md` §2.4 和 `.claude/workflows/awf.js` 的 `STAGES[].checks` **必须完全一致**（三处不一致即为缺陷；A5 原写作 `C08/C09/C12/C15/C16`，已修正为含 C17/C18）。
5. 失败：不推进，记录原因，回到同一阶段重做一次；仍失败则 `BLOCKED` 并说明。

### 3.3 状态推进（17 状态口径）

- A1 完成：C13/C14 通过 → `A2_RUNNING`；存在影响后端范围的 gap → `BLOCKED`。
- A2 完成：`iterative`/`final` → `WAITING_G1`；**`quick` → `A3_RUNNING` 直达**。存在未上报的 `scope_errors` → 回 `A1_RUNNING`。
- A3 完成：`iterative`/`final` → `WAITING_G2`；**`quick` → `A4_RUNNING` 直达**（高风险证据缺口阻断时除外）。运行时通道不可用 → `WAITING_RUNTIME_EVIDENCE`。
- A4 完成：→ `A5_RUNNING`。A0 在此计算 ART-43 覆盖矩阵（不由 A4 自述）。
- A5 完成：
  - `PASS`：`iterative`/`final` → `WAITING_G3`；**`quick` → `COMPLETED_AUTO`**。
  - `CONDITIONAL_PASS` → **`CONDITIONAL_RESOLUTION`**（停点，条件由人关闭后 `etp-awf-review` 重跑 A5），**不得直接进 G3**。
  - `FAIL` → `DESIGN_REVISION`；读 ART-52，若 `round > 2` 则写 `05-review/DISPUTE.md` 并 `BLOCKED`，否则按 `target_agent` 派发重跑，随后再次 A5。
- 回流到 A1：重跑完成后直接进入 `A2_RUNNING`（A2 需基于新快照重做）。
- 回流到 A2：重跑完成后回到 `WAITING_G1`（`quick` 下回 `A3_RUNNING`）。
- 回流到 A3：重跑完成后回到 `WAITING_G2`（`quick` 下回 `A4_RUNNING`）。
- 回流到 A4：重跑完成后直接进入 `A5_RUNNING`，由 A5 复核原问题是否关闭。

## 4. 三种模式的差别

### 4.1 `quick`

- **不停门禁**：A2 → A3、A3 → A4 直达；`approvals` 由 A0 记 `status: AUTO_SKIPPED`（含义是「未评审」，不是「通过」），并写明触发该标记的规则。
- 产物全部 `DRAFT`，`COMPLETED_AUTO` 不是交付态。
- 各阶段上报的未闭合 CE/AE 由 A0 汇总进 `00-workflow/omissions.md`（ART-49）；A1–A5 不自己写这个文件。
- 命中 CE-01/02/03 时结论页标 `HIGH_RISK_UNREVIEWED`。

### 4.2 `iterative`

- 停 G1/G2/G3，但只审**核心要素 CE-01…CE-09** 清单内的阻断项；AE 类可进 `decision-log.yaml` 的 `deferred[]`，由 G3 一次性确认。

### 4.3 `final`

- 停 G1/G2/G3，审全部阻断项 + 全部模糊要素 AE-01…AE-09，不允许 `deferred`。

### 4.4 停在 `WAITING_RUNTIME_EVIDENCE`

A3 命中 S05/S06/S08/S09/S11 且对应通道（R1–R4）不可用时进入此状态。本流程要输出：

```text
当前状态：WAITING_RUNTIME_EVIDENCE
缺的通道：R3（配置中心查询入口未在 capability-index.md 登记）
需要的动作：<补登记入口 / 提供 dbx 连接 / 提供 logpoint 目标 / 由人直接给出业务口径>
SLA：1 个工作日
恢复方式：
  - 通道补齐后：etp-awf-run（脚本从 A3_RUNNING 继续）
  - 确认无法补齐：etp-awf-rerun A3（A3 会打 needs_runtime_confirm 继续，并登入 open_confirmations[]）
  - 命中 BLOCKER（资金/权限/租户隔离）：直接 BLOCKED，不得以「暂未确认」放过
```

### 4.5 `COMPLETED_AUTO` 的展示

```text
当前状态：COMPLETED_AUTO（快速验证跑完，**不是交付态**）
警告：verify_mode=quick，门禁 G1/G2/G3 全部未评审（approval_status=AUTO_SKIPPED），
      产物全部为 DRAFT，**不得作为开发交接依据**。
遗漏项：00-workflow/omissions.md 共 N 条（CE 命中 N 条，AE 命中 N 条）
风险标记：<HIGH_RISK_UNREVIEWED 是否命中>
要可交付结果：etp-awf-run --verify iterative（或 final），从 WAITING_G1 开始补审
```

## 5. 门禁前输出

到达 `WAITING_G*` 时，输出：

```text
当前状态：WAITING_G1
verify_mode：iterative（只审核心要素）
产物：A2-001:v1（A1-001:v1 为输入）
阻断项：<逐条，无则写 无>
待决策项：DEC-001 ... DEC-00N
核心要素命中：CE-01、CE-06
获取缺口：<G1 用>
高风险项：<G2 用>
检查项：executed=N/total=N, failed=N
覆盖矩阵：covered=N / partial=N / missing=N（由 A0 计算）
建议：etp-awf-gate G1
```

不要自行通过门禁，不要替用户选择决策项。门禁细则见 `gates-and-checks.md` 与 `orchestration-rules.md` §3 门禁。

## 6. 记录

每次派发与推进追加到 `00-workflow/workflow-report.md`：时间、阶段、产物版本、C 检查结果、状态变化、失败原因、检索统计（`retrieval_stats`）、通道使用统计、模式升级记录。

## 7. 结束条件

- 到达人工门禁（`WAITING_G1/G2/G3`）
- 停在 `WAITING_RUNTIME_EVIDENCE` / `WAITING_DEPENDENCY` / `CONDITIONAL_RESOLUTION`
- 进入 `COMPLETED` / `COMPLETED_AUTO` / `BLOCKED`
- 达到单次循环上限（输出当前进度，提示再次执行 `etp-awf-run`）
