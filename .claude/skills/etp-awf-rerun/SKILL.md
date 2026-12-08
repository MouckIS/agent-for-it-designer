---
name: etp-awf-rerun
description: 检测产物、需求快照、知识层或基线变化，按依赖关系标记失效、重置门禁，并把工作流移到最早受影响阶段。
---

# 增量重跑（etp-awf-rerun）

## 使用前须具备的工具

本流程需要 `Read`、`Write`、`Edit`、`Glob`、`Grep`、`Bash`，用于改 manifest 的 `stale[]` 与产物状态。

若当前会话缺少上述工具，**停下来向用户说明缺哪一个**，不要用替代手段绕过（例如用 `Bash` 拼 `git` 命令去模拟写 manifest）。

**禁止**：改写 `01-source/raw.md` 与 `assets/`；改动 `--worktree` 下的业务代码；把 `dbx` 用于写操作。

## 参数

`<A1|A2|A3|A4|A5> [US-ID]`

## 1. 检测变化

对 `artifact-manifest.yaml` 中每个文件计算 `sha256sum`，与登记值比较。同时核对：

```bash
git -C <被测仓库根> status --short
git -C <被测仓库根> diff --name-only <base_commit>
git -C <worktree.path> rev-parse HEAD                 # 与 base_commit 比对
sha256sum AGENTS.md                                   # L0/L1 章节哈希
sha256sum .claude/skills/etp-platform-capability/references/capability-index.md   # 能力目录哈希
git log --oneline -1 -- .claude/skills/               # skills 版本线索
```

判定变化类型（类别清单的唯一事实源是 `.claude/skills/etp-awf-workflow/references/orchestration-rules.md` §4：12 类 + 3 类补充）：

| 变化 | 类型 | 失效范围 | 重跑 | 重开门禁 |
| --- | --- | --- | --- | --- |
| US 纯措辞 | `us_text` | 仅 ART-10/11 渲染件 | 重渲染（C13） | 无 |
| US 语义/结构 | `us_semantic` | ART-10 起全链路 | A1→A5 | G1、G2、G3 |
| A1 范围/剔除项 | `a1_scope` | ART-20 起 | A2→A5 | G1、G2、G3 |
| A2 规则/AC | `a2_rules` | ART-30 起 | A3→A5 | G2、G3 |
| A2 决策（含 `scope_excluded` 解禁） | `a2_decision` | ART-30 起 | A3→A5 | G2、G3 |
| A2 纯措辞 | `a2_text` | 仅渲染件 | 不重跑，重渲染 | 无 |
| A3 触点/证据 | `a3_impacts` | ART-40 起 | A4、A5 | G3 |
| A3 `data_touchpoints` / `contract_touchpoints` | `a3_touchpoints` | ART-45/46 或 ART-47/48 + ART-40 起 | A4、A5 | G3 |
| A4 设计 / ADR | `a4_design` | ART-50 起 | A5 | G3 |
| A4 ART-45 SQL 变更 | `a4_sql` | ART-46 + ART-50 | A5 | G3 |
| A4 ART-47/48 变更 | `a4_contract` | ART-50 | A5 | G3 |
| ART-50 结论变更 | `a5_review` | 按 `return_to` | 对应阶段 | G3 |
| **知识层变更**（L0/L1/L2、capability catalog、skills 版本或状态） | `knowledge` | 引用该知识的产物（按 `platform_context_ref` 与 `capabilities_used[]` 反查） | 相关阶段 | 对应门禁 |
| 代码基线前移（工作树 HEAD 变）且命中触点 | `code_hit` | 命中触点相关产物 | A3→A5 | G2、G3 |
| 代码基线前移但未命中触点 | `code_miss` | 无 | 记录 `superseded_commits[]` | 无 |
| **运行时通道状态变更**（从不可用变可用，或反之） | `runtime_channel` | ART-32 + ART-40 `open_confirmations` | A3、A4、A5 | G3 |
| 检查项清单版本变化 | `checklist` | 按检查项适用阶段 | 相关阶段 | 相关门禁 |

判定顺序（固定，不得颠倒）：**先算 sha256 差异（哪些文件变了）→ 再按上表映射类别 → 再算最早受影响阶段 → 最后校验参数是否晚于判定结果**。

无法判断时：读 `git diff` 的具体文件，按修改字段分类，不要一律全量重跑。

## 2. 失效处理

1. 上游变更产生新版本（版本 +1），旧版本保留在 git 历史。
2. 下游 bundle `status: STALE`，文件内 `artifact.status: STALE`。
3. `workflow-manifest.yaml.stale[]` 追加 `{stage, ref, reason, at}`。
4. 仅文本修改（`us_text` / `a2_text` / `a3_text`）：
   - 生成新版本号，按 YAML 重渲染对应 Markdown，更新 sha256 与 manifest；
   - 写入 `human_edits[]`（type=text，recheck_gate=null）；
   - 不重跑，不重置门禁。
5. 重置受影响门禁为 `not_started`：
   - `us_*` / `a1_*` → G1、G2、G3
   - `a2_*` → G1、G2、G3
   - `a3_*` → G2、G3
   - `a4_*` → G3
   - `a5_*` → G3
   - `knowledge` → 引用该知识产物所对应的门禁（L0/L1 → 全部；capability catalog → G2、G3；skills → 按技能被引用的阶段）
   - `runtime_channel` → G3
6. 人工修改写入 `human_edits[]`，含类型、时间、需要重验的门禁。
7. 状态迁到最早受影响阶段（`A1_RUNNING` / `A2_RUNNING` / `A3_RUNNING` / `A4_RUNNING` / `A5_RUNNING`）。`code_miss` 与纯文本类不迁状态。
8. 批次模式下，若本 US 变化影响下游 US，在 `docs/awf/portfolio.yaml` 标记下游 `needs_review`。
9. `runtime_channel` 从不可用变可用时：把 ART-32 里对应 `needs_runtime_confirm` 条目列出来，提示可用新通道补证；从可用变不可用时：相关结论降级置信度并重跑 A3。

## 3. 参数指定

用户显式给阶段时，以参数为准并说明与自动判定的差异：

- 若参数早于自动判定：允许（更保守）。
- **若参数晚于自动判定：拒绝并解释**（会留下失效上游），不做任何修改。

## 4. 输出

```text
检测到变化: A2 业务规则（requirement-package.yaml），类型 a2_rules
失效: A3-001:v1, A4-001:v1, A5-001:v1（标记 STALE）
重置门禁: G2, G3
当前状态: A2_RUNNING
verify_mode: iterative（不变；模式只能升级，如需升级用 etp-awf-run --verify final）
下一步: etp-awf-run
```

知识层变化的输出示例：

```text
检测到变化: capability catalog v1.2 → v1.3（content_hash 不一致），类型 knowledge
影响产物: ART-30（capabilities_used 命中 4 个能力）、ART-40、ART-50
失效: A3-001:v2, A4-001:v1, A5-001:v1（标记 STALE）
重置门禁: G2, G3
当前状态: A3_RUNNING
下一步: etp-awf-run
```

## 5. 禁止

- 不删除旧版本文件。
- 不在未记录失效的情况下继续使用下游产物。
- 不把代码基线变化一律当作「无影响」，必须先求触点交集。
- 不直接改写 `01-source/raw.md`；需求变化必须走重新获取并生成新版本。
- 不把 `verify_mode` 降级（只能升级）。
- 不把知识层/通道变化当成「无变化」——它们最容易造成"结论没变但依据已经变了"。
