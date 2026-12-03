# 状态机

**读者与使用时机**：A0 决策层（`awf.js` 的 `ROUTE`）、`etp-awf-controller`，以及任何在推进阶段前需要确认「当前状态是否合法、下一步是什么」的人。状态集与迁移编号的**唯一事实源**是 `orchestration-rules.md` §1；本文件只做状态语义、必备产物与退出条件的解释，不重复迁移编号表。

## 1. 状态清单（17 个）

状态集合必须与 `orchestration-rules.md` §1、`awf.js` 的 `ROUTE` 完全一致，多一个或少一个都算文档缺陷（由一致性测试断言）。

| 状态 | 含义 | 必须存在的产物 | 允许的下一状态 |
| --- | --- | --- | --- |
| `CREATED` | 已登记，等待人工基线 + 工作树校验 | `00-workflow/workflow-manifest.yaml`（ART-00） | `BASELINE_CONFIRMED`、`BLOCKED` |
| `BASELINE_CONFIRMED` | 基线（含工作树 HEAD、L0/L1、通道登记）校验通过，待 A1 | ART-00、ART-01、ART-02 | `A1_RUNNING`、`BLOCKED` |
| `A1_RUNNING` | A1 获取 US、固化快照、判后端范围 | ART-00 | `A2_RUNNING`、`BLOCKED` |
| `A2_RUNNING` | A2 需求澄清、规则、AC、待澄清问题 | ART-10、ART-11 | `WAITING_G1`（`iterative`/`final`）、`A3_RUNNING`（`quick`）、`BLOCKED` |
| `WAITING_G1` | 需求确认门禁停点 | ART-10/11/20/21/22 | `A3_RUNNING`、`A2_RUNNING`、`A1_RUNNING`、`BLOCKED` |
| `A3_RUNNING` | A3 代码影响分析、检索、运行时证据、风险分级 | ART-20、ART-22 | `WAITING_RUNTIME_EVIDENCE`、`WAITING_G2`（`iterative`/`final`）、`A4_RUNNING`（`quick`）、`BLOCKED` |
| `WAITING_RUNTIME_EVIDENCE` | 必需运行时通道不可用，等人工开通道或超时处置 | ART-30（v0 草稿）、`blocked_reasons[]` | `A3_RUNNING`、`BLOCKED` |
| `WAITING_G2` | 高风险影响门禁停点 | ART-30/31/32 | `A4_RUNNING`、`A3_RUNNING`、`BLOCKED` |
| `A4_RUNNING` | A4 技术设计、ADR、数据/契约专项、文件清单 | ART-20/22/30 | `A5_RUNNING`、`BLOCKED` |
| `A5_RUNNING` | A5 八层独立评审 | ART-30/40/44 | `WAITING_G3`、`CONDITIONAL_RESOLUTION`、`DESIGN_REVISION`、`COMPLETED_AUTO`（`quick`）、`BLOCKED` |
| `CONDITIONAL_RESOLUTION` | `CONDITIONAL_PASS` 的条件落实，门禁前的**硬停点** | ART-50、ART-51、`conditions[]` | `WAITING_G3`、`COMPLETED_AUTO`（`quick`）、`BLOCKED` |
| `DESIGN_REVISION` | 按 ART-52 定向回流 | ART-50、ART-52 | `A1_RUNNING`…`A4_RUNNING`、`A5_RUNNING`、`BLOCKED` |
| `WAITING_DEPENDENCY` | 批次等待上游完成或冲突串行 | ART-04、本 US 已有产物 | 原阶段、`BLOCKED` |
| `WAITING_G3` | 设计审批门禁停点 | 01–05 全部正式产物、ART-04（批次） | `COMPLETED`、`A1_RUNNING`…`A4_RUNNING`、`BLOCKED` |
| `COMPLETED_AUTO` | `quick` 跑完，**非正式完成、禁交付** | 全部 `DRAFT` 产物、ART-49 | `WAITING_G1`（显式升级后补审）、`BLOCKED` |
| `COMPLETED` | 正式完成并冻结 | 全部 `VALID` 产物、三份审批记录、`frozen_at` | `A1_RUNNING`…`A5_RUNNING`（重开） |
| `BLOCKED` | 阻断，等待人工 | 阻断原因；超轮次时 `05-review/DISPUTE.md` | 人工指定阶段、`BASELINE_CONFIRMED`（基线重做） |

## 2. 迁移规则

1. 只有 A0 可以改 `workflow-manifest.yaml.status`：门禁层 `/etp-awf-*` 命令与执行层 `etp-awf-controller`。A1–A5 只写自己阶段目录，写状态即越界。
2. 每次迁移写 `00-workflow/workflow-report.md`：时间、从状态、到状态、触发原因、操作者。
3. 迁移前必须满足当前状态的「退出条件」（§3），否则保持原状态并记录失败原因。
4. 同一状态可重复进入（重跑、回流），但必须递增对应产物版本，不得复用旧版本号。
5. **`quick` 模式不进入 `WAITING_G*`**：`A2_RUNNING`/`A3_RUNNING` 直接进下一阶段，`A5_RUNNING` 结论 `PASS` 时进 `COMPLETED_AUTO`。`quick` 下出现任何 `WAITING_G*` 都是脚本缺陷。
6. **`COMPLETED_AUTO` 不可交付、不可原地升级为 `COMPLETED`**：用户先把 `verify_mode` 显式升级为 `iterative`/`final`（记 ART-03 审计），状态置 `WAITING_G1`，从 G1 起**补审**已产出的全部阶段；补审通过后按正常链路走到 `WAITING_G3`。降级（`final`→`iterative`→`quick`）一律禁止，只能重开新 US。
7. **`CONDITIONAL_RESOLUTION` 是停点**：条件由人逐条 `closed` 后执行 `/etp-awf-review` 重跑 A5；C08 复跑通过才进 `WAITING_G3`。条件未关闭就尝试进 G3，由 controller 拒绝（§3 `CONDITIONAL_RESOLUTION` 行）。
8. `COMPLETED` 后重新打开：先按 `orchestration-rules.md` §4 判定失效范围，再迁移到最早受影响阶段，并清除 G3 记录。
9. 计数器上限：`revision_round ≤ 2`、`baseline_rerun ≤ 1`、`g3_rejection ≤ 2`、`g1_rejection ≤ 3`、`g2_rejection ≤ 3`；超限一律 `BLOCKED` + `DISPUTE.md`。

## 3. 退出条件

| 状态 | 退出条件 |
| --- | --- |
| `CREATED` | 人工基线四项（repo/graph/docs/skills）+ `worktree` 段 + L0/L1 就绪；`worktree.head_commit == repository.base_commit`；工作树路径在 `git worktree list` 中可见；ART-00/01/02 已写 |
| `BASELINE_CONFIRMED` | Preflight 通过，A1 已派发 |
| `A1_RUNNING` | ART-10/11 存在；每块有 `scope`；`source` 三要素完整；C13、C14 通过 |
| `A2_RUNNING` | ART-20/21/22 存在；C01、C02 通过；`iterative`/`final` 下 C17 通过；`quick` 下未闭合 CE/AE 已上报 A0 |
| `WAITING_G1` | G1 结论已记录（`APPROVED`/`PARTIALLY_APPROVED`/`REJECTED`）；`quick` 下不可能停留在此状态 |
| `A3_RUNNING` | ART-30/31/32 存在；每个 `mandatory` 触点有非空证据；C03、C04、C19 通过；`in_flight_conflicts[]` 已登记；`retrieval_stats` 已写 |
| `WAITING_RUNTIME_EVIDENCE` | 通道恢复并补齐证据后回 `A3_RUNNING`；或超 SLA（1 个工作日）且无 `BLOCKER` 命中 → 打 `needs_runtime_confirm` 回 `A3_RUNNING`；有 `BLOCKER` → `BLOCKED` |
| `WAITING_G2` | G2 结论已记录；`BLOCKER` 已处置；`accepted_gaps` 已列 |
| `A4_RUNNING` | ART-40/41/42/44 存在，适用时 ART-45/46/47/48 存在；C05、C06、C07、C11、C15、C20 通过；D01–D12 与 I01–I12 有结论 |
| `A5_RUNNING` | ART-50/51 存在（FAIL 时另有 52）；结论与问题状态自洽；独立检索预算达标；C08、C09、C12、C15、C16、C17、C18 通过 |
| `CONDITIONAL_RESOLUTION` | `conditions[]` 全部 `status=closed` 且 C08 复跑通过；存在 `open` 条件时不得迁出 |
| `DESIGN_REVISION` | 修订指令逐条回应；目标阶段新版本已生成；A5 已重跑 |
| `WAITING_DEPENDENCY` | 上游 US 产物已冻结，或冲突 `resolution` 已裁决，或人工明确解除依赖 |
| `WAITING_G3` | G3 结论已记录；通过则全部 bundle 置 `VALID` 并写 `frozen_at` |
| `COMPLETED_AUTO` | 已写 ART-49 且结论页带 `RISK_UNREVIEWED`（命中 CE-01/02/03 时为 `HIGH_RISK_UNREVIEWED`）；**产品即定稿，不存在"继续推进"** |
| `COMPLETED` | 已冻结；后续只允许按 §2 第 8 条重开 |
| `BLOCKED` | 人工给出解除方案并记录在 `workflow-report.md` |

## 4. 恢复与幂等

- 恢复时先读 manifest：若状态为 `*_RUNNING` 且对应产物已存在，先校验产物，再决定「复用/重做」，不得盲目重生成。
- 恢复时若发现 `stale[]` 非空，先处理最早失效阶段。
- 重复执行 `/etp-awf-run` 不得产生重复 bundle；只有内容变化才递增版本。
- 上游 US 未完成时，下游不得在 `WAITING_DEPENDENCY` 状态下自行继续。
- `WAITING_RUNTIME_EVIDENCE` 恢复时，先核对 `runtime_channels` 是否真的变了（改登记也算人工操作，需留痕）。

## 5. 状态与门禁的对应

| 门禁 | 等待状态 | `quick` 下 | 通过后 | 退回后 |
| --- | --- | --- | --- | --- |
| G1 | `WAITING_G1` | 不进入，记 `approval_status: AUTO_SKIPPED` | `A3_RUNNING` | `A2_RUNNING`（范围错误回 `A1_RUNNING`） |
| G2 | `WAITING_G2` | 不进入，记 `AUTO_SKIPPED` | `A4_RUNNING` | `A3_RUNNING` |
| G3 | `WAITING_G3` | 不进入，`A5 PASS` → `COMPLETED_AUTO` | `COMPLETED` | 按 `return_to` 到 A1/A2/A3/A4 |

`CONDITIONAL_PASS` 与 G3 的关系：先落 `CONDITIONAL_RESOLUTION`，条件全关后才允许进 `WAITING_G3`。`AUTO_SKIPPED` 的含义是「未评审」，不是「通过」；它只允许出现在 `quick` 模式，`iterative`/`final` 下出现即判 C 规则失败。
