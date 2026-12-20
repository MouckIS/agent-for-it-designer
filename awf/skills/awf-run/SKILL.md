---
name: awf-run
description: AWF 推进操作技能（仅 A0 主线程，仅用户手动调用）：按当前状态从 WF1/B0/WF2 的固定入口推进，消费 Workflow 返回的停点与建议；由 A0 写状态迁移、返工计数、阻塞/终止记录与 ART-53。不在对话里临时编排专业 Agent。
disable-model-invocation: true
---

# awf-run · 推进流程

**只有 A0 主线程加载；只有用户能调用。** 任何专业分析都走固定 Workflow，A0 不亲自补写规则、影响、设计或评审。

## 0. 先看状态（只读）

```bash
node awf/lib/verify.mjs --us <US-ID> --manifest
node awf/lib/verify.mjs --us <US-ID> --stage <适用阶段>
```

## 1. 按当前状态选择唯一下一步

| 状态 | 动作 |
| --- | --- |
| `已创建` | 先按 `awf-start` 做 Preflight；ready 后 `transition --to 基线已确认` |
| `基线已确认` | A0 `transition --to 需求获取中`；调用 Workflow `awf-wf1`（args: usId, changeTier, root, maxActions） |
| `需求获取中` | 恢复 `awf-wf1`（args.revision 传入修订指令） |
| `需求结构化中` | 恢复 `awf-wf1`（args.answers 或 consumeAnswers 回收 G1 答复时） |
| `等待需求确认` | 等 G1：`awf-gate G1`（先渲染 ART-26，回收全部答复 → 写 answers → 恢复 WF1 生成 A2 新版本 → 重验 → 写 G1=通过）→ 然后运行 **B0** |
| `基线已冻结` | A0 `transition --to 影响分析中`；调用 `awf-wf2` |
| `影响分析中` | 恢复 `awf-wf2` |
| `等待影响确认` | 等 G2：`awf-gate G2`；通过后记 G2=通过并 `transition --to 技术设计中`；以 `args.resumeFrom="A4"` 恢复 `awf-wf2` |
| `技术设计中` / `独立评审中` | 恢复 `awf-wf2`（按 args.resumeFrom/revision） |
| `条件关闭中` | A0 组织落实并收集关闭证据；条件全部 `已关闭` 后以 `args.resumeFrom="A5"` 恢复 `awf-wf2` 让 A5 复审 |
| `设计返工` | 读 ART-50.revision_instructions[]；A0 应用返工计数（`state-cli --action rework`）→ `transition --to 影响分析中/技术设计中`；以 args.revision={return_to,round,text} 恢复 `awf-wf2` |
| `重建基线` | A0 保存 WF2 交接包并 `transition --to 需求获取中/需求结构化中`；恢复 `awf-wf1`（revision.return_to=A1/A2）→ 修复完成后再过 B0（新 baseline_id）→ 重启 WF2 |
| `等待交付确认` | 等 G3：`awf-gate G3`；通过后所有 bundle 置 `定稿`、写 `frozen_at`、迁 `已完成`，A0 正式交付 |
| `等待依赖` | 记录依赖与解除条件；解除后 `transition` 回原阶段；超时转 `阻塞` |
| `阻塞` | 把阻断卡交给用户；人给出解除说明后 `state-cli --action transition --to <恢复状态>`（仅 A0）；按 return_to 恢复 |
| `已完成` / `已终止` | 终态，无出边；不得恢复。重做必须新建实例 |

## 2. Workflow 调用

```text
Workflow({ name: "awf-wf1", args: { usId:"<US-ID>", changeTier:"标准", root:"docs/awf", maxActions:8 } })
Workflow({ name: "awf-wf2", args: { usId:"<US-ID>", changeTier:"标准", root:"docs/awf", maxActions:8 } })
Workflow({ name: "awf-wf2", args: { usId:"<US-ID>", resumeFrom:"A4" } })           // G2 通过后
Workflow({ name: "awf-wf2", args: { usId:"<US-ID>", resumeFrom:"A5" } })           // 条件关闭后复审
Workflow({ name: "awf-wf2", args: { usId:"<US-ID>", revision:{ return_to:["A3"], round:2, text:"..." } } })
Workflow({ name: "awf-wf1", args: { usId:"<US-ID>", answers:[...], resumeFrom:"A2" } })
```

## 3. 处理 Workflow 返回值（A0 只写状态与记录，不改专业产物）

- `stop=等待需求确认`：把 `art26` 交人；不要把内部调度细节转嫁给用户。
- `stop=等待影响确认`：把 `gatePreview`/`gateSignals` 与 未建模影响源数交人；`阻断` 不阻断进门禁。
- `stop=等待交付确认`：交 G3 前置与交付摘要。
- `stop=条件关闭中`：把未关闭条件列给人，由责任人提交关闭证据；A5 复审前不得进 G3。
- `stop=设计返工`：`state-cli --action rework` 应用计数（若返回 `terminated=true` 则已写 ART-53 且状态已终止）；随后 `transition --to 设计返工`，再按 revision 恢复 WF2。
- `stop=重建基线`：保存交接包（handoff）；`state-cli --action rework`；`transition --to 重建基线`；交 A0 恢复 WF1；修复后必须重跑 B0（`baseline.mjs --apply`，新 `baseline_id`）。
- `stop=已终止` 或 `termination`：`state-cli --action terminate --reason 返工超限|门禁退回超限|预算耗尽`（若尚未终止）→ 写 ART-53 → 向人交付终止报告与可用产物清单，不输出「已完成」。
- `stop=阻塞`：`state-cli --action block --type ... --stage ... --summary ... --return-to ... --needs ...`；把阻断卡交人。
- `status=max_actions`：再次执行 `awf-run` 从 cursor 继续。

## 4. B0 基线冻结（仅 G1 通过后）

```bash
# 先预览（只读、只算、只返回）
node awf/lib/baseline.mjs --us <US-ID> --root docs/awf
# A0 写入 ART-00.baselines[] 与 baseline_freeze（A0 操作）
node awf/lib/baseline.mjs --us <US-ID> --apply
# 通过后迁移状态
node awf/lib/state-cli.mjs --us <US-ID> --action transition --to 基线已冻结 --reason "G1 通过且 B0 冻结 passed=true"
```

失败不写半份；B0 失败状态不变，停在 `等待需求确认`；修复后重跑。

## 5. 返工计数与终止（A0 用 state-cli 执行）

```bash
node awf/lib/state-cli.mjs --us <US-ID> --action rework --detail "A5 不通过 → A3/A4 设计返工"
node awf/lib/state-cli.mjs --us <US-ID> --action terminate --reason 返工超限|门禁退回超限|预算耗尽|不可恢复缺陷
```

- `wf2_rework_round` 上限 2：达到 2 且再次触发返工 → `已终止` + `05-review/termination-report.md`；不是第 3 轮。
- `已终止` 是终态；A0 向人交付 ART-53 + 保留产物可用性清单，保留全部产物并标注可用性（`preserve_partial: true`）。

## 6. G3 通过后的收尾

1. 所有 bundle 的 `artifact.status` 置 `定稿`（旧版本保持 `定稿` 与 `frozen_at`；历史保留 Git），写 `frozen_at`。
2. 状态 `已完成`（终态）；A0 按 §15.3 交付：需求基线、影响与风险、TDD 交接包（ART-20.acceptance_criteria + ART-40.ac_test_mapping）、覆盖矩阵（复算）、评审与审批摘要。
3. 重渲染视图（不落盘）；`ART-53` 只在终止时产出。

## 7. 边界

- 不亲自补写专业结论；不替人审批；不绕过门禁；不修改被冻结产物。
- 报闸门/停点时，必须把**问题、证据摘要、需要人做的决定**交给人，并记录真实结论。
