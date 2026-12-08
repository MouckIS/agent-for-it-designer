---
name: cac-start
description: AWF 启动操作技能（仅主线程/A0 加载）。登记人工提供的分析基线六项、初始化产物目录与 workflow-manifest.yaml、校验工作树 head==base 与 L0/L1 知识层。基线必须由人提供，插件绝不取当前 HEAD。
# A0 操作技能：写全局状态、记录门禁，只能由用户手动调用（/cac-awf:start）
disable-model-invocation: true
---

# cac-start · 启动工作流

**只有主线程（A0）加载。** 子代理不得执行本技能。

## 1. 这个技能做什么

登记基线 → 初始化产物目录 → 写 `workflow-manifest.yaml` → 校验工作树与知识层 → 迁到 `BASELINE_CONFIRMED`。

**它不做**：不取 US（那是 A1）、不做专业分析、不写业务代码。

## 2. 参数

```text
cac-start <US-ID> <US 链接或文件路径> --run-mode <draft|final> [--tier <T0|T1|T2>] [--worktree <绝对路径>]
```

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `US-ID` | ✅ | 格式 `US-YYYY-NNN` |
| `US 引用` | ✅ | 平台链接或本地文件路径，透传给 A1 |
| `--run-mode` | ✅ | `draft` / `final`。**没有默认值，缺失即拒绝启动** |
| `--tier` | ❌ | `T0`/`T1`/`T2`，缺省 `T1` |
| `--worktree` | ✅ | 本 US 的代码工作树绝对路径 |

## 3. 基线六项（必须由人提供）

逐项向人索取，**缺任一项即拒绝启动**。不要用当前 HEAD 猜，不要替人补 L0/L1 章节。

| # | 项 | 格式要求 |
| --- | --- | --- |
| 1 | `repository` | 含 `base_commit`，形如 `fincloud-etp/release/10.x@8f3a9c2` |
| 2 | `knowledge_graph` | 版本 + commit；不可用写 `unavailable` |
| 3 | `platform_context` | `AGENTS.md` 的 L0/L1 章节标识与内容哈希 |
| 4 | `documentation` | 规范文档版本；没有写 `none` |
| 5 | `skills` | 技能与检查项版本标识 |
| 6 | `runtime_channels` | 形如 `R1_dbx=off,R2_debugger=on,R3_platform=off,R4_observability=off` |

另需：

- `worktree`（每个 US 一棵独立工作树，`head_commit` 必须等于 `base_commit`）
- `modules`（本 US 涉及的模块，用于 C19 的 `applicable_modules` 交集判定）

## 4. 执行步骤

### 4.1 建工作树（如尚未创建）

```bash
git worktree add <worktree-path> -b awf/<US-ID> <base_commit>
```

校验：`head_commit == base_commit`。不等则拒绝启动（C12）。

**工作树内代码只读**——产物写回本仓库 `docs/awf/<US-ID>/`。

### 4.2 校验 L0/L1 知识层

读 `<REPO_ROOT>/AGENTS.md` 第 1 章（L0 平台架构）与第 2 章（L1 子产品边界）。

- 缺失或内容为模板骨架（带「待补」）→ **拒绝启动**（C12）
- 计算 `content_hash`，登记进 `platform_context`

### 4.3 写 `00-workflow/analysis-baseline.yaml`（ART-01）

```yaml
artifact:
  id: ART-01
  type: analysis-baseline
  version: 1
  baseline_id: BASE-001
  content_hash: sha256:...

baseline_id: BASE-001
provided_by: <基线提供人真实姓名>
repository: fincloud-etp/release/10.x@8f3a9c2
knowledge_graph:
  version: kg-2026-12-01
  commit: 8f3a9c2
  lag_commits: 0
  lag_policy: 10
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
skills: awf-v5
runtime_channels: R1_dbx=off,R2_debugger=off,R3_platform=off,R4_observability=off
modules: [refund]
worktree:
  path: /abs/path/wt-etp-US-2026-001
  branch: awf/US-2026-001
  base_commit: 8f3a9c2
  head_commit: 8f3a9c2
```

**规范文档必填字段**（缺一不得进入 ART-01）：`doc_id` / `title` / `version` / `status` / `effective_from` / `applicable_modules` / `content_hash` / `path`。

### 4.4 初始化产物目录

```bash
mkdir -p docs/awf/<US-ID>/{00-workflow,01-source/assets,02-requirement,03-impact,04-design/adrs,05-review}
```

### 4.5 写 `00-workflow/workflow-manifest.yaml`（ART-00）

```yaml
artifact: { id: ART-00, type: workflow-manifest, version: 1 }
us_id: US-2026-001
us_ref: <链接或路径>
run_mode: final
change_tier: T1
baseline_id: BASE-001
status: CREATED
orchestration: INIT
approvals:
  G1: { status: not_started, approver: null, decided_at: null }
  G2: { status: not_started, approver: null, decided_at: null }
  G3: { status: not_started, approver: null, decided_at: null }
counters: { baseline_rerun_count: 0, impact_rerun_count: 0, revision_round: 0, evidence_retry_count: 0 }
transitions: []
failed_transitions: []
stale: []
human_edits: []
blocked_reasons: []
review_rounds: []
frozen_at: null
created_at: <ISO>
updated_at: <ISO>
```

### 4.6 校验并迁移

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
| 缺 `--run-mode` | 它是风险态度而非技术参数，没有默认值 |
| 基线六项缺任一 | 插件不会用当前 HEAD 猜基线 |
| `repository` 无 `base_commit` | 无法确定代码基线 |
| 工作树 `head_commit != base_commit` | 工作树被污染 |
| L0/L1 缺失或是模板骨架 | 知识层锚点失效，不得开始 A1 |
| 图谱落后超 `lag_policy` | `final` 下 C12 FAIL（`draft` 下不校验） |
| 规范文档缺必填字段 | 不得进入 ART-01 |

## 6. 完成后

告诉用户下一步：

```text
基线已登记，状态 BASELINE_CONFIRMED。
下一步：加载 cac-run 启动 WF1（A1 需求获取 → A2 需求澄清）。
```

**不要**直接开始取 US——那是 WF1 派发 A1 的事。
