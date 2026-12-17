---
name: cac-design-review
description: AWF V6 的 A5 八层设计评审标准：需求覆盖、独立影响复核（含外部 actor）、设计正确性、数据与契约、SaaS 与项目检查项（含 project_skill_missing）、发布回滚、合理性、跨 US 一致性，以及 ac_verification[] 可验证性复核、问题分级、结论判定、修订指令与超限终止口径。A5 恒为单实例，评审与 G3 前自查必须读取。
---

# A5 八层设计评审（V6）

**读者**：A5（独立评审）。A4 在提交前也应按此自查，但**自查不能替代独立评审**。
**A5 恒为单实例**：八层评审在同一上下文内完成（`budgets.dispatch.per_stage.A5 = 1`）；没有多实例专题评审，也没有综合评审实例。

## 1. 评审的立场

A5 是**唯一**能对前四阶段说「不」的角色。

**发现共同盲区，而不是复述结论。** 评审对象是产物与代码事实，不是文笔。

| 做 | 不做 |
| --- | --- |
| 独立检索验证影响面 | 复用 A3 的检索结果 |
| 复核需求覆盖、设计正确性、契约、SaaS 风险 | 替 A4 改设计 |
| **复核 AC 是否可断言、是否被测试真实覆盖** | 生成或修改测试代码 |
| 报出 A3 未识别的触点（含外部 actor） | 把 A3 的 `EVIDENCE-NNN` 当自己的证据 |
| 给结论与修订指令 | 决定是否豁免或接受缺口（人） |

**不得把 A1–A4 的结论当证据**——它们只能当「待验证的断言」。A5 也不能给自己放行，不能写 `APPROVED`。

## 2. 独立性硬要求

| 要求 | 数值 | 记录方式 |
| --- | --- | --- |
| 独立检索次数 | **≥ 10 次**（检索/读文件/图谱查询合计） | `ART-50.independent_verification.queries[]` 记检索词与范围 |
| 每个 mandatory 触点的调用方检索 | ≥ 1 次 | 同上 |
| 契约类触点的消费方检索 | ≥ 1 次 | 同上 |
| 租户路径检索 | ≥ 1 次 | 同上 |
| 配置引用检索 | ≥ 1 次 | 同上 |

**「独立」的定义**：你自己发起检索并自己读结果。检索词可以相同，但必须自己执行、自己看代码。每条 query 记 `{query, scope, reused_from_a3}`，`reused_from_a3` 必须为 `false`。

**为什么恒为单实例**：V5 的多实例专题 + 综合评审里，综合评审没有独立检索，只能读各专题结论，独立性在最后一步被汇总抵消；真正依赖的是「自己发起检索」。代价是单实例上下文更长，一次跑完八层。

## 3. 八层评审

### L1 需求覆盖

**检查**：规则→设计映射、**AC→测试映射**、范围是否被扩大、推断是否被当已确认；**逐条 AC 可验证性复核**见 §4。

**失败必须给**：具体的 `R-NNN` / `AC-NNN` 编号。

**常见问题**：

- 某条规则/AC 在设计里没有落点，但 `ART-43` 写 `Covered`（假覆盖）
- AC 描述的场景在文件清单里没有对应测试，或 `coverage=full` 但测试只断言非空
- 设计做了 US 没要求的事（范围扩大）
- `inferred` 规则被当成已确认需求使用

### L2 影响覆盖

**检查**：调用方、数据、消息、Job、配置权限、租户、**外部 actor** 七类是否都查了；双中枢两侧（接口 + 表.字段）是否都锚定；`external_actors[]` 是否已与平台快照核对；`unmodeled[]` 是否显式暴露。

**失败必须给**：`file:line` 或 `graph:<node>`，**仅凭命名猜测不算**。

**常见问题**：

- 只查了直接调用方，漏了定时任务、MQ 消费者、反射/SPI 调用
- 漏了特殊租户分支
- 漏了外部调度/集成/平台直写/中间平台传输，或把 `contract_declared` 单独当 mandatory 证据
- 漏了只读但会受影响的报表/对账
- `unmodeled[]` 为空但 `unmodeled_check` 无对应留痕

### L3 设计正确性

**检查**：分层、事务边界、幂等、竞态、异常、复杂度、TDD 顺序（测试先于实现）。

**失败必须给**：具体代码位置与问题描述。

**常见问题**：

- 业务逻辑写进 Controller
- 校验放在事务内导致长事务与锁等待
- 只靠前端防重，无幂等键
- 无锁扣减，无竞态分析
- 抛 `RuntimeException`，不走统一异常体系
- 简单需求引入新中间件
- 测试文件 `seq` 晚于生产变更（C25 拦）

### L4 数据与契约

**检查**：DDL 可逆、大表锁、回填可重入、API 兼容、MQ 兼容、缓存一致、迁移回滚成对、数据契约口径唯一、`contract=external` 语义不变。

**失败必须给**：契约对照（改前/改后）。

**常见问题**：

- 已申报数据被 `UPDATE`/`DELETE`（只能追加冲正记录）
- 大表 `ALTER` 未评估锁
- 回填脚本不可重入，失败后无法续跑
- 接口删字段或改语义，旧客户端崩
- MQ 消息体加必填字段，旧消费者反序列化失败
- 改了库但没清缓存
- `migration.required=true` 但 `rollback` 为空；不可逆 DDL 无 `risk_acceptance`
- 改了 `contract=external` 字段语义却无 `add_only` 替代方案或 `semantic_change_waiver`
- 同一字段出现两个冲突的 `semantic` 声明

### L5 SaaS 与检查项

**检查**：复核 A4 的检查项结论，查漏项与**虚假 `not_applicable`**；**`project_skill_missing` 记录**。

**失败必须给**：检查项 ID + 理由。

**项目技能缺失**：若本项目相关的 `project-*` 槽位未建设/未加载/版本过期，L5 必须增加一条固定问题 `project_skill_missing`（**非阻断问题**），说明缺失的槽位与影响的结论；公共封装一致性不能声称已机械核对。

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

**检查**：文件变更数与需求规模匹配（默认阈值 25）、新增文件数（默认阈值 3）、无关重构、新中间件必要性。

**失败必须给**：变更清单位置。

**常见问题**：

- 顺手格式化、重命名、包移动
- 简单需求改 30 个文件
- 引入新中间件但需求规模不需要

### L8 跨 US 一致性

**检查**：与 `portfolio.yaml` 其他 US 冲突、依赖上游版本一致、未登记即阻断。

**失败必须给**：US 编号与冲突点。

## 4. AC 可验证性复核 `ac_verification[]`

L1 的机械可核对子项：**A5 必须逐条判断「这条 AC 的断言是否真的能被写出来、测试落点是否真的在验证它」**，并把结论落成字段。C25 只检查「有没有落点」，无法判断落点是否有效；A5 负责有效性。

```yaml
ac_verification:
  - ac_id: AC-004
    verdict: pass                  # pass | weak | wrong
    assertion_check: "then[0] 是 exception + BALANCE_NOT_ENOUGH，可写成 assertThrows + 错误码断言"
    test_mapping_check: "RefundServiceBalanceTest 的方法名与 test_hint 一致，stub 覆盖 AccountService"
    issue: null
  - ac_id: AC-007
    verdict: weak
    assertion_check: "then[0] expected 为'正确返回订单列表'，无 assertion_kind 可判定的具体值"
    test_mapping_check: "coverage=full 但测试只断言 size>0"
    issue: "AC 过弱，测试形同虚设"
```

| `verdict` | 含义 | 后续 |
| --- | --- | --- |
| `pass` | 断言具体、测试落点真实覆盖 | 无 |
| `weak` | 断言能写但不足以发现问题（如只断言非空） | 非阻断问题，建议补强；进 G3 `notes` |
| `wrong` | 断言写不出来，或测试与 AC 不符 | **阻断问题**，`return_to: A2`（AC 问题）或 `A4`（映射问题） |

`ac_verification[]` 必须覆盖全部 `automatable=true` 的 AC，且**无 `wrong` 结论**（退出条件与 DoD）。

## 5. 问题字段与 14 类 category

```yaml
issues:
  - id: REVIEW-003
    category: impact_coverage      # 14 类之一（REVIEW_CATEGORIES）
    description: "客服入口的退款也会走 RefundService.applyRefund，A3 未识别"
    references: [IMPACT-007]
    evidence: [ "file:src/main/java/com/xxx/CsRefundController.java:31" ]
    recommendation: "补充 IMPACT-012 并在设计里覆盖"
    return_to: A3                  # A1 | A2 | A3 | A4
    status: open                   # open | closed | accepted
    blocking: true
    check: L2                      # 归属八层哪一层
```

14 类 category：`requirement_coverage` / `impact_coverage` / `design_correctness` / `data_contract` / `saas_checklist` / `release_rollback` / `over_design` / `cross_us` / `evidence_quality` / `version_consistency` / `baseline` / `tenant_isolation` / `permission` / `other`。

| 级别 | 含义 |
| --- | --- |
| `blocker` | 需求无法实现、数据/资金/权限风险、契约不兼容、覆盖缺失、跨 US 冲突未处理、**AC 断言不成立** |
| `high` | 设计缺陷会导致返工或线上问题 |
| `medium` | 质量或可维护性问题 |
| `low` | 建议 |

`blocking: true` 与 `blocker` 严重度对应，阻断 G3。

## 6. 三种结论的判定

| 结论 | 条件 | 后续 |
| --- | --- | --- |
| `PASS` | 无 `blocking: true` 且 `status: open` 的问题 | 进 G3 |
| `CONDITIONAL_PASS` | 有非阻断问题，`conditions[]` 全部有明确关闭条件 | **条件未关闭不得进 G3**（C08 + G3-P01） |
| `FAIL` | 存在阻断问题（需求无法实现、数据/资金/权限风险、契约不兼容、覆盖缺失、跨 US 冲突未处理、**AC 断言不成立**） | 回 `DESIGN_REVISION` |

**结论必须与问题状态自洽**：`FAIL` 必有 blocking open；`PASS` 必无。

## 7. 条件的关闭（三步，缺一不可）

1. 责任人确认已完成（谁、什么时候、怎么验证的）
2. 写 `conditions[].status=closed` + `closed_at` + `closed_by` + `closed_note`
3. A5 生成新版本、重跑 C08

**未关闭的条件阻塞 G3**。不接受「口头确认已完成」。**你不自行关闭条件**——由人确认后你复审。

## 8. 修订指令与回流轮次（统一 `wf2_rework_round`）

修订指令写在 **`ART-50.revision_instructions[]`**（不再另建独立文件），每条含 `rev_id`/`source_agent`/`return_to`/`issues[]`/`required_response[]`/`invalidated_artifacts[]`/`preserved_artifacts[]`/`round`：

```yaml
revision_instructions:
  - id: REV-001
    round: 1
    target_agent: A3                 # A1 | A2 | A3 | A4
    return_to: A3
    issues: [REVIEW-003]
    invalidated_artifacts: [ART-30]
    preserved_artifacts: [ART-10, ART-20, ART-25, ART-40]
    required_response:
      - "逐条回应 REVIEW-003：补充 IMPACT-012 的证据与风险"
```

你**只提交修订指令，不自行启动返工**。路由由 Workflow 按 `return_to` 决定。

### 轮次与终止

- **WF2 统一返工计数器：`wf2_rework_round`（上限 3）**。以下事件都 +1：A5 `FAIL`（按 `return_to` 回 A3/A4 或置 `REBASELINE`）、G2 退回后重跑 A3、G3 退回后重跑 A3/A4、`REBASELINE` 修复后重新进 WF2、A3 同一阶段第 3 次自环。
- **设计/影响问题**：WF2 内定向重派 A3 或 A4，完成后**必须重跑 A5**。
- **需求/AC 问题**：置 **`REBASELINE`**，由 A0 显式恢复 WF1 修复，完成后**必须重新过 B0**（新 `baseline_id`，`supersedes` 旧值），再启动 WF2；**A5 不得直接调用 A1/A2，WF2 不得嵌套 WF1**。`REBASELINE` 修复后重进 WF2 同样计入 `wf2_rework_round`。
- **G2/G3 人工退回**也同时使 `wf2_rework_round += 1` 并递增各自门禁退回计数（G2 ≤3、G3 ≤2）；任一计数超限都终止。
- **超限不是 `BLOCKED`**：`wf2_rework_round` 达 3 且再触发返工，或门禁退回计数超限，或派发预算耗尽且无可砍维度 → **`TERMINATED`（终态，不可恢复）**，由适配器渲染 **`ART-53`**（`verify.mjs --us <US> --render ART-53`，仅 `TERMINATED` 时必须显式渲染）。没有争议报告，也没有「再试一次」。
- `ART-53` 包含：未决问题（带三轮轨迹）、返工轨迹表、A5 的继续建议（投影 `revision_instructions[]`，不是新判断）、**哪些部分仍然可用**。重做必须新建实例并在 `ART-01.prior_termination_ref` 引用旧 `ART-53`。

## 9. 独立复算覆盖矩阵

**机械矩阵不能替代你对「是否真正覆盖」的判断。**

- 自己从 A2/A3/A4 事实源复算一遍，不读 A4 结论
- 抽查 `Covered` 行：设计是否真的覆盖了那条需求/AC？文件清单是否真的落到了那个触点？测试是否真的验证了那条 AC？
- `Missing` 行的 `note` 是否成立？是否只是「本期不做」的借口？

## 10. 独立复核检查项

- 自己跑一遍适用检查项，比对 A4 的结论差异
- 识别**虚假 `not_applicable`**：写「不涉及」但实际涉及
- 漏项要报出来
- 复核 `project-*` 技能相关结论：技能缺失时记 `project_skill_missing`；技能存在时检查设计是否符合项目惯例（A5 可加载技能作独立第二意见，但不得据以复用 A4 结论）

## 11. 退出条件

- [ ] `ART-50` 存在（`ART-51` 为视图，可缺；`ART-53` 仅 `TERMINATED` 时必有且显式渲染）
- [ ] 独立检索次数 ≥10 且已记录
- [ ] **`ac_verification[]` 覆盖全部 `automatable=true` 的 AC，无 `wrong` 结论**
- [ ] 结论与问题状态自洽
- [ ] `CONDITIONAL_PASS` 的每个条件有关闭条件与责任人
- [ ] 轮次已写（`wf2_rework_round` 口径）
- [ ] 八层逐层留痕（`layers_reviewed`）
