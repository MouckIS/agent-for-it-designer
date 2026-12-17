---
name: cac-gate
description: AWF 人工门禁操作技能（仅主线程/A0 加载）。展示 G1/G2/G3 的阻断项/前置与待决策项，记录实名审批结论并推进状态。G1 审批 ART-20/ART-25/ART-26、G2 审批 ART-30、G3 审批 ART-40/ART-43/ART-50；阻断项未清零时拒绝 APPROVED；插件绝不自动通过门禁。
# A0 操作技能：写全局状态、记录门禁，只能由用户手动调用（/cac-awf:gate）
disable-model-invocation: true
---

# cac-gate · 人工门禁

**只有主线程（A0）加载。** 人作出决定后由 A0 记录。

> **唯一事实源**：门禁对象、阻断项/前置与计数上限见 `.cac/lib/constants.mjs`（`GATE_SUBJECTS` / `G1_BLOCKERS` / `G2_BLOCKERS` / `G3_PREREQUISITES` / `LIMITS` / `GATE_SLA_DAYS`）与 `.cac/lib/gates.mjs`。本文只解释操作流程。

## 1. 四条不可退让的纪律

1. **只有 A0 通过操作技能能写审批记录**。A1–A5 与 Workflow 都不能写 `APPROVED`；**A5 不能给自己放行**。
2. **审批人必须是真实姓名**。记 `approver: 张工`，不记 `approver_role: 架构师`——角色只是流程说明，责任要落到人。
3. **未回复、超时、沉默均不等于通过**。超时只提醒、升级，**不产生任何自动通过或自动拒绝**。
4. **审批对象是事实源**：人批的是机器要消费的 YAML；Markdown 视图只作阅读辅助。

## 2. 参数

```text
cac-gate <G1|G2|G3> [--us <US-ID>] [--decision <APPROVED|REJECTED>] [--approver <真实姓名>] ...
```

省略 `--decision` 时**只预览**阻断项与待决策项，不写任何记录。审批状态只有 `not_started` / `APPROVED` / `REJECTED`——**没有「部分通过」状态**：非阻断项待定由 `deferred[]` 与 `approvals.G1.decisions` 表达。

## 3. 预览（不写记录）

### G1 需求确认

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage G1
```

先渲染问题文档：

```bash
node .cac/lib/verify.mjs --us <US-ID> --render ART-26
```

| 项 | 内容 |
| --- | --- |
| 审批对象 | `ART-20`（结构化需求包）、**`ART-25`（验收标准，TDD 输入契约）**、**`ART-26`（问题文档，带答复）**；视图 `--render ART-11` / `--render ART-21` 仅供参考 |
| 十一条阻断项 | `G1-B01`–`G1-B11` 逐条 `pass`/`hit` + 具体编号 |
| 待决策项 | `ART-20.decisions[]` 中 `status=pending` 的 DEC（逐条列 options） |
| 未关闭 OQ | `blocking=true` 且 `status=open` |
| `ART-26` 未答阻断项 | **`G1-B11`：`ART-26` 中仍有未答复的 `blocking` 条目（C27）**；答复必须已录入 `ART-00.answers[]`（含 `answered_by`/`answered_at`） |
| 非阻断项与延期 | `deferred[]` 每条必须有 `owner` 与 `due`，并由 A0 写入 `approvals.G1.decisions` |
| 证据入口 | `01-source/raw.md`、`assets/`、`ART-11` 第 9 章识读卡汇总 |

**十一条阻断项（缺一不得通过）**：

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

**人批的是 `ART-20`、`ART-25` 与已录入答复的 `ART-26`**——批它们才等于批了「需求是什么」与「什么算做对」。

### G2 影响确认

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage A3
```

| 项 | 内容 |
| --- | --- |
| 审批对象 | `ART-30`（影响包，含证据清单与缺口）；视图 `--render ART-31` 仅供参考 |
| 九条阻断项 | `G2-B01`–`G2-B09` 逐条 `pass`/`hit` |
| **`gateSignals`** | **首屏置顶**：`blocker` / `high` / `mandatory` / `evidence_gaps` |
| BLOCKER 逐条 | 必须三选一：`accepted`（带 `mitigation`）/ `fixed` / `rejected`（说明为何 RSK 命中但实际不成立） |
| 必须确认的九项 | 影响面完整性（对照 A3 十步）、风险分级（含 RSK-13~16）、`mandatory` 真必改、`potential` 不改理由、缺口接受、跨 US 排期、`biz_impact[]` 与 `acceptance_note`、外部 actor 平台核对、未建模影响源逐类检查 |
| **维度状态** | `ART-30.retrieval.dimensions` 逐个列出 `status`（D1–D5）；`degraded` 写降级原因，`failed` 不得当作已完成 |
| **未建模影响源** | 首屏渲染「未建模/未确认的影响源：N 个」（`unmodeled[]` + `unmodeled_check`） |
| **D1 知识来源** | `knowledge_source` 不是 `business_graph` 时，展示 `business_graph_gap` 说明哪些业务链路结论降级 |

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

**`BLOCKER` 不阻断进门禁**——它的处置权就在 G2。证据缺失时停在 `A3_RUNNING` 补证；证据齐全时正常进入 `WAITING_G2`，必须逐条处置。

### G3 设计交付确认

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage A5
```

| 项 | 内容 |
| --- | --- |
| 审批对象 | `ART-40`（设计包，含 ADR、文件清单与 AC→测试映射）、`ART-43`（覆盖矩阵）、`ART-50`（评审报告） |
| 十条前置 | `G3-P01`–`G3-P10` 逐条 `pass`/`hit` |
| **已知未覆盖** | `ART-43` 的 `Missing` 行逐条列出，`notes` 里必须写「已知 N 处未覆盖，已接受」 |
| A5 结论 | `PASS` / `CONDITIONAL_PASS`（条件须全部 closed）；`ac_verification[]` 无 `wrong` |
| 项目技能缺失 | 若本次未加载 `project-*` 技能，`notes` 必须写「本次未加载 N 个项目技能，公共封装一致性未机械核对」 |

> 覆盖矩阵不批，等于「覆盖不足也能交付」。

**十条前置（缺一不得进入 G3）**：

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

## 4. 记录审批

### 4.1 合法审批人

| 情形 | 结果 |
| --- | --- |
| 真实姓名（如 `张工`、`李明`） | ✅ |
| 空值 | ❌ 记录无效，不得推进 |
| 角色名（`架构师`、`产品经理`、`技术负责人`） | ❌ 责任没落到人 |
| Agent / 系统名（`A0`、`agent`、`system`、`自动`） | ❌ 门禁只能由人作出决定 |

### 4.2 两种结论

**`APPROVED`**：

- 阻断项必须**逐条清零**——不是「整体感觉可以」；有未处置的阻断项时**拒绝写入**（C 规则拦）
- G1 的非阻断项可仍为 `deferred`，但必须有 `owner` 与 `due`，并由 A0 把「谁决定延期、延期到什么时候」写进 `approvals.G1.decisions`
- **没有「部分通过」**：待定项不改变 `APPROVED` 状态，也不允许「带着半份需求往下走」

**`REJECTED`**：

- 必须给 `rejected_to`（只能是 `A1`/`A2`/`A3`/`A4`）与原因
- G1：范围问题 → `A1_RUNNING`；规则/AC/决策问题 → `A2_RUNNING`；计入 `g1_rejection_count`（上限 3）
- G2：→ `A3_RUNNING`；计入 `g2_rejection_count`（上限 3），**同时 `wf2_rework_round += 1`**
- G3：按 `return_to` 回 `A1`/`A2`/`A3`/`A4`；回 A1/A2 时置 `REBASELINE`；计入 `g3_rejection_count`（上限 2），**同时 `wf2_rework_round += 1`**
- **任一计数器超限 → `TERMINATED` + 显式 `verify.mjs --render ART-53`**（终态不可恢复；重做必须新建实例并在 `ART-01.prior_termination_ref` 引用旧 `ART-53`）

### 4.3 写入格式

```yaml
approvals:
  G2:
    status: APPROVED              # not_started | APPROVED | REJECTED
    approver: 张工                 # 真实姓名
    decided_at: 2026-11-26T14:30:00Z
    notes: "影响面认可；IMPACT-011 的缺口按 mitigation 执行"
    decisions:
      - IMPACT-011: "接受缺口，上线前预发验证"
    accepted_gaps: [IMPACT-011]
    rejected_to: null
    subjects: [ART-30]
    prev_approval_hash: sha256:...   # 哈希链，防断链
```

G1 的 `subjects` 为 `[ART-20, ART-25, ART-26]`；G2 为 `[ART-30]`；G3 为 `[ART-40, ART-43, ART-50]`。`prev_approval_hash` 由适配器按上一条审批记录计算并校验，G1 的哈希会被 B0 抄进 `ART-05.g1_approval_hash`。

### 4.4 `accepted_gaps` 的写法

```yaml
accepted_gaps:
  - impact_id: IMPACT-011
    gap: "无法确认退款失败是否触发库存回滚"
    accepted_by: 张工
    accepted_at: 2026-11-26
    mitigation: "上线前在预发验证；若回滚缺失则本次不启用自动退款"
```

**没有 `mitigation` 的 `accepted_gaps` 无效**——接受缺口不等于不管理缺口。`accepted_gaps` 字段只装 `impact_id`，具体承诺写 `decisions`。

## 5. 审批后的流程（按职责顺序）

### G1 通过 → B0 → BASELINE_FROZEN → WF2

1. A0 交付 `ART-26`、回收答复并逐条录入 **`ART-00.answers[]`**（`{q_id, answer, answered_by, answered_at, source}`）；**A0 只记录，不改写、不推断、不合并**。
2. A0 恢复 WF1，由 A2 按人工决定更新 DEC、规则来源、确认状态与受影响 AC，生成 `A2-002`（版本 +1），旧 bundle 标 `SUPERSEDED`。
3. WF1 的校验适配器重跑 **C01/C02/C09/C25/C26/C27** 并**重渲染 `ART-26`（带答复）**。
4. 校验通过后，A0 写入 `approvals.G1 = {status: APPROVED, approver, decided_at, decisions, accepted_gaps, prev_approval_hash}`，`subjects: [ART-20, ART-25, ART-26]`。
5. **然后执行 B0（不是直接启动 WF2）**：
   ```bash
   node .cac/lib/baseline.mjs --us <US-ID> --root <root>
   ```
   入口校验 G1/C27/C01/C02/C19/C26/C12 → 分配 `baseline_id`（`BASE-<US>-<NN>`，序号递增）→ 回填 `ART-20/ART-25` 的 `baseline_id` 并递增版本 → 逐文件哈希写 `ART-05` → 生成 `launch_manifest`。
6. B0 成功后状态 `WAITING_G1 → BASELINE_FROZEN`。B0 失败时**状态不变**（仍 `WAITING_G1`，G1 结论保留），修复后重跑 B0。
7. 状态 `BASELINE_FROZEN` 后启动 WF2：先跑 `verify.mjs --us <US-ID> --stage B0`（**C28+C12+C09**）；哈希不符立即 `BLOCKED`，由 A0 人工判定「误改」或置 `REBASELINE`。
8. 若 B0 之后需求/AC 改变（`REBASELINE` 回 A1/A2），修复完成后**必须重新过 B0**（新 `baseline_id`，`supersedes` 旧值，不覆盖旧历史）。

### G2 通过

写 `approvals.G2` → 迁 `A4_RUNNING` → 启动 WF2（`resumeFrom: 'A4'`）。

### G2 退回

写 `approvals.G2`（`REJECTED` + `rejected_to: A3`）→ `g2_rejection_count += 1`、`wf2_rework_round += 1` → 恢复 WF2 到 `A3_RUNNING`；任一超限 → `TERMINATED` + `ART-53`。

### G3 通过

1. 所有 bundle 置 `final`
2. 写 `frozen_at`
3. 迁 `COMPLETED`
4. A0 核验交付许可后正式交付

### G3 退回

- 按 `rejected_to` 回 `A1`/`A2`/`A3`/`A4`；回 A1/A2 时置 `REBASELINE`（完成后必须重新过 B0）
- `g3_rejection_count += 1`、`wf2_rework_round += 1`；`g3_rejection_count` 达 2 或轮次达 3 且再触发 → `TERMINATED` + `ART-53`

## 6. SLA 与超时

| 门禁 | SLA | 升级 |
| --- | --- | --- |
| G1 | 2 个工作日 | 超 5 个工作日升级到技术负责人 |
| G2 | 1 个工作日 | 超 3 个工作日升级 |
| G3 | 3 个工作日 | 超 5 个工作日升级 |

**到期提醒审批人；升级后仍不自动通过。未回复、超时、沉默均不等于通过。**

## 7. 变更分级与门禁

| 层级 | G1 | G2 | G3 |
| --- | --- | --- | --- |
| T0 | ✅ 完整（允许单人审批、SLA 减半） | ✅ 完整 | ✅ 完整 |
| T1 | ✅ | ✅ | ✅ |
| T2 | ✅ 加严 | ✅ 加严 | ✅ 加严（**架构师必到**） |

**变更分级只裁剪深度，不裁剪门禁；门禁恒为三道，没有可跳门禁的运行模式。** `change_tier` 降级只能由人在 G1 显式确认，Agent 不得自行降级。

## 8. 不要做

- 代填审批人
- 因沉默或超时自动通过
- 把待定项当成「部分通过」往下走
- 只批 Markdown 不批 YAML 事实源
- 在 `BLOCKER` 未处置时记 `APPROVED`
- 接受没有 `mitigation` 的缺口
- 在 G1 通过后跳过 B0 直接启动 WF2
- 忘了在退回超限时走 `TERMINATED` 并显式渲染 `ART-53`
