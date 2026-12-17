---
name: cac-start
description: AWF 启动操作技能（仅主线程/A0 加载）。确定 base_commit（仅 master 最新节点可默认，其他分支必须问人）、建工作树、按 base_commit 推导其余基线项、初始化产物目录与 workflow-manifest.yaml、校验工作树 head==base。A0 不替人写内容，不验收 L0/L1 是否填完，也不即席探测运行时通道。
# A0 操作技能：写全局状态、记录门禁，只能由用户手动调用（/cac-awf:start）
disable-model-invocation: true
---

# cac-start · 启动工作流

**只有主线程（A0）加载。** 子代理不得执行本技能。

## 1. 这个技能做什么

登记基线 → 初始化产物目录 → 写 `workflow-manifest.yaml` → 校验工作树与知识层 → 迁到 `BASELINE_CONFIRMED`。

**它不做**：不取 US（那是 A1，由 `lib/fetch.mjs` 取数）、不做专业分析、不写业务代码、不替人补 L0/L1 章节、不即席探测运行时通道、不运行 B0（G1 通过后才由 `baseline.mjs` 冻结）。

## 2. 参数

```text
cac-start <US-ID> [--tier T0|T1|T2] [--worktree <路径>]
```

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `US-ID` | ✅ | 格式 `USYYYYMMXXXXXX`。**只需编号**：正文与附件由确定性取数器 `lib/fetch.mjs` 按编号取回（纯 IO，不用模型） |
| `--tier` | ❌ | `T0`/`T1`/`T2`，缺省 `T1`（`change_tier` 只决定分析深度，不决定是否进门禁） |
| `--worktree` | ❌ | 本 US 的代码工作树绝对路径；缺省按 `awf/<US-ID>` 约定创建/确认，若已存在须校验 `head_commit == base_commit` |

> **没有运行模式参数**：V6 已删除运行模式（`draft`/`final` 只是产物状态）。风险态度只能通过 `change_tier` 表达，且降级必须由人在 G1 显式确认。**缺 `US-ID` 或 `base_commit` 未经人确认即拒绝启动。**

## 3. 基线：人只定 `base_commit`，其余由它推导

**基线只有一个锚点：`base_commit`。** 其余各项都不是独立基线，而是这个 commit 的内容投影——人给一份 commit，等于给了全部。

**只有 §4.1 那一种情形可以用当前 HEAD**：在 `master` 且它就是最新节点。其余情况**不要用当前 HEAD 猜**，要问人；也**不要替人补 L0/L1** 章节。

| # | 项 | 来源 |
| --- | --- | --- |
| 1 | `repository` | **人定**（见 §4.1）：`<org>/<repo>@<base_commit>` |
| 2 | `knowledge_graph` | 跟随 `base_commit`（见下） |
| 3 | `platform_context` | 跟随 `base_commit`（`AGENTS.md` 在工作树内） |
| 4 | `documentation` | 跟随 `base_commit`（`docs/` 在工作树内） |
| 5 | `skills` | 跟随 `base_commit`（`.cac/` 在工作树内） |
| 6 | `runtime_channels` | 跟随 `base_commit`（通道登记在仓库内） |

另需人给：

- `worktree`（每个 US 一棵独立工作树，`head_commit` 必须等于 `base_commit`）
- `modules`（本 US 涉及的模块，用于 C19 的 `applicable_modules` 交集判定）
- `provided_by`（基线提供人真实姓名）
- `prior_termination_ref`（若这是旧实例终止后新建的实例，必须引用旧 `ART-53`；否则 `null`）

### 3.1 为什么五项可以推导

知识图谱**当前没有独立服务**，计划以 LLM Wiki 形式归档在代码仓库 `docs/` 下（业务图谱 + 代码入口图谱）。它不是外部版本化资产，而是仓库内容——`base_commit` 定了，图谱内容就定了，**不需要第二份基线**。

`AGENTS.md` 的 L0/L1、规范文档、技能与运行时通道登记同理：全部在仓库内，全部随 `base_commit` 一起确定。

**A0 仍然不替人写内容**：推导的是「这个 commit 上的文件是什么」，不是「这些文件应该写什么」。L0/L1 由人维护，A0 不检查它是否填完，也不替人补写。

## 4. 执行步骤

### 4.1 确定 `base_commit`

人只在这一步做决策。**唯一可以默认的情形**：

```bash
# 1. 当前所在分支
git rev-parse --abbrev-ref HEAD

# 2. master 最新节点
git rev-parse master            # 本地
git rev-parse origin/master     # 远端（优先）
```

| 情形 | 处置 |
| --- | --- |
| 当前在 `master`，且 `HEAD == master 最新节点` | `base_commit` 默认为该节点，**告知人后继续** |
| 当前在 `master`，但 `HEAD` 落后或超前 | **问人**：列出 `origin/master`、`master`、`HEAD` 三个节点，由人定 |
| 当前在其它分支（feature / release / hotfix） | **必须问人**：展示分支名与 `HEAD`，由人确认用哪个 commit 作 `base_commit` |
| 仓库没有 `master` | **必须问人**：不得改用 `main` 或其它名字代替 |

**不得自行默认的情形**（一律问人）：

- 非 `master` 分支——即使它的 `HEAD` 看起来更「新」
- `master` 有未推送的本地提交，或工作区有未提交改动
- detached HEAD

`base_commit` 确定后，`repository` 记为 `<org>/<repo>@<base_commit>`。

### 4.2 建工作树（如尚未创建）

```bash
git worktree add <worktree-path> -b awf/<US-ID> <base_commit>
```

校验：`head_commit == base_commit`。不等则拒绝启动（C12）。

**工作树内代码只读**——产物写回本仓库 `docs/awf/<US-ID>/`。

### 4.3 登记 L0/L1（跟随 `base_commit`）

读**工作树内**的 `AGENTS.md` 第 1 章（L0 平台架构）与第 2 章（L1 子产品边界），计算 `content_hash` 登记进 `platform_context`（标识 + 哈希，**不含独立版本**）。

**不检查内容是否填完**：L0/L1 由人维护，A0 既不代写也不验收。文件不存在才拒绝启动——那属于基线登记有漏，不是内容问题。

### 4.4 推导其余各项

全部从**工作树**（即 `base_commit` 的内容）读取，不向人索取：

| 项 | 怎么推导 |
| --- | --- |
| `knowledge_graph` | `docs/` 下的 LLM Wiki 归档。`commit` 记 `base_commit`，`lag_commits: 0`；**目录不存在记 `unavailable`**，不得因此拒绝启动 |
| `platform_context` | §4.3 的 `AGENTS.md#L0,L1@sha256:...` |
| `documentation` | 扫 `docs/` 下的规范文档登记；没有则 `docs: []`。必填字段：`doc_id` / `title` / `version` / `status` / `effective_from` / `applicable_modules` / `content_hash` / `path` |
| `skills` | 读 `.cac/.claude-plugin/plugin.json` 的 `version` |
| `runtime_channels` | 读仓库内通道登记；**缺省 `R1_dbx=on`**，其余三通道未登记即 `off`；**不得即席探测**（不得「试试能不能查」） |

**图谱当前未建**：`knowledge_graph: unavailable` 是合法状态，不阻断启动。

### 4.5 写 `00-workflow/analysis-baseline.yaml`（ART-01）

```yaml
artifact:
  id: ART-01
  type: analysis-baseline
  version: 1
  baseline_id: BASE-US-2026-001-01
  content_hash: sha256:...

baseline_id: BASE-US-2026-001-01      # 本实例基线序号；B0 冻结时写入 ART-05，重冻结递增
provided_by: <基线提供人真实姓名>
repository: fincloud-etp/release/10.x@8f3a9c2      # 人定的唯一锚点
knowledge_graph:
  status: unavailable          # 建成后：committed
  commit: 8f3a9c2              # 恒等于 base_commit
  path: docs/                  # LLM Wiki 归档位置
  lag_commits: 0
platform_context: AGENTS.md#L0,L1@sha256:...
documentation:
  docs:
    - doc_id: SPEC-003
      title: 多租户数据隔离规范
      version: "2.1"
      status: ACTIVE
      effective_from: 2026-06-01
      applicable_modules: [refund]
      content_hash: sha256:...
      path: docs/spec/tenant-isolation.md
skills: cac-awf@1.0.0          # 读自 .cac/.claude-plugin/plugin.json
runtime_channels: R1_dbx=on,R2_debugger=off,R3_platform=off,R4_observability=off
modules: [refund]
prior_termination_ref: null    # 旧实例终止后新建实例时填旧 ART-53 路径
worktree:
  path: /abs/path/wt-etp-US-2026-001
  branch: awf/US-2026-001
  base_commit: 8f3a9c2
  head_commit: 8f3a9c2
```

**规范文档必填字段**（缺一不得进入 ART-01）：`doc_id` / `title` / `version` / `status` / `effective_from` / `applicable_modules` / `content_hash` / `path`。

### 4.6 初始化产物目录

```bash
mkdir -p docs/awf/<US-ID>/{00-workflow,01-source/assets,02-requirement,03-impact/shards,04-design/shards,05-review}
```

### 4.7 写 `00-workflow/workflow-manifest.yaml`（ART-00）

```yaml
artifact: { id: ART-00, type: workflow-manifest, version: 1 }
us_id: US-2026-001
change_tier: T1
baseline_id: BASE-US-2026-001-01
status: CREATED
approvals:
  G1: { status: not_started, approver: null, decided_at: null }
  G2: { status: not_started, approver: null, decided_at: null }
  G3: { status: not_started, approver: null, decided_at: null }
counters:
  wf2_rework_round: 0
  g1_rejection_count: 0
  g2_rejection_count: 0
  g3_rejection_count: 0
  evidence_retry_count: 0
answers: []
dispatches: []
degradations: []
stale: []
transitions: []
failed_transitions: []
human_edits: []
blocked_reasons: []
termination: null
frozen_at: null
created_at: <ISO>
updated_at: <ISO>
```

> **没有架构状态与运行模式字段**。三层状态见 `cac-workflow` §3；`counters` 键以 `constants.mjs` 的 `LIMITS` 为准。

### 4.8 校验并迁移

```bash
node .cac/lib/verify.mjs --us <US-ID> --manifest
```

全部通过则迁移：

```text
CREATED → BASELINE_CONFIRMED
```

写 `transitions[]`：`{at, from, to, run_id, reason, operator, checks[]}`。

任一项不通过 → `BLOCKED`，写阻断卡（`type: baseline_invalid`）。

## 5. 拒绝启动的情形

| 情形 | 说明 |
| --- | --- |
| 缺 `US-ID` | 没有 US 就无法登记实例 |
| `base_commit` 未经人确认 | 只有「在 `master` 且 `HEAD` 是其最新节点」可以默认，其余一律问人（**不要用当前 HEAD 猜**） |
| `repository` 无 `base_commit` | 无法确定代码基线 |
| 工作树 `head_commit != base_commit` | 工作树被污染 |
| L0/L1 文件不存在 | 基线登记有漏，不得开始 A1（**内容未填完不拦，不要替人补 L0/L1**） |
| 规范文档缺必填字段 | 不得进入 ART-01 |

**不再拒绝的情形**：`knowledge_graph` 为 `unavailable`（图谱未建是当前常态），以及通道未登记（记 `off`）。

## 6. 完成后

告诉用户下一步：

```text
基线已登记，状态 BASELINE_CONFIRMED。
下一步：加载 cac-run 启动 WF1（fetch.mjs 取数 → A1 需求获取 → A2 需求结构化 + ART-25 → ART-26 问题文档 → G1）。
```

**不要**直接开始取 US——那是 WF1 派发 A1（第一步为确定性 `fetch.mjs`）的事；也**不要**在 G1 之前运行 B0。
