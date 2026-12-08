---
name: etp-awf-batch
description: AWF 多 US 批次调度：读 docs/awf/portfolio.yaml，按依赖、冲突串行、优先级与资源上限计算本轮可推进的 US 集合，逐个调用单 US 工作流。不提供并发，只保证不越序、不撞冲突、不超资源。
---

# 多 US 批次调度（etp-awf-batch）

## 使用前须具备的工具

本流程需要 `Read`、`Write`、`Edit`、`Glob`、`Grep`、`Bash`、`Workflow`，用于调用 `Workflow` 逐个跑单 US，并写 `docs/awf/portfolio.yaml`。

若当前会话缺少上述工具，**停下来向用户说明缺哪一个**，不要用替代手段绕过（例如用 `Bash` 拼 `git` 命令去模拟写 manifest）。

**禁止**：改写 `01-source/raw.md` 与 `assets/`；改动 `--worktree` 下的业务代码；把 `dbx` 用于写操作。

## 参数

`run | status | add <US-ID> | rel <A> <B> <serial|merge_gate|ignore>`

| 子命令 | 用途 |
| --- | --- |
| `run` | 计算本轮可推进集合，逐个推进 |
| `status` | 只读展示批次整体状态 |
| `add <US-ID>` | 把一个已 `etp-awf-start` 的 US 登记进 `docs/awf/portfolio.yaml` |
| `rel <A> <B> <serial\|merge_gate\|ignore>` | 登记/修改两个 US 的冲突关系 |

## 0. 先说清"并行"是什么

**Claude Code 的脚本没有并发原语。所谓并行是人按批次多次执行本流程，脚本负责不越序、不撞冲突、不超资源。**

这一句不是免责声明，是设计约束：**一次调用只处理一个 US**（脚本没有并发原语，强并发只会让多棵工作树同时改 manifest）。本流程的价值只有三条：

1. **不越序**：`depends_on` 未完成的上游，下游一律不派发。
2. **不撞冲突**：`resolution: serial` 的冲突对，同一轮只允许一个进入 A4。
3. **不超资源**：`resource_limits`（IntelliJ 窗口数、`dbx` 连接、并发运行时查询）是真实瓶颈的登记，不是装饰。

真正的"同时推进"有两种可行做法：不同会话各跑一个 US；或人按轮次反复执行 `run`，每轮推进一批。

## 1. 读取

1. `.claude/workflows/awf-batch.js`（批次调度器，`{name:"awf-batch"}`）
2. `.claude/workflows/awf.js`（单 US 编排，`{name:"awf"}`）
3. `.claude/skills/etp-awf-workflow/references/orchestration-rules.md` §5 多 US 批次
4. `.claude/skills/etp-awf-workflow/references/artifact-protocol.md`（ART-04 portfolio 字段）
5. `docs/awf/portfolio.yaml`
6. 各 US 的 `docs/awf/<US-ID>/00-workflow/{workflow-manifest.yaml,analysis-baseline.yaml}`

## 2. `run` 的执行流程

### 2.1 调度（不推进）

```text
Workflow({name: "awf-batch", args: {batchId: "BATCH-001", maxUs: 3}})
```

`awf-batch.js` 会派发 `etp-awf-controller` 做两件事：

- **BatchPreflight**：读 portfolio 的 `batch_id` / `verify_mode` / `parallel_limit` / `resource_limits` / `us_list[]` / `conflict_registry[]`；逐 US 校验工作树（`git worktree list` 可见、路径存在、`head_commit == base_commit`）。portfolio 不存在时直接停，并提示需人工登记（ART-04 必须由人登记，不得由脚本生成）。
- **Schedule**：按下面的顺序计算本轮集合。

排程规则（命中即定，不重排）：

| 序 | 规则 | 结果 |
| --- | --- | --- |
| 1 | 工作树不可用（路径不存在 / 不在 `git worktree list` / `head_commit != base_commit`） | 本轮不调度，原因写明 |
| 2 | `depends_on` 中任一上游 status 不是 `COMPLETED` / `COMPLETED_AUTO` | 置 `WAITING_DEPENDENCY`，`waitingFor` 写上游 US-ID |
| 3 | 与另一 US 存在 `resolution: serial` 的冲突，且对方本轮已进入或即将进入 A4 | 本轮让位（同一轮只允许一个进入 A4） |
| 4 | 与另一 US 存在 `resolution: merge_gate` 的冲突 | 可并行分析，但**必须合并到同一次 G2**；不合并则不得进入 A4 |
| 5 | 剩余按 `priority` 升序（1 最高），同优先级按阶段推进度排序（A5 > A4 > A3 > 其它） | 取前 N 个 |
| 6 | N = `min(parallel_limit, resource_limits 允许值, 剩余预算允许值)` | 不超资源 |

### 2.2 逐个推进

对排程结果里的**每个 US**，独立调用一次单 US 工作流：

```text
Workflow({
  name: "awf",
  args: {
    usId: "US-2026-011",
    verifyMode: "iterative",
    worktree: "/home/dev/wt/etp-wt-US-2026-011"
  }
})
```

- `verifyMode` 取该 US 的 `workflow-manifest.yaml.verify_mode`；portfolio 的 `verify_mode` 只作缺省值，不得覆盖单个 US 已登记的更高模式（模式只能升级）。
- `worktree` 取该 US 的 `analysis-baseline.yaml.worktree.path`。
- **顺序调用**：脚本层没有 `Promise.all` 语义，这里逐个 `await`；一个 US 返回后立刻把它自己的状态写回它的 manifest，再进下一个。
- 每个 US 的返回若是 `stopped`（门禁/条件落实/运行时等待/依赖等待/完成），按 `etp-awf-run` §4 的提示交给对应的操作技能；若是 `BLOCKED`，**只影响该 US**，继续跑下一个。

### 2.3 汇总输出

```text
批次：BATCH-001 | verify_mode: iterative | parallel_limit: 3
资源上限：ide_windows=2 / dbx=[etp_dev_readonly] / max_concurrent_runtime_queries=4
本轮调度：3 个（上限 3）

已推进
US-2026-011  A3_RUNNING → WAITING_G2   下一步 etp-awf-gate G2 US-2026-011
US-2026-013  A2_RUNNING → A3_RUNNING   下一步 etp-awf-run US-2026-013
US-2026-017  A4_RUNNING → A5_RUNNING   下一步 etp-awf-run US-2026-017

延后
US-2026-019  依赖 US-2026-011（未到 COMPLETED）→ WAITING_DEPENDENCY
US-2026-021  与 US-2026-017 在 table:ETP_RELATED_PARTY 上 serial 冲突，本轮让位

阻断（不影响整批）
US-2026-015  BLOCKED：运行时通道 R1 不可用且命中 BLOCKER-③（租户隔离），已写 blocked_reasons

冲突登记
CONFLICT-001  [US-2026-011, US-2026-013]  table ETP_RELATED_PARTY  serial   decided_by: 张工
CONFLICT-002  [US-2026-017, US-2026-021]  api   /etp/related-party/query  merge_gate  未裁决

下一轮：etp-awf-batch run
```

## 3. `status`

只读，不调用任何 Workflow。展示：

- `batch_id`、`verify_mode`、`parallel_limit`、`resource_limits`；
- 每个 US：`status`、`verify_mode`、工作树（路径/分支/HEAD 是否匹配）、`depends_on` 完成情况、冲突关系与 `resolution`；
- 阻塞与等待：`WAITING_DEPENDENCY` 的 US 及上游、`BLOCKED` 的 US 及原因；
- 批次完成条件：每个 US 各自达 DoD，且 `conflict_registry` 全部 `closed`。

## 4. `add <US-ID>`

把一个**已 `etp-awf-start`**（即 `docs/awf/<US-ID>/00-workflow/workflow-manifest.yaml` 存在且 `status != CREATED`）的 US 追加到 `docs/awf/portfolio.yaml` 的 `us_list[]`：

```yaml
- us_id: US-2026-021
  title: <从 US 来源或用户输入取>
  worktree: {path: <ART-01 的 worktree.path>, branch: awf/US-2026-021, base_commit: <sha>}
  depends_on: []
  conflicts_with: []
  priority: <1-5，用户指定>
  status: <该 US manifest 的 status>
```

约束：

- 不创建 US、不创建基线、不创建工作树；这三件事只属于 `etp-awf-start`。
- `priority` 必须由用户给出，不得默认填 5。
- 同一 `us_id` 已存在时拒绝并提示用 `rel` 或直接编辑文件。

## 5. `rel <A> <B> <serial|merge_gate|ignore>`

登记或修改两个 US 的冲突处理方式，写入 `conflict_registry[]`：

| `resolution` | 含义 | 调度后果 |
| --- | --- | --- |
| `serial` | 两个 US **不得同时进入 A4** | 同一轮只允许一个进入 A4 |
| `merge_gate` | 允许并行分析，但 G2 必须合并评审（同一张表/同一契约分开确认，后期必然互相推翻） | 未合并评审则不得进入 A4 |
| `ignore` | 明确判定不构成冲突 | 不影响调度，但必须写 `decided_by` 与理由 |

写入格式（含 `overlap_type` 与 `overlap_key`，用户必须明确给出，不得由本技能猜）：

```yaml
- conflict_id: CONFLICT-003
  us_pair: [US-2026-021, US-2026-023]
  overlap_type: table            # table | api | mq | file | config | permission | tenant_rule | report_schema
  overlap_key: ETP_RELATED_PARTY
  resolution: serial
  decided_by: 张工
  decided_at: <ISO8601>
```

约束：`resolution` 只能由人指定，本流程不得自行推断；`decided_by` 必须是用户给出的真实姓名。

## 6. 硬约束

1. **不并发**：本流程与 `awf-batch.js` 都不提供并发；所谓并行由人按批次多次执行。
2. **不越序**：`depends_on` 未完成即置 `WAITING_DEPENDENCY`，不得靠"看起来可以"提前派发 A4。
3. **不撞冲突**：`serial` 对同一轮只允许一个进 A4；`merge_gate` 未合并评审不得进 A4。
4. **不超资源**：本轮派发数 ≤ `parallel_limit` 且 ≤ `resource_limits` 允许值。
5. **单个 US `BLOCKED` 不影响整批**：记录后继续下一个，不因一个失败停下整批。
6. **不跨 US 复用产物**：跨 US 只允许只读上游已冻结产物，并必须在 `upstream_refs[]` 写明版本。
7. **不改状态以外的内容**：本流程不派发分析、不写阶段产物；阶段推进由 `awf.js` 与对应 ``etp-awf-*` 操作技能完成。
8. **不自行裁决冲突**：`conflict_registry` 的新增与修改必须由人给出 `resolution` 与 `decided_by`。
9. **批次完成不是"大部分都过了"**：必须每个 US 各自达 DoD 且 `conflict_registry` 全部 `closed`。

## 7. 禁止

- 不创建或修改 git 工作树（那是 `etp-awf-start` 的事）。
- 不通过门禁、不写 `approvals`。
- 不把 `quick` 模式的 `COMPLETED_AUTO` 当成批次里的"完成"（它未评审、禁交付）。
- 不为了"跑完一批"而降低某个 US 的 `verify_mode`（只能升级）。
- 不在 `serial` 冲突未解除时手动塞两个 US 进同一轮 A4。
