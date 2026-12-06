# 门禁与一致性检查

**读者与使用时机**：`/etp-awf-gate` 的展示与写入逻辑、`etp-awf-controller` 的 C 规则判定、A4/A5 的自检与独立复算。门禁结论只能由人在对话中给出；本文件规定「判什么、怎么判、不符合怎么办」。

C 规则的**唯一事实源**是 `orchestration-rules.md` §8 指向的规则清单与本文 §4 表；三处（本文、`awf.js` 的 `STAGES[].checks`、命令文档）必须一致，由一致性测试断言。

## 0. 验证模式是门禁的前置维度

`verify_mode ∈ {quick, iterative, final}` 是 `/etp-awf-start` 的必填参数，与 `change_tier`（T0/T1/T2）**正交**，只能升级不能降级。

| 维度 | `quick` | `iterative`（默认） | `final` |
| --- | --- | --- | --- |
| 人的介入 | 无 | 仅核心要素 CE-01…CE-09 | 全部模糊要素 AE-01…AE-09 |
| 门禁 | 不停，写 `approval_status: AUTO_SKIPPED` | 停，只审核心要素清单 | 停，全审 + 逐条裁 AE |
| 产物状态 | 全部 `DRAFT` | `VALID` | `VALID`，G3 后写 `frozen_at` |
| 可交付 | **否**（硬性） | 是 | 是 |
| 终止状态 | `COMPLETED_AUTO` | `COMPLETED` | `COMPLETED` |

`AUTO_SKIPPED` 只表示「未评审」。它不得被读作、写成或展示为「通过」，也不得作为交付依据；`iterative`/`final` 下出现 `AUTO_SKIPPED` 即 C 规则失败。

## 1. G1 需求确认

审批对象：ART-10（来源包）、ART-11（后端范围）、ART-20（结构化需求）、ART-22（决策记录）。审批人：研发/需求负责人；范围与验收标准需产品参与。

阻断项（任一存在则不能通过）：

1. 非 rejected 规则缺少 `source.type` 或 `source.reference`。
2. 非 rejected 规则没有对应 AC。
3. `source.type=inferred` 且 `confirmation_required=true` 的规则仍为 `confirmed`。
4. `open_questions` 中存在 `blocking=true` 且未裁决。
5. 针对需确认规则的 `DEC` 仍为 `pending`。
6. `in_scope` 为空，或 `out_of_scope` 未明确。
7. 存在未处理的 `conflicts[]`。
8. ART-10 中存在 `scope=unknown` 的内容块，或 `excluded[]` 无理由。
9. A2 输出的 `scope_error` 未关闭（后端范围判断与 ART-11 不一致）。
10. ART-10 的 `gaps[]` 未逐条处理，且缺口影响后端范围判断。
11. `boundary_notes[]` 缺失或与 L0/L1 的 ETP 边界声明冲突（跨子产品部分未列）。

**按模式分支的评审范围**：

| 模式 | 行为 |
| --- | --- |
| `quick` | 不停；A0 写 `approvals.G1: {status: AUTO_SKIPPED, mode: quick, reason: "verify_mode=quick，未评审"}`，并把未闭合的 CE-06、AE-01、AE-02、AE-05 逐条写入 ART-49 |
| `iterative` | 停；**只**把 CE-06（存量行为被改变）、AE-01（推断规则）、AE-02（未裁决待定）、AE-05（术语/口径歧义）列为阻断项；其余问题只记录、不阻断 |
| `final` | 停；上面 11 条全部阻断，且 AE-01…AE-09 逐条裁决，不允许 `deferred` |

通过时必须提供决策：每条 pending DEC 选择 option，写入 `decision-log.yaml`，并把对应规则改为 `decision_status: confirmed`、`source.type: human`、`confirmation_required: false`，生成 A2 新版本。

`PARTIALLY_APPROVED`：仅允许非阻断项待定，必须列出待定清单（条目、责任人、期限）；阻断项仍适用。

## 2. G2 高风险影响确认

审批对象：ART-30、ART-31、ART-32、`risk_summary`、`in_flight_conflicts[]`。审批人：研发负责人。

阻断项：

1. 任意 `IMPACT.risk=BLOCKER` 未经人工确认或未给出处置。
2. `risk∈{BLOCKER,HIGH}` 且 `evidence_gap` 非 null，既未补证也未在 `accepted_gaps` 中显式接受。
3. `impact_type=mandatory` 的触点没有 `evidence[]`。
4. `evidence_gaps[]` 中 `severity∈{BLOCKER,HIGH}` 的缺口未处理。
5. `risk` 与风险规则表不一致（C19 失败）。
6. 该启用运行时通道的触点，`runtime_channels` 未登记或未写 `evidence_gap`。

确认内容：数据写路径、权限、多租户、对外 API/MQ 契约、存量行为变化、特殊租户、无法静态确认的调用链。

**按模式分支**：

| 模式 | 行为 |
| --- | --- |
| `quick` | 不停，记 `AUTO_SKIPPED`；命中 `BLOCKER` 的触点连同未闭合 CE 写入 ART-49 |
| `iterative` | 停；只把 `BLOCKER` 与 CE-01…CE-05、CE-07 列阻断项 |
| `final` | 停；上面 6 条全阻断 + `open_confirmations[]` 逐条关闭 |

同一张表、同一契约（`overlap_type ∈ table|api|mq|report_schema|permission|tenant_rule`）被多个 US 修改时，G2 必须**合并评审**（`resolution: merge_gate`）。

## 3. G3 技术设计审批

审批对象：ART-40/41/42/43/44/45/46/47/48、ART-50/51、D/I/S 检查项结论。审批人：技术负责人/架构师/相关研发。

前置条件（全部满足）：

- A5 结论为 `PASS`，或 `CONDITIONAL_PASS` 且所有 `conditions[].status=closed`（否则停在 `CONDITIONAL_RESOLUTION`，不得进 G3）。
- 不存在 `status=open` 的阻断问题。
- G1、G2 均为 `APPROVED` 或 `PARTIALLY_APPROVED`（`quick` 下为 `AUTO_SKIPPED`，且该 US 本来就不交付）。
- C01、C02、C03、C05、C06、C07、C08、C11、C15、C17、C19、C20、C21、C22、C24 通过。
- 发布顺序、灰度、应用回滚、数据回滚均有内容；ART-45 存在时有 `rollback.sql` 或显式「不可回滚 + 人工预案」。
- 无 `STALE` 产物。
- 批次模式下 ART-04 的 `conflict_registry` 全部 `closed`。

**按模式分支**：

| 模式 | 行为 |
| --- | --- |
| `quick` | 不进入 G3；`A5 PASS` → `COMPLETED_AUTO`，产物标 `DRAFT` 且禁交付 |
| `iterative` | 停；审核心要素（CE 全类）+ `decision-log.yaml` 的 `deferred[]` 一次性确认 |
| `final` | 停；上面全部前置条件 + AE-01…AE-09 逐条关闭 + `framework_deviations[].waiver_ref` 齐备 |

通过后：全部 bundle 置 `VALID`（`final` 下可冻结），写 `frozen_at`，输出交付摘要。

## 4. 一致性规则 C01–C24

执行者统一为 **A0 controller**（确定性字段比对 + 引用图遍历），不采信 A4/A5 的自述结论。每行给「判定、失败含义、`quick`/`iterative`/`final` 是否强制」。

| ID | 判定 | 失败含义 | quick | iterative | final |
| --- | --- | --- | --- | --- | --- |
| C01 | 每条非 rejected 规则都被某个 `acceptance_criteria[].rule_ids` 覆盖 | 需求无法验收 | 强制 | 强制 | 强制 |
| C02 | 不存在「inferred + confirmation_required=true + confirmed」；推断转 confirmed 必须有 DEC 或 human 来源 | 推断被当成需求 | 强制 | 强制 | 强制 |
| C03 | 每个 `impact_type=mandatory` 的 `rule_refs` 或 `acceptance_refs` 至少一个指向存在的 A2 条目 | 触点无需求依据 | 强制 | 强制 | 强制 |
| C04 | 存在 BLOCKER/HIGH 时对应门禁已完成；`quick` 下 `approval_status` 必须为 `AUTO_SKIPPED` 且对应条目已写入 ART-49 | 高风险未确认 | 记入 omissions | 强制（核心要素） | 强制 |
| C05 | 每个 mandatory 触点都出现在某个 `designs[].impact_refs` | 必改项无设计 | 强制 | 强制 | 强制 |
| C06 | 每个 `DESIGN` 至少被一个 ADR 的 `references[]` 覆盖；有迁移时必须存在 ADR | 决策不可解释 | 记入 omissions | 强制 | 强制 |
| C07 | 存在契约类触点（Controller/API/Listener/Producer/Consumer/MQ）时，`compatibility.required=true`、`strategy` 非空、`contracts[]` 覆盖这些触点 | 契约无兼容策略 | 强制 | 强制 | 强制 |
| C08 | A5 结论非 FAIL，且无 `open` 阻断问题 | 评审未通过 | 强制 | 强制 | 强制 |
| C09 | A2–A5 的 `*_ref` 与当前上游版本一致；纯文字修改可豁免 | 版本串味 | 强制 | 强制 | 强制 |
| C10 | 关键人工修改后，对应门禁已重新确认（时间晚于修改） | 人工改动未复核 | 不适用 | 强制 | 强制 |
| C11 | 每个 DESIGN 的 impact 引用有效且能回溯到规则；每个文件变更都挂 DESIGN 与 IMPACT | 无依据设计 | 强制 | 强制 | 强制 |
| C12 | 所有产物 `baseline_id` 一致；`worktree.head_commit == base_commit`；`knowledge_graph` 在 `lag_policy` 内；L0/L1 与 capability catalog 的 `content_hash` 与磁盘一致且为 ACTIVE 项 | 基线失效 | 强制 | 强制 | 强制 |
| C13 | ART-10 每块有 `scope`；`frontend`/`out_of_scope` 有理由；图片独有信息（接口/字段/枚举/错误码）单独成块，不得因整图是原型就整体归前端 | 内容被静默丢弃 | 强制 | 强制 | 强制 |
| C14 | ART-10 的 `source` 含 `source_url`/`fetched_at`/`content_hash`；assets 存在；`type=image` 的 `parse_status ∈ parsed/partial/unreadable/unsupported` 并带 `text`/`description`/`confidence`，非 `parsed` 时 `missing_parts` 非空并有对应 `gap` | 来源不可追溯 | 强制 | 强制 | 强制 |
| C15 | 适用于当前阶段的检查项（`S`/`D`/`I`）全部有结论，`not_applicable` 有理由；检索预算已写进 `retrieval_stats`/`independent_verification` | 检查项漏执行 | 部分（必做项） | 强制 | 强制 |
| C16 | 批次模式下触点重叠的 US 均在 ART-04 `conflict_registry` 登记并处理 | 跨 US 冲突未登记 | 强制 | 强制 | 强制 |
| C17 | 核心要素 CE-01…CE-09 在 `iterative`/`final` 下全部闭合（有处置记录且非 `pending`） | 核心风险未闭合 | 不适用 | 强制 | 强制 |
| C18 | `quick` 下 ART-49 存在，且每条未闭合的 CE/AE 都有 `reason`、`impact_if_wrong`、`suggested_owner` | 快速模式隐患未披露 | 强制 | 不适用 | 不适用 |
| C19 | `risk` 等级与风险规则表一致；`risk_rule_hits[]` 非空时等级不得低于命中项；`BLOCKER` 不得被标为已接受 | 风险被判轻 | 强制 | 强制 | 强制 |
| C20 | ART-47/48 的接口/topic 清单与 ART-40 `contracts[]` 一致；ART-45 存在时必须有 `rollback.sql`（或显式不可回滚声明） | 契约文档与设计不符 / 无法回滚 | 强制（若产出） | 强制 | 强制 |
| C21 | 覆盖矩阵每行可复算：`ref_id` 在上游存在、`design_id` 在 `designs[]` 存在、`section` 能在 ART-41 定位、`status=Missing` 必须有 `note` | 覆盖矩阵自说自话 | 强制 | 强制 | 强制 |
| C22 | 双产物一致：`artifact.id`、`artifact.version`、`source_hash` 三字段相等（不比较文件字节） | YAML 与 Markdown 漂移 | 强制 | 强制 | 强制 |
| C23 | 被引用的文档 `status=ACTIVE` 且 `applicable_modules` 与本 US 模块有交集 | 引用已废弃或无关规范 | 强制 | 强制 | 强制 |
| C24 | 迁移与回滚成对；不可逆 DDL（`DROP TABLE`/`DROP COLUMN`/`TRUNCATE`/改列类型）必须有 `risk_acceptance.signed_by` | 上线后无法回退 | 强制 | 强制 | 强制 |

判定纪律：

- 每条规则写入 `00-workflow/workflow-report.md`：`{id, passed, evidence, note}`；子代理可自查，但不能替代 A0 结论。
- 脚本无法机械判定的条目转人工，**不得默认通过**。
- 任一强制项 `fail` 即不推进状态；`quick` 下标「记入 omissions」的项不阻断，但必须有 ART-49 对应条目，否则 C18 失败。

## 5. 核心要素 CE-01…CE-09

命中任一即「核心」。判定是字段组合，不由模型判断「什么算重要」。

| ID | 要素 | 判定条件（字段级） | 为何是核心 |
| --- | --- | --- | --- |
| CE-01 | 资金/计费口径 | 触点或规则命中 `S03`，或涉及金额字段计算 | 算错直接产生资损与对账差异 |
| CE-02 | 权限与鉴权 | 命中 `S02`，或新增/变更权限点 | 越权是安全事件 |
| CE-03 | 多租户隔离边界 | 命中 `S01`，或新增跨租户查询 | 数据串租户不可逆 |
| CE-04 | 对外契约不兼容变更 | 命中 `S04`/`S05` 且 `compatibility.required=true` 且策略为空或不兼容 | 破坏上下游 |
| CE-05 | 数据结构变更且无回滚 | 命中 `S06` 且 `migration.rollback` 为空 | 生产事故无法回退 |
| CE-06 | 存量行为被改变 | ART-30 中存在 `behavior_change=true` 且无兼容策略 | 静默破坏老客户 |
| CE-07 | 必改触点缺证据 | `impact_type=mandatory` 且证据为空或全部 `needs_runtime_confirm` | 影响范围不可信 |
| CE-08 | 平台封装被绕过 | `framework_deviations[]` 非空且无 `waiver_ref` | 绕过 Jalor/HIS 会引发系统性故障 |
| CE-09 | 报表/申报数据口径 | 涉及申报表样、同期资料、国别报告字段 | 监管口径错误代价极高 |

## 6. 模糊要素 AE-01…AE-09

| ID | 要素 | 判定条件 |
| --- | --- | --- |
| AE-01 | 推断规则 | `source.type=inferred` 且 `confirmation_required=true` |
| AE-02 | 未裁决待定问题 | `open_questions[].blocking=true` 且 `decision_status=pending` |
| AE-03 | 低置信结论 | `confidence=LOW` 且不是 `heuristic` 唯一支撑 |
| AE-04 | 契约兼容策略未选 | `contracts[]` 中存在两种以上可行策略且未记 ADR |
| AE-05 | 术语/口径歧义 | 术语表无对应条目，或 US 用词与术语表冲突 |
| AE-06 | 数据迁移方案可选 | 存在多条可行迁移路径且未记 ADR |
| AE-07 | 运行时不可确认 | 存在 `needs_runtime_confirm` 且未关闭 |
| AE-08 | 设计偏差未获批 | `framework_deviations[]` 存在但 `waiver_ref` 为空 |
| AE-09 | 边界需求 | 规则落在产品边界上（是否属于 ETP 与相邻子产品的分界） |

## 7. 三种模式对要素的处置（确定性，不由模型选择）

| 要素类别 | `quick` | `iterative` | `final` |
| --- | --- | --- | --- |
| 核心要素 CE-01…CE-09 | 不阻断，逐条写入 ART-49，结论页顶部标 `RISK_UNREVIEWED`（命中 CE-01/02/03 时标 `HIGH_RISK_UNREVIEWED`） | **阻断**，必须由对应门禁确认（C17） | 阻断，且必须给处置（修复 / 豁免 / 接受） |
| 模糊要素 AE-01…AE-09 | 不阻断，写入 ART-49 | 不阻断，但必须进 `decision-log.yaml` 的 `deferred[]`，由 G3 一次性确认 | **全部阻断**，逐条裁决，不允许 `deferred` |
| 其它（无 CE/AE 命中） | 自动过 | 自动过 | 自动过 |

模式只影响「谁裁」，不改变检查深度：`quick` 下 C12/C13/C14/C03/C05/C18 仍强制（结构完整性）。

## 8. 检查项索引（详细口径见对应技能，本文件不复制全文）

三张专项表的具体判定标准、正反例与阈值由各自技能维护；AWF 只要求「逐条有结论、`not_applicable` 有理由」（C15）并保证编号唯一。

**S01–S15 SaaS 专项**（口径见 `etp-legacy-saas-analysis` 的 `saas-checklist.md`）：

| 区间 | 检查项 |
| --- | --- |
| S01–S03 | 多租户隔离边界 / 权限与鉴权点 / 资金与计费计算 |
| S04–S07 | 对外 API 契约 / MQ 契约与顺序性 / DB Schema 与批量数据 / 缓存键与失效 |
| S08–S11 | 特殊租户与兼容开关 / 配置中心与条件装配 / 定时任务与异步幂等 / 反射与动态 SQL 盲区 |
| S12–S15 | 框架封装与事务边界 / 存量行为兼容逐条覆盖 / 迁移与回滚可执行 / 可观测性与灰度 |

**D01–D12 数据设计**（口径见 `etp-data-schema-design` 的 `references/60-checkpoints-d01-d12.md`，风险联动见 `Agent技术方案设计-最终版-V1.md` §8.1 的 D 表）：D01 命名规范、D02 主键与唯一约束、D03 租户与主体维度、D04 金额与精度、D05 时间语义、D06 已申报数据不可变、D07 索引合理性、D08 脚本可执行性、D09 迁移与回滚、D10 数据兼容、D11 DML 禁止项、D12 审计字段。

**I01–I12 接口与 MQ**（口径见 `etp-api-mq-design` 的 `references/50-checkpoints-i01-i12.md`，风险联动见 `Agent技术方案设计-最终版-V1.md` §8.2 的 I 表）：I01 命名与路径规范、I02 鉴权与权限点、I03 租户与主体传递、I04 向后兼容策略、I05 错误码、I06 幂等、I07 MQ 版本与顺序、I08 消费方清单完整、I09 重试与死信、I10 事务与一致性、I11 文档可用性（没参与设计的开发能否直接联调）、I12 平台封装复用。

执行分工（三张表统一）：**A4** 自检写入 ART-40 `check_results[]`；**A5** 不读 A4 结论、独立复算后比对差异；**controller** 对机械可判项做二次校验（如 D01 命名正则、D08 脚本可执行性、D09 是否有 rollback、D11 是否有无 WHERE 的写、I02 权限点是否存在于权限清单、I11 字段表是否完整）。

## 9. 审批记录格式

```yaml
approvals:
  G2:
    status: APPROVED                    # APPROVED | PARTIALLY_APPROVED | REJECTED | NOT_STARTED | AUTO_SKIPPED
    mode: iterative                     # quick | iterative | final
    approver: 张工                      # 真实姓名，AUTO_SKIPPED 时为 null
    decided_at: 2026-12-05T14:20:00+08:00
    notes: 关联交易金额计算口径已与产品确认；迁移脚本 DBA 已复核
    elements_reviewed: [CE-01, CE-04, CE-07]   # 本次实际裁决的要素
    decisions: {DEC-003: option_b}
    accepted_gaps: [IMPACT-011]
    rejected_to: null
```

字段约束：

- `status` 五值：`AUTO_SKIPPED` **只允许**在 `mode: quick` 下出现，且 `reason` 必填（写清触发该标记的规则）；`iterative`/`final` 下出现即判 C 规则失败。
- `elements_reviewed[]` 必须与本次实际展示并裁决的要素一致；`iterative` 下缺少核心要素会被 C17 判 `fail`。
- `approver` 必须是用户在对话中给出的真实姓名；`AUTO_SKIPPED` 时写 `null` 并在 `notes` 说明未评审。

**禁止事项**：替用户填写 `approver`、把「未回复」记为通过、用「默认同意」推进、把 `AUTO_SKIPPED` 说成已通过、在 `final` 下写入 `AUTO_SKIPPED`。

## 10. 条件关闭

`CONDITIONAL_PASS` 的条件写入 `review.conditions[]`，状态 `open`，此时状态必须是 `CONDITIONAL_RESOLUTION`（不是直接进 `WAITING_G3`）。关闭条件必须：由用户确认 → 更新 `conditions[].status=closed` 与 `closed_at`、`note` → 生成 A5 新版本 → 重跑 C08。存在 `open` 条件时 controller 拒绝进入 G3；条件未关闭而尝试进 G3 属流程违规，记入 `workflow-report.md`。

## 11. DoD（`final` 交付标准）

| 项 | 通过条件 | 判定者 |
| --- | --- | --- |
| 知识层 | L0/L1 存在且哈希与基线一致（C12） | controller |
| 基线 | 工作树存在、`head_commit == base_commit` | controller |
| 需求完整性 / 准确性 / 追溯 | C01 / C02 + AE-01/AE-02 裁决 / 来源引用齐备 | controller + G1 |
| 影响完整性 | C03 通过，mandatory 有非 `needs_runtime_confirm` 证据 | controller |
| 风险管理 | `BLOCKER` 已修复、`HIGH` 已处置、C19 通过 | controller + G2 |
| 设计完整性 / 技术决策 | C05 / C11、C06 通过 | controller |
| 数据设计 | D01–D12 全通过；ART-45 可执行且有回滚 | controller + A5 + DBA |
| 契约设计 | I01–I12 全通过；ART-47/48 达「可直接联调」标准 | controller + A5 |
| 兼容性 / 平台合规 | C07、C20 通过；无未获 waiver 的 `framework_deviations[]` | controller + G3 |
| 检查项覆盖 | C15 通过（S/D/I 三类全有结论） | controller |
| 跨 US 一致 | C16 通过，`conflict_registry` 全部 `closed` | controller |
| 评审 | C08 通过；A5 独立检索预算达标 | controller |
| 要素闭合 | C17 通过 | controller |
| 人工审批 | G1/G2/G3 完整，`AUTO_SKIPPED` 不得出现在 `final` | A0 |
| 版本一致性 | C09/C12 通过，无 `STALE` | controller |
| 可追溯性 | C11 通过 + 覆盖矩阵（ART-43）可复算 | controller |
