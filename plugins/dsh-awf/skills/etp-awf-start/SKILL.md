---
name: etp-awf-start
description: 启动 AWF 工作流：登记并校验用户提供的人工基线，创建 US 工作树，初始化产物目录与 manifest。不建立基线，不做需求分析。
---

# 启动 AWF 工作流（etp-awf-start）

## 使用前须具备的工具

本流程需要 `Read`、`Write`、`Edit`、`Glob`、`Grep`、`Bash`，用于写文件（产物目录、manifest、基线登记）与执行 `git worktree`。

若当前会话缺少上述工具，**停下来向用户说明缺哪一个**，不要用替代手段绕过（例如用 `Bash` 拼 `git` 命令去模拟写 manifest）。

**禁止**：改写 `01-source/raw.md` 与 `assets/`；改动 `--worktree` 下的业务代码；把 `dbx` 用于写操作。

## 参数

`<US-ID> [US 链接或文件路径] --verify <quick|iterative|final> [--tier <T0|T1|T2>] --worktree <工作树路径>`

- `US-ID` 必填。
- 第二个位置参数可选：平台链接或本地文件路径；都缺时询问。
- **`--verify` 必填**：`quick` | `iterative` | `final`。**缺失时询问，不得默认**（原来的 `mode` 默认 `final` 的做法作废）。
- `--tier` 可选：`T0` | `T1` | `T2`，分析深度（判定表见 `gates-and-checks.md` §0.1）。缺省取配置根 `defaults.change_tier`（内建 `T1`）；**由人按判定表选，不由模型猜**。命中更高级条件时由 controller 升级并重跑受影响阶段，不得降级。
- `--worktree` 可选：工作树路径；缺省用团队约定 `../etp-wt-<US-ID>`，但**必须与用户确认后**再创建。

## 1. 读取协议

1. `.claude/workflows/awf.js`（可执行编排脚本，本流程不执行它，只对齐其产物约定与 `args`：`{usId, usRef, verifyMode, changeTier, worktree, maxActions}`）
2. `.claude/skills/etp-awf-workflow/SKILL.md` 与 `.claude/skills/etp-awf-workflow/references/artifact-protocol.md`、`.claude/skills/etp-awf-workflow/references/state-machine.md`、`.claude/skills/etp-awf-workflow/references/orchestration-rules.md`
3. 仓库根 `AGENTS.md` 的第 1 章（L0 财经云系统架构）与第 2 章（L1 ETP 关联交易）——本流程只登记它们的哈希，不改内容

## 2. 建目录

```bash
mkdir -p docs/awf/<US-ID>/{00-workflow,01-source/assets,02-requirement,03-impact,04-design/adrs,04-design/schema,04-design/contracts,05-review/revision-history}
```

用户给了本地 US 文件时，复制为 `docs/awf/<US-ID>/01-source/raw.md`；给了平台链接时留空，由 A1 获取。

若目标目录已有 `workflow-manifest.yaml`，**停止**并提示使用 `etp-awf-status`，不要覆盖。

批次模式：`docs/awf/portfolio.yaml`（ART-04）由人工登记，包含批次内所有 US、依赖、冲突与资源上限。文件不存在时按单 US 处理，`portfolio_id` 写 `null`。

## 3. 创建 US 工作树（新增，创建成功后才允许写 ART-00/01）

工作流产物仓库（本仓库）与被测代码仓库是**两个仓库**。工作树创建在**被测代码仓库**，产物仍写在本仓库的 `docs/awf/<US-ID>/`。

### 3.1 向用户确认三个值

| 值 | 说明 | 谁给 |
| --- | --- | --- |
| `<base-branch>` | 工作树起点分支（如 `release/10.x`） | 用户 |
| `<worktree-path>` | 工作树路径，默认 `../etp-wt-<US-ID>`（与主仓库同级） | 用户确认或提供 |
| `<被测仓库根>` | 执行 `git worktree add` 的目录（**不是**本仓库） | 用户 |

### 3.2 执行

```bash
# 先取起点 commit（用于后续 head_commit 校验）
git -C <被测仓库根> rev-parse <base-branch>

# 创建分支 + 工作树
git -C <被测仓库根> worktree add <worktree-path> -b awf/<US-ID> <base-branch>
```

### 3.3 失败处理（硬性）

`git worktree add` 失败（分支已存在、路径被占用、磁盘不足、无权写入等）时：

1. **立即停下**，不做任何后续步骤（不写 ART-00/01，不初始化 manifest）；
2. 输出**确切执行的命令**与**错误原文**（完整贴出，不摘要、不改写）；
3. **不得自行换路径重试**（换路径会把基线搞乱），不得自行 `git branch -D` 或 `git worktree remove`；
4. 提示用户处置后重新执行本流程。

### 3.4 成功后校验

```bash
git -C <worktree-path> rev-parse HEAD          # 必须等于 base_commit
git -C <worktree-path> rev-parse --abbrev-ref HEAD   # 必须是 awf/<US-ID>
git -C <被测仓库根> worktree list              # 该路径必须可见
```

三条都满足才继续；`head_commit != base_commit` 时停下并说明（不 `git reset`、不 `git checkout` 修）。校验结果写入 ART-01 的 `worktree`：

```yaml
worktree:
  path: <worktree-path 绝对路径>
  branch: awf/<US-ID>
  head_commit: <sha>
  base_branch: <base-branch>
  created_at: <ISO8601>
  created_by: etp-awf-start
  ide_opened: false            # A3 首次检索时由 A3 置真
  worktree_list_verified: true
```

## 4. 登记人工基线（六项）

基线由用户提供，A0 不自行建立。可先用只读命令给出建议值，但必须经用户确认后才写入：

```bash
git -C <被测仓库根> rev-parse --abbrev-ref HEAD
git -C <被测仓库根> rev-parse --short HEAD
git -C <被测仓库根> remote get-url origin
sha256sum AGENTS.md          # 用于 platform_context 的 content_hash（按章节口径说明见下）
```

必须向用户确认**六项**：

| 项 | 取值 | 必填 |
| --- | --- | --- |
| `repository` | 仓库名 + `base_branch` + `base_commit`（用户指定，不用当前 HEAD 猜） | 是 |
| `knowledge_graph` | MCP provider + graph version + graph commit + 允许的 `lag_policy` | 是 |
| `platform_context` | L0/L1 的路径、章节名、`content_hash`（`AGENTS.md` 第 1、2 章）；L2 模块文档按 `applicable_modules` 登记 | 是 |
| `documentation` | docs version 或 `none` | 是 |
| `skills` | **全部 etp-\* 技能的版本**：`etp-awf-workflow`、`etp-requirement-fetch`、`etp-project-checklist`、`etp-code-graph-query`、`etp-legacy-saas-analysis`、`etp-design-doc-writing`、`etp-design-review`、`etp-platform-capability`、`etp-runtime-evidence`、`etp-data-schema-design`、`etp-api-mq-design` | 是 |
| `runtime_channels` | R1–R4 的可用性：`R1_dbx {available, connections[]}`、`R2_debugger {available, project}`、`R3_platform {available, reason}`、`R4_observability {available, entry}` | 是 |

另需登记 `platform_capabilities`：`{catalog: .claude/skills/etp-platform-capability/references/capability-index.md, version, content_hash}`。

**六项中任一未明确给出：写 `null` 并停下**，不得用当前 HEAD、猜测值或"以后再补"替代。L0/L1 缺失时**不得进入 `BASELINE_CONFIRMED`**（C12），因为 A1 的范围判断本身就依赖 L0/L1。

## 5. 写产物

### analysis-baseline.yaml（ART-01）

按 `artifact-protocol.md` §6 的字段，至少包含：

```yaml
baseline:
  id: BASE-001
  us_id: <US-ID>
  provided_by: human
  provided_at: <ISO8601>
  verify_mode: <quick|iterative|final>
  change_tier: <T0|T1|T2>          # 分析深度；缺省取配置根 defaults.change_tier
  repository: {name, remote, base_branch, base_commit}
  worktree: {path, branch, head_commit, base_branch, created_at, created_by, ide_opened, worktree_list_verified}
  knowledge_graph: {provider, version, commit, lag_policy}
  platform_context:
    l0: {path: AGENTS.md, section: 财经云系统架构, content_hash: sha256:...}
    l1: {path: AGENTS.md, section: ETP 关联交易, content_hash: sha256:...}
    l2: [{module, path, content_hash}]
  platform_capabilities: {catalog, version, content_hash}
  documentation: {version, sources: []}
  skills: {etp-awf-workflow: N, etp-requirement-fetch: N, ...}
  runtime_channels:
    R1_dbx: {available: true|false, connections: []}
    R2_debugger: {available: true|false, project: ""}
    R3_platform: {available: true|false, reason: ""}
    R4_observability: {available: true|false, entry: ""}
  capabilities: {git_history: true, ide_index: true|false}
```

### artifact-manifest.yaml（ART-02）

初始写 `artifacts: []`；后续每次产出由 A0 追加文件、sha256 与依赖。

### workflow-manifest.yaml（ART-00）

```yaml
id: WF-001
us_id: <US-ID>
verify_mode: <quick|iterative|final>     # 必填；中途只能升级
change_tier: <T0|T1|T2>                  # 缺省取配置根；命中更高条件由 controller 升级
mode: <同上，兼容旧字段>
portfolio_id: null
status: BASELINE_CONFIRMED
current_stage: A1
baseline_id: BASE-001
worktree_ref: <worktree 绝对路径>
review_rounds: 0
frozen_at: null
artifacts: {}
approvals: {G1: {status: not_started}, G2: {status: not_started}, G3: {status: not_started}}
stale: []
human_edits: []
blocked_reasons: []
risk_flags: []
```

- `quick` 模式下 `status` 仍写 `BASELINE_CONFIRMED`（基线有效与模式无关），但**同时初始化 ART-49 空骨架**（见下）。
- `status` 只有在第 3 节工作树校验通过、第 4 节六项基线齐全后才允许写 `BASELINE_CONFIRMED`；否则保持 `CREATED` 并把缺失项写进 `blocked_reasons[]`。

### 00-workflow/omissions.md（ART-49，`quick` 必产）

`quick` 模式下初始化空骨架：

```markdown
# 遗漏清单（ART-49）

> verify_mode: quick
> generated_at: <ISO8601>
> 本 US 为快速验证模式，门禁未评审，产物为 DRAFT，不得作为开发交接依据。

| id | 阶段 | 类型（CE/AE） | 条目 | reason | impact_if_wrong | suggested_owner | source |
| --- | --- | --- | --- | --- | --- | --- | --- |
```

`iterative` / `final` 模式下不生成该文件。

### 00-workflow/workflow-report.md（ART-03）

记录：创建时间、`verify_mode`、基线六项与提供人、工作树（路径/分支/HEAD/base_commit）、US 来源、执行人、`git worktree add` 的确切命令。

## 6. 校验

- [ ] 七个目录存在（含 `04-design/schema`、`04-design/contracts`）
- [ ] 工作树创建成功：`git worktree list` 可见、路径存在、`head_commit == base_commit`、分支为 `awf/<US-ID>`
- [ ] US 来源已登记（链接或文件路径），或明确由 A1 获取
- [ ] `verify_mode` 已明确（不是默认值）
- [ ] 基线六项齐全且由用户确认（允许 `null`，但必须显式且说明为何允许）
- [ ] `platform_context` 的 L0/L1 存在且 `content_hash` 与磁盘一致；缺失时状态停在 `CREATED`
- [ ] `skills` 列出了全部 etp-* 技能版本
- [ ] `runtime_channels` 四项都有 `available` 与说明
- [ ] `graph.commit` 与 `repo.commit` 的偏差在 `lag_policy` 内；超出时不阻断启动，但写入 `baseline_drift` 并要求用户确认
- [ ] `quick` 下 ART-49 骨架已建
- [ ] status = `BASELINE_CONFIRMED`（或 `CREATED` + `blocked_reasons[]`）

## 7. 输出

一行摘要 + 下一步：

```text
已创建 docs/awf/US-2026-011，verify_mode=iterative
基线 BASE-001：repo fincloud-etp@release/10.x@8f3a9c2 / graph graph-20261204-001@8f3a9c2 / L0+L1 已哈希 / docs v1 / skills 11 项
工作树：/home/dev/wt/etp-wt-US-2026-011（分支 awf/US-2026-011，HEAD 8f3a9c2 == base_commit）
运行时通道：R1 可用[etp_dev_readonly] / R2 可用 / R3 不可用（配置中心入口未登记）/ R4 可用
下一步：etp-awf-run
```
