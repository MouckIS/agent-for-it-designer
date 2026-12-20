---
name: awf-design-review
description: AWF A5 独立评审规则：独立性要求与检索下限、八层评审标准、AC 可验证性复核 ac_verification、问题分级与结论判定、条件关闭三步、修订指令与返工路由。A5 派发前必须读取。
---

# AWF Design Review

## 1. 独立性（硬性，§10.2）

- A5 恒为单实例（`budgets.dispatch.per_stage.A5 = 1`），不派专题/综合第二实例。
- 自己发起检索并自己读结果；A1–A4 的结论只能当「待验证的断言」，不是证据；不得复用 A3 的 `EVIDENCE-NNN`。
- 独立检索 ≥10 次（`budgets.a5_independent_queries_min`），`independent_verification.queries[]` 记录检索词与范围；`reused_from_a3: true` 的条目不计数且判违规。
- 每个必改触点的调用方检索 ≥1 次（`kind=caller` 且指向该触点）；每个契约类触点的消费方检索 ≥1 次（`kind=contract_consumer`）；租户路径 ≥1 次（`kind=tenant`）；配置引用 ≥1 次（`kind=config`）。
- 检索词可以相同，但必须自己执行、自己看代码。

## 2. 八层评审（§10.3）

| 层 | 检查什么 | 失败必须给什么 |
| --- | --- | --- |
| L1 需求覆盖 | 规则→设计映射、AC→测试映射、范围是否被扩大、推断是否被当已确认 | 具体的 R-NNN / AC-NNN 编号 |
| L2 影响覆盖 | 调用方、数据、消息、Job、配置权限、租户、外部 actor 七类是否都查了；双中枢两侧是否都锚定 | `file:line` 或 `graph:<node>`，仅凭命名猜测不算 |
| L3 设计正确性 | 分层、事务边界、幂等、竞态、异常、复杂度 | 具体代码位置与问题描述 |
| L4 数据与契约 | DDL 可逆、大表锁、回填可重入、API 兼容、MQ 兼容、缓存一致、迁移回滚成对 | 契约对照（改前/改后） |
| L5 SaaS 与检查项 | 复核 A4 的检查项结论、查漏项与虚假 `不适用`；记录 `project_skill_missing` | 检查项 ID + 理由 |
| L6 发布与回滚 | 发布顺序与迁移一致、新旧同跑、灰度维度、回滚后数据可读、不可逆操作有备份 | 具体步骤问题 |
| L7 合理性 | 文件变更数与需求规模匹配（默认阈值 25）、无关重构、新中间件必要性 | 变更清单位置 |
| L8 跨 US 一致性 | 与 portfolio 其他 US 冲突、依赖上游版本一致、未登记即阻断 | US 编号与冲突点 |

`independent_verification.layers_reviewed` 记录已评审层；标准/严格必须全量八层；轻量允许 L2 抽样（其余七层仍需记录）。

## 3. AC 可验证性复核（§10.4）

`ac_verification[]` 覆盖全部 `automatable=true` 的 AC：

```yaml
ac_verification:
  - ac_id: AC-004
    verdict: 通过                  # 通过 | 偏弱 | 错误
    assertion_check: "then[0] 是 异常 + BALANCE_NOT_ENOUGH，可写成 assertThrows + 错误码断言"
    test_mapping_check: "RefundServiceBalanceTest 的方法名与 test_hint 一致，stub 覆盖 AccountService"
    issue: null
```

- `通过`：断言具体、测试落点真实覆盖
- `偏弱`：断言能写但不足以发现问题（如只断言非空）→ 记录为提示问题，建议补强，进 G3 notes
- `错误`：断言写不出来，或测试与 AC 不符 → **阻断问题**，`return_to` A2（AC 问题）或 A4（映射问题）
- **C25 检查存在性，A5 检查有效性**。A5 退出条件：`ac_verification[]` 覆盖全部 automatable=true 的 AC，无 `错误`。

## 4. 结论与问题（§10.5）

```yaml
conclusion: 有条件通过          # 通过 | 有条件通过 | 不通过
round: 1
issues:
  - id: REVIEW-003
    category: 影响覆盖
    description: "客服入口的退款也会走 RefundService.applyRefund，A3 未识别"
    references: [IMPACT-007]
    evidence: ["file:src/main/java/com/xxx/CsRefundController.java:31"]
    recommendation: "补充 IMPACT-012 并在设计里覆盖"
    return_to: A3
    status: 未关闭               # 未关闭 | 已关闭 | 已接受
    级别: 阻断                   # 阻断 | 提示
    check: L2
conditions:
  - id: COND-001
    description: "补充客服入口影响点与设计"
    status: 未关闭
    closed_at: null
    closed_note: null
revision_instructions:
  - { id: REV-001, return_to: A3, instruction: "补充客服入口触点与设计" }
```

| 结论 | 条件 | 后续 |
| --- | --- | --- |
| `通过` | 无 `级别=阻断` 且 `status=未关闭` 的问题 | 进 G3 |
| `有条件通过` | 仅有 `级别=提示` 问题，`conditions[]` 全部有明确关闭条件 | 条件未关闭不得进 G3（C08 + G3 前置）；进 `条件关闭中` |
| `不通过` | 存在 `级别=阻断` 且未关闭的问题 | 回 `设计返工`；`revision_instructions[]` 必须非空且 return_to ∈ A1–A4 |

## 5. 条件关闭（三步，缺一不可）

1. 提交关闭证据（什么时候、怎么验证的）
2. 写 `conditions[].status=已关闭` + `closed_at` + `closed_note`
3. A5 生成新版本、重跑 C08

未关闭的条件阻塞 G3。不接受「口头确认已完成」。A5 不替人关闭条件。

## 6. 返工与终止（§10.7）

- `wf2_rework_round` 是 US 级累计计数器，上限 2；A5 `不通过` 触发回流时 +1（需求/AC 问题置 `重建基线` 同样计数）。
- 达到 2 且再次触发返工 → `已终止`（终态）+ `ART-53`，不是第 3 轮；任何角色（包括 A0 与人）无权「再试一次」。
- A5 只提交修订指令，不自行启动返工；A0 只负责跨 Workflow 交接；Workflow 计数、判超限、提交终止建议。
- 门禁退回独立计数：G1/G2/G3 上限 2，超限同样 `已终止` + `ART-53`。

## 7. 评审自检（A5-SELF）

- `conclusion=不通过` 必有 阻断+未关闭 问题；`通过`/`有条件通过` 必无。
- `conclusion=不通过` 必有 `revision_instructions[]` 且目标合法。
- `有条件通过` 的每个条件有 description；已关闭条件有 closed_at + closed_note。
- 阻断未关闭问题必须有 `return_to`。
