---
name: cac-workflow
description: AWF V6 工作流的 18 状态三层状态模型、11+7 产物协议、C01–C29 规则索引、三道人工门禁、B0 需求基线冻结与上下文装配规则。加载任何 cac-* 操作技能或向 A1–A5 子代理派发任务前必须先读取，用于判断当前状态、允许的下一步、产物字段与校验规则。
---

# AWF Workflow（V6）

**读者与使用时机**：每个 `cac-*` 操作技能执行前、每个子代理派发前。先读本文建立全局视图，再按末节索引进入对应 reference。

> **唯一事实源**：状态集、状态归属、C 规则、门禁阻断项/前置、RSK 规则、产物与视图清单的唯一事实源是 `.cac/lib/constants.mjs`。本文只做索引与解释，不另立第二份语义；改状态集、规则语义或产物路径时改那里，不要在这里另写一份。

## 1. 这个工作流解决什么

把「需求获取 → 需求基线冻结 → 影响 → 设计 → 评审 → 人工门禁」变成可校验的工程流程，而不是一次性长文生成。核心是四件事：

1. **状态明确**：任何时刻只有一个合法状态（**18 个**，见 §4），下一步由状态决定，不由模型发挥；终态只有 `COMPLETED` 与 `TERMINATED`。
2. **产物结构化**：**11 个版本化事实源 YAML** 管机器校验与追溯；**7 份人读视图 Markdown** 按需渲染、不版本化、不参与判定；同 bundle 同版本。
3. **证据可追溯**：每条结论能指回 `file:line`、图谱节点、运行时记录、契约声明或人的确认；缺证据写 `evidence_gap`；没有「运行模式」这一层，风险态度只能用 `change_tier`（T0/T1/T2）表达且降级须人在 G1 确认。
4. **机器可判定的事不交给模型**：校验/门禁/渲染/归集走适配器与 Workflow，只有专业判断才派 A1–A5；`agent()` 角色白名单封闭为 `A1–A5`（C29 约束预算与降级留痕）。

## 2. 四个责任方（不是同一职责的四种叫法）

| 责任方 | 负责 | 不负责 |
| --- | --- | --- |
| **Main Agent（A0）** | 用户沟通、启动与恢复、门禁组织与实名记录、问题文档转述、异常协调、跨 Workflow 交接、最终交付 | 代替 A1–A5 做专业分析；替人审批；在对话里临时编排专业 Agent；修改专业产物 |
| **Workflow（WF1/WF2）** | 阶段调度、`agent()` 派发（含预算检查与 `dispatches[]` 记录）、并行、结果收集、调用适配器校验、返工循环与计数 | 专业推理；解释业务规则；判断影响是否真实；选择技术方案；写全局状态；派 Agent 做校验/门禁/渲染/归集 |
| **B0（确定性适配器 `baseline.mjs`）** | G1 通过后的入口校验、分配 `baseline_id`、逐文件哈希、写 `ART-05`、生成 `launch_manifest` | 任何专业判断；修改被冻结文件；决定「要不要冻结」（G1 `APPROVED` 是唯一启动条件） |
| **专业 Subagent（A1–A5）** | 在限定上下文与写范围内完成专业任务，给出产物、证据、问题和 `STAGE_SCHEMA` | 决定全局流程；调用其他 Subagent 或 Workflow；跨阶段派工；改全局状态或审批记录；**中途停点问人**（A1/A2 疑问写进 `ART-26`，到 G1 一次问完） |

> **边界判准**：A0 的「需求澄清」是组织问题文档作答并取得人的明确结论，不是代替 A2 编写专业需求包；Workflow 的「质量检查」是调用适配器做字段、引用、版本、目录等机械校验，不是代替 A5 做语义评审；适配器不提状态迁移；Subagent 的 `next` 只是建议。

## 3. 三层状态（不得混用）

V6 删除了 V5 的架构状态层：双 Workflow 归属由**流程状态本身**表达，不需要第二套并列枚举。也**没有运行模式层**，`draft`/`final` 只作为产物生命周期状态存在，不表达「这次跑得松一点」。

| 层 | 字段 | 取值 | 写入者 |
| --- | --- | --- | --- |
| 流程状态 | `workflow-manifest.yaml.status` | **18 状态**（见 §4，唯一事实源 `constants.mjs` 的 `STATES`） | **只有 A0 通过操作技能写入；Workflow 只提议迁移** |
| 产物状态 | `artifact.status` | `draft` / `final` / `STALE` / `SUPERSEDED` | 专业 Subagent 产出，适配器核验与登记 |
| 评审结论 | `review-report.yaml.conclusion` | `PASS` / `CONDITIONAL_PASS` / `FAIL` | A5，不能替代 G3 人工审批 |

## 4. 18 状态（全部可达、全部有出口）

> 下表是路由索引；状态集、归属顺序的唯一事实源是 `.cac/lib/constants.mjs` 的 `STATES` / `STATE_OWNER` / `TERMINAL_STATES`。

| # | 状态 | 归属 | 含义与退出条件 |
| --- | --- | --- | --- |
| 1 | `CREATED` | A0 | US 已登记；环境基线、工作树与 L0/L1 校验通过后到 `BASELINE_CONFIRMED`，失败到 `BLOCKED` |
| 2 | `BASELINE_CONFIRMED` | WF1 | 环境基线已登记；启动取数后到 `A1_RUNNING` |
| 3 | `A1_RUNNING` | WF1 | 取数、识读、归属；C13/C14 通过到 `A2_RUNNING`；阻断性故障到 `BLOCKED` |
| 4 | `A2_RUNNING` | WF1 | 需求结构化与 AC 产出；C01/C02/C19/C26 通过后到 `WAITING_G1`；范围错误回 `A1_RUNNING` |
| 5 | `WAITING_G1` | A0 / WF1 暂停 | 问题文档作答 + 需求审批；`APPROVED` → 触发 B0 并到 `BASELINE_FROZEN`；`REJECTED` → 回 A1/A2 |
| 6 | `BASELINE_FROZEN` | B0（已完成） | `ART-05` 已写且 `passed=true`；A0 启动 WF2 → `A3_RUNNING`；任一输入变化 → `REBASELINE`；C28 失败 → `BLOCKED` |
| 7 | `A3_RUNNING` | WF2 | 影响分析；到 `WAITING_G2` 或（补证据自环）`A3_RUNNING` |
| 8 | `WAITING_G2` | A0 / WF2 暂停 | 等 G2 决定；通过到 `A4_RUNNING`，退回到 `A3_RUNNING` |
| 9 | `A4_RUNNING` | WF2 | 技术设计、AC→测试映射与机械校验；通过到 `A5_RUNNING`，失败按修订规则返工或阻断 |
| 10 | `A5_RUNNING` | WF2 | 独立评审（含 AC 可验证性）；到 `WAITING_G3`、`CONDITIONAL_RESOLUTION` 或 `DESIGN_REVISION` |
| 11 | `CONDITIONAL_RESOLUTION` | A0 / WF2 暂停 | 等待条件逐项关闭并重新评审；通过后到 `WAITING_G3` |
| 12 | `DESIGN_REVISION` | WF2；跨域经 A0 | 按 `ART-50.revision_instructions[]` 定向返工，`wf2_rework_round += 1`；目标为 A1/A2 时置 `REBASELINE`；轮次达 3 且再触发 → `TERMINATED` |
| 13 | `REBASELINE` | 无，等待交接 | A0 恢复 WF1 修复需求；完成后必须重新过 B0（新 `baseline_id`），再启动 WF2 |
| 14 | `WAITING_DEPENDENCY` | 当前环节暂停 | 等上游 US 或冲突裁决；解除后回原阶段，超时到 `BLOCKED` |
| 15 | `WAITING_G3` | A0 / WF2 暂停 | 等交付确认；通过到 `COMPLETED`，退回按 `return_to` 经 A0 回到相应环节；`g3_rejection_count` 超限 → `TERMINATED` |
| 16 | `COMPLETED` | A0 | 正式完成并冻结；**终态，无出边**；重开必须新建实例并判定失效范围和重开门禁 |
| 17 | `BLOCKED` | A0 | 等人工解除；记录恢复环节、恢复点、解决人和理由 |
| 18 | `TERMINATED` | A0 | 返工轮次 / 门禁退回 / 派发预算超限的**终态**。必须显式 `verify.mjs --render ART-53`；产物保留并标注可用性；**无出边**；重做必须新建实例并在 `ART-01.prior_termination_ref` 引用旧 `ART-53` |

### 状态迁移八条规则

1. **只有 A0 通过操作技能能改全局 `status`**。Workflow 只提交迁移建议，专业 Subagent 只写产物文件。
2. **每次迁移写 `ART-00.transitions[]`**：`{at, from, to, run_id, reason, operator, checks[]}`。人工决定必须同时写 `approvals`。
3. **守卫不满足不得迁移**，保持原状态并记 `failed_transition{from,to,reason}`，不允许「先过去再补」。
4. **迁移请求带 `run_id` 与输入版本**；过期运行返回的结果不得覆盖新运行或人工决定。
5. **同状态可重复进入**，但只有内容实际变化才递增产物版本。
6. **迁移前重跑适用的 C 规则**，不复用上一次的 `checks[]`。
7. **跨环节必须经过 A0**，跨阶段返工必须带修订指令；A1–A5 不能自行跳转。
8. **终态没有出边**。`COMPLETED` 与 `TERMINATED` 一旦进入即不可迁移；「重开」不是迁移，是新建实例（新 `run_id`）。

## 5. C 规则（C01–C17、C19–C29）

> `C18` 已退役（人读视图不参与判定），编号保留不复用；有效规则 28 条，唯一事实源 `.cac/lib/constants.mjs` 的 `CHECKS`。

> 唯一事实源：`.cac/lib/constants.mjs` 的 `CHECKS`（语义、强度、时点、执行时机均以那里为准）。原「双产物一致性」规则已退役，编号保留不复用，不再作为判定项。`verify.mjs --list-checks` 列出 28 条（退役编号不列）。下表只做索引摘要，不得在本表之外另立第二套语义。

| ID | 规则（索引摘要） | 强度 | 时点 |
| --- | --- | --- | --- |
| C01 | 每条非 `rejected` 规则都被 `ART-25` 某个 `acceptance_criteria[].rule_ids` 覆盖 | A | pre_gate |
| C02 | 不存在「`inferred` + `confirmation_required=true` + `confirmed`」；推断转 confirmed 必须有 DEC 或 `human` 来源 | A | pre_gate |
| C03 | 每个 `mandatory` 触点的 `rule_refs`/`acceptance_refs` 至少一个指向存在的 A2 条目 | A | pre_gate |
| C04 | 存在 BLOCKER/HIGH 时 G2 已完成 | A | **post_gate** |
| C05 | 每个 mandatory 触点都出现在某个 `designs[].impact_refs` **且** 某个 `file_changes[].impact_refs` | A | pre_gate |
| C06 | 每个 DESIGN 至少被一个 ADR 覆盖；`migration.required=true` 时必须存在 ADR | A | pre_gate |
| C07 | 存在契约类触点时 `compatibility.required=true`、`strategy` 非空、`contracts[]` 覆盖 | A | pre_gate |
| C08 | A5 结论非 `FAIL` 且无 `status=open` 的 `blocking` 问题；条件未关不得进 G3 | A | pre_gate |
| C09 | A2–A5 的 `*_ref` 与当前上游版本一致；`*_text` 类重渲染可豁免 | A | pre_gate |
| C10 | 关键人工修改后对应门禁已重新确认，且 `decided_at` 晚于修改时间 | A | **post_gate** |
| C11 | 每个 DESIGN 的 impact 引用有效且可回溯到规则/AC；每个文件变更都挂 DESIGN 与 IMPACT | A | pre_gate |
| C12 | 所有产物 `baseline_id` 一致；环境基线有效 | A | pre_gate |
| C13 | `ART-10` 每个内容块有 `scope`；`frontend`/`out_of_scope` 在 `excluded[]` 给理由；图内后端信号已单独成块 | B | pre_gate |
| C14 | `ART-10` 的 `source` 含 `source_url`/`fetched_at`/`content_hash` 且快照存在；附件路径存在非空；图片 `parse_status` 合规且非 `parsed` 时 `missing_parts` 非空并登记 gap | A | pre_gate |
| C15 | 适用当前阶段的检查项全部有结论；`not_applicable` 均有理由 | A | pre_gate |
| C16 | 批次模式下触点重叠的 US 均已在 `ART-04` 登记并以 `depends_on` 或 `conflicts_with` 处理 | A | pre_gate |
| C17 | 覆盖矩阵每一行可复算（含 `ART-25` AC）；`status=Missing` 必须有 `note` | A | pre_gate |
| C19 | 引用文档 `status=ACTIVE`；`applicable_modules` 与本 US 模块交集非空 | A | pre_gate |
| C20 | 迁移与回滚成对；不可逆 DDL 需人工签署 `risk_acceptance` | B | pre_gate |
| C21 | 六维度敏感性裁决逐点完成：每个 mandatory 触点的六维度都有布尔值，`false` 必须有 `insensitive_reason`，`unknown` 必须挂 `evidence_gap` | A | pre_gate |
| C22 | 外部 actor 已登记且与平台快照核对；`contract_declared` 必须 `verified=true` 且有 `snapshot_ref`；未覆盖完整时 `unmodeled[]` 有对应条目 | A | pre_gate |
| C23 | 数据契约已登记且口径唯一；`contract=external` 语义改变必须有 `change_policy=add_only` 替代方案或 `semantic_change_waiver` | A | pre_gate |
| C24 | 未建模影响源已显式暴露：`unmodeled[]` 存在（可空），每条含 `kind`/`what`/`why_unavailable`/`impact_if_wrong`；非空时视图首屏与 G2 审批页渲染该行 | A | pre_gate |
| C25 | AC→测试落点闭合（TDD 门）：可自动化 AC 被 `kind=test` 文件变更覆盖；`ac_test_mapping` 的 `ac_id` 存在；每个设计的测试变更 `seq` 早于首个生产变更；`coverage=partial/none` 必须有 `note` | A | pre_gate |
| C26 | AC 可测试性：`title`/`rule_ids`/`preconditions`/`steps`/`then` 非空且 `then` 有 `assertion_kind`（六值）与 `expected`；`automatable=true` 要有完整 `test_hint`；`false` 要有 `non_automatable_reason` 与 `manual_verification`；资金/权限/租户规则至少一条负向 AC | A | pre_gate |
| C27 | 问题文档闭环：`blocking=true` 条目全部有对应答复（`ART-00.answers[]` 中 `q_id` 匹配且 `answer` 非空）；答复有 `answered_by` 与 `answered_at`；非阻断项未答须在 `deferred[]` 登记责任人与期限 | A | pre_gate |
| C28 | 需求基线冻结一致：`ART-05` 存在且 `passed=true`；`baseline_id` 在 `ART-20/ART-25` 与 `ART-05` 一致；`ART-05.inputs[].content_hash` 与磁盘实算逐一相等；`ART-05.g1_approval_hash` 与 `approvals.G1.prev_approval_hash` 衔接 | A | pre_gate |
| C29 | 派发合规：`dispatches[]` 的 `role ∈ {A1..A5}`；`purpose=merge` 仅 A3/A4；各阶段实例数与单 US 总数不超预算；`dispatches[]` 非空；超预算必须在 `degradations[]` 有 `instance_merged`/`budget_trimmed` 留痕 | A | pre_gate |

### 执行时机（唯一事实源：`STAGE_PRE_GATE` / `POST_GATE` / `TRANSITION_SWEEP` / `BATCH_SWEEP`）

| 时机 | 跑哪些 |
| --- | --- |
| 阶段产物落盘后 | 该阶段 `pre_gate` 规则：A1→C13/C14；A2→C01/C02/C19/C26；**G1→C27**；**B0→C28/C09**；A3→C03/C21/C22/C23/C24；A4→C05/C06/C07/C11/C15/C17/C19/C20/C25；A5→C08/C09/C12/C15 |
| 门禁通过后 | `post_gate` 规则：C04/C10 |
| **B0 与 WF2 入口** | **C28 + C12 + C09**（`verify.mjs --stage B0`） |
| 状态迁移前 | 全量重跑适用子集（含 C12、C29，防「上次通过了这次不算」） |
| 每次派发后与每阶段末 | C29（派发合规） |
| 批次模式 | C16（`BATCH_SWEEP`） |

### 三条执行纪律

1. **不得默认通过**。脚本做不到就转人工，人工不给结论就停在原地。
2. **不得用「看起来没问题」代替判定**。判断不了就写「无法判定」，不要写 PASS。
3. **空集通过要标记** `vacuous: true`，避免「没有检查」被误读为「检查通过」。

**执行者**：确定性校验适配器（`verify.mjs` / `checks.mjs` / `gates.mjs`）执行 A/B 强度规则；**专业自检不能替代独立校验**（A1–A5 可以在产物里写 `self_check`，但只有适配器的结果计入机械 C 规则）；C 强度由门禁审批人给结论。

## 6. 十三条核心原则（规则解释分歧时以此为准）

| # | 原则 | 含义 |
| --- | --- | --- |
| P1 | **需求真实性** | 需求只能来自 US 原文、明确规范或人工确认；代码现状不是需求 |
| P2 | **证据优先** | 每个影响判断都指向可复核的位置；无证据写 `evidence_gap` |
| P3 | **存量行为保护** | 改动不得无意改变既有行为；行为变化必须显式声明 |
| P4 | **决策可解释** | 每个关键选择有 ADR，含被否决的选项与否决理由 |
| P5 | **审查独立性** | A5 自己检索、自己取证，不复用 A3 的结论（A5 恒单实例） |
| P6 | **人工最终决策** | 门禁、豁免、接受缺口都只能由人做；A0 只记录实名决定 |
| P7 | **全流程可追溯** | 从 US 块到文件/测试变更的链路可查；版本不覆盖 |
| P8 | **自动化不等于无门禁** | 三道门禁与 `change_tier` 无关；没有可跳门禁的运行模式 |
| P9 | **机器可判定的事不交给 LLM** | 存在性、包含、相等、闭合一律脚本判定 |
| P10 | **双中枢而非单中枢** | 影响面必须同时从接口与表.字段锚定 |
| P11 | **双入口而非单入口** | 字段获取逻辑变更只能由人工语义变更单发起 |
| P12 | **登记即卡点 / 盲区必须可见** | `unmodeled[]` 必须显式暴露，缺失登记即门禁阻断 |
| P13 | **派发即成本，专业才派发** | 只有 A1–A5 可派发；校验/门禁/渲染/归集走适配器与 Workflow |

**原则冲突处理**：P2（证据）与 P7（可追溯）冲突时以 P2 为准——有位置但追溯不上的证据，比没有证据更危险，因为它看起来可信。

## 7. 十条铁律

1. **没有证据不许说「没影响」**（写 `evidence_gap`）。
2. **人没明确决定不算通过**（A0 只记录真实审批，不能代批；未回复、超时、沉默均不等于通过）。
3. **图里的接口字段不许丢**（C13）。
4. **专业结论、机械校验、人工批准三者不可互相替代。**
5. **双中枢**：影响面必须同时从接口和表.字段锚定（P10）。
6. **双入口**：字段获取逻辑变更只能由语义变更单发起（P11）。
7. **盲区必须可见**：`unmodeled[]` 非空时输出首屏必须有「未建模/未确认的影响源：N 个」（P12）。
8. **专业阶段不打断人**：A1/A2 疑问落盘成 `ART-26`，G1 一次问完（WF1 不停点）。
9. **只有 A1–A5 能被派发**：校验、门禁、渲染、归集一律走适配器与 Workflow（P13/C29）。
10. **返工 3 轮即终止**：超限不是 `BLOCKED` 暂停，是 `TERMINATED` + `ART-53`，终态不可恢复；重做必须新建实例并引用旧 `ART-53`。

## 8. 最容易出错的地方

- A0 顺手写规则/设计 → 转交对应专业 Subagent。
- Workflow 合并语义冲突 → 只检测和收集，交**该阶段既有的整合角色**（A3 整合者 / A4 主实例），不额外增派；A5 恒单实例。
- 图片整图判前端 → 图内后端信号必须单独成块。
- 把代码现状写成需求 → `existing` 只能配 `behavior_change: NO`。
- A5 复用 A3 的检索 → 必须自己检索 ≥10 次。
- 想派个 Agent「再校验一遍」→ 校验走 `verify.mjs`，能复算的事不派 Agent（§2.11）。
- 返工到第 3 轮还想「再试一次」→ `TERMINATED` 是终态，重做必须新建实例并引用 `ART-53`。
- G1 通过后直接启动 WF2 → 必须先跑 B0 写 `ART-05`，到 `BASELINE_FROZEN` 后 WF2 入口校验 C28+C12+C09。
- 需求/AC 问题在 WF2 内修 → 置 `REBASELINE` 交 A0 回 WF1，修复后**必须重新过 B0**。
- 把 G2/G3 退回当成只重置门禁 → 退回同时 `wf2_rework_round += 1`，任一超限即 `TERMINATED`。

## 9. 十条反模式（禁止）

| 反模式 | 正确做法 |
| --- | --- |
| A0 亲自补写规则、影响、设计或评审 | 只做协同，专业任务交 A1–A5 |
| A0 代替 A2 向人作专业结论 | A2 提出 OQ/DEC，人作决定，A2 回写产物 |
| A0 在对话里临时编排多个专业 Agent | 一律进入 WF1/B0/WF2 的固定 DAG |
| **专业阶段中途返回问人** | 疑问落盘成 `ART-26`，G1 一次性回收 |
| **派 Agent 去做校验 / 门禁 / 渲染 / 归集** | 校验走适配器，归集走 Workflow，只有专业判断才派 Agent |
| **为「更仔细」而多派一个实例** | 先查预算表；超预算降级并留痕，不增派 |
| Workflow 理解业务后自行合并冲突 | 检测并派该阶段既有整合角色，必要时交人 |
| Subagent 直接调用其他 Subagent 或 Workflow | 只返回问题和产物，由所属 Workflow 路由 |
| 以「并行」为名提前执行下游 | 并行仅限同阶段独立任务，严格检查依赖 |
| A5 复用 A3 的检索结果 / 把机械 C 规则当专业评审 | A5 独立检索 ≥10 次；机械校验与语义评审分别留痕 |

## 10. 索引

| 需要 | 读 |
| --- | --- |
| 11 个事实源 + 7 份视图、目录结构、bundle/版本、追溯链、ART-05/ART-01/ART-00 字段 | `references/artifact-protocol.md` |
| 每次派发必须齐全的 13 项上下文、并行写范围、STAGE_SCHEMA | `references/context-assembly.md` |
| 门禁阻断项/前置（G1 11 条 / G2 9 条 / G3 10 条）、C 规则执行时机、证据模型、增量重跑、BLOCKED/TERMINATED | `references/gates-and-checks.md` |
| 文档写作与产物模板 | `.cac/skills/cac-doc-writing/SKILL.md` |
| 检索阶梯、证据八型（含 `contract_declared`）、A3 十步五维度、外部 actor、数据契约、敏感性、未建模 | `.cac/skills/cac-evidence-retrieval/SKILL.md` |
| A5 恒单实例八层评审、`ac_verification[]`、修订指令 | `.cac/skills/cac-design-review/SKILL.md` |
| 项目通用代码技能槽位与加载纪律（`project-*`） | `.cac/skills/project-index/SKILL.md` |
| 配置根与 CLI 用法 | `.cac/cac-config.yaml`、`.cac/lib/verify.mjs --list-checks` |
| 操作入口（仅主线程 A0，模型不可自行调用） | `cac-start` / `cac-run` / `cac-gate` / `cac-status` / `cac-rerun` / `cac-batch` |
