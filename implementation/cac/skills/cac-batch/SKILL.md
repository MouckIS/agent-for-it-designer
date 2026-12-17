---
name: cac-batch
description: AWF 多 US 批次操作技能（仅主线程/A0 加载）。维护 ART-04 批次清单（依赖、冲突、claims 含 PROVISIONAL），按依赖与冲突算本轮可推进集合，逐个跑单 US 的 WF1/B0/WF2。不在 Workflow 内嵌套多 US；口径与 V6 的 18 状态、三道门禁、派发预算一致。
# A0 操作技能：写全局状态、记录门禁，只能由用户手动调用（/cac-awf:batch）
disable-model-invocation: true
---

# cac-batch · 多 US 批次

**只有主线程（A0）加载。**

> **唯一事实源**：状态、C 规则与派发预算以 `.cac/lib/constants.mjs` 为准（`STATES`/`CHECKS`/`DISPATCH_BUDGET`/`DISPATCH_BUDGET_PER_US`/`G3_PREREQUISITES`）。V6 没有运行模式与架构状态层，批次中每个 US 的流程状态仍按 18 状态机流转。

## 1. 原则

- **一次执行只处理一个 US**；跨 US 由 A0 分别启动独立 Workflow 实例，**不伪装成 Workflow 内嵌套**。
- 每个 US 有独立的 `workflow-manifest.yaml`（状态/门禁/计数/派发预算）；**派发预算按单 US 计**（单 US 总数 ≤24，阶段预算见 constants），批次不共享也不豁免。
- 触点重叠的 US 必须登记 `depends_on` 或 `conflicts_with`（C16）。
- 批次模式下 G3 前置第 7 条（`G3-P07`）：`ART-04` 冲突全部关闭。
- 每个 US 都走完整的三道门禁（G1→B0→G2→G3），**没有跳门禁的批次模式**；`change_tier` 不共享。

## 2. ART-04 · `00-workflow/portfolio.yaml`

```yaml
artifact:
  id: ART-04
  type: portfolio
  version: 1
  content_hash: sha256:...

batch_id: BATCH-2026-12
created_at: 2026-12-01

claims:
  - us_id: US-2026-001
    status: ACTIVE             # ACTIVE | PROVISIONAL | DONE
    note: null
    depends_on: []
    conflicts_with: []
    touchpoints:
      - src/main/java/com/xxx/RefundService.java
  - us_id: US-2026-002
    status: PROVISIONAL        # 在途改动尚未冻结
    note: "等 US-2026-001 的 G2 结论；可能改同一方法"
    depends_on: [US-2026-001]
    conflicts_with: []
    touchpoints:
      - src/main/java/com/xxx/RefundService.java

conflicts:
  - id: CONF-001
    us_ids: [US-2026-001, US-2026-002]
    type: touchpoint_overlap
    file: src/main/java/com/xxx/RefundService.java
    status: open               # open | closed
    disposition: "串行：先 US-2026-001，G2 后再启动 US-2026-002"
    needs_review: []
```

### `PROVISIONAL` 的含义

`claims[].status=PROVISIONAL` 表示该 US 的在途改动**尚未冻结**，可能与本 US 冲突。

- A3 的 `cross_us` 冲突检测必须读它（同时读 `ART-04` 的 `claims[]` 与 `depends_on`/`conflicts_with`）
- `PROVISIONAL` 缺 `note` → C16 FAIL

### 与 V6 状态/基线的同步

- 每个 US 的 `workflow-manifest.yaml.status` 仍取 `constants.mjs` 的 `STATES` 之一（含 `BASELINE_FROZEN`、`REBASELINE`、`TERMINATED` 等）；批次不改状态集。
- `REBASELINE` / 重过 B0 只影响该 US 自身的 `ART-05` 与 `baseline_id`；批次中其他 US 只在 `ART-04` 登记 `needs_review`，不自动重跑。
- 某个 US 进入 `TERMINATED`（终态）时，从批次可推进集合移除；其未完成依赖在 `ART-04` 标记，由 A0 协调（如需重做，新建 US 实例并引用旧 `ART-53`）。
- `ART-04` 自身是版本化事实源，不记录运行模式字段。

## 3. 算本轮可推进集合

一个 US **可推进**当且仅当：

1. 它当前状态不是终态（`COMPLETED` / `TERMINATED`）且不处于无法推进的 `BLOCKED` / `REBASELINE` 等待人工
2. `depends_on` 中的 US 都已 `DONE`（或本轮不与它冲突）
3. 没有 `status=open` 且涉及它的 `conflicts`
4. 资源未超限（并发上限）

```text
可推进集合 = { us | 非终态 ∧ 依赖已满足 ∧ 无 open 冲突 ∧ 资源足够 }
```

### 资源上限

| 资源 | 建议上限 |
| --- | --- |
| 并发 US 数 | 1（串行最安全） |
| IDE 窗口 | 2 |
| 并发运行时查询 | 4 |

> 派发预算按单 US 独立核算（`DISPATCH_BUDGET` / `DISPATCH_BUDGET_PER_US`），批次不叠加、不共享、不豁免。

## 4. 执行（按单 US 的 V6 主链）

对可推进集合里的每个 US **逐个**启动独立的单 US Workflow：

```javascript
// US-2026-001：WF1（不停点，疑问攒到 ART-26）
Workflow({ name: 'awf-wf1', args: { usId: 'US-2026-001', changeTier: 'T1', ... } })
// …WAITING_G1：cac-gate G1；APPROVED 后执行 B0（baseline.mjs）→ BASELINE_FROZEN…
// WF2 入口校验 verify.mjs --stage B0（C28+C12+C09）
Workflow({ name: 'awf-wf2', args: { usId: 'US-2026-001', changeTier: 'T1', baselineId: 'BASE-US-2026-001-01', g1: {...} } })
// US-2026-001 完成后，再启动 US-2026-002
```

**不要**在一个 Workflow 里跑多个 US。每个 US 都独立经历：`CREATED → BASELINE_CONFIRMED → A1/A2 → WAITING_G1 → B0 → BASELINE_FROZEN → A3 → G2 → A4 → A5 → G3 → COMPLETED`（或按状态机走 `BLOCKED`/`REBASELINE`/`TERMINATED`）。

## 5. 冲突处置

| 情形 | 处置 |
| --- | --- |
| 触点重叠、已登记 `depends_on` | 按依赖顺序串行 |
| 触点重叠、已登记 `conflicts_with` | 串行；G2 合并审批 |
| 触点重叠、**未登记** | C16 FAIL → `WAITING_DEPENDENCY` 或 G2 合并审批 |
| 另一个 US 变化影响本 US | A0 只在 `ART-04` 登记 `needs_review`，**不由 Subagent 直接改排程** |
| 某个 US 终止（`TERMINATED`） | 从可推进集合移除；依赖它的 US 标 `WAITING_DEPENDENCY` 或登记冲突，由 A0 决定是否新建实例 |

## 6. 批次模式下的校验

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage A3 --portfolio docs/awf/<US-ID>/00-workflow/portfolio.yaml
```

C16 校验：

- `cross_us` 冲突涉及的 US 都在 `claims[]` 里
- 每个都用了 `depends_on` 或 `conflicts_with` 处理
- `PROVISIONAL` 的有 `note`

单 US 的 C 规则与门禁仍按 `constants.mjs` 的 `STAGE_PRE_GATE` / `POST_GATE` / `TRANSITION_SWEEP` 执行；批次只新增 C16 与 `G3-P07`。

## 7. G3 前置

批次模式下 G3 多一条（`G3-P07`）：

```text
G3-P07 批次模式下 ART-04 冲突全部关闭
```

`conflicts[].status` 必须全部 `closed`。其余前置与单 US 完全相同（含 C25/C26/C27/C28、无 `STALE`、G1/G2 均为 `APPROVED`）。

## 8. 不要做

- 在一个 Workflow 里跑多个 US
- 让 Subagent 直接改排程
- 触点重叠却不登记
- `PROVISIONAL` 不写 `note`
- 并发跑有 `conflicts_with` 关系的 US
- 在批次里跳过 G1/B0/G2/G3 中的任何一道
- 共享或豁免单 US 的派发预算
- 把 `TERMINATED` 的 US 当作可恢复后继续排入批次
