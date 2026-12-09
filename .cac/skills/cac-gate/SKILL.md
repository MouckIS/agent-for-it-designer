---
name: cac-gate
description: AWF 人工门禁操作技能（仅主线程/A0 加载）。展示 G1/G2/G3 的阻断项与待决策项，记录实名审批结论并改状态。审批人必须是真实姓名；阻断项未清零时拒绝 APPROVED；插件绝不自动通过门禁。
# A0 操作技能：写全局状态、记录门禁，只能由用户手动调用（/cac-awf:gate）
disable-model-invocation: true
---

# cac-gate · 人工门禁

**只有主线程（A0）加载。** 人作出决定后由 A0 记录。

## 1. 三条不可退让的纪律

1. **只有 A0 通过操作技能能写审批记录**。A1–A5 与 Workflow 都不能写 `APPROVED`；**A5 不能给自己放行**。
2. **审批人必须是真实姓名**。记 `approver: 张工`，不记 `approver_role: 架构师`——角色只是流程说明，责任要落到人。
3. **未回复、超时、沉默均不等于通过**。超时只提醒、升级，**不产生任何自动通过或自动拒绝**。

## 2. 参数

```text
cac-gate <G1|G2|G3> [--us <US-ID>] [--decision <APPROVED|PARTIALLY_APPROVED|REJECTED>] [--approver <真实姓名>] ...
```

省略 `--decision` 时**只预览**阻断项与待决策项，不写任何记录。

## 3. 预览（不写记录）

### G1 需求确认

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage A2
```

向审批人展示：

| 项 | 内容 |
| --- | --- |
| 审批对象 | `ART-11`（后端范围）、`ART-20`（结构化需求）、`ART-22`（决策记录） |
| 十条阻断项 | 逐条 `pass`/`hit` + 具体编号 |
| 待决策项 | `decision-log.yaml` 中 `status=pending` 的 DEC（逐条列 options） |
| 未关闭 OQ | `blocking=true` 且 `status=open` |
| 证据入口 | `01-source/raw.md`、`assets/`、`ART-11` 第 9 章识读卡汇总 |

**人批的是机器后续真正消费的 `ART-20`**——批它才等于批了需求。

### G2 影响确认

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage A3
```

| 项 | 内容 |
| --- | --- |
| 审批对象 | `ART-30`（影响包）、`ART-31`（影响分析）、`ART-32`（证据清单） |
| 四条阻断项 | 逐条 `pass`/`hit` |
| **`gateSignals`** | **首屏置顶**：`blocker` / `high` / `mandatory` / `evidence_gaps` |
| BLOCKER 逐条 | 必须三选一：`accepted`（带 `mitigation`）/ `fixed` / `rejected`（说明为何 RSK 命中但实际不成立） |
| 必须确认的六项 | 影响面完整性、风险分级、`mandatory` 真必改、`potential` 不改理由、缺口接受、跨 US 排期 |
| **维度状态** | `ART-30.retrieval.dimensions` 逐个列出 `status`；`degraded` 的写降级原因，`single` 模式必须写理由 |
| **D1 知识来源** | `knowledge_source` 不是 `business_graph` 时，必须展示 `business_graph_gap` 说明哪些业务链路结论因此降级 |

**`BLOCKER` 不阻断进门禁**——它的处置权就在 G2。「有未决 BLOCKER 不得进 `WAITING_G2`」与「BLOCKER 必须由 G2 裁决」不能同时成立，否则两条互相否定，高风险 US 只能永久卡死。

### G3 设计交付确认

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage A5
```

| 项 | 内容 |
| --- | --- |
| 审批对象 | `ART-40`（设计包）、`ART-43`（覆盖矩阵）、`ART-44`（文件清单）、`ART-42`（ADR 集）、`ART-51`（评审报告） |
| 七条前置 + 三条额外前置 | 逐条 `pass`/`hit` |
| **已知未覆盖** | `ART-43` 的 `Missing` 行逐条列出，`notes` 里必须写「已知 N 处未覆盖，已接受」 |
| A5 结论 | `PASS` / `CONDITIONAL_PASS`（条件须全部 closed） |

> 覆盖矩阵不批，等于「覆盖不足也能交付」。

## 4. 记录审批

### 4.1 合法审批人

| 情形 | 结果 |
| --- | --- |
| 真实姓名（如 `张工`、`李明`） | ✅ |
| 空值 | ❌ 记录无效，不得推进 |
| 角色名（`架构师`、`产品经理`、`技术负责人`） | ❌ 责任没落到人 |
| Agent / 系统名（`A0`、`agent`、`system`、`自动`） | ❌ 门禁只能由人作出决定 |

### 4.2 三种结论

**`APPROVED`**：

- 阻断项必须**逐条清零**——不是「整体感觉可以」
- 有未处置的阻断项时**拒绝写入**（C 规则拦）

**`PARTIALLY_APPROVED`**：

- 只允许**非阻断项**待定
- 必须列待定清单：`{item, owner, due}` 三项齐全
- **停在同一状态**（`WAITING_G1` / `WAITING_G2` / `WAITING_G3`），补齐后重新记录 `APPROVED`
- **不允许「部分通过就往下走」**——下游拿到的是半份需求

**`REJECTED`**：

- 必须给 `rejected_to`（只能是 `A1`/`A2`/`A3`/`A4`）与原因
- G1：范围问题 → `A1_RUNNING`；规则/AC/决策问题 → `A2_RUNNING`
- G2：→ `A3_RUNNING`
- G3：按 `return_to` 回 `A1`/`A2`/`A3`/`A4`

### 4.3 写入格式

```yaml
approvals:
  G2:
    status: APPROVED              # not_started | APPROVED | PARTIALLY_APPROVED | REJECTED
    approver: 张工                 # 真实姓名
    decided_at: 2026-11-26T14:30:00Z
    notes: "影响面认可；IMPACT-011 的缺口按 mitigation 执行"
    decisions:
      - IMPACT-011: "接受缺口，上线前预发验证"
    accepted_gaps: [IMPACT-011]
    pending_items: []
    rejected_to: null
    subjects: [ART-30, ART-31, ART-32]
    prev_approval_hash: sha256:...   # 哈希链，防断链
```

### 4.4 `accepted_gaps` 的写法

```yaml
accepted_gaps:
  - impact_id: IMPACT-011
    gap: "无法确认退款失败是否触发库存回滚"
    accepted_by: 张工
    accepted_at: 2026-11-26
    mitigation: "上线前在预发验证；若回滚缺失则本次不启用自动退款"
```

**没有 `mitigation` 的 `accepted_gaps` 无效**——接受缺口不等于不管理缺口。

`accepted_gaps` 字段只装 `impact_id`，具体承诺写 `decisions`。

## 5. 记录后的动作（按职责顺序）

### G1 通过

1. A0 向审批人展示待决策项，记录真实姓名、明确选择和时间，**不直接修改需求产物**。
2. A0 恢复 WF1，由 A2 按人工决定更新 DEC、规则来源和确认状态，生成 `A2-002`（版本 +1），旧 bundle 标 `SUPERSEDED`。
3. WF1 的校验适配器复核 C01/C02/C09 与版本一致性。
4. 校验通过后，A0 写入 `approvals.G1`；WF1 冻结需求基线，**A0 再启动 WF2**。

### G2 通过

写 `approvals.G2` → 迁 `A4_RUNNING` → 启动 WF2（`resumeFrom: 'A4'`）。

### G3 通过

1. 五个 bundle 全部置 `final`
2. 写 `frozen_at`
3. 迁 `COMPLETED`
4. A0 核验交付许可后正式交付

## 6. SLA 与超时

| 门禁 | SLA | 升级 |
| --- | --- | --- |
| G1 | 2 个工作日 | 超 5 个工作日升级到技术负责人 |
| G2 | 1 个工作日 | 超 3 个工作日升级 |
| G3 | 3 个工作日 | 超 5 个工作日升级 |

**到期提醒审批人；升级后仍不自动通过。**

## 7. 变更分级与门禁

| 层级 | G1 | G2 | G3 |
| --- | --- | --- | --- |
| T0 | ✅ 完整（允许单人审批、SLA 减半） | ✅ 完整 | ✅ 完整 |
| T1 | ✅ | ✅ | ✅ |
| T2 | ✅ 加严 | ✅ 加严 | ✅ 加严（**架构师必到**） |

**变更分级只裁剪深度，不裁剪门禁。** 降级只能由人在 G1 显式确认，Agent 不得自行降级。

## 8. 不要做

- 代填审批人
- 因沉默或超时自动通过
- 把 `PARTIALLY_APPROVED` 当成可以往下走
- 只批 Markdown 不批 YAML 事实源
- 在 `BLOCKER` 未处置时记 `APPROVED`
- 接受没有 `mitigation` 的缺口
