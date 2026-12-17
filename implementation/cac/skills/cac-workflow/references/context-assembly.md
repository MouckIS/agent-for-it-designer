# 上下文装配（每次派发必须齐全的 13 项）

> 子代理没有记忆，Workflow 的派发 prompt 必须**自包含**。A0 提供用户意图与人工答复，Workflow 将其连同版本化上下文一并传给 Subagent。
> 唯一事实源：`.cac/lib/constants.mjs`（状态、C 规则、A3 维度、派发预算）与 `.cac/cac-config.yaml`（路径、预算、`project_skills`）。

## 1. 十三项清单

| # | 项 | 说明 |
| --- | --- | --- |
| 1 | Agent 名、角色与任务 ID | 如 `a3-impact-analyst / A3 / task-03`；多个实例须有唯一任务 ID |
| 2 | 必读文件**绝对路径** | 含 skill 与 reference，不许写「见上文」 |
| 3 | 输入产物路径与版本 | 如 `02-requirement/requirement-package.yaml(A2-001:v2)`、`ART-05`（WF2 必给） |
| 4 | 环境基线、工作树与 `graph.lag_policy` | repo / graph / docs / skills / worktree，均由 `ART-01` 的 `base_commit` 推导 |
| 5 | 知识层与运行时通道 | L0/L1/L2 路径及 hash，R1–R4 的可用性和登记入口；L3 项目代码知识由 `project-*` 技能提供 |
| 6 | **适用项目技能清单** | 命中的 `project-*` 技能绝对路径 + 其缺失时的降级标记（`missing: evidence-gap`）；每任务最多 3 个，按槽位加载 |
| 7 | 本任务输出目录与写范围 | 只许写授权文件；并行实例写范围必须不相交 |
| 8 | 适用检查项清单 | A3–A5 必给；语义检查与机械检查分别标明；项目专项用 `project-*` 技能 |
| 9 | 批次依赖与冲突 | 有则给 US 列表、冻结版本（`baseline_id`）与冲突关系（`ART-04`） |
| 10 | 本轮修订指令 | 有则给 `REV-NNN` 原文、来源、轮次与必须回应的问题 |
| 11 | 硬约束 | 不改代码、不越界、不派发、不改全局状态、**不得中途停点问人**（疑问写产物，A1/A2 写 `ART-26`）、证据格式、单产物/事实源纪律 |
| 12 | 上下文预算 | 图片张数（A1 ≤30/实例）/ 检索次数（T0 上限）/ 规范份数（≤5）/ 派发预算（阶段 ≤ 预算）/ 本次任务边界 |
| 13 | 返回格式 | `STAGE_SCHEMA`，**≤15 行摘要**，不写散文；`next` 仅为建议；`skills_skipped[]` 记录被预算截断的项目技能 |

## 2. 派发 prompt 模板

```markdown
你是 AWF 的 {stage} 专业子代理。本任务 ID：{taskId}（实例 {instance}）

## 1. 角色与边界
你只做 {stage} 的专业工作。你不能派发其他子代理、不能改全局状态、不能决定返工路径、不能自己批准、不得中途停点问人。

## 2. 必读文件（绝对路径，缺一即停）
- <REPO_ROOT>/.cac/skills/{skill}/SKILL.md
- <REPO_ROOT>/.cac/skills/cac-workflow/references/artifact-protocol.md
- <REPO_ROOT>/.cac/skills/cac-workflow/references/context-assembly.md

## 3. 输入产物与版本
- docs/awf/{US-ID}/02-requirement/requirement-package.yaml（A2-001:v2，冻结版本）
- docs/awf/{US-ID}/02-requirement/acceptance-criteria.yaml（A2-001:v2）
- docs/awf/{US-ID}/00-workflow/baseline-freeze.yaml（ART-05，WF2 阶段必给）
- docs/awf/{US-ID}/00-workflow/analysis-baseline.yaml（ART-01）

## 4. 基线、工作树与知识层
- 代码工作树（只读）：{worktree}
- L0：<REPO_ROOT>/AGENTS.md 第 1 章；L1：第 2 章；L2 按 applicable_modules 命中
- 运行时通道以基线 runtime_channels 为准：R1 默认 on，R2–R4 未登记即不可用

## 5. 适用项目技能清单
{命中的 project-* 技能绝对路径（≤3 个）；未建设槽位标 missing: evidence-gap 与降级行为}

## 6. 本任务输出目录与写范围（越界即判校验失败）
- docs/awf/{US-ID}/03-impact/impact-package.yaml
只许写上面列出的路径。不得写 00-workflow/，不得改其他阶段或兄弟分片的产物。

## 7. 适用检查项
机械检查（适配器会复算）：C03、C21、C22、C23、C24
语义检查（你自己负责）：证据是否真的支撑结论、判断是否成立

## 8. 批次依赖与冲突
{portfolio 或「单 US 模式」}

## 9. 本轮修订指令
{REV-NNN 原文、来源、轮次、必须回应的问题；或「无（本轮不是返工）」}

## 10. 硬约束
- 不改业务代码；不越界写文件；不派发子代理；不改全局状态
- 事实源是 YAML，Markdown 是渲染件（视图不参与判定）
- 无证据不得断言「无影响」：写 evidence_gap 四要素
- 风险等级由 RSK 规则算出，risk_rule_hits 只写 RSK-NN（见 constants.mjs）
- 缺信息不停点：把疑问落盘（A1/A2 写 gaps/OQ，由适配器渲染进 ART-26）

## 11. 上下文预算
{图片张数 / 检索次数 / 规范份数 / 本次任务边界；含项目技能最多 3 个}

## 12. 返回格式
按 STAGE_SCHEMA 返回结构化摘要，≤15 行，不写散文。next 只是建议。

## 13. 变更分级与产物状态
change_tier={tier}，产物 artifact.status={draft|final}（没有运行模式）
```

## 3. 各阶段的上下文白名单

| 阶段 | 只能读 | 禁止读 |
| --- | --- | --- |
| A1 | US 编号、`cac-requirement-fetch`、基线 `ART-01`、L0/L1、`01-source/`（`fetch.mjs` 已产出的快照与骨架）、命中的 `project-*` 技能（≤3） | **代码、历史设计文档**（不得把代码现状当需求） |
| A2 | `ART-10`（含 `backend_scope`）、`ART-01`、适用 `ACTIVE` 规范（≤5 份）、命中的 `project-*` 技能（≤3）、≤20 个能力节点 | **大范围源码**、A3 及之后的产物 |
| A3 | `ART-05`（启动清单）、`ART-20`（含 `decisions[]` 与 `change_semantics{}`）、`ART-25`、`ART-01`、图谱、仓库代码、运行时能力（若可用）、`ART-04`、契约登记中心、命中的 `project-*` 技能（≤3）；D2–D5 另读 `03-impact/shards/D1.yaml` | **A4 及之后的产物**（防「按设计找影响」的确认偏差）；**同一波次的兄弟分片** |
| A4 | `ART-05`、`ART-20`、`ART-25`、`ART-30`、框架封装知识、命中的 `project-*` 技能（≤3） | **A5 的评审报告**（本轮内） |
| A5 | 全部正式产物（`ART-10/20/25/30/40/43`）+ `ART-05` + `ART-01` + `ART-04` + 命中的 `project-*` 技能（可加载但不得据以复用 A4 结论） | 不得把 A1–A4 的**结论**当证据（只能当「待验证的断言」）；不得复用 A3 检索结果 |
| B0 | G1 `APPROVED`、C27 通过、`ART-01`、`ART-10`、`ART-20`、`ART-25`、`ART-26`、规范文档集合 | 不做专业判断，不读/不改设计产物 |

**`project-*` 技能加载纪律**（§3.10）：按槽位加载，不按目录扫描；每任务最多 3 个，超出按 `priority` 截断并记 `skills_skipped[]`；技能只提供「项目怎么做」，**不写具体 US 结论**；`verdict` 与 `verified_against.commit` 不符按 `evidence-gap` 降级。**技能缺失不是阻断项，但必须留痕**（A3 公共封装结论标 `evidence_gap`；A4 走 `project_skill_missing` 偏差；A5 L5 记非阻断问题；G3 `notes` 说明「本次未加载 N 个项目技能」）。

## 4. 并行任务的写范围

并行只在同一 Workflow 内、输入版本一致且**写入范围不相交**的任务间发生。

| 场景 | 分片写哪里 | 归并 |
| --- | --- | --- |
| A1 图片超过 30 张/实例 | `01-source/shards/<taskId>.yaml` | A1 汇总实例并入 `source-package.yaml`；实例 ≤4，超 120 张转分批串行 |
| A3 五维度（D1 屏障 + D2–D5 并行） | `03-impact/shards/D1.yaml` … `D5.yaml` | **A3 整合者**并入 `impact-package.yaml`；波次：D1 → D2/D3/D4/D5 → 整合者 |
| A4 数据/契约专项（数据契约触点数 ≥5 时启用） | `04-design/shards/data.yaml`、`contract.yaml` | **A4 主实例**并入 `technical-design-package.yaml` |
| A5 独立评审 | 恒为**单实例**，不并行分片 | 无 |

**任何并行分支都不能写同一文件。** 归并由**同阶段既有整合角色**完成专业去重与冲突消解（在该阶段预算内，不额外增派）；Workflow 只做确定性归集（按 ID 收集、排序、查重、查缺失）。**A5 恒为单实例，八层在同一上下文内完成**。

## 5. 派发记录与预算（C29）

每次 `agent()` 调用必须落一条 `ART-00.dispatches[]`（`DSP-NNN`），字段见 `.cac/cac-workflow` 与 artifact-protocol §8：

- `role` 只能是 `A1`/`A2`/`A3`/`A4`/`A5`（没有第六个角色；校验/门禁/渲染/归集不派 Agent）
- `purpose`：`produce` / `revise` / `merge`（`merge` 仅 A3 整合者与 A4 主实例可用）
- 阶段预算：A1 ≤4、A2 1、A3 ≤6、A4 ≤3、A5 1、B0 0；单 US 总数 ≤24
- 超预算按配置降级（A3→4 合并 D2/D3；A4→1 主实例吞并专项；A1→串行）并在 `ART-00.degradations[]` 留痕（`instance_merged` / `budget_trimmed`）；返工派发使总预算超限且无可砍维度 → **终止路径（`TERMINATED` + `ART-53`，`budget_exhausted`）**
- 记录方式：Workflow 收到结果时写入，或 `node .cac/lib/dispatch.mjs --us <US> ... --record`

## 6. 结果、校验与状态写入契约

```text
A0 提供人工输入与启动参数
  → Workflow 根据固定 DAG 检查前置依赖与派发预算（派发前查预算）
  → agent() 派发一个或多个专业 Subagent
  → 按 taskId 收集 STAGE_SCHEMA，检查是否有缺失/空返回（空返回同输入重试 1 次，仍空则 BLOCKED）
  → 记录 dispatches[]
  → 确定性适配器读取实际产物，返回 VERIFY_SCHEMA
  → Workflow 根据检查结果选择：继续、返工、返回人工停点、提交终止建议
  → A0 通过操作技能持久化全局状态、审批和跨 Workflow 交接
```

| Schema | 是什么 | 不是什么 |
| --- | --- | --- |
| `STAGE_SCHEMA` | 专业任务执行摘要（≤15 行） | **不是**质量通过证明 |
| `VERIFY_SCHEMA` | 机械校验结果，含 `passed/checks/failures/pendingHuman/coverage/stateAfterSuggested` | **不是**专业正确性证明，**也不是**审批结论；`stateAfterSuggested` 恒为 `null` |
| `PREFLIGHT_SCHEMA` | 基线、工作树与通道的检查结果 | 缺失即停止，不猜测补齐 |
| `BASELINE_SCHEMA` | B0 冻结结果，含 `baseline_id`、逐项 `content_hash`、`passed`、`failures[]` | 不是专业判断 |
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
counts: { mandatory: 4, potential: 8, high_risk: 10, evidence_gaps: 2 }
blocked: [ "IMPACT-007 缺少运行时证据" ]
needHuman: [ "确认退款事件消费者是否在本次范围" ]
gateSignals: { blocker: 0, high: 10, accepted_gaps: 0 }
conclusion: null
skills_skipped: []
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
  - id: C21
    passed: false
    strength: A
    failures: [ "IMPACT-007 是 mandatory 但 sensitivity 六维度不完整" ]
failures: [ "C21: IMPACT-007 ..." ]
pendingHuman: []
coverage: null
stateAfterSuggested: null    # 适配器不提状态迁移
```

**摘要必须与落盘文件一致**：由 Workflow 调用适配器核对，而不是由 A0 代做专业复核。
**写权限**：专业 Subagent 只能写本任务目录；A0 只能写流程与协同记录，不能直接改 A1–A5 的专业产物。**任何越界写入均判校验失败，不进入下一阶段。**

## 7. 并行、结果归集与返工算法

```text
schedule(stage, frozen_inputs, round):
  tasks = fixed_plan(stage, frozen_inputs, change_tier)   # 固定规则切分，不由 Workflow 做专业推理
  assert 所有任务输入版本一致且写范围两两不交
  assert 派发后 stage_instances[stage] <= budget[stage]   # K12：先查预算再派发
  assert 派发后 us_dispatches <= budget.per_us
  results = parallel(agent(task) for task in tasks)       # 唯一的派发点，全部是 A1–A5
  record_dispatches(results)                              # 每次调用写 ART-00.dispatches[]（DSP-NNN）
  if 存在 null / 超时 / 越界:
      按任务重试一次；仍失败则返回异常停点                  # 重试也计入预算
  merged = deterministic_collect(results)                 # 只按 ID 归集、排序、检查重复与缺失
  if 存在跨分片冲突且该阶段有指定的整合角色:
      派发该阶段的整合实例（A3 整合者 / A4 主实例），输入为 merged 与冲突清单
  verify = adapter_validate(merged_or_revised)            # 适配器，不是 Agent
  return route_by_fixed_table(verify, round)              # 继续 / 局部返工 / 终止
```

**A3 波次不可乱序**：wave 1 D1（业务影响，屏障）→ wave 2 D2/D3/D4/D5 并行（读 D1 入口清单，不得各自从代码反推入口）→ wave 3 整合者（缝合双中枢 + 归并 + 交叉校验 + 重算风险）。

| 场景 | Workflow 可做 | 必须交给谁 |
| --- | --- | --- |
| 多个 A3 维度返回相同触点 | 按 `IMPACT-ID + path:line` 检测重复，生成合并任务 | A3 整合者确认专业含义、证据与风险（在该阶段预算内） |
| 数据与契约设计结论冲突 | 检测同一字段/文件/契约被多个任务声明，暂停后续 A5 | A4 主实例消解并写 ADR（不额外增派） |
| A5 `FAIL` | 按 `return_to`、失效清单和轮次重派目标阶段 | 目标 Subagent 修订；A5 独立复审；轮次达 3 且再触发 → **终止** |
| G2 `REJECTED` | 恢复 WF2，重派 A3，`wf2_rework_round += 1` | 计数与超限判定由 Workflow 做，A0 记录状态 |
| G3 退回 A1/A2 | 输出 `REBASELINE` 交接包，A0 恢复 WF1 | 完成后**必须重新过 B0** 再启动 WF2，`wf2_rework_round += 1` |
| 需求/AC 问题 | WF2 置 `REBASELINE`，**不在 WF2 内嵌套 WF1** | A0 显式恢复 WF1，完成后重新过 B0 |

## 8. 空返回与异常

- **子代理可能返回 `null`**：空返回按未产出处理。**同输入最多重试 1 次**（计入预算），两次都空则停点交 A0（`BLOCKED`），**不得按成功推进**。
- **达到 `maxActions`**：返回可恢复的执行游标（`MAX_ACTIONS`），不丢弃已完成结果；再执行 `cac-run` 继续。
- **预算不足**：主动停，报告剩余预算与建议。
- **派发预算超限**：先降级并留痕；降级后仍超且无可砍维度 → 提交终止建议（`TERMINATED` + `ART-53`）。
