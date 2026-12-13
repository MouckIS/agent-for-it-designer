# 门禁、C 规则执行与证据模型

> 唯一事实源：`.cac/lib/constants.mjs`（`CHECKS` / `RSK_RULES` / `G1_BLOCKERS` / `G2_BLOCKERS` / `G3_PREREQUISITES`）与 `.cac/lib/checks.mjs`、`gates.mjs`。本文解释**为什么这么判**。

## 1. 规则的三种判定强度与时点

| 强度 | 含义 | 执行者 | 未通过时 |
| --- | --- | --- | --- |
| **A（自动）** | 字段存在性、集合包含、相等比较、ID 闭合 | 确定性校验适配器 | 直接 FAIL，阻断推进 |
| **B（半自动）** | 需要读取代码/文档内容做模式匹配 | 适配器做正则/结构解析；语义问题交 A5 | FAIL 并列出待人工确认项 |
| **C（人工）** | 需要业务判断（如「这个影响是否成立」） | 门禁审批人 | 必须显式给结论，不给不允许推进 |

**判定时点**：

- `pre_gate`：进入门禁前判定，用于决定能否进审批。
- `post_gate`：门禁结论写入后判定，用于决定能否离开审批状态。

### 执行时机

| 时机 | 跑哪些 |
| --- | --- |
| 阶段产物落盘后 | 该阶段的 `pre_gate` 规则（A1→C13/C14；A2→C01/C02；A3→C03；A4→C05/C06/C07/C11/C15/C17/C18/C19/C20；A5→C08/C09/C12/C15） |
| 门禁通过后 | `post_gate` 规则（C04/C10） |
| 状态迁移前 | 全量重跑适用子集（防「上次通过了这次不算」） |

## 2. 无法判定时的三条纪律

1. **不得默认通过**。脚本做不到就转人工，人工不给结论就停在原地。
2. **不得用「看起来没问题」代替判定**。判断不了就写「无法判定」，不要写 PASS。
3. **空集通过要标记** `vacuous: true`。

### 字段缺失与语义不可判定

```text
1. 字段缺失 → 判 FAIL，报「字段缺失」，不猜。
2. 字段存在但内容无法自动理解 → 降级为强度 C，列进 pendingHuman，
   在门禁里显式要求审批人逐条给结论。
3. 数据集为空（例如没有任何 mandatory 触点）→ 判 PASS 但记 vacuous: true，
   并在报告中标注「空集通过」，避免「没有检查」被误读为「检查通过」。
```

## 3. 规则的可执行断言（以三条最容易写虚的为例）

### C05（必改项无落点）

```text
for impact in ART-30.impacts where impact.impact_type == "mandatory":
    assert exists d in ART-40.designs where impact.id in d.impact_refs
    assert exists f in ART-40.file_changes where impact.id in f.impact_refs
```

### C11（无依据设计）

```text
for d in ART-40.designs:
    for ref in d.impact_refs:
        assert ref in ART-30.impacts
        assert ART-30.impacts[ref].rule_refs 或 acceptance_refs 非空
for f in ART-40.file_changes:
    assert f.design_refs 非空 and f.impact_refs 非空
```

### C17（覆盖矩阵可复算）

```text
for row in ART-43.rows:
    assert row.ref_id in (ART-20.rules + ART-20.acceptance_criteria + ART-30.impacts)
    assert row.design_id in ART-40.designs   # Missing 行除外
    if row.status == "Missing": assert row.note 非空
```

## 4. RSK 风险规则（从自然语言到稳定 ID）

判定输入**只允许是「字段为真」或「集合非空」**，不允许模型打分。

| ID | 等级 | 命中条件（全部为可判定的字段谓词） |
| --- | --- | --- |
| RSK-01 | BLOCKER | 触点命中 `tenant_context_paths`，且该文件同时命中 `data_read_write_paths` 的写路径 |
| RSK-02 | BLOCKER | `file_changes[].operation=delete` 作用于数据表/字段/对外接口；或 DDL 含 `DROP`/`TRUNCATE` |
| RSK-03 | BLOCKER | 触点命中 `permission_checkpoints`，且变更移除了校验注解/条件 |
| RSK-04 | BLOCKER | 变更文件所属模块 ∈ `billing_modules`（基线配置），且触及金额/账务字段 |
| RSK-05 | HIGH | 数据写路径变更（`data_read_write_paths` 中 `write=true` 的路径被修改） |
| RSK-06 | HIGH | 权限点新增/删除/改名（`permission_checkpoints` 集合变化） |
| RSK-07 | HIGH | 契约类触点（Controller/API/Listener/Producer/Consumer/MQ/Feign）发生变化 |
| RSK-08 | HIGH | 动态配置（`feature_flags` / `config_references`）控制主流程分支 |
| RSK-09 | HIGH | 命中 `special_tenant_logic` 且变更影响该分支 |
| RSK-10 | MEDIUM | 间接依赖 / Job / 缓存 / 只读表 / 异步链路 |
| RSK-11 | LOW | 边缘引用 / 仅日志监控 |
| RSK-12 | INFO | 仅参考，不产生变更 |

### 计算规则（确定性）

```text
risk(impact) = max_level( { RSK-i | 该 impact 命中 RSK-i } )，无命中则 MEDIUM 不许更低
risk(us)     = max_level( 所有 impact 的 risk )
```

`risk_rule_hits` 字段**只允许写 `RSK-NN`**，不允许写中文标签。写标签即 C 规则 FAIL（因为无法比对）。

## 5. 证据模型

### 七种类型与使用约束

| 类型 | 含义 | 可用于 mandatory | 额外要求 |
| --- | --- | --- | --- |
| `graph_proven` | 图谱查询命中 | ✅ | 必须带 `graph_version` + `commit`，且被静态代码复核过 |
| `static_analysis` | 直接读代码/配置得出 | ✅ | 必须给 `file:line` |
| `runtime_proven` | 运行时观测 | ✅ | 必须给 `runtime:<source>` 与时间窗 |
| `configuration_proven` | 配置项/开关取值 | ✅ | 必须给配置键与来源环境 |
| `git_history` | 历史提交 | ❌ | 只能作辅证 |
| `heuristic` | 模式推断 | ❌ | **必须写推断链**（缺一步即无效） |
| `needs_runtime_confirm` | 静态无法确认 | ❌ | 必须同时存在 `evidence_gap` 四要素 |

### evidence_gap 四要素（缺一即无效）

```yaml
evidence_gap:
  what: "退款失败后是否回滚库存"
  why_static_insufficient: "库存扣减在 MQ 消费端，静态无法确定消费失败是否重试"
  would_mislead: "若不回滚而设计成幂等重试，会造成库存少扣"
  how_to_fill: "查预发环境 refund-fail 主题的消费日志，或由业务确认"
```

### 覆盖要求

| 风险 | 最少证据数 | 其中必须包含 |
| --- | --- | --- |
| BLOCKER | ≥2 | ≥1 条 `static_analysis` 或 `runtime_proven` |
| HIGH | ≥2 | 同上 |
| MEDIUM | ≥1 | 任意可复核类型 |
| 契约变更 | 生产方 + 消费方各 ≥1 | 两侧都要有 |

### 缺口占比上限

`evidence_gap` 占 `mandatory` 触点的比例超过 **30%** 时，**必须 `BLOCKED`**——不是「SaaS 系统就是这样」，是这套分析已经不可信。

## 6. 三道人工门禁

### 6.1 共同纪律

| 纪律 | 说明 |
| --- | --- |
| **只有 A0 通过操作技能能写审批记录** | 人作出决定后由 A0 记录。A1–A5 与 Workflow 都不能写 `APPROVED`，A5 不能给自己放行。 |
| **审批人必须是真实姓名** | 记 `approver: 张工`，不记 `approver_role: 架构师`。角色只是流程说明，责任要落到人。禁止代填、禁止「默认同意」、禁止「未回复记为通过」。 |
| **审批对象是事实源** | 人批的是机器要消费的那份 YAML，Markdown 只作阅读辅助（C18 保证同源）。 |
| **阻断项必须逐条清零** | 不是「整体感觉可以」，是逐条 `pass`。 |
| **超时不改变结论** | 超时只提醒、升级，不产生任何自动通过或自动拒绝。 |
| **退回必须给去向** | `rejected_to` 只能是 `A1` / `A2` / `A3` / `A4`，且必须写原因。 |

### 6.2 G1｜需求确认

**时点**：A2 完成、`run_mode=final` 时。

**审批对象**：`ART-20`（结构化需求包，内含规则、AC、决策记录与待定项）。
人读时先看 `--render ART-11`（后端范围视图）与 `--render ART-21`（澄清视图），
视图只是方便阅读，**批的是 ART-20 这个事实源**。

> 人批的是机器后续真正消费的东西，批它才等于批了需求。

**十条阻断项（任一命中不得通过）**：

1. 有 `rules[]` 无 `source.type` 或 `source.reference`
2. 有 `rules[]` 无对应 `AC`
3. 存在 `inferred` + `confirmation_required=true` + `confirmed`
4. 存在 `blocking: true` 的 `OQ` 且 `status: open`
5. 存在 `decision_status: pending` 且未列入待定清单、无责任人
6. 后端范围清单为空，或 `scope: unknown` 未处置
7. `CONFLICT` 未处理
8. `scope=unknown` 或 `excluded[]` 无理由
9. `scope_errors[]` 未关闭
10. `gaps[]` 未逐条处理且影响后端判断

**通过时的分工（A0、WF1、A2 不得互相替代）**：

1. A0 向审批人展示待决策项，记录真实姓名、明确选择和时间，**不直接修改需求产物**。
2. A0 恢复 WF1，由 A2 按人工决定更新 DEC、规则来源和确认状态，生成 `A2-002`（版本 +1），旧版本标 `SUPERSEDED`。
3. WF1 的校验适配器复核 C01/C02/C09 与版本一致性。
4. 校验通过后，A0 通过操作技能写入 `approvals.G1`，WF1 冻结需求基线，A0 再启动 WF2。

**`PARTIALLY_APPROVED` 的严格限制**：

- 只允许**非阻断项**待定，必须列待定清单（条目、责任人、期限）
- **停在同一状态** `WAITING_G1`，补齐后重新记录 `APPROVED`
- 不允许「部分通过就往下走」——下游拿到的是半份需求

**退回**：范围问题 → `A1_RUNNING`；规则/AC/决策问题 → `A2_RUNNING`。

**SLA**：2 个工作日。到期提醒审批人；超 5 个工作日升级到技术负责人，**仍不自动通过**。

### 6.3 G2｜影响确认

**时点**：A3 完成、`run_mode=final` 时。

**审批对象**：`ART-30`（影响包，内含触点、证据清单、缺口与冲突）。
证据不再单独成文件：`impacts[].evidence[]` 就是证据清单本身。
人读时用 `--render ART-31` 看渲染版。

> 修正：只批 `ART-31/32`（Markdown + 证据清单）会漏掉机器消费的 `ART-30`。与 G1 同理：人批的和机器跑的不是同一份。

**四条阻断项**：

1. `BLOCKER` 未经人工确认
2. `BLOCKER` / `HIGH` 且 `evidence_gap` 非空，未补证也未记入 `accepted_gaps`
3. `mandatory` 无有效证据
4. 高风险缺口未处理

**`BLOCKER` 的处置规则**：

| 情形 | 状态迁移 | 门禁表现 |
| --- | --- | --- |
| 有 `BLOCKER`，证据齐全 | **正常进入 `WAITING_G2`** | `gateSignals.blocker > 0`，审批页首屏置顶，必须逐条处置 |
| 有 `BLOCKER`，证据缺失（`evidence_gap` 非空） | 停在 `A3_RUNNING`，回补证据 | 不进门禁，`evidence_retry_count++`，上限 2 |
| 证据存在但引用断裂（C11/C19 fail） | 停在 `A3_RUNNING`，修复引用 | 同上 |

`BLOCKER` 的三选一处置：`accepted`（带 `mitigation`）/ `fixed`（补证据或改方案）/ `rejected`（判定为误报，需说明为什么 RSK 规则命中但实际不成立）。

**必须确认的六项**：

1. 影响面是否完整（对照七步逐项核对）
2. 风险分级是否合理（对照 RSK 命中）
3. `mandatory` 是否都是真必改
4. `potential` 是否已明确「不改」的理由
5. 证据缺口是否接受
6. 跨 US 冲突如何排期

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

**SLA**：1 个工作日。

### 6.4 G3｜设计交付确认

**时点**：A5 结论为 `PASS`，或 `CONDITIONAL_PASS` 且**全部 conditions 已 closed**。

**审批对象**：`ART-40`（设计包，内含设计、ADR、文件清单、迁移回滚）、`ART-43`（覆盖矩阵）、`ART-50`（评审报告）。
人读时用 `--render ART-41` / `--render ART-51`。覆盖矩阵必须批：不批它等于「覆盖不足也能交付」。

> 覆盖矩阵不批，等于「覆盖不足也能交付」。

**七条前置（缺一不得进入 G3）**：

1. A5 结论为 `PASS`，或 `CONDITIONAL_PASS` 且 `conditions[]` 全部 `closed`
2. 无 `status=open` 的 `blocking` 问题
3. G1、G2 均为 `APPROVED`（`PARTIALLY_APPROVED` 不算）
4. C01/C02/C03/C05/C06/C07/C11/C15/C17/C18/C19/C20 全通过
5. `rollback` 四段（`strategy`/`data_rollback`/`release_order`/`gray_strategy`）均有内容
6. 无 `STALE` 产物
7. 批次模式下 `ART-04` 冲突全部关闭

**契约类与治理类的额外前置**：

8. `compatibility.deviations[]` 每项有 `waiver_ref`（架构师签署）
9. 不可逆 DDL 有 `risk_acceptance`
10. `accepted_gaps[]` 每项有 `mitigation`

**通过后**：五个 bundle 全部置 `final`，写 `frozen_at`，迁 `COMPLETED`。

**退回**：按 `return_to` 回 `A1`/`A2`/`A3`/`A4`。

**SLA**：3 个工作日。

## 7. 门禁与变更分级

| 层级 | G1 | G2 | G3 | 说明 |
| --- | --- | --- | --- | --- |
| T0 | ✅ 完整 | ✅ 完整 | ✅ 完整 | 只缩减分析深度与 SLA，**不缩减门禁** |
| T1 | ✅ | ✅ | ✅ | — |
| T2 | ✅ 加严 | ✅ 加严 | ✅ 加严（架构师必到） | — |

## 8. `BLOCKED` 的标准输出（三样东西）

### 1. 阻断卡（写进 `ART-00.blocked_reasons[]`）

```yaml
blocked_reasons:
  - id: BLK-001
    type: human_decision        # human_decision | missing_input | dependency | limit_exceeded | baseline_invalid
    stage: A5
    summary: "评审轮次用尽，需求与影响存在根本分歧"
    detail: "A2 认为退款渠道只有原路退回，ASSET-001 显示还有余额渠道；A2 未采纳"
    return_to: A2               # 恢复时回到哪个阶段（T27 用）
    needs: "产品确认渠道范围"
    owner: 李工
    created_at: 2026-11-26T16:00:00Z
    resolution: null            # 人工填：怎么解决、谁批准
    resolved_by: null
    resolved_at: null
```

### 2. 争议报告 `05-review/DISPUTE.md`（仅轮次用尽时）

- 分歧点陈述（各方的原话，不改写）
- 双方证据（各自的 `file:line` / `graph:node`）
- 已尝试的处置
- 需要谁裁决（角色 + 具体人）

### 3. 用户可见的一句话摘要（`cac-status` 首行）

## 9. 降级的三条底线

1. **降级必须留痕**：每一种降级都要写进产物的 `degradations[]`（什么能力不可用、影响了哪些结论、置信度如何变化）。
2. **降级不能改变门禁**：能力不可用不等于门禁可以通过。要么补证据，要么走 `accepted_gaps`。
3. **降级要有上限**：`evidence_gap` 占 `mandatory` 触点的比例超过 30% 时**必须** `BLOCKED`。

## 10. 增量重跑（按变化分类）

| 变化 | 类型 | 重跑范围 | 重置门禁 |
| --- | --- | --- | --- |
| US 正文/附件变更 | `source` | A1→A5 | G1, G2, G3 |
| 内容块归属/剔除项 | `a1_scope` | A1→A5 | G1, G2, G3 |
| 规则/范围/AC | `a2_rules` | A2→A5 | G1, G2, G3 |
| 决策记录 | `a2_decision` | A2→A5 | G1, G2, G3 |
| 需求仅措辞 | `a2_text` | 不重跑，重渲染 | 不重置 |
| 触点/证据 | `a3_impacts` | A3→A5 | G2, G3 |
| 影响仅措辞 | `a3_text` | 不重跑，重渲染 | 不重置 |
| 设计/ADR/文件清单 | `a4_design` | A4, A5 | G3 |
| 评审结论/问题 | `a5_review` | A5 | G3 |
| 检查项清单版本变化 | `checklist` | 按检查项适用阶段 | 对应阶段 |
| 代码基线变化且命中触点 | `code` | A3→A5 | G2, G3 |
| 代码基线变化但未命中 | `none` | 无 | 不重置 |

### 失效处理八步

1. Workflow 校验适配器基于 diff、文件 hash 与版本引用计算受影响范围，**不做业务语义猜测**。
2. 专业 Subagent 生成内容变化后的新 bundle，旧版本留 git（不覆盖）。
3. 下游 bundle 置 `artifact.status: STALE`，并在 `ART-00.stale[]` 记录。
4. A0 通过操作技能向 `ART-00.stale[]` 追加 `{stage, ref, reason, at, run_id}`。
5. `*_text` 类型只重渲染、更新 `render_revision` 并写 `human_edits[]`；**语义变化必须重派对应专业 Subagent**。
6. A0 按事实源规则重置受影响门禁，Workflow 不自行清除审批。
7. 命中 A1/A2 时，A0 恢复 WF1；命中 A3–A5 时恢复 WF2；从**最早受影响阶段**继续。
8. 批次模式下若影响其他 US，A0 只在 `ART-04` 登记 `needs_review`，不由 Subagent 直接改排程。

**判断不了怎么办**：适配器先读 `git diff` 和 `human_edits[]` 的字段摘要；仍无法机械分类时停点交 A0，由人确认变化类别，**不得由 Workflow 猜测语义，也不得默认「一律全量重跑」**。

### 判定「仅措辞」的标准（三条全部满足才算）

1. 规则/AC/影响/设计的**结构化字段**（`description` 以外的 id、类型、状态、引用、数值）无变化；
2. 覆盖矩阵的行数与 `ref_id` 不变；
3. 变更 diff 只涉及 `description` / `notes` / `reason` 三类的自然语言字段。

任一条不满足即按语义变更处理。

## 11. 人工修改的处理

| 修改了什么 | 类型 | 重验门禁 | 处置 |
| --- | --- | --- | --- |
| 内容块归属/剔除项 | `a1_scope` | G1, G2, G3 | 从 A1 起重跑 |
| 需求规则/AC | `a2_rules` | G1, G2, G3 | 从 A2 起重跑 |
| 决策记录 | `a2_decision` | G1, G2, G3 | 从 A2 起重跑 |
| 需求文案（不改语义） | `a2_text` | 无 | 重渲染 + 记 `human_edits` |
| 影响触点/证据 | `a3_impacts` | G2, G3 | 从 A3 起重跑 |
| 设计/ADR/文件清单 | `a4_design` | G3 | 从 A4 起重跑 |
| 评审结论/问题 | `a5_review` | G3 | 从 A5 起重跑 |

C10（post_gate）校验：`human_edits[]` 中 `recheck_gate` 已过但未重新确认的条数必须为 0，且 `decided_at` 必须晚于修改时间。
