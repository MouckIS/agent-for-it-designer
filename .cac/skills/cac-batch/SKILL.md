---
name: cac-batch
description: AWF 多 US 批次操作技能（仅主线程/A0 加载）。维护 ART-04 批次清单（依赖、冲突、claims 含 PROVISIONAL），按依赖与冲突算本轮可推进集合，逐个跑单 US Workflow。不在 Workflow 内嵌套多 US。
# A0 操作技能：写全局状态、记录门禁，只能由用户手动调用（/cac-awf:batch）
disable-model-invocation: true
---

# cac-batch · 多 US 批次

**只有主线程（A0）加载。**

## 1. 原则

- **一次执行只处理一个 US**（K10）；跨 US 由 A0 分别启动独立 Workflow 实例，**不伪装成 Workflow 内嵌套**。
- 触点重叠的 US 必须登记 `depends_on` 或 `conflicts_with`（C16）。
- 批次模式下 G3 前置第 7 条：`ART-04` 冲突全部关闭。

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

- A3 的 `cross_us` 冲突检测必须读它
- `PROVISIONAL` 缺 `note` → C16 FAIL

## 3. 算本轮可推进集合

一个 US **可推进**当且仅当：

1. `depends_on` 中的 US 都已 `DONE`（或本轮不与它冲突）
2. 没有 `status=open` 且涉及它的 `conflicts`
3. 资源未超限（并发上限）

```text
可推进集合 = { us | 依赖已满足 ∧ 无 open 冲突 ∧ 资源足够 }
```

### 资源上限

| 资源 | 建议上限 |
| --- | --- |
| 并发 US 数 | 1（串行最安全） |
| IDE 窗口 | 2 |
| 并发运行时查询 | 4 |

## 4. 执行

对可推进集合里的每个 US **逐个**启动独立 Workflow：

```javascript
// US-2026-001
Workflow({ name: 'awf-wf1', args: { usId: 'US-2026-001', runMode: 'final', ... } })
// …等它到停点，处理门禁…
Workflow({ name: 'awf-wf2', args: { usId: 'US-2026-001', runMode: 'final', g1: {...} } })
// US-2026-001 完成后，再启动 US-2026-002
```

**不要**在一个 Workflow 里跑多个 US。

## 5. 冲突处置

| 情形 | 处置 |
| --- | --- |
| 触点重叠、已登记 `depends_on` | 按依赖顺序串行 |
| 触点重叠、已登记 `conflicts_with` | 串行；G2 合并审批 |
| 触点重叠、**未登记** | C16 FAIL → `WAITING_DEPENDENCY` 或 G2 合并审批 |
| 另一个 US 变化影响本 US | A0 只在 `ART-04` 登记 `needs_review`，**不由 Subagent 直接改排程** |

## 6. 批次模式下的校验

```bash
node .cac/lib/verify.mjs --us <US-ID> --stage A3 --portfolio docs/awf/<US-ID>/00-workflow/portfolio.yaml
```

C16 校验：

- `cross_us` 冲突涉及的 US 都在 `claims[]` 里
- 每个都用了 `depends_on` 或 `conflicts_with` 处理
- `PROVISIONAL` 的有 `note`

## 7. G3 前置

批次模式下 G3 多一条：

```text
G3-P07 批次模式下 ART-04 冲突全部关闭
```

`conflicts[].status` 必须全部 `closed`。

## 8. 不要做

- 在一个 Workflow 里跑多个 US
- 让 Subagent 直接改排程
- 触点重叠却不登记
- `PROVISIONAL` 不写 `note`
- 并发跑有 `conflicts_with` 关系的 US
