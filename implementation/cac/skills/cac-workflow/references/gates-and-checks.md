# 门禁、C 规则执行与证据模型（V6）

> **唯一事实源**：`.cac/lib/constants.mjs` 的 `CHECKS` / `RSK_RULES` / `G1_BLOCKERS` / `G2_BLOCKERS` / `G3_PREREQUISITES` / `STAGE_PRE_GATE` / `POST_GATE` / `CHANGE_CLASSES` / `LIMITS`，以及 `.cac/lib/checks.mjs`、`gates.mjs`。本文只解释**为什么这么判**与审批流程，**不复写**完整状态表、C 规则表或 RSK 规则表。V6 没有运行模式（`draft|final` 只是产物状态），门禁恒为三道。

## 1. 规则的三种判定强度与时点

| 强度 | 含义 | 执行者 | 未通过时 |
| --- | --- | --- | --- |
| **A（自动）** | 字段存在性、集合包含、相等比较、ID 闭合、顺序比较、计数比较 | 确定性校验适配器 | 直接 FAIL，阻断推进 |
| **B（半自动）** | 需要读取代码/文档内容做模式匹配 | 适配器做正则/结构解析；语义问题交 A5 | FAIL 并列出待人工确认项 |
| **C（人工）** | 需要业务判断（如「这个影响是否成立」） | 门禁审批人 | 必须显式给结论，不给不允许推进 |

**判定时点**：`pre_gate`（进入门禁前判定）与 `post_gate`（门禁结论写入后判定）。

### 执行时机（以 `STAGE_PRE_GATE` / `POST_GATE` / `TRANSITION_SWEEP` / `BATCH_SWEEP` 为准）

| 时机 | 跑哪些 |
| --- | --- |
| 阶段产物落盘后 | 该阶段 `pre_gate` 规则：A1→C13/C14；A2→C01/C02/C19/C26；**G1→C27**；**B0→C28/C09**；A3→C03/C21/C22/C23/C24；A4→C05/C06/C07/C11/C15/C17/C19/C20/**C25**；A5→C08/C09/C12/C15 |
| 门禁通过后 | `post_gate` 规则：C04/C10 |
| **B0 与 WF2 入口** | **C28 + C12 + C09**（`node .cac/lib/verify.mjs --us <US> --stage B0`） |
| 状态迁移前 | 全量重跑适用子集（含 C12、C29） |
| 每次派发后与每阶段末 | C29（派发合规） |
| 批次模式 | C16 |

> C 规则共 28 条（C01–C29，其中一条已退役、编号保留不复用、`--list-checks` 不列）；每条语义以 `constants.mjs` 的 `CHECKS` 为准。A1/A2 的 `*_text` 类重渲染在 C09 可豁免。

### 无法判定时的三条纪律

1. **不得默认通过**。脚本做不到就转人工，人工不给结论就停在原地。
2. **不得用「看起来没问题」代替判定**。判断不了就写「无法判定」，不要写 PASS。
3. **空集通过要标记** `vacuous: true`。

## 2. 规则的可执行断言（示例）

### C05（必改项无落点）

```text
for impact in ART-30.impacts where impact.impact_type == "mandatory":
    assert exists d in ART-40.designs where impact.id in d.impact_refs
    assert exists f in ART-40.file_changes where impact.id in f.impact_refs
```

### C17（覆盖矩阵可复算，含 ART-25 AC）

```text
for row in ART-43.rows:
    assert row.ref_id in (ART-20.rules + ART-25.acceptance_criteria + ART-30.impacts)
    assert row.design_id in ART-40.designs
    if row.status == "Missing": assert row.note 非空
```

### C25（AC→测试落点 + TDD 顺序）

```text
for ac in ART-25.acceptance_criteria where ac.automatable == true:
    assert exists f in ART-40.file_changes where f.kind == "test" and ac.id in f.ac_refs
for m in ART-40.ac_test_mapping:
    assert m.ac_id in ART-25.acceptance_criteria
    if m.coverage in ("partial","none"): assert m.note 非空
for d in ART-40.designs:
    test_seq = min(f.seq for f in ART-40.file_changes where f.kind == "test" and d.id in f.design_refs)
    prod_seq = min(f.seq for f in ART-40.file_changes where f.kind == "production" and d.id in f.design_refs)
    if test_seq exists and prod_seq exists: assert test_seq < prod_seq
```

### C28（需求基线冻结一致）

```text
assert ART-05 exists and ART-05.passed == true
assert ART-05.baseline_id == ART-20.artifact.baseline_id == ART-25.artifact.baseline_id
for i in ART-05.inputs:
    assert i.content_hash == sha256(normalize(read(i.path)))
assert ART-05.g1_approval_hash == ART-00.approvals.G1.prev_approval_hash
```

### C29（派发合规）

```text
assert len(ART-00.dispatches) > 0
for d in ART-00.dispatches: assert d.role in {A1, A2, A3, A4, A5}
for d with d.purpose == "merge": assert d.role in {A3, A4}
assert count(dispatches by stage) <= budgets.dispatch.per_stage
assert len(dispatches) <= budgets.dispatch.per_us
if 超预算: assert degradations[] 有对应 instance_merged / budget_trimmed 留痕
```

## 3. RSK 风险规则（引用，不复写）

- RSK 规则共 16 条（RSK-01~RSK-16），**完整等级与命中条件唯一事实源：`.cac/lib/constants.mjs` 的 `RSK_RULES`**，本文不逐条复制。
- 判定输入只允许是「字段为真」或「集合非空」，**不允许模型打分**；新增的 RSK-13~16 覆盖外部契约、调度消费方、未登记写入账号与对账规则。
- 计算：`risk(impact) = max_level(命中的 RSK)`，**无命中不得低于 `RISK_FLOOR`（MEDIUM）**。
- `risk_rule_hits` 字段**只允许写 `RSK-NN`**，写中文标签即 C 规则 FAIL；A3 只能填命中，不能自评等级。

## 4. 证据模型（八种类型）

| 类型 | 含义 | 可用于 mandatory | 额外要求 |
| --- | --- | --- | --- |
| `graph_proven` | 图谱查询命中 | ✅ | 必须带 `graph_version` + `commit`，且被静态代码复核过 |
| `static_analysis` | 直接读代码/配置得出 | ✅ | 必须给 `file:line` |
| `runtime_proven` | 运行时观测 | ✅ | 必须给 `runtime:<source>` 与时间窗 |
| `configuration_proven` | 配置项/开关取值 | ✅ | 必须给配置键与来源环境 |
| `contract_declared` | 注解或契约文件声明 | ❌ **单独不可** | 必填 `reference` + `registry_id` + `verified`；**必须与 `configuration_proven` 配对**才能支撑 mandatory |
| `git_history` | 历史提交 | ❌ | 只能作辅证 |
| `heuristic` | 模式推断 | ❌ | **必须写推断链**（缺一步即无效） |
| `needs_runtime_confirm` | 静态无法确认 | ❌ | 必须同时存在 `evidence_gap` 四要素 |

**`contract_declared` 为什么不能单独支撑 mandatory**：它是「自己声明自己」。注解说有调度任务，与平台清单里真有这个任务、路径与频率一致是两个不同的证据；只有后者能证明声明为真。允许它单独成立会让「代码有注解 → 平台无任务」永远不被发现。

### evidence_gap 四要素（缺一即无效）

```yaml
gap_id: GAP-007
what: "退款失败后是否回滚库存"
why_static_insufficient: "库存扣减在 MQ 消费端，静态无法确定消费失败是否重试"
would_mislead: "若不回滚而设计成幂等重试，会造成库存少扣"
how_to_fill: "查预发环境 refund-fail 主题的消费日志，或由业务确认"
owner: 张工
due: 2026-12-01
```

### 覆盖要求

| 风险 | 最少证据数 | 其中必须包含 |
| --- | --- | --- |
| BLOCKER | ≥2 | ≥1 条 `static_analysis` 或 `runtime_proven` |
| HIGH | ≥2 | 同上 |
| MEDIUM | ≥1 | 任意可复核类型 |
| 契约变更 | 生产方 + 消费方各 ≥1 | 两侧都要有 |
| 外部 actor（`scheduler`） | ≥2 | ≥1 条 `configuration_proven`（平台快照核对） |
| 外部 actor（`integration`/`manual_dba`/`external_system`） | ≥1 | 有观测证据时为 `runtime_proven`/`configuration_proven`；仅有登记时为 `contract_declared` + `verified=false`，且 `impact_type` 不得为 `mandatory` |

**缺口占比上限**：`evidence_gap` 占 `mandatory` 触点的比例超过 **30%** 时，**必须 `BLOCKED`**（`EVIDENCE_GAP_RATIO_LIMIT`）。

## 5. 三道人工门禁

### 5.1 共同纪律

| 纪律 | 说明 |
| --- | --- |
| **只有 A0 通过操作技能能写审批记录** | 人作出决定后由 A0 记录。A1–A5 与 Workflow 都不能写 `APPROVED`，**A5 不能给自己放行**。操作技能带 `disable-model-invocation: true`，模型不能自行触发。 |
| **审批人必须是真实姓名** | 记 `approver: 张工`，不记 `approver_role: 架构师`。禁止代填、禁止「默认同意」、禁止「未回复记为通过」。 |
| **审批对象是事实源** | 人批的是机器要消费的那份 YAML；Markdown 视图只作阅读辅助。 |
| **阻断项必须逐条清零** | 不是「整体感觉可以」，是逐条 `pass`。阻断项以稳定 ID 引用。 |
| **超时不改变结论** | 未回复、超时、沉默均不等于通过；超时只提醒、升级，不产生任何自动通过或自动拒绝。 |
| **退回必须给去向** | `rejected_to` 只能是 `A1`/`A2`/`A3`/`A4`，且必须写原因。 |
| **不存在部分通过** | 状态只有 `not_started`/`APPROVED`/`REJECTED`；非阻断项可在 G1 通过时仍 `deferred`，但必须列责任人与期限并记入 `approvals.G1.decisions`。 |

### 5.2 G1｜需求确认

**时点**：A2 完成、`ART-26` 已渲染（带答复）时。

**审批对象**：`ART-20`（结构化需求包）、**`ART-25`（验收标准，TDD 输入契约）**、**`ART-26`（问题文档，带答复）**。人读时可先 `--render ART-11` / `--render ART-21` / `--render ART-26`；批的是事实源与已录入的答复。

**十一条阻断项（稳定 ID，任一命中不得通过）**：

| ID | 阻断项 |
| --- | --- |
| `G1-B01` | 有 `rules[]` 无 `source.type` 或 `source.reference` |
| `G1-B02` | 有 `rules[]` 无对应 AC（`ART-25`） |
| `G1-B03` | 存在 `inferred` + `confirmation_required=true` + `confirmed` |
| `G1-B04` | 存在 `blocking=true` 且 `status=open` 的 OQ |
| `G1-B05` | 存在 `decision_status=pending` 且未列入待定清单、无责任人 |
| `G1-B06` | 后端范围清单为空，或 `scope=unknown` 未处置 |
| `G1-B07` | `CONFLICT` 未处理 |
| `G1-B08` | `scope=unknown` 或 `excluded[]` 无理由 |
| `G1-B09` | `scope_errors[]` 未关闭 |
| `G1-B10` | `gaps[]` 未逐条处理且影响后端判断 |
| **`G1-B11`** | **`ART-26` 中仍有未答复的 `blocking` 条目（C27）** |

**通过时的分工（A0、WF1、A2 不得互相替代）**：

1. A0 把 `ART-26` 交给对应责任人；回收答复后逐条录入 `ART-00.answers[]`（**A0 只记录，不改写、不推断、不合并**），`{q_id, answer, answered_by, answered_at, source}`。
2. A0 恢复 WF1，由 A2 按答复更新 DEC、规则来源、AC 与确认状态，生成 `A2-002`（版本 +1），旧 bundle 标 `SUPERSEDED`。
3. 适配器重跑 **C01/C02/C09/C25/C27**（问题文档闭环）并**重渲染 `ART-26`（带答复）**。
4. 校验通过后，A0 通过操作技能写入 `approvals.G1 = {status: APPROVED, approver, decided_at, decisions, accepted_gaps, prev_approval_hash}`，**然后启动 B0**（不是直接启动 WF2）。

**非阻断项 deferred**：允许 G1 通过时仍处于 `deferred`，但必须有**责任人与期限**，并把「谁决定延期、延期到什么时候」写进 `approvals.G1.decisions`；没有责任人的 `deferred` 算遗漏（C27 拦）。**不存在部分通过**。

**APPLIED 之后**：`WAITING_G1` → 执行 B0（`node .cac/lib/baseline.mjs --us <US> --root <root>`，入口校验 G1/C27/C01/C02/C19/C26/C12）→ 写 `ART-05` 并回填 `ART-20/ART-25` 的 `baseline_id` → 状态 `BASELINE_FROZEN` → 启动 WF2（入口校验 C28+C12+C09，`verify.mjs --stage B0`）→ `A3_RUNNING`。B0 失败时状态不变，停在 `WAITING_G1`，修复后重跑 B0。

**退回**：`REJECTED` + `rejected_to`：范围问题 → `A1_RUNNING`；规则/AC/决策问题 → `A2_RUNNING`。计入 `g1_rejection_count`（上限 3，**超限 `TERMINATED` + `ART-53`，原因 `g1_rejected_3_times`**）。

**SLA**：2 个工作日；超 5 个工作日升级到技术负责人，**仍不自动通过**。

### 5.3 G2｜影响确认

**时点**：A3 完成时（**有 BLOCKER 且证据齐全也正常进入 `WAITING_G2`**）。

**审批对象**：`ART-30`（影响包，内含证据清单与缺口）。人读时用 `--render ART-31`。

**九条阻断项**：

| ID | 阻断项 |
| --- | --- |
| `G2-B01` | `BLOCKER` 未经人工确认 |
| `G2-B02` | `BLOCKER`/`HIGH` 且 `evidence_gap` 非空，未补证也未记入 `accepted_gaps` |
| `G2-B03` | `mandatory` 无有效证据 |
| `G2-B04` | 高风险缺口未处理 |
| `G2-B05` | 存在无 `owner` 的影响点（M16 < 1.00 时触发） |
| `G2-B06` | `change_semantics` 缺失：入口 B 的变更没有变/不变清单与六维度预判 |
| `G2-B07` | `unmodeled[]` 未暴露：存在观测到的未登记写入方或调用方，但 `unmodeled[]` 为空且 `unmodeled_check` 无对应留痕（C24） |
| `G2-B08` | `contract=external` 字段语义改变未处置（RSK-13 命中且无 `add_only` 替代方案或无 `semantic_change_waiver`） |
| `G2-B09` | `external_actors[]` 中 `verified=false` 的 actor 挂了 `mandatory` 触点 |

**`BLOCKER` 的处置规则**：

| 情形 | 状态迁移 | 门禁表现 |
| --- | --- | --- |
| 有 `BLOCKER`，证据齐全 | **正常进入 `WAITING_G2`** | `gateSignals.blocker > 0`，审批页首屏置顶，必须逐条处置 |
| 有 `BLOCKER`，证据缺失（`evidence_gap` 非空） | 停在 `A3_RUNNING`，回补证据 | 不进门禁；**同一阶段第 3 次自环时 `wf2_rework_round += 1`** |
| 证据存在但引用断裂（C11/C19 fail） | 停在 `A3_RUNNING`，修复引用 | 同上 |

`BLOCKER` 的三选一处置：`accepted`（带 `mitigation`）/ `fixed`（补证据或改方案）/ `rejected`（判定为误报，需说明为什么 RSK 规则命中但实际不成立）。

**必须确认的九项**：

1. 影响面是否完整（对照 A3 分析十步逐项核对）
2. 风险分级是否合理（对照 RSK 命中，含 RSK-13~16）
3. `mandatory` 是否都是真必改
4. `potential` 是否已明确「不改」的理由
5. 证据缺口是否接受
6. 跨 US 冲突如何排期
7. `biz_impact[]` 是否覆盖所有受影响业务功能，且每个 `acceptance_note` 写清「要他确认什么」
8. 外部 actor 是否已逐条与平台快照核对
9. 未建模影响源是否已逐类过检查清单

**`accepted_gaps` 的写法**：

```yaml
accepted_gaps:
  - impact_id: IMPACT-011
    gap: "无法确认退款失败是否触发库存回滚"
    accepted_by: 张工
    accepted_at: 2026-11-26
    mitigation: "上线前在预发验证；若回滚缺失则本次不启用自动退款"
```

**没有 `mitigation` 的 `accepted_gaps` 无效**——接受缺口不等于不管理缺口。

**通过后**：写 `approvals.G2`，迁 `A4_RUNNING`。
**退回**：`A3_RUNNING`，计入 `g2_rejection_count`（上限 3）**并 `wf2_rework_round += 1`**；任一超限即 **`TERMINATED` + `ART-53`**。

**SLA**：1 个工作日；超 3 个工作日升级。

### 5.4 G3｜设计交付确认

**时点**：A5 结论为 `PASS`，或 `CONDITIONAL_PASS` 且**全部 conditions 已 closed**。

**审批对象**：`ART-40`（设计包）、`ART-43`（覆盖矩阵）、`ART-50`（评审报告）。人读时用 `--render ART-41` / `--render ART-51`。覆盖矩阵必须批。

**十条前置（稳定 ID，缺一不得进入 G3）**：

| ID | 前置 |
| --- | --- |
| `G3-P01` | A5 结论为 `PASS`，或 `CONDITIONAL_PASS` 且 `conditions[]` 全部 `closed` |
| `G3-P02` | 无 `status=open` 的 `blocking` 问题 |
| `G3-P03` | G1、G2 均为 `APPROVED` |
| `G3-P04` | C01/C02/C03/C05/C06/C07/C11/C15/C17/C19/C20/**C25**/C26/**C27**/**C28** 全通过 |
| `G3-P05` | `rollback` 四段（`strategy`/`data_rollback`/`release_order`/`gray_strategy`）均有内容 |
| `G3-P06` | 无 `STALE` 产物 |
| `G3-P07` | 批次模式下 `ART-04` 冲突全部关闭 |
| `G3-P08` | `compatibility.deviations[]` 每项有 `waiver_ref`（架构师签署） |
| `G3-P09` | 不可逆 DDL 有 `risk_acceptance` |
| `G3-P10` | `accepted_gaps[]` 每项有 `mitigation` |

**通过后**：所有 bundle 置 `final`，写 `frozen_at`，迁 `COMPLETED`；A0 核验交付许可后正式交付。
**退回**：按 `return_to` 回 `A1`/`A2`/`A3`/`A4`；回 A1/A2 时置 `REBASELINE`。计入 `g3_rejection_count`（上限 2）**并 `wf2_rework_round += 1`**；任一超限即 **`TERMINATED` + `ART-53`**。

**SLA**：3 个工作日；超 5 个工作日升级。

## 6. 门禁与变更分级

| 层级 | G1 | G2 | G3 | 说明 |
| --- | --- | --- | --- | --- |
| T0 | ✅ 完整 | ✅ 完整 | ✅ 完整 | 只缩减分析深度与 SLA（允许单人审批、SLA 减半），**不缩减门禁** |
| T1 | ✅ | ✅ | ✅ | — |
| T2 | ✅ 加严 | ✅ 加严 | ✅ 加严（架构师必到） | — |

**门禁恒为三道，没有可跳门禁的运行模式**；`change_tier` 降级只能由人在 G1 显式确认，Agent 不得自行降级。

## 7. 计数、返工与终止

| 计数器 | 计入事件 | 上限 | 超限 |
| --- | --- | --- | --- |
| `wf2_rework_round` | A5 `FAIL`、G2/G3 退回后重跑、`REBASELINE` 修复后重进 WF2、A3 同阶段第 3 次自环 | 3（达 3 且再触发） | **`TERMINATED` + `ART-53`**（`rework_limit_exceeded`） |
| `g1_rejection_count` | G1 `REJECTED` | 3 | **`TERMINATED` + `ART-53`**（`g1_rejected_3_times`） |
| `g2_rejection_count` | G2 `REJECTED` | 3 | **`TERMINATED` + `ART-53`**（`g2_rejected_3_times`） |
| `g3_rejection_count` | G3 `REJECTED` | 2 | **`TERMINATED` + `ART-53`**（`g3_rejected_2_times`） |
| `evidence_retry_count` | A3 自环补证（不单独计入返工，同一阶段第 3 次自环才 `wf2_rework_round += 1`） | 2 | 按终止路径或 `BLOCKED` |
| 派发预算 | 单 US 总数 > 24 且无可砍维度 / 返工耗尽预算 | `budgets.dispatch.per_us` | **`TERMINATED` + `ART-53`**（`budget_exhausted`） |

- **上限唯一事实源**：`constants.mjs` 的 `LIMITS`（`wf2_rework_round: 3` 等）与 `TERMINATION`；配置根 `limits` 只引用。
- G2/G3 退回与 `wf2_rework_round` **同时**变化（人的否决与机器发现返工是两个独立信号，但都让 WF2 已产出产物失效）。G1 在 B0 之前，只计 `g1_rejection_count`。
- 超限**没有任何角色有权「再试一次」**（包括 A0 与人）：必须 `TERMINATED`，由适配器渲染 `ART-53`（`verify.mjs --us <US> --render ART-53`，仅 `TERMINATED` 时可且必须显式渲染；`--render-all` 不含它），状态不可恢复。
- **重做**：新建 US 实例（新 `run_id`，从 `CREATED` 开始），新实例 `ART-01.prior_termination_ref` 引用旧 `ART-53`；复用旧 `ART-20/ART-25` 必须重新过 B0；旧实例目录保留不删不覆盖。

### `BLOCKED` 与 `TERMINATED` 的区别

| | `BLOCKED` | `TERMINATED` |
| --- | --- | --- |
| 语义 | 缺东西，补上就能继续 | 这条路走不通，需要换方案或换人 |
| 可恢复 | ✅ 人工解除后按 `return_to` 恢复 | ❌ **终态**；要再跑必须新建实例 |
| 产物 | 保留，标 `STALE` | 保留，标 `draft` + 失效范围清单 |
| 交付物 | 阻断卡（`ART-00.blocked_reasons[]`）+ 一句话摘要 | **`ART-53` 终止报告** |

## 8. `BLOCKED` 的标准输出

### 1. 阻断卡（写进 `ART-00.blocked_reasons[]`）

```yaml
blocked_reasons:
  - id: BLK-001
    type: baseline_mismatch     # human_decision | missing_input | dependency | limit_exceeded | baseline_invalid | baseline_mismatch
    stage: A3
    summary: "ART-05 声明的 ART-25 哈希与磁盘不一致"
    detail: "ART-25 在冻结后被修改：AC-004 的 then[0].expected 由 400 改为 200"
    return_to: A2               # 恢复时回到哪个阶段
    needs: "确认这是误改还是需求变更；若为变更，重新过 B0"
    owner: 李工
    created_at: 2026-12-17T11:00:00Z
    resolution: null
    resolved_by: null
    resolved_at: null
```

### 2. 用户可见的一句话摘要（`cac-status` 首行）

`BLOCKED` **不产出** `ART-53`（终止报告只在 `TERMINATED` 时产出）。`BLOCKED` 与 `TERMINATED` 的交付物刻意不同：前者只要说清缺什么、找谁；后者要说清三轮试过什么、还剩什么可用。

## 9. 降级的三条底线

1. **降级必须留痕**：每一种降级都写进 `ART-00.degradations[]`（什么能力不可用、影响了哪些结论、置信度如何变化）。
2. **降级不能改变门禁**：能力不可用不等于门禁可以通过。要么补证据，要么走 `accepted_gaps`。
3. **降级要有上限**：`evidence_gap` 占 `mandatory` 触点比例超过 30% 时**必须** `BLOCKED`。

## 10. 增量重跑与人工修改（分类口径唯一事实源：`CHANGE_CLASSES`）

| 变化 | 类型 | 重跑范围 | 重置门禁 | **重过 B0** |
| --- | --- | --- | --- | --- |
| US 正文/附件变更 | `source` | A1→A5 | G1, G2, G3 | ✅ |
| 内容块归属/剔除项 | `a1_scope` | A1→A5 | G1, G2, G3 | ✅ |
| 规则/范围 | `a2_rules` | A2→A5 | G1, G2, G3 | ✅ |
| **AC 变更（断言/边界）** | **`a2_ac`** | **A2→A5** | **G1, G2, G3** | ✅ |
| 决策记录 | `a2_decision` | A2→A5 | G1, G2, G3 | ✅ |
| 需求仅措辞 | `a2_text` | 不重跑，重渲染 | 不重置 | ❌ |
| 触点/证据 | `a3_impacts` | A3→A5 | G2, G3 | ❌ |
| 影响仅措辞 | `a3_text` | 不重跑，重渲染 | 不重置 | ❌ |
| 设计/ADR/文件清单/AC 映射 | `a4_design` | A4, A5 | G3 | ❌ |
| 评审结论/问题 | `a5_review` | A5 | G3 | ❌ |
| 检查项清单版本变化 | `checklist` | 按检查项适用阶段 | 对应阶段 | ✅ |
| 代码基线变化且命中触点 | `code` | A3→A5 | G2, G3 | ❌ |
| 代码基线变化但未命中 | `none` | 无 | 不重置 | ❌ |

**`a2_ac` 为什么必须重过 B0**：`ART-25` 在冻结清单里；把 AC 变更当「需求措辞」会出现「设计基于旧断言、测试验证新断言」的错位。

### 失效处理八步

1. 适配器基于 diff、文件 hash 与版本引用计算受影响范围，**不做业务语义猜测**。
2. 专业 Subagent 生成内容变化后的新 bundle，旧版本留 git（不覆盖）。
3. 下游 bundle 置 `artifact.status: STALE`，并在 `ART-00.stale[]` 记录。
4. A0 通过操作技能向 `ART-00.stale[]` 追加 `{stage, ref, reason, at, run_id}`。
5. `*_text` 类型只重渲染、更新 `render_revision` 并写 `human_edits[]`；**语义变化必须重派对应专业 Subagent**。
6. A0 按事实源规则重置受影响门禁；**Workflow 不自行清除审批**。
7. 命中 A1/A2 时，A0 恢复 WF1；命中 A3–A5 时恢复 WF2；从**最早受影响阶段**继续；**凡重过 B0 的类型，修复完成后必须重新执行 `baseline.mjs`（新 `baseline_id`，`supersedes` 旧值，不覆盖旧历史）**。
8. 批次模式下若影响其他 US，A0 只在 `ART-04` 登记 `needs_review`，不由 Subagent 直接改排程。

**判断不了怎么办**：适配器先读 `git diff` 和 `human_edits[]` 的字段摘要；仍无法机械分类时停点交 A0，由人确认变化类别，**不得由 Workflow 猜测语义，也不得默认「一律全量重跑」**。

### 判定「仅措辞」的标准（三条全部满足才算）

1. 规则/AC/影响/设计的**结构化字段**（`description`/`title` 以外的 id、类型、状态、引用、数值、`then[]`）无变化；
2. 覆盖矩阵的行数与 `ref_id` 不变；
3. 变更 diff 只涉及 `description` / `notes` / `reason` / `title` 四类自然语言字段（`TEXT_ONLY_FIELDS`）。

任一条不满足即按语义变更处理。

### 人工修改的处理

| 修改了什么 | 类型 | 重验门禁 | 处置 |
| --- | --- | --- | --- |
| 内容块归属/剔除项 | `a1_scope` | G1, G2, G3 | 从 A1 起重跑，**重过 B0** |
| 需求规则 | `a2_rules` | G1, G2, G3 | 从 A2 起重跑，**重过 B0** |
| **验收标准** | **`a2_ac`** | G1, G2, G3 | 从 A2 起重跑，**重过 B0** |
| 决策记录 | `a2_decision` | G1, G2, G3 | 从 A2 起重跑，**重过 B0** |
| 需求文案（不改语义） | `a2_text` | 无 | 重渲染 + 记 `human_edits` |
| 影响触点/证据 | `a3_impacts` | G2, G3 | 从 A3 起重跑 |
| 设计/ADR/文件清单/AC 映射 | `a4_design` | G3 | 从 A4 起重跑 |
| 评审结论/问题 | `a5_review` | G3 | 从 A5 起重跑 |

**G1 审批后的人工修改同理**：按变化类型重跑并重过 B0（重新冻结会产生新 `baseline_id`）；C10（post_gate）校验 `human_edits[]` 中 `recheck_gate` 已过但未重新确认的条数为 0，且 `decided_at` 晚于修改时间。字段级 diff 由适配器给出；无法机械判定时交 A0 请人确认，不由模型「感觉」，更不能直接改专业产物。

## 11. `TERMINATED` 的终止报告 `ART-53`

- 由 `ART-00` / `ART-50` / `ART-30` / `ART-40` 机械投影，**不是事实源**。
- 仅 `TERMINATED` 时渲染：`node .cac/lib/verify.mjs --us <US> --render ART-53`；`--render-all` 不含它。
- 四个必有部分：未决问题（带三轮轨迹）、返工轨迹表、A5 的继续建议（投影，不是新判断）、**哪些部分仍然可用**（含每条已确认需求走到了哪一环）。
- 终止时保留产物：`ART-20`/`ART-25` 标 `draft` 并注明「需求基线已确认，可直接复用」；`ART-05` 保留；`ART-30` 按维度标注可用性；`ART-40`/`ART-43` 标 `draft` + 失效范围；`ART-50` 保留全部轮次。
- 重做必须新建实例并在 **`ART-01.prior_termination_ref`** 引用旧 `ART-53`；复用旧 `ART-20`/`ART-25` 必须重新过 B0。
