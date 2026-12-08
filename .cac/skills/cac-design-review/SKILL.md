---
name: cac-design-review
description: AWF 的 A5 八层设计评审标准：需求覆盖、独立影响复核、设计正确性、数据与契约、SaaS 与项目检查项、发布回滚、过度设计、跨 US 一致性，以及问题分级、结论判定与修订指令格式。A5 评审与 G3 前自查必须读取。
---

# A5 八层设计评审

**读者**：A5（独立评审）。A4 在提交前也应按此自查，但**自查不能替代独立评审**。

## 1. 评审的立场

A5 是**唯一**能对前四阶段说「不」的角色。

**发现共同盲区，而不是复述结论。** 评审对象是产物与代码事实，不是文笔。

| 做 | 不做 |
| --- | --- |
| 独立检索验证影响面 | 复用 A3 的检索结果 |
| 复核需求覆盖、设计正确性、契约、SaaS 风险 | 替 A4 改设计 |
| 报出 A3 未识别的触点 | 把 A3 的 `EVIDENCE-NNN` 当自己的证据 |
| 给结论与修订指令 | 决定是否豁免（人） |

**不得把 A1–A4 的结论当证据**——它们只能当「待验证的断言」。

## 2. 独立性硬要求

| 要求 | 数值 | 记录方式 |
| --- | --- | --- |
| 独立检索次数 | **≥ 10 次** | `independent_verification.queries[]` 记检索词与范围 |
| 每个 mandatory 触点的调用方检索 | ≥ 1 次 | 同上 |
| 契约类触点的消费方检索 | ≥ 1 次 | 同上 |
| 租户路径检索 | ≥ 1 次 | 同上 |
| 配置引用检索 | ≥ 1 次 | 同上 |

**「独立」的定义**：你自己发起检索并自己读结果。检索词可以相同，但必须自己执行、自己看代码。

每条 query 记 `{query, scope, reused_from_a3}`，`reused_from_a3` 必须为 `false`。

## 3. 八层评审

### L1 需求覆盖

**检查**：规则→设计映射、AC→测试映射、范围是否被扩大、推断是否被当已确认。

**失败必须给**：具体的 `R-NNN` / `AC-NNN` 编号。

**常见问题**：

- 某条规则在设计里没有落点，但 `ART-43` 写 `Covered`（假覆盖）
- AC 描述的场景在文件清单里没有对应测试
- 设计做了 US 没要求的事（范围扩大）
- `inferred` 规则被当成已确认需求使用

### L2 影响覆盖

**检查**：调用方、数据、消息、Job、配置权限、租户**六类**是否都查了。

**失败必须给**：`file:line` 或 `graph:<node>`，**仅凭命名猜测不算**。

**常见问题**：

- 只查了直接调用方，漏了定时任务、MQ 消费者、反射/SPI 调用
- 漏了特殊租户分支
- 漏了只读但会受影响的报表/对账

### L3 设计正确性

**检查**：分层、事务边界、幂等、竞态、异常、复杂度。

**失败必须给**：具体代码位置与问题描述。

**常见问题**：

- 业务逻辑写进 Controller
- 校验放在事务内导致长事务与锁等待
- 只靠前端防重，无幂等键
- 无锁扣减，无竞态分析
- 抛 `RuntimeException`，不走统一异常体系
- 简单需求引入新中间件

### L4 数据与契约

**检查**：DDL 可逆、大表锁、回填可重入、API 兼容、MQ 兼容、缓存一致、迁移回滚成对。

**失败必须给**：契约对照（改前/改后）。

**常见问题**：

- 已申报数据被 `UPDATE`/`DELETE`（只能追加冲正记录）
- 大表 `ALTER` 未评估锁
- 回填脚本不可重入，失败后无法续跑
- 接口删字段或改语义，旧客户端崩
- MQ 消息体加必填字段，旧消费者反序列化失败
- 改了库但没清缓存
- `migration.required=true` 但 `rollback` 为空

### L5 SaaS 与检查项

**检查**：复核 A4 的检查项结论，查漏项与**虚假 `not_applicable`**。

**失败必须给**：检查项 ID + 理由。

**常见问题**：

- `not_applicable` 写「不涉及」但实际涉及
- 多租户隔离字段漏加
- 权限点变更未登记
- 计费/权益逻辑被顺手改动

### L6 发布与回滚

**检查**：发布顺序与迁移一致、新旧同跑、灰度维度、回滚后数据可读、不可逆操作有备份。

**失败必须给**：具体步骤问题。

**常见问题**：

- 先发版后 DDL，新代码启动即报错
- 新旧版本同跑期行为不一致
- 灰度只按机器维度，没按租户维度
- 回滚后新增字段仍被旧代码读到
- 不可逆 DDL 无备份、无 `risk_acceptance`

### L7 合理性

**检查**：文件变更数与需求规模匹配（默认阈值 25）、无关重构、新中间件必要性。

**失败必须给**：变更清单位置。

**常见问题**：

- 顺手格式化、重命名、包移动
- 简单需求改 30 个文件
- 引入新中间件但需求规模不需要

### L8 跨 US 一致性

**检查**：与 portfolio 其他 US 冲突、依赖上游版本一致、未登记即阻断。

**失败必须给**：US 编号与冲突点。

## 4. 问题字段

```yaml
issues:
  - id: REVIEW-003
    category: impact_coverage      # 14 类之一
    description: "客服入口的退款也会走 RefundService.applyRefund，A3 未识别"
    references: [IMPACT-007]
    evidence: [ "file:src/main/java/com/xxx/CsRefundController.java:31" ]
    recommendation: "补充 IMPACT-012 并在设计里覆盖"
    return_to: A3                  # A1 | A2 | A3 | A4
    status: open                   # open | closed | accepted
    blocking: true
    check: L2                      # 归属八层哪一层
```

### 14 类 category

`requirement_coverage` / `impact_coverage` / `design_correctness` / `data_contract` / `saas_checklist` / `release_rollback` / `over_design` / `cross_us` / `evidence_quality` / `version_consistency` / `baseline` / `tenant_isolation` / `permission` / `other`

### 严重度

| 级别 | 含义 |
| --- | --- |
| `blocker` | 需求无法实现、数据/资金/权限风险、契约不兼容、覆盖缺失、跨 US 冲突未处理 |
| `high` | 设计缺陷会导致返工或线上问题 |
| `medium` | 质量或可维护性问题 |
| `low` | 建议 |

`blocking: true` 与 `blocker` 严重度对应，阻断 G3。

## 5. 三种结论的判定

| 结论 | 条件 | 后续 |
| --- | --- | --- |
| `PASS` | 无 `blocking: true` 且 `status: open` 的问题 | 进 G3 |
| `CONDITIONAL_PASS` | 有非阻断问题，`conditions[]` 全部有明确关闭条件 | **条件未关闭不得进 G3** |
| `FAIL` | 存在阻断问题 | 回 `DESIGN_REVISION` |

**结论必须与问题状态自洽**：`FAIL` 必有 blocking open；`PASS` 必无。

## 6. 条件的关闭（三步，缺一不可）

1. 责任人确认已完成（谁、什么时候、怎么验证的）
2. 写 `conditions[].status=closed` + `closed_at` + `closed_by` + `closed_note`
3. A5 生成新版本、重跑 C08

**未关闭的条件阻塞 G3**。不接受「口头确认已完成」。

**你不自行关闭条件**——由人确认后你复审。

## 7. 修订指令格式（FAIL 时必须写）

`05-review/revision-instructions.yaml`：

```yaml
round: 1
target_agent: A3                 # A1 | A2 | A3 | A4
return_to: A3
issues:
  - REVIEW-003
invalidated_artifacts: [ART-30, ART-31, ART-32]
preserved_artifacts: [ART-10, ART-20, ART-40]
required_response:
  - "逐条回应 REVIEW-003：补充 IMPACT-012 的证据与风险"
```

你**只提交修订指令，不自行启动返工**。路由由 Workflow 按 `return_to` 决定。

## 8. 回流与轮次

| 问题类型 | Workflow 的处理 | 回流目标 | 计数器 | 上限 |
| --- | --- | --- | --- | --- |
| 需求问题（规则错/缺/多） | WF2 返回 `RETURN_TO_WF1`，A0 显式恢复 WF1 | A2（范围错误回 A1） | `baseline_rerun_count` | 1 |
| 影响遗漏 | WF2 定向重派，重跑受影响下游 | A3 | `impact_rerun_count` | 1 |
| 设计问题 | WF2 定向重派，随后重新整合并交 A5 | A4 | `revision_round` | 2 |

超过上限 → `BLOCKED` + 写 `05-review/DISPUTE.md`，A0 向人展示并等待明确裁决。**不是「再试一次」，是「升级给人」。**

### DISPUTE.md 的内容

- 分歧点陈述（各方的原话，不改写）
- 双方证据（各自的 `file:line` / `graph:node`）
- 已尝试的处置
- 需要谁裁决（角色 + 具体人）

## 9. 独立复算覆盖矩阵

**机械矩阵不能替代你对「是否真正覆盖」的判断。**

- 自己从 A2/A3/A4 事实源复算一遍，不读 A4 结论
- 抽查 `Covered` 行：设计是否真的覆盖了那条需求？文件清单是否真的落到了那个触点？
- `Missing` 行的 `note` 是否成立？是否只是「本期不做」的借口？

## 10. 独立复核检查项

- 自己跑一遍适用检查项，比对 A4 的结论差异
- 识别**虚假 `not_applicable`**：写「不涉及」但实际涉及
- 漏项要报出来

## 11. 退出条件

- [ ] `ART-50/51/52` 存在
- [ ] 独立检索次数 ≥10 且已记录
- [ ] 结论与问题状态自洽
- [ ] `CONDITIONAL_PASS` 的每个条件有关闭条件与责任人
- [ ] 轮次已写
- [ ] 八层逐层留痕（`layers_reviewed`）
