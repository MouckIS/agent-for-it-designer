---
name: etp-awf-status
description: 查看 AWF 工作流状态：verify_mode、工作树、运行时通道、产物版本、门禁、一致性检查 C01–C24、ART-45–49、失效与遗漏条目、下一步。
---

# 查看 AWF 状态（etp-awf-status）

## 使用前须具备的工具

本流程需要 `Read`、`Glob`、`Grep`、`Bash`，用于只读（读 manifest、算 sha256、列产物）。

若当前会话缺少上述工具，**停下来向用户说明缺哪一个**，不要用替代手段绕过（例如用 `Bash` 拼 `git` 命令去模拟写 manifest）。

**禁止**：改写 `01-source/raw.md` 与 `assets/`；改动 `--worktree` 下的业务代码；把 `dbx` 用于写操作。

## 参数

`[US-ID]`

只读操作，不修改任何文件。

## 1. 定位

未给 ID 时扫描 `docs/awf/*/00-workflow/workflow-manifest.yaml`；多个则全部列出。

## 2. 读取

- `workflow-manifest.yaml`（含 `verify_mode`、`status`、`approvals`、`stale[]`）
- `artifact-manifest.yaml`
- `analysis-baseline.yaml`（含 `worktree`、`platform_context`、`runtime_channels`）
- `00-workflow/omissions.md`（ART-49，存在则统计条目数）
- `docs/awf/portfolio.yaml`（批次模式）
- 各阶段 YAML（用于计算覆盖与引用）
- `04-design/design-coverage.yaml`（ART-43）、`04-design/schema/`、`04-design/contracts/`（ART-45–48 是否存在）

## 3. 只读校验（可以跑命令，但不写文件）

```bash
git -C <worktree.path> rev-parse HEAD
git -C <worktree.path> rev-parse --abbrev-ref HEAD
git -C <worktree.path> worktree list
```

用于判断工作树的 HEAD 是否仍等于 `base_commit`、分支名是否为 `awf/<US-ID>`。**不修复、不切换、不 reset**，只报告。

## 4. 输出

```text
US: US-2026-011 | verify_mode: iterative | 状态: WAITING_G2 | 当前阶段: G2
基线: repo fincloud-etp@release/10.x@8f3a9c2 / graph graph-20261204-001@8f3a9c2 / docs v1 / skills 11 项（提供人：张工）
工作树: /home/dev/wt/etp-wt-US-2026-011 | 分支 awf/US-2026-011 | HEAD 8f3a9c2 | base_commit 8f3a9c2 | 匹配 ✓ | worktree list 可见 ✓
知识层: L0 sha256:ab12… ✓ | L1 sha256:cd34… ✓ | capability catalog v1.2 sha256:ef56… ✓
运行时通道: R1 可用[etp_dev_readonly] | R2 可用 | R3 不可用（配置中心入口未登记） | R4 可用
           本轮实际使用: R1=2 次, R2=1 次, R3=0, R4=0

产物
A1  A1-001:v1  draft  blocks=24 backend=15 unknown=1 gaps=2 boundary=3
A2  A2-001:v2  draft  rules=15 ac=15 decisions=6 scope_errors=0 deferred=2
A3  A3-001:v1  draft  mandatory=4 potential=8 risk_hits(BLOCKER=2,HIGH=7) retrieval(l1=42,l2=9,l3=6,r1=2,r2=1)
A4  -          -
A5  -          -
专项产物: ART-43 missing | ART-45 schema.sql+rollback.sql 有 | ART-46 有 | ART-47 missing | ART-48 有

门禁
G1 APPROVED   2026-11-15 22:00  张工  mode=iterative  elements_reviewed=[CE-01,CE-06]
G2 not_started
G3 not_started

一致性（C01–C24）
C01 pass  C02 pass  C03 pass  C04 fail（缺 G2）  C05 N/A  C06 N/A  C07 pass  C08 N/A
C09 pass  C10 N/A  C11 N/A  C12 pass  C13 pass  C14 pass  C15 pass  C16 N/A（单 US）
C17 fail（CE-04 未闭合）  C18 N/A（非 quick）  C19 pass  C20 N/A（无 ART-47）
失败明细: C04 缺 G2 审批记录；C17 CE-04 的处置仍为 pending

检查项
A3 executed=6/6 failed=0 | A4 executed=— | A5 executed=—

失效/人工修改
stale: []
human_edits: 1（A2 文本修改，无需重跑）

遗漏清单（ART-49）
omissions.md: 不存在（非 quick 模式，正常）

下一步：etp-awf-gate G2
```

## 5. 计算规则

1. 状态与阶段来自 manifest，不得推断。
2. `verify_mode` 来自 manifest；缺失时提示"manifest 不完整，需 `etp-awf-start` 补齐"。
3. 工作树三项都要算：路径存在、`git worktree list` 可见、`head_commit == base_commit`；任一不满足标 `MISMATCH` 并提示 `etp-awf-rerun` 或重建工作树。
4. 运行时通道可用性取自 ART-01 `runtime_channels`；实际使用次数取自 ART-30 `retrieval_stats` 与 ART-50 `independent_verification`（A5 未跑时写 `—`）。
5. ART-45/46/47/48 按「文件存在 + 在 `artifact-manifest.yaml` 有登记」双条件判定，只存在未登记的标 `unregistered`。
6. `omissions.md` 存在时统计条目数并按 CE/AE 分类计数；`quick` 模式下文件不存在直接标 `C18 fail`。
7. 产物版本与 `artifact-manifest.yaml` 对照；磁盘存在但未登记的文件标 `unregistered`。
8. 执行 C01–C24；不可计算的标 `N/A + 原因`，不要默认 pass。
9. 若 sha256 与登记不一致：标 `MODIFIED`，提示运行 `etp-awf-rerun`。
10. 若 `status=COMPLETED`：额外显示 `frozen_at`、交付目录、DoD 结论。
11. 若 `status=COMPLETED_AUTO`：额外显示「快速验证，未评审，产物 DRAFT，不得作为开发交接依据」，并给出升级方式：加载 `etp-awf-run` 并指定 `--verify iterative`。
12. 若 `status=CONDITIONAL_RESOLUTION`：列出 `conditions[]` 的 open 项与关闭方式（`etp-awf-review`）。
13. 若 `status=WAITING_RUNTIME_EVIDENCE`：列出缺的通道与恢复方式（见 `etp-awf-run` §4.4）。
14. 批次模式：显示 `portfolio.yaml` 中依赖与冲突状态（`conflict_registry` 的 `resolution` 与本 US 的关系），以及哪些 US 处于 `WAITING_DEPENDENCY`。

## 6. 禁止

- 不修改文件。
- 不自动修复失败项。
- 不把 `N/A` 当作 `pass`。
- 不通过 `git checkout`/`git reset` 修正工作树 HEAD，只报告。
