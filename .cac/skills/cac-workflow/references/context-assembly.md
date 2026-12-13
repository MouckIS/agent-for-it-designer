# 上下文装配（每次派发必须齐全的 12 项）

> 子代理没有记忆，Workflow 的派发 prompt 必须**自包含**。A0 提供用户意图与人工答复，Workflow 将其连同版本化上下文一并传给 Subagent。

## 1. 十二项清单

| # | 项 | 说明 |
| --- | --- | --- |
| 1 | Agent 名、角色与任务 ID | 如 `a3-impact-analyst / A3 / task-03`；多个实例须有唯一任务 ID |
| 2 | 必读文件**绝对路径** | 含 skill 与 reference，不许写「见上文」 |
| 3 | 输入产物路径与版本 | 如 `02-requirement/requirement-package.yaml(A2-001:v2)` |
| 4 | 基线、工作树与知识层 | repo / graph / docs / skills / worktree，均由 `base_commit` 推导 |
| 5 | 知识层与运行时通道 | L0/L1/L2 路径及 hash，R1–R4 的可用性和登记入口 |
| 6 | 本任务输出目录与写范围 | 只许写授权文件；并行实例写范围必须不相交 |
| 7 | 适用检查项清单 | A3–A5 必给；语义检查与机械检查分别标明 |
| 8 | 批次依赖与冲突 | 有则给 US 列表、冻结版本与冲突关系 |
| 9 | 本轮修订指令 | 有则给 `REV-NNN` 原文、来源、轮次与必须回应的问题 |
| 10 | 硬约束 | 不改代码、不越界、不派发、不改全局状态、证据格式、双产物纪律 |
| 11 | 上下文预算 | 图片张数 / 检索次数 / 规范份数 / 本次任务边界 |
| 12 | 返回格式 | `STAGE_SCHEMA`，≤15 行摘要，不写散文；`next` 仅为建议 |

## 2. 派发 prompt 模板

```markdown
你是 AWF 的 {stage} 专业子代理。本任务 ID：{taskId}（实例 {instance}）

## 1. 角色与边界
你只做 {stage} 的专业工作。你不能派发其他子代理、不能改全局状态、不能决定返工路径、不能自己批准。

## 2. 必读文件（绝对路径，缺一即停）
- <REPO_ROOT>/.cac/skills/{skill}/SKILL.md
- <REPO_ROOT>/.cac/skills/cac-workflow/references/artifact-protocol.md
- <REPO_ROOT>/.cac/skills/cac-workflow/references/context-assembly.md

## 3. 输入产物与版本
- docs/awf/{US-ID}/02-requirement/requirement-package.yaml（A2-001:v2，冻结版本）
- docs/awf/{US-ID}/00-workflow/analysis-baseline.yaml（ART-01）

## 4. 基线、工作树与知识层
- 代码工作树（只读）：{worktree}
- L0：<REPO_ROOT>/AGENTS.md 第 1 章；L1：第 2 章；L2 按 applicable_modules 命中
- 运行时通道以基线 runtime_channels 为准：R1 默认 on，R2–R4 未登记即不可用

## 5. 本任务输出目录与写范围（越界即判校验失败）
- docs/awf/{US-ID}/03-impact/impact-package.yaml
只许写上面列出的路径。不得写 00-workflow/，不得改其他阶段的产物。

## 6. 适用检查项
机械检查（适配器会复算）：C03
语义检查（你自己负责）：证据是否真的支撑结论、判断是否成立

## 7. 批次依赖与冲突
{portfolio 或「单 US 模式」}

## 8. 本轮修订指令
{REV-NNN 原文、来源、轮次、必须回应的问题；或「无（本轮不是返工）」}

## 9. 硬约束
- 不改业务代码；不越界写文件；不派发子代理；不改全局状态
- 事实源是 YAML，Markdown 是渲染件
- 无证据不得断言「无影响」：写 evidence_gap 四要素
- 风险等级由 RSK 规则算出，risk_rule_hits 只写 RSK-NN

## 10. 上下文预算
{图片张数 / 检索次数 / 规范份数 / 本次任务边界}

## 11. 返回格式
按 STAGE_SCHEMA 返回结构化摘要，≤15 行，不写散文。next 只是建议。

## 12. 运行模式
run_mode={runMode}，change_tier={tier}，产物 status={artifactStatus}
```

## 3. 各阶段的上下文白名单

| 阶段 | 只能读 | 禁止读 |
| --- | --- | --- |
| A1 | US 编号、`cac-requirement-fetch`、基线 ART-01、L0/L1、`01-source/`（fetch.mjs 已产出的快照与骨架） | **代码、历史设计文档**（不得把代码现状当需求） |
| A2 | `ART-10`、`ART-11`、`ART-01`、适用 `ACTIVE` 规范（≤5 份）、≤20 个能力节点 | **大范围源码**、A3 及之后的产物 |
| A3 | `ART-20`（含决策记录）、`ART-01`、图谱、仓库代码、运行时能力、`ART-04`；D2/D3/D4 另读 `03-impact/shards/D1.yaml` | **A4 及之后的产物**（防「按设计找影响」的确认偏差）；**同一波次的兄弟分片** |
| A4 | `ART-20/21/22`、`ART-30/31/32`、框架封装知识、项目检查项技能 | **A5 的评审报告**（本轮内） |
| A5 | 全部正式产物 + `ART-01` + `ART-04` | 不得把 A1–A4 的**结论**当证据（只能当「待验证的断言」） |

## 4. 并行任务的写范围

并行只在同一 Workflow 内、输入版本一致且**写入范围不相交**的任务间发生。

| 场景 | 分片写哪里 | 归并 |
| --- | --- | --- |
| A1 附件超过 30 张 | `01-source/shards/<taskId>.yaml` | A1 汇总实例并入 `source-package.yaml` |
| A3 四维度（D1/D2/D3/D4） | `03-impact/shards/D1.yaml` … `D4.yaml` | A3 整合者并入 `impact-package.yaml` |
| A4 数据/契约专项 | `04-design/shards/<kind>.yaml` | A4 整合实例并入 `technical-design-package.yaml` |

**任何并行分支都不能写同一文件。** 归并由**同角色**实例完成专业去重与冲突消解；Workflow 只做确定性归集（按 ID 收集、排序、查重、查缺失）。

## 5. 结果、校验与状态写入契约

```text
A0 提供人工输入与启动参数
  → Workflow 根据固定 DAG 检查前置依赖
  → agent() 派发一个或多个专业 Subagent
  → 按 taskId 收集 STAGE_SCHEMA，检查是否有缺失/空返回
  → 确定性校验适配器读取实际产物，返回 VERIFY_SCHEMA
  → Workflow 根据检查结果选择：继续、返工、返回人工停点
  → A0 通过操作技能持久化全局状态、审批和跨 Workflow 交接
```

| Schema | 是什么 | 不是什么 |
| --- | --- | --- |
| `STAGE_SCHEMA` | 专业任务执行摘要 | **不是**质量通过证明 |
| `VERIFY_SCHEMA` | 机械校验结果，含 `passed/checks/failures/stateAfterSuggested` | **不是**专业正确性证明，**也不是**审批结论 |
| `PREFLIGHT_SCHEMA` | 基线、工作树与通道的检查结果 | 缺失即停止，不猜测补齐 |
| `REVISION_SCHEMA` | 返工目标、原问题、失效产物与轮次 | Workflow 据此局部重派，不扩张范围 |

### STAGE_SCHEMA

```yaml
taskId: wf2-a3-001
stage: A3
bundleId: A3-001
version: 1
status: draft
files:
  - 03-impact/impact-package.yaml
  - 03-impact/impact-analysis.md
  - 03-impact/evidence-manifest.yaml
counts: { mandatory: 4, potential: 8, high_risk: 10, evidence_gaps: 2 }
blocked: [ "IMPACT-007 缺少运行时证据" ]
needHuman: [ "确认退款事件消费者是否在本次范围" ]
gateSignals: { blocker: 0, high: 10, accepted_gaps: 0 }
conclusion: null
next: "建议校验 C03 后进入 G2；不构成状态迁移"
```

### VERIFY_SCHEMA

```yaml
passed: false
stage: A3
checks:
  - id: C03
    passed: true
    strength: A
    vacuous: false
    failures: []
    pendingHuman: []
  - id: A3-EVID
    passed: false
    strength: A
    failures: [ "IMPACT-007 是 mandatory 但没有 graph_proven/static_analysis/... 证据" ]
    pendingHuman: [ "IMPACT-007 的 graph_proven 必须已被静态代码复核过" ]
failures: [ "A3-EVID: IMPACT-007 ..." ]
pendingHuman: [ ... ]
stateAfterSuggested: null    # 适配器不提状态迁移
```

**摘要必须与落盘文件一致**：由 Workflow 的校验适配器核对，而不是由 A0 代做专业复核。

**写权限**：专业 Subagent 只能写本任务目录；A0 只能写流程与协同记录，不能直接改 A1–A5 的专业产物。**任何越界写入均判校验失败，不进入下一阶段。**

## 6. 并行、结果归集与返工算法

```text
schedule(stage, frozen_inputs):
  tasks = fixed_plan(stage, frozen_inputs)       # 固定规则切分，不由 Workflow 做专业推理
  assert 所有任务输入版本一致且写范围两两不交
  # 有屏障的阶段（如 A3 的 D1）必须按波次推进，不得整体 parallel：
  #   wave 1 = 屏障维度（规则→入口映射）；wave 2 = 其余维度并行；wave 3 = 整合者
  results = parallel(agent(task) for task in tasks)
  if 存在 null / 超时 / 越界:
      按任务重试一次；仍失败则返回异常停点
  merged = deterministic_collect(results)         # 只按 ID 归集、排序、检查重复与缺失
  if 存在机械冲突信号或需统一专业产物:
      派发同角色的汇总 Subagent，输入为 merged 与冲突清单
  verify = deterministic_validate(merged_or_revised)
  return route_by_fixed_table(verify)              # 继续 / 局部返工 / 人工停点
```

| 场景 | Workflow 可做 | 必须交给谁 |
| --- | --- | --- |
| 多个 A3 维度返回相同触点 | 按 `path:line` 检测重复，生成合并任务 | A3 整合者确认专业含义、证据取并集、重算风险 |
| 数据与契约设计结论冲突 | 检测同一字段/文件/契约被多个任务声明，暂停后续 A5 | A4 整合实例消解并写 ADR |
| 两个 A5 专题结论不同 | 收集结论和证据，**不投票、不取多数** | A5 综合评审；仍无法消解则交人裁决 |
| A5 `FAIL` | 按 `return_to`、失效清单和轮次重派目标阶段 | 目标 Subagent 修订；A5 独立复审；人处理超限争议 |
| G3 退回 A1/A2 | 输出 `RETURN_TO_WF1` 交接包 | A0 恢复 WF1，完成后重新启动 WF2 |

## 7. 空返回与异常

- **子代理可能返回 `null`**：空返回按未产出处理。**同输入最多重试一次**，两次都空则停点交 A0，**不得按成功推进**。
- **达到 `maxActions`**：返回可恢复的执行游标，不丢弃已完成结果。
- **预算不足**：主动停，报告剩余预算与建议。
