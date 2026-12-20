# AWF · Agent 工作流（`./awf`）

**交付的是编排与校验资产，不是应用代码。** 不写业务代码、不做 Code Review、不做发布。

设计基线：仓库根 [`Agent技术方案/README.md`](../Agent技术方案/README.md)（分章节文档位于 `Agent技术方案/`）。
本目录是这套设计的落地实现；设计文档中出现的 `.cac/` / `.cac/cac-config.yaml` 是路径约定示例，本实现统一落在 **`awf/`** 与 **`awf/awf-config.yaml`**，产物仍写 `docs/awf/<US-ID>/`。

---

## 1. 它是什么

| 组成 | 位置 | 作用 |
| --- | --- | --- |
| 入口约定 | [`AWF.md`](./AWF.md) | 三层责任边界、硬性规则、何时启用 |
| 配置根 | [`awf-config.yaml`](./awf-config.yaml) | 路径与默认值的**唯一事实源**（paths / fetch / branch / external_platforms / budgets / limits / change_classes / acceptance / project_skills / baseline …） |
| 两个固定 Workflow | [`workflows/wf1-requirement.js`](./workflows/wf1-requirement.js)、[`workflows/wf2-design.js`](./workflows/wf2-design.js) | WF1：Preflight→取数→A1→A2→ART-26→`等待需求确认`；WF2：入口 C28→A3→G2→A4→A5→G3/条件关闭/返工/终止/重建基线 |
| 五个专业 Subagent | [`agents/`](./agents/) | A1 需求获取、A2 需求结构化、A3 影响分析（五维度+整合）、A4 技术设计、A5 独立评审 |
| 确定性适配器 | `lib/verify.mjs` + `lib/*.mjs` | C01–C29、覆盖矩阵复算、视图渲染、取数、B0 冻结、分支脚本、外部平台占位、派发预算、Preflight、变化分类、A0 写入口 |
| B0 基线冻结器 | [`lib/baseline.mjs`](./lib/baseline.mjs) | G1 通过后的入口校验 → `baseline_id`（序号递增）→ 记录输入版本 → `ART-00.baseline_freeze` + WF2 启动清单 |
| 代码基线分支脚本 | [`lib/branch.mjs`](./lib/branch.mjs) | 轻量=当前工作树；标准=只读分析工作树；严格=干净+基线分支；reuse 校验 HEAD |
| 外部平台占位 CLI | [`lib/ext.mjs`](./lib/ext.mjs) | `kg` / `runtime` / `registry` / `observe` / `platform`，返回约定结构或明确不可用原因 |
| 操作/领域/项目技能 | [`skills/`](./skills/) | 10 个领域+操作技能 + project-index + 8 个项目技能槽位（占位，待使用方填充） |
| 自测 | [`test/run-all.mjs`](./test/run-all.mjs) | 适配器/规则/取数/分支/占位/端到端/编排/结构一致性 |

**零 npm 依赖**：YAML 子集解析/序列化由 [`lib/yaml.mjs`](./lib/yaml.mjs) 自实现（目标仓库是 Java 项目，不应为它装 node_modules）。

## 2. 安装与使用

本目录是一个 Claude Code 插件（`awf`）：

```bash
# 本地目录直接加载（开发/验证）
claude --plugin-dir /path/to/agent-for-it-designer/awf
```

也可按 Claude Code 插件 marketplace 方式安装。安装后组件带 `awf:` 命名空间前缀。

**操作技能只能由用户手动调用**：六个操作技能（`awf-start` / `awf-run` / `awf-gate` / `awf-status` / `awf-rerun` / `awf-batch`）都带 `disable-model-invocation: true`。模型不能自行触发它们——否则模型就能自己给自己放行（P6 人工最终决策）。

### 目标仓库使用前准备

Preflight（以及 C12）会按 `awf/awf-config.yaml` 的 `paths` 核对环境基线。目标仓库至少需要：

- 根目录 `AGENTS.md` 的第 1 章（L0 平台架构知识）与第 2 章（L1 子产品边界知识）；
- `awf-start` 登记的人工基线 `environment_baseline`：`repository.base_commit`、`worktree`（真实 git 工作树）、`knowledge_graph`、`documentation.docs[]`（每份规范含 `doc_id/title/version/status: 有效/effective_from/applicable_modules/path`，`path` 真实存在）、`skills`、`knowledge_layers{l0,l1}`、`runtime_channels`、`modules`；
- 可选 L2 模块知识与术语表按需创建；缺失按 `evidence-gap` 降级，不阻断。

`awf-config.yaml` 里的 `knowledge.*` 路径按目标仓库根解析；本仓库自测夹具使用临时 git 仓库与绝对路径，不依赖本仓库存在 `AGENTS.md`。

## 3. 快速开始

```bash
# 1. 启动：准备代码基线分支（轻量/标准/严格）并登记人工基线
node awf/lib/branch.mjs --us US-2026-001 --tier 标准 --action prepare --apply
node awf/lib/state-cli.mjs --us US-2026-001 --action init --tier 标准 --baseline-json @env-baseline.json
node awf/lib/preflight.mjs --us US-2026-001
node awf/lib/state-cli.mjs --us US-2026-001 --action transition --to 基线已确认 --reason "Preflight 通过"

# 2. WF1：取数（确定性）→ A1 → A2 → 渲染 ART-26 → 停点 等待需求确认
#    （在 Claude Code 中调用 Workflow({name:"awf-wf1", args:{usId:"US-2026-001", changeTier:"标准"}}))

# 3. 门禁 G1：先渲染问题清单，回收全部答复并录入 answers[]
node awf/lib/verify.mjs --us US-2026-001 --render ART-26 --json
node awf/lib/verify.mjs --us US-2026-001 --gate G1
node awf/lib/state-cli.mjs --us US-2026-001 --action answer --q-id Q-001 \
  --answer "回答原文" --answered-at 2026-12-17T10:00:00Z --source "G1 评审纪要"
#    A0 恢复 WF1 消费答复生成 A2 新版本 → 重验 → 记录 G1=通过
node awf/lib/state-cli.mjs --us US-2026-001 --action gate --gate G1 --decision 通过 \
  --decided-at 2026-12-17T10:10:00Z --notes "..."

# 4. B0：冻结需求基线（G1 通过是唯一启动条件）
node awf/lib/baseline.mjs --us US-2026-001 --apply
node awf/lib/state-cli.mjs --us US-2026-001 --action transition --to 基线已冻结 --reason "B0 passed=true"

# 5. WF2：A3 → G2 → A4 → A5 → G3 / 条件关闭 / 返工 / 终止

# 6. 查进度（只读）
node awf/lib/verify.mjs --us US-2026-001 --manifest
node awf/lib/verify.mjs --us US-2026-001 --stage A4
```

完整的 A0 操作流程见技能 [`awf-start`](./skills/awf-start/SKILL.md)、[`awf-run`](./skills/awf-run/SKILL.md)、[`awf-gate`](./skills/awf-gate/SKILL.md)。

## 4. 确定性 CLI

```bash
# 校验某阶段（退出码 0 = 通过；1 = 有规则失败/待人工确认；2 = 参数或输入错误）
node awf/lib/verify.mjs --us US-2026-001 --stage A1|A2|A3|A4|A5|B0|G1|G2|G3|ALL
node awf/lib/verify.mjs --us US-2026-001 --applicable CHK-LAYER,CHK-TDD   # C15 适用检查项

# 覆盖矩阵（按需复算，不落盘）
node awf/lib/verify.mjs --us US-2026-001 --coverage

# 门禁预览（不写记录）
node awf/lib/verify.mjs --us US-2026-001 --gate G1|G2|G3

# 人读视图（默认 stdout；--out 写文件；--json 输出 {view, markdown}）
node awf/lib/verify.mjs --us US-2026-001 --render ART-26
node awf/lib/verify.mjs --us US-2026-001 --render ART-53 --out docs/awf/US-2026-001/05-review/termination-report.md
node awf/lib/verify.mjs --us US-2026-001 --render-all --out-dir <dir>

# manifest 摘要 / C 规则清单（29 个编号，C18 保留）
node awf/lib/verify.mjs --us US-2026-001 --manifest
node awf/lib/verify.mjs --list-checks

# 取数（A1 第一步）
node awf/lib/fetch.mjs --us US-2026-001 --source <path-or-url> [--force] [--dry-run]

# B0 冻结（不带 --apply 只读、只算、只返回）
node awf/lib/baseline.mjs --us US-2026-001 [--apply]

# 代码基线分支
node awf/lib/branch.mjs --us US-2026-001 --tier 轻量|标准|严格 --action prepare|status|reuse [--apply]

# 外部平台占位
node awf/lib/ext.mjs kg query --us US-2026-001 --input '{"subject":"RefundService"}'
node awf/lib/ext.mjs --list

# 派发预算检查 / 记录 / A3 降级计划
node awf/lib/dispatch.mjs --us US-2026-001 --check --stage A3 --role A3 --purpose 产出
node awf/lib/dispatch.mjs --us US-2026-001 --record --stage A1 --role A1 --purpose 产出 --instance main --result 已产出
node awf/lib/dispatch.mjs --plan-a3 --requested 7

# 变化分类（增量重跑）
node awf/lib/changes.mjs --artifact ART-20 --before old.yaml --after new.yaml

# Preflight
node awf/lib/preflight.mjs --us US-2026-001

# A0 唯一状态写入口
node awf/lib/state-cli.mjs --us US-2026-001 --action init|transition|gate|gate-preview|answer|rework|terminate|block|human-edit|degrade ...
```

`verify.mjs` 输出 `VERIFY_SCHEMA`：`{passed, stage, checks[], failures[], pendingHuman[], coverage, stateAfterSuggested: null}`。

### 三条纪律

| 纪律 | 实现 |
| --- | --- |
| 判不了 → 不默认通过 | 进 `pendingHuman`，门禁里要求逐条给结论；`passed` 为 false |
| 空集通过 → 标记 | `vacuous: true`，避免「没检查」被读成「检查通过」 |
| 适配器不提状态迁移 | `stateAfterSuggested` 恒为 `null`；路由由 Workflow 固定表与 A0 决定 |

## 5. 产物（`docs/awf/<US-ID>/`）

```text
docs/awf/US-2026-001/
├── 00-workflow/workflow-manifest.yaml      # ART-00（状态/环境基线/批次/冻结/审批/答复/派发/降级/计数/终止）
├── 01-source/source-package.yaml           # ART-10（事实源，含 backend_scope）
│   ├── raw.md                              # 只读快照
│   └── assets/                             # 只读附件
├── 02-requirement/requirement-package.yaml # ART-20（事实源，含 rules/acceptance_criteria/decisions/open_questions/conflicts/baseline_behavior）
├── 03-impact/impact-package.yaml           # ART-30（事实源）
│   └── .work/                              # A3 临时分片（整合后删除）
├── 04-design/technical-design-package.yaml # ART-40（事实源，含 adrs/file_changes/ac_test_mapping/coverage_notes）
└── 05-review/review-report.yaml            # ART-50（事实源，含 ac_verification[] 与 revision_instructions）
    └── termination-report.md               # ART-53 视图（仅 已终止 时，必有）
```

人读视图（ART-11/21/26/31/41/51）按需渲染、不落盘、不版本化、不参与判定。

## 6. 状态机（18 个中文状态）与三道门禁

- 18 状态：`已创建`、`基线已确认`、`需求获取中`、`需求结构化中`、`等待需求确认`、`基线已冻结`、`影响分析中`、`等待影响确认`、`技术设计中`、`独立评审中`、`条件关闭中`、`设计返工`、`重建基线`、`等待依赖`、`等待交付确认`、`已完成`、`阻塞`、`已终止`。
- 终态只有 `已完成` 与 `已终止`；`已终止` 不可恢复，重做必须新建实例并引用旧 ART-53。
- **G1** 十一条阻断项 `G1-B01`–`G1-B11`；**G2** 八条 `G2-B01`–`G2-B08`；**G3** 十条前置 `G3-P01`–`G3-P10`。
- 返工/退回上限：`wf2_rework_round` 2、`g1/g2/g3_rejection_count` 各 2；超限 → `已终止` + `ART-53`。
- 门禁审批只记 `status` / `decided_at` / `notes` / `decisions` / `accepted_gaps` / `rejected_to`，**不记录个人姓名类字段**；超时不自动通过。

## 7. Workflow 与平台约束

平台只提供 `agent()` 等原语，Workflow 无文件系统、无网络。实现遵循：

- Workflow 只做固定 DAG 编排、预算检查、结果收集、返工计数、返回停点；
- 文件读写与规则校验由确定性 CLI 完成；Workflow 通过工具型执行步骤调用 CLI 并只消费其 JSON 输出（这些**不是专业派发**，不计入 C29 的 `dispatches[]`）；
- 专业派发只派 A1–A5，每次一条 `ART-00.dispatches[]`；子代理空返回重试一次（计入总量，不记为返工）；
- Workflow **不写**全局 `status` / `approvals`；只返回 `stateAfterSuggested` / `countersSuggested` / `reworkRequired` / `termination` 建议，由 A0 操作技能用 `state-cli.mjs` 写入。

## 8. 自测

```bash
node awf/test/run-all.mjs
```

| 套件 | 覆盖 |
| --- | --- |
| `adapter.test.mjs` | 常量（18 状态 / C01–C29 / 预算 / 门禁）、C 规则正负例（含 C21–C29）、门禁候选、状态迁移、计数与终止、ART-26 投影 |
| `fetch.test.mjs` | 取数幂等、快照只读、`--force` 版本+1 与保留判断、基线缺失退出码 2 |
| `branch.test.mjs` | 轻量/标准/严格/reuse/status 分支策略 |
| `ext.test.mjs` | 占位命令约定结构、不可用原因、配置缺失 |
| `e2e.test.mjs` | CLI 端到端：B0 冻结与 C28 篡改、重冻结 supersedes、ART-53、覆盖矩阵、schema |
| `workflow.test.mjs` | WF1/WF2 静态约束、派发预算与 A3 降级为 4、A5 独立性、返工超限→已终止、重建基线交接 |
| `structure.test.mjs` | 技能/代理/插件打包、唯一配置根、操作技能 `disable-model-invocation`、项目技能占位元数据 |

## 9. 设计取舍与已知边界

1. **设计文档写 `.cac/`，本实现落在 `awf/`**：配置根为 `awf/awf-config.yaml`，产物路径仍为 `docs/awf/<US-ID>/`。
2. **C21–C29 全部实现**：设计 §17.2 将其列为「待补充实现」，本实现按 §4.2 规则正文补齐并配负例测试。
3. **Workflow 调用 CLI 的方式**：在 Claude Code 的 Workflow 脚本环境里没有 fs/shell 原语，因此通过 `agent()` 的确定性执行步骤运行 `awf/lib/*.mjs` 并只消费返回 JSON；测试里用 stub 替换为直接调用 `args.adapter`，验证路由确定性。专业派发仍严格限定 A1–A5。
4. **外部平台与 project-* 技能是占位**：按 §3.1 / §3.11 / §3.12 返回明确不可用原因与降级留痕，不伪造平台事实。
5. **`ART-53` 落盘时机**：仅在 `已终止` 时由 A0 的终止写入（`state-cli --action rework/terminate`）或 `--render ART-53 --out` 生成，路径 `05-review/termination-report.md`。
