---
name: cac-workflow
description: AWF（V5）工作流的状态机、产物协议、C01–C20 规则、门禁与上下文装配规则。加载任何 cac-* 操作技能或向 A1–A5 子代理派发任务前必须先读取，用于判断当前状态、允许的下一步、产物字段与校验规则。
---

# AWF Workflow（V5）

**读者与使用时机**：每个 `cac-*` 操作技能执行前、每个子代理派发前。先读本文建立全局视图，再按末节索引进入对应 reference。

设计依据：`Agent技术方案设计-DS-V5.md`。本技能是它在运行时的规则投影，**不复写第二份定义**：状态集、C 规则、产物路径的唯一事实源是 `.cac/lib/constants.mjs`。

## 1. 这个工作流解决什么

把「需求获取 → 澄清 → 影响 → 设计 → 评审」变成可校验的工程流程，而不是一次性长文生成。核心是四件事：

1. **状态明确**：任何时刻只有一个合法状态（17 个），下一步由状态决定，不由模型发挥。
2. **产物结构化**：YAML 管机器校验与追溯，Markdown 管阅读；同 bundle 同版本。
3. **证据可追溯**：每条结论能指回 `file:line`、图谱节点、运行时记录或人的确认；缺证据写 `evidence_gap`。
4. **人裁范围可配置**：`run_mode` 决定「是否进门禁」，`change_tier` 决定「分析做多深」，两者正交。

## 2. 三个责任层（不是同一职责的三种叫法）

| 责任层 | 负责 | 不负责 |
| --- | --- | --- |
| **Main Agent（A0）** | 用户沟通、Workflow 启动与恢复、需求澄清协同、异常协调、最终交付 | 代替 A1–A5 做专业分析；决定子代理内部步骤；在 Workflow 内并发调度；替人审批 |
| **Workflow（WF1/WF2）** | 阶段调度、Subagent 并行、阶段依赖、结果收集、机械质量检查、返工循环 | 专业推理；解释业务规则；判断影响是否真实；选择技术方案；作出人工审批决定 |
| **专业 Subagent（A1–A5）** | 在限定上下文和目录内完成专业任务，给出产物、证据、问题和结构化摘要 | 决定全局流程；调用其他 Subagent；跨阶段派工；修改流程状态或审批记录 |

> **边界判准**：A0 的「需求澄清」是组织问答并取得人的明确结论，不是代替 A2 编写专业需求包；Workflow 的「质量检查」是字段、引用、版本、状态和目录等机械校验，不是代替 A5 做语义评审；Subagent 的 `next` 只是建议。

## 3. 四层状态（不得混用）

| 层 | 字段 | 取值 | 写入者 |
| --- | --- | --- | --- |
| 架构状态 | `workflow-manifest.yaml.orchestration` | `INIT` / `WF1_RUNNING` / `WF1_WAITING_HUMAN` / `WF2_RUNNING` / `WF2_WAITING_HUMAN` / `RETURN_TO_WF1` / `DELIVERY_READY` / `COMPLETED` / `BLOCKED` | A0 通过操作技能 |
| 流程状态 | `workflow-manifest.yaml.status` | 17 状态 | **只有 A0 通过操作技能写入；Workflow 只提议迁移** |
| 产物状态 | `artifact.status` | `draft` / `final` / `STALE` / `SUPERSEDED` | 专业 Subagent 产出，适配器核验与登记 |
| 评审结论 | `review-report.yaml.conclusion` | `PASS` / `CONDITIONAL_PASS` / `FAIL` | A5，不能替代 G3 人工审批 |

`DRAFT` / `FINAL` 是**运行模式**（`run_mode`），不是产物状态。架构状态表达双 Workflow 归属；17 状态是底层实现的事实源，两者按 §2.7 映射，**不得各自独立流转**。

## 4. 17 状态（全部可达、全部有出口）

| # | 状态 | 归属 | 含义与退出条件 |
| --- | --- | --- | --- |
| 1 | `CREATED` | A0 | US 已登记；基线、工作树与 L0/L1 校验通过后到 `BASELINE_CONFIRMED`，失败到 `BLOCKED` |
| 2 | `BASELINE_CONFIRMED` | WF1 | 基线已登记；启动 A1 后到 `A1_RUNNING` |
| 3 | `A1_RUNNING` | WF1 | 获取 US 与范围归属；C13/C14 通过到 `A2_RUNNING`，阻断缺口到 `BLOCKED` |
| 4 | `A2_RUNNING` | WF1 | 澄清与结构化；C01/C02 通过后按模式到 `WAITING_G1` 或 `A3_RUNNING`，范围错误回 `A1_RUNNING` |
| 5 | `WAITING_G1` | A0 / WF1 暂停 | 等 G1 决定；通过并由 A2 落回答复、校验后，由 A0 启动 WF2 到 `A3_RUNNING` |
| 6 | `A3_RUNNING` | WF2 | 影响分析；到 `WAITING_RUNTIME_EVIDENCE`、`WAITING_G2` 或 `A4_RUNNING`（draft） |
| 7 | `WAITING_RUNTIME_EVIDENCE` | A0 / WF2 暂停 | 等运行时通道或人工补证；恢复到 `A3_RUNNING` |
| 8 | `WAITING_G2` | A0 / WF2 暂停 | 等 G2 决定；通过到 `A4_RUNNING`，退回到 `A3_RUNNING` |
| 9 | `A4_RUNNING` | WF2 | 技术设计、专项整合与机械校验；通过到 `A5_RUNNING` |
| 10 | `A5_RUNNING` | WF2 | 独立评审；到 `WAITING_G3`、`CONDITIONAL_RESOLUTION`、`DESIGN_REVISION` 或 draft 的 `COMPLETED_AUTO` |
| 11 | `CONDITIONAL_RESOLUTION` | A0 / WF2 暂停 | 等条件逐项关闭并重新评审 |
| 12 | `DESIGN_REVISION` | WF2；跨域经 A0 | 按 ART-52 定向返工；需求问题由 A0 交回 WF1 |
| 13 | `WAITING_DEPENDENCY` | 当前 Workflow 暂停 | 等上游 US 或冲突裁决 |
| 14 | `WAITING_G3` | A0 / WF2 暂停 | 等交付确认；通过到 `COMPLETED` |
| 15 | `COMPLETED_AUTO` | A0 | draft 非正式完成、**禁交付**；只有人显式升级模式才到 `WAITING_G1` 补审 |
| 16 | `COMPLETED` | A0 | 正式完成并冻结；重开必须判定失效范围和重开门禁 |
| 17 | `BLOCKED` | A0 | 等人工解除；记录恢复 Workflow、恢复点、解决人和理由 |

### 状态迁移七条规则

1. **只有 A0 通过操作技能能改全局 `status` 与 `orchestration`**。Workflow 只提交迁移建议，专业 Subagent 只写产物文件。
2. **每次迁移写 `ART-03` 的 `transitions[]`**：`{at, from, to, run_id, reason, operator, checks[]}`。人工决定必须同时写 `approvals`。
3. **守卫不满足不得迁移**，保持原状态并记 `failed_transition{from,to,reason}`，不允许「先过去再补」。
4. **迁移请求带 `run_id` 与输入版本**；过期运行返回的结果不得覆盖新运行或人工决定。
5. **同状态可重复进入**，但只有内容实际变化才递增产物版本。
6. **迁移前重跑适用的 C 规则**，不复用上一次的 `checks[]`。
7. **跨 Workflow 必须经过 A0**，跨阶段返工必须带修订指令；A1–A5 不能自行跳转。

## 5. C01–C20 规则

| ID | 规则 | 强度 | 时点 |
| --- | --- | --- | --- |
| C01 | 每条非 `rejected` 规则都被某个 `acceptance_criteria[].rule_ids` 覆盖 | A | pre_gate |
| C02 | 不存在「`inferred` + `confirmation_required=true` + `confirmed`」 | A | pre_gate |
| C03 | 每个 `mandatory` 触点的 `rule_refs`/`acceptance_refs` 至少一个指向存在的 A2 条目 | A | pre_gate |
| C04 | 存在 BLOCKER/HIGH 时 G2 已完成（draft 除外） | A | **post_gate** |
| C05 | 每个 mandatory 触点都出现在某个 `designs[].impact_refs` **且** 某个 `file_changes[].impact_refs` | A | pre_gate |
| C06 | 每个 DESIGN 至少被一个 ADR 覆盖；`migration.required=true` 时必须存在 ADR | A | pre_gate |
| C07 | 存在契约类触点时 `compatibility.required=true`、`strategy` 非空、`contracts[]` 覆盖 | A | pre_gate |
| C08 | A5 结论非 `FAIL` 且无 `status=open` 的 `blocking` 问题 | A | pre_gate |
| C09 | A2–A5 的 `*_ref` 与当前上游版本一致 | A | pre_gate |
| C10 | 关键人工修改后对应门禁已重新确认，且 `decided_at` 晚于修改时间 | A | **post_gate** |
| C11 | 每个 DESIGN 的 impact 引用有效且可回溯到规则；每个文件变更都挂 DESIGN 与 IMPACT | A | pre_gate |
| C12 | 所有产物 `baseline_id` 一致；`final` 下基线有效 | A | pre_gate |
| C13 | 每个内容块有 `scope`；`frontend`/`out_of_scope` 在 `excluded[]` 给理由；图内后端信号已单独成块 | B | pre_gate |
| C14 | `source` 含 `source_url`/`fetched_at`/`content_hash` 且快照存在；附件与图片解析状态合规 | A | pre_gate |
| C15 | 适用当前阶段的检查项全部有结论；`not_applicable` 均有理由 | A | pre_gate |
| C16 | 批次模式下触点重叠的 US 均已在 `ART-04` 登记 | A | pre_gate |
| C17 | 覆盖矩阵每一行可复算；`status=Missing` 必须有 `note` | A | pre_gate |
| C18 | 双产物一致：`version` 相等、`source_hash == source.content_hash`、`artifact.id` 相等 | A | pre_gate |
| C19 | 引用文档 `status=ACTIVE`；`applicable_modules` 与本 US 模块交集非空 | A | pre_gate |
| C20 | 迁移与回滚成对；不可逆 DDL 需人工签署 `risk_acceptance` | B | pre_gate |

**C01–C16 沿用仓库既有编号与语义**（不得改义，改义会造成同一编号两套含义）；C17–C20 是 V5 新增，编号接续。

### 三条执行纪律

1. **不得默认通过**。脚本做不到就转人工，人工不给结论就停在原地。
2. **不得用「看起来没问题」代替判定**。判断不了就写「无法判定」，不要写 PASS。
3. **空集通过要标记** `vacuous: true`，避免「没有检查」被误读为「检查通过」。

**执行者**：WF1/WF2 的确定性校验适配器执行 A/B 强度规则；**专业自检不能替代独立校验**（A1–A5 可以在产物里写 `self_check`，但只有适配器的结果计入机械 C 规则）；C 强度由门禁审批人给结论。

## 6. 九条核心原则（规则解释分歧时以此为准）

| # | 原则 | 含义 | 反例 |
| --- | --- | --- | --- |
| P1 | **需求真实性** | 需求只能来自 US 原文、明确规范或人工确认；代码现状不是需求 | 因为「现有实现就是这样」就把它写成规则 |
| P2 | **证据优先** | 每个影响判断都指向可复核的位置；无证据写 `evidence_gap` | 「看了下没有别的地方调用」 |
| P3 | **存量行为保护** | 改动不得无意改变既有行为；行为变化必须显式声明 | 顺手把默认值改了 |
| P4 | **决策可解释** | 每个关键选择有 ADR，含被否决的选项与否决理由 | 只写「采用方案 A」 |
| P5 | **审查独立性** | 评审者自己检索、自己取证，不复用被评审者的结论 | A5 直接引用 A3 的 EVIDENCE |
| P6 | **人工最终决策** | 门禁、豁免、接受缺口都只能由人做 | A0 或子代理代写 `APPROVED` |
| P7 | **全流程可追溯** | 从 US 块到文件变更的链路可查；版本不覆盖 | 直接改上一版文件 |
| P8 | **自动化不等于无门禁** | 能自动判定的自动判，不能的转人工 | 「都自动跑了就不用人看了」 |
| P9 | **机器可判定的事不交给 LLM** | 存在性、包含、相等、闭合一律脚本判定 | 让模型「感觉一下覆盖够不够」 |

**原则冲突处理**：P2（证据）与 P7（可追溯）冲突时以 P2 为准——有位置但追溯不上的证据，比没有证据更危险，因为它看起来可信。

## 7. 四条铁律

1. **没有证据不许说「没影响」**（写 `evidence_gap`）。
2. **人没明确决定不算通过**（A0 只记录真实审批，不能代批）。
3. **图里的接口字段不许丢**（C13）。
4. **专业结论、机械校验、人工批准三者不可互相替代。**

## 8. 五个最容易出错的地方

- A0 顺手写规则/设计 → 转交对应专业 Subagent。
- Workflow 合并语义冲突 → 只检测和收集，交同角色汇总实例。
- 图片整图判前端 → 图内后端信号必须单独成块。
- 把代码现状写成需求 → `existing` 只能配 `behavior_change: NO`。
- A5 复用 A3 的检索 → 必须自己检索 ≥10 次。

## 9. 十条反模式（禁止）

| 反模式 | 后果 |
| --- | --- |
| A0 亲自补写规则、影响、设计或评审 | 专业责任消失，交付变成主 Agent 的一次性生成 |
| A0 代替 A2 向人作专业结论 | 口头答复取代结构化需求，推断被静默确认 |
| A0 在对话里临时编排多个专业 Agent | 形成第三套隐式流程，依赖和返工不可审计 |
| Workflow 理解业务后自行合并冲突 | 编排层变成专业推理层，错误不可追责 |
| Subagent 直接调用其他 Subagent 或 Workflow | 全局路径失控，可能跳过门禁 |
| 以「并行」为名提前执行下游 | 消费未冻结输入，产生大量 STALE 产物 |
| A5 复用 A3 的检索结果 | 共同盲区 |
| 把机械 C 规则当专业评审 | 文件齐全但方案可能错误 |
| 把 Markdown 当唯一产物 | 无法机器校验 |
| 子代理改别的阶段文件或全局状态 | 版本与责任混乱，可能自我放行 |
| A0 默认同意或自动关闭人工问题 | 人工门禁失效 |

## 10. 索引

| 需要 | 读 |
| --- | --- |
| 产物字段、bundle/版本、双产物纪律、目录结构 | `references/artifact-protocol.md` |
| 每次派发必须齐全的 12 项上下文 | `references/context-assembly.md` |
| 门禁阻断项、C 规则执行时机、RSK 风险表、证据模型 | `references/gates-and-checks.md` |
| 文档写作与产物模板 | `.cac/skills/cac-doc-writing/SKILL.md` |
| 检索阶梯与证据类型 | `.cac/skills/cac-evidence-retrieval/SKILL.md` |
| 八层评审与修订指令 | `.cac/skills/cac-design-review/SKILL.md` |
| 操作入口（仅 A0） | `cac-start` / `cac-run` / `cac-gate` / `cac-status` / `cac-rerun` / `cac-batch` |
