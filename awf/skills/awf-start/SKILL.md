---
name: awf-start
description: AWF 启动操作技能（仅 A0 主线程，仅用户手动调用）：确认 US 来源/目标/变更层级与人工基线，准备代码基线分支，初始化 00-workflow/workflow-manifest.yaml（ART-00 已创建），记录人在 已创建 状态。
disable-model-invocation: true
---

# awf-start · 启动一个 US

**只有主线程（A0）加载；只有用户能通过斜杠命令调用。** 模型不得自行触发。

## 1. 确认用户输入（不替人决定）

需要：`US-ID`、US 来源（链接或本地文件）、`change_tier`（`轻量|标准|严格`，默认 `标准`）、人工提供的环境基线：
`repository/base_commit`、`knowledge_graph`、`documentation/docs`、`skills`、`knowledge_layers{l0,l1}`、`runtime_channels`、`modules`、`worktree`；以及 `prior_termination_ref`（若旧实例已终止，必须引用旧 ART-53）。

若这是旧实例终止后新建的实例，**必须**新建 `run_id` 并引用旧 `ART-53`（`prior_termination_ref`），不得恢复旧实例或覆盖旧目录。

## 2. 准备代码基线分支（§3.10）

按 tier 由脚本执行，不手工切分支：

```bash
# 标准：基于当前分支 HEAD 建只读分析工作树（不切换源分支）
node awf/lib/branch.mjs --us <US-ID> --tier 标准 --action prepare --apply

# 轻量：直接使用当前分支当前工作树（允许未提交修改，记录 dirty:true）
node awf/lib/branch.mjs --us <US-ID> --tier 轻量 --action prepare --apply

# 严格：要求工作树干净；基于当前分支 HEAD 创建 awf/<US-ID>/baseline 基线分支与分析工作树
node awf/lib/branch.mjs --us <US-ID> --tier 严格 --action prepare --apply
```

脚本输出 JSON `{source_branch, base_commit, tier, worktree, dirty, baseline_branch, created_at}`；`--apply` 需 ART-00 已存在。

## 3. 初始化 ART-00

先把人给出的环境基线写成 JSON 文件（或 inline JSON），再执行唯一写入口：

```bash
node awf/lib/state-cli.mjs --us <US-ID> --root docs/awf --action init \
  --tier <轻量|标准|严格> --baseline-json @<env-baseline.json>
```

- 初始化状态为 `已创建`，`artifact.version=1`。
- 环境基线字段至少包含：`repository{base_commit}`、`knowledge_graph{commit,lag_commits,lag_policy}`、`documentation{docs[]}`、`skills`、`knowledge_layers{l0:{path},l1:{path}}`、`runtime_channels`、`modules`、`worktree{path,base_commit,head_commit}`。规范文档元数据字段见 `spec_doc_required_fields`；只有 `status=有效` 可引用。

## 4. Preflight 与状态迁到 基线已确认

```bash
node awf/lib/preflight.mjs --us <US-ID> --root docs/awf
```

- `ready=true`（T1 守卫通过）→ A0 通过 `state-cli --action transition --to 基线已确认 --reason "环境基线、工作树、知识层校验通过"` 记录状态；随后 `awf-run` 启动 WF1。
- `ready=false` → **不得开始 A1**。A0 把失败项交给用户补齐；若决定记阻塞：`state-cli --action block --type 基线失效|输入缺失 --stage 已创建 --summary ... --return-to <...> --needs ...`。

## 5. 纪律

- A0 不替人填 L0/L1/规范内容，不检查它们「填完了没有」，只核对登记与哈希/有效性。
- 门禁恒为必需，tier 只裁剪分析深度与 SLA，不裁剪门禁。
- 不直接调用 A1–A5；启动 WF1 由 `awf-run` 完成。
