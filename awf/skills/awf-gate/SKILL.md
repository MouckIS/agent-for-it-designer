---
name: awf-gate
description: AWF 人工门禁操作技能（仅 A0 主线程，仅用户手动调用）：展示 G1/G2/G3 阻断项/前置与待决策项，记录人的明确决定与答复，推进状态；G1 通过后启动 B0。阻断项未清零时拒绝写通过；绝不自动通过。
disable-model-invocation: true
---

# awf-gate · 人工门禁

**只有 A0 主线程加载；只有用户能调用。** 人作出决定后由 A0 用 `state-cli` 记录。

## 0. 五条不可退让

1. **只有 A0 通过操作技能能写审批记录**（K9）；A1–A5、Workflow 都不能写 `通过`。
2. **审批结论记录真实决定**：只记 `status` / `decided_at` / `notes` / `decisions` / `accepted_gaps` / `rejected_to`，**不记录个人姓名类字段**；禁止代填、默认同意、未回复记为通过。
3. **审批对象是事实源**（YAML），Markdown 视图只作阅读辅助。
4. **阻断项必须逐条清零**（稳定 ID 引用），不是「整体感觉可以」。
5. **超时不改变结论**（SLA 只提醒升级）；**退回必须给去向** `rejected_to ∈ {A1,A2,A3,A4}` 且写原因。

## 1. 预览（不写记录）

```bash
node awf/lib/verify.mjs --us <US-ID> --gate G1      # 阻断项 G1-B01..G1-B11
node awf/lib/verify.mjs --us <US-ID> --gate G2      # 阻断项 G2-B01..G2-B08
node awf/lib/verify.mjs --us <US-ID> --gate G3      # 前置 G3-P01..G3-P10
node awf/lib/verify.mjs --us <US-ID> --render ART-26 --json   # G1 问题清单（带答复状态）
```

退出码 0 表示当前 blockers 已清零；1 表示仍有 hit 或待人工确认项。

## 2. G1 需求确认

审批对象：`ART-20`（含 acceptance_criteria）、`ART-26` 问题清单（带答复）。十一条阻断项 `G1-B01`–`G1-B11`。

通过前必须按顺序：

1. 人逐条回答 ART-26 全部问题；A0 把答复录入 `ART-00.answers[]`（**只记录，不改写、不推断、不合并**）：
   ```bash
   node awf/lib/state-cli.mjs --us <US-ID> --action answer --q-id Q-001 \
     --answer "回答原文" --answered-at 2026-12-17T10:00:00Z --source "G1 评审会议纪要"
   ```
2. A0 恢复 WF1（`args.consumeAnswers=true` 或 `resumeFrom:"A2"`）让 A2 消费答复生成新版本 `ART-20`（旧版本标 `已替代`）。
3. 适配器重跑 C01/C02/C09/C26/C27 并重新渲染 ART-26（`verify --stage A2`、`--stage G1`、`--render ART-26`）。
4. 全部问题有答复且机械校验通过后，A0 写入 `approvals.G1`（**只记 通过**；没有待定延期）：
   ```bash
   node awf/lib/state-cli.mjs --us <US-ID> --action gate --gate G1 --decision 通过 \
     --decided-at 2026-12-17T10:10:00Z --notes "..." --decisions '[]'
   ```
5. **然后启动 B0**（不是直接 WF2）：
   ```bash
   node awf/lib/baseline.mjs --us <US-ID> --apply
   node awf/lib/state-cli.mjs --us <US-ID> --action transition --to 基线已冻结 --reason "G1 通过且 B0 passed=true"
   ```

**驳回**：范围问题回 `A1`（`需求获取中`），规则/AC/决策问题回 `A2`（`需求结构化中`）；
```bash
node awf/lib/state-cli.mjs --us <US-ID> --action gate --gate G1 --decision 驳回 \
  --decided-at <ISO> --notes "驳回原因" --rejected-to A2
```
计入 `g1_rejection_count`（上限 2；超限 `已终止` + ART-53）。SLA 2 个工作日；超 5 个工作日升级，**仍不自动通过**。

## 3. G2 影响确认

审批对象：`ART-30`（含证据清单与缺口）。阻断项 `G2-B01`–`G2-B08`；首屏展示 `gateSignals` 与「未建模/未确认的影响源：N 个」（`unmodeled[]` 数量），`unmodeled[]` 非空时 G2 审批记录 `notes` 必须写明接受与澄清路径。

- 有 `阻断` 且证据齐全：正常进入 `等待影响确认`；`阻断` 必须逐条三选一处置（`已接受` 带 mitigation / `已修复` / `已否决` 说明误报原因），记录在 `decisions` 中（如 `[{"IMPACT-011":"接受风险，上线前预发验证"}]`）。
- 缺口接受写入 `accepted_gaps`（只装 impact_id，具体承诺写 decisions；或对象条目带 mitigation）；G2-G3 要求 accepted_gaps 每项有 mitigation。
- 必须确认九项（§8.11：影响面完整性、风险分级、必改真伪、可能不改理由、缺口接受、跨 US 冲突排期、biz_impact 覆盖、外部 actor 与未建模检查口径）。
- 通过：
  ```bash
  node awf/lib/state-cli.mjs --us <US-ID> --action gate --gate G2 --decision 通过 \
    --decided-at <ISO> --notes "..." \
    --decisions '[{"IMPACT-011":"接受缺口，上线前预发验证"}]' \
    --accepted-gaps '["IMPACT-011"]'
  node awf/lib/state-cli.mjs --us <US-ID> --action transition --to 技术设计中 --reason "G2 通过"
  ```
- 驳回：`--decision 驳回 --rejected-to A3 --notes "..."` 并迁回 `影响分析中`；计入 `g2_rejection_count` 与 `wf2_rework_round`（上限 2，任一超限即 `已终止`）。SLA 1 个工作日。

## 4. G3 设计交付确认

审批对象：`ART-40`（含 ADR、文件清单、迁移回滚、AC→测试映射）、覆盖矩阵（`verify --coverage` 复算）、`ART-50`（结论/问题/条件/AC 复核）。十条前置 `G3-P01`–`G3-P10`（含 C25/C28、rollback 四段、批次冲突、deviations.waiver_ref、不可逆 DDL risk_acceptance、accepted_gaps.mitigation）。

- `notes` 必须包含：已知未覆盖 N 处（如有）与接受说明；`unmodeled[]` 非空时写明「已知 N 个未建模影响源，已接受」及跟进；`ac_test_mapping` 覆盖=部分/无 的条目逐条说明如何补齐；项目技能未加载时写「本次未加载 N 个项目技能，公共封装一致性未机械核对」。
- 通过：
  ```bash
  node awf/lib/state-cli.mjs --us <US-ID> --action gate --gate G3 --decision 通过 \
    --decided-at <ISO> --notes "已知 0 处未覆盖；未建模影响源 0 个；..."
  ```
  然后 A0：所有 bundle `artifact.status=定稿`、写 `frozen_at`、`transition --to 已完成`、正式交付（TDD 交接包等）。
- 驳回：`--decision 驳回 --rejected-to A1|A2|A3|A4 --notes "..."`；回 A1/A2 时置 `重建基线`；回 A3/A4 恢复 WF2；计入 `g3_rejection_count` 与 `wf2_rework_round`（上限 2，超限 `已终止`）。SLA 3 个工作日。

## 5. 纪律

- 未回复、超时、沉默均不等于通过；超时只提醒升级。
- 没有「部分通过」：非阻断待定项写入 `notes` 或 `decisions`。
- `decided_at` 必须显式给出；缺 `decided_at` 的审批记录无效，不得推进。
- 审批通过但仍有未处置阻断项 → `state-cli` 拒绝写入（退出码 1）。
