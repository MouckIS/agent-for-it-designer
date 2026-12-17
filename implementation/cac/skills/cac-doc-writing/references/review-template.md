# ART-50 模板（A5 独立评审 · V6）

> ART-50 是 A5 唯一的事实源：结论、问题、条件、独立检索、AC 可验证性复核 `ac_verification[]`、修订指令都在这一个文件里。
> ART-51（评审报告视图）与 ART-53（终止报告视图，仅 `TERMINATED` 时）均由适配器 `--render` 生成，**不手工写**。
> A5 恒为单实例，八层评审在同一上下文完成，独立检索 ≥10 次。

## ART-50 · `05-review/review-report.yaml`

```yaml
artifact:
  id: ART-50
  bundle_id: A5-001
  type: review-report
  version: 1
  baseline_id: BASE-US-2026-001-01
  status: draft
  content_hash: sha256:...

baseline_id: BASE-US-2026-001-01
design_ref: A4-001:v1
reviewed_refs: ["ART-10:v2", "ART-20:v2", "ART-25:v2", "ART-30:v1", "ART-40:v1", "ART-43:v1"]

conclusion: CONDITIONAL_PASS       # PASS | CONDITIONAL_PASS | FAIL
wf2_rework_round: 1                # US 级累计轮次（上限 3）；由 Workflow/A0 计数，不是阶段级/问题类型级

independent_verification:
  queries:
    - query: "applyRefund"
      scope: "RefundService 调用方"
      reused_from_a3: false        # 必须 false
    - query: "csRefund"
      scope: "客服入口 IMPACT-009"
      reused_from_a3: false
    - query: "tenant_context"
      scope: "租户路径"
      reused_from_a3: false
    - query: "feature.flag.refund"
      scope: "配置引用"
      reused_from_a3: false
    # …≥10 条，覆盖全部 mandatory 触点的调用方检索、契约类触点的消费方检索、
    #   租户路径检索、配置引用检索各 ≥1 次
  layers_reviewed: [L1, L2, L3, L4, L5, L6, L7, L8]
  missed_impacts:
    - id: IMPACT-012
      note: "定时补单入口也调用 applyRefund，A3 未识别"
      evidence: "file:src/main/java/com/xxx/RefundJob.java:57"
  coverage_recomputed: true
  checklist_recomputed: true
  project_skill_missing:            # L5 固定记录（适用项目技能缺失时）
    - slot: tenant
      reason: "project-tenant 技能缺失/超出 commit 锚点，公共封装一致性未机械核对"
      blocking: false
  layers:
    L1: { verdict: pass, summary: "R-004 设计覆盖；AC-004 测试落点一致" }
    L2: { verdict: fail, summary: "漏客服与定时入口" }
    L3: { verdict: pass, summary: "..." }
    L4: { verdict: pass, summary: "..." }
    L5: { verdict: pass, summary: "...；project_skill_missing 已记录" }
    L6: { verdict: pass, summary: "..." }
    L7: { verdict: pass, summary: "..." }
    L8: { verdict: pass, summary: "..." }

# ── AC 可验证性复核（必须覆盖全部 automatable=true 的 AC，无 wrong） ──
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
    check: L2

conditions:
  - id: COND-001
    description: "补充客服入口影响点与设计"
    close_condition: "ART-30 新增 IMPACT-012 且 ART-40 覆盖它"
    owner: 张工
    status: open                   # open | closed
    closed_at: null
    closed_by: null
    closed_note: null

checklist:
  - id: S05
    result: pass
    reason: null

# ── 修订指令（FAIL 时必写；原 ART-52 已并入本文件） ──
revision_instructions:
  - round: 1
    target_agent: A3               # A1 | A2 | A3 | A4
    return_to: A3
    issues: [REVIEW-003]
    invalidated_artifacts: [ART-30]
    preserved_artifacts: [ART-10, ART-20, ART-25, ART-40]
    required_response:
      - "逐条回应 REVIEW-003：补充 IMPACT-012 的证据与风险"
```

### 字段纪律

- `conclusion` 必须与 `issues` 自洽：`FAIL` 必有 blocking open；`PASS` 必无。
- `independent_verification.queries` ≥10 条；每条 `reused_from_a3` 必须 `false`；覆盖四类必需检索（每个 mandatory 触点的调用方、契约类消费方、租户路径、配置引用）。
- `layers_reviewed` 八层齐全（L1–L8），并逐层留痕；L5 适用技能缺失时记录 `project_skill_missing`（非阻断）。
- **`ac_verification[]` 覆盖全部 `automatable=true` 的 AC，无 `wrong` 结论**；`wrong` 属于阻断问题（AC 问题 `return_to: A2` 并置 `REBASELINE`；映射问题 `return_to: A4`）；`weak` 为非阻断问题并进 G3 `notes`。
- 每个 issue 必须有 `evidence`、`return_to`、`check`；`FAIL` 时必须有 `revision_instructions[]`。
- `CONDITIONAL_PASS` 的每个条件必须有 `close_condition` 与 `owner`；条件关闭三步缺一不可（责任人确认 → 写 `closed_*` → A5 生成新版本、重跑 C08）；未关闭条件阻塞 G3。
- 轮次使用 `wf2_rework_round`（US 级累计，上限 3）；不要使用阶段级或问题类型级的多个计数器。
- 视角/路由：A5 只提交修订指令，不自行启动返工；需求/AC 问题由 Workflow 置 `REBASELINE` 回 WF1，完成后必须重新过 B0。
- 超限（`wf2_rework_round = 3` 且再触发返工，或门禁人工退回计数超限）→ `TERMINATED`（终态）并渲染 `ART-53`。
- 原 ART-52 修订指令已并入 ART-50；视图 ART-51/ART-53 由适配器渲染，A5 不手写。

## 结论与回流（V6）

| 结论 | 条件 | 后续 |
| --- | --- | --- |
| `PASS` | 无 `blocking: true` 且 `status: open` 的问题 | 进 G3 |
| `CONDITIONAL_PASS` | 有非阻断问题，`conditions[]` 全部有明确关闭条件与责任人 | 条件未关闭不得进 G3；`CONDITIONAL_RESOLUTION` |
| `FAIL` | 存在阻断问题（需求无法实现、数据/资金/权限风险、契约不兼容、覆盖缺失、跨 US 冲突未处理、AC 断言不成立） | 回 `DESIGN_REVISION`；需求/AC 问题置 `REBASELINE` |

| 事件 | 计数 | 回流目标 |
| --- | --- | --- |
| A5 `FAIL`（任何问题类型） | `wf2_rework_round += 1` | 按 `return_to` 回 A3 或 A4；需求与 AC 问题置 `REBASELINE` 回 WF1 并重过 B0 |
| G2 `REJECTED` 后重跑 A3 | `wf2_rework_round += 1` | A3 |
| G3 `REJECTED` 后重跑 A3/A4 | `wf2_rework_round += 1` | 按 `rejected_to`；回 A1/A2 时置 `REBASELINE` |
| `REBASELINE` 修复后重新进 WF2 | `wf2_rework_round += 1` | WF1 → B0 → WF2 |
| A3 自环补证 | 不单独计数；同一阶段第 3 次自环 `wf2_rework_round += 1` | A3 |
| 子代理空返回后重试一次 | 不计数 | 同阶段 |

门禁人工退回使用独立计数（`g1_rejection_count` 上限 3、`g2_rejection_count` 上限 3、`g3_rejection_count` 上限 2）；超限同样 `TERMINATED`。**超限不是 `BLOCKED`、不是停点、不是第 4 轮。**

## ART-51 视图 · `05-review/review-report.md`（**不手工写**）

由适配器 `node .cac/lib/verify.mjs --us <US> --render ART-51` 从 ART-50 现取现生成。视图不版本化、不参与判定。章节骨架：

```markdown
# 设计评审报告

## 1. 评审结论
## 2. 独立检索记录
## 3. 八层评审逐层结论
## 4. A3 未识别的触点
## 5. 问题清单
## 6. 条件与关闭要求
## 7. AC 可验证性复核（ac_verification）
## 8. 覆盖矩阵独立复算
## 9. 检查项复核
## 10. 修订指令
```

## ART-53 视图 · `05-review/termination-report.md`（仅 `TERMINATED` 时，**不手工写**）

由适配器 `node .cac/lib/verify.mjs --us <US> --render ART-53` 从 `ART-00` / `ART-50` / `ART-30` / `ART-40` 机械投影；它是终止的唯一交付物，必须有四节：

```markdown
# US-2026-001 终止报告（返工 3 轮未收敛）

## 一、未决问题（按阻断性排序，含三轮轨迹）
## 二、三轮返工轨迹（表格：轮次/触发/回流目标/本轮改了什么/A5 结论）
## 三、如果继续，建议怎么做（由 A5 最后一轮 revision_instructions 投影，不改写、不新增判断）
## 四、已确认可用的部分（ART-20/ART-25 已过 G1+B0 可复用；逐条标注 ART-30/ART-40 可用性与失效范围）
```

终止时保留全部已完成产物，标 `artifact.status = draft` 并记录失效范围；`ART-53` 是唯一交付物。重做必须新建 US 实例，并以旧实例 `ART-53` 作为输入（`ART-01.prior_termination_ref`）。
