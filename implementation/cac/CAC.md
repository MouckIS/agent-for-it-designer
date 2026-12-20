# AWF 入口（`.cac` 实现 · V6）

本文件是 **AWF 技术方案设计工作流**在目标系统仓库中运行时各级代理的第一入口。

- **不写业务代码、不做 Code Review、不做发布。**
- 设计基线见仓库根 `Agent技术方案/README.md`（分章节文档位于 `Agent技术方案/`）；本目录是它的实现，**不维护第二份规则定义**。

---

## 0. 一分钟上手

```text
# 安装（详见 README.md）
/plugin marketplace add <owner>/agent-for-it-designer
/plugin install cac-awf --marketplace <owner>/agent-for-it-designer

# 1. 启动（base_commit 由人定，只有 master 最新节点可默认）
/cac-awf:start US-2026-001 --tier T1 --worktree /abs/path/wt

# 2. 推进：WF1（A1 → A2 → 渲染 ART-26）→ WAITING_G1 停点
/cac-awf:run

# 3. G1 门禁：先看 ART-26 问题文档与十一条阻断项，再录入答复与实名决定
/cac-awf:gate G1

#     G1 APPROVED 后由 A0 执行 B0（lib/baseline.mjs），生成 ART-05 后启动 WF2
/cac-awf:run

# 4. 查进度（只读）
/cac-awf:status
```

产物在 `docs/awf/<US-ID>/`。

**六个操作技能带 `disable-model-invocation: true`**：模型不能自行触发，只有用户能用斜杠命令调用。
它们写全局状态、记录人工门禁——模型能自己调 `gate` 就等于能给自己放行（P6）。

---

## 1. 三个责任层 + 确定性适配器

| 责任层 | 载体 | 负责 | 不负责 |
| --- | --- | --- | --- |
| **Main Agent（A0）** | 主线程 + `cac-*` 操作技能 | 用户沟通、Workflow 启动与恢复、G1 回收 ART-26 答复、门禁记录、B0 触发、异常协调、最终交付 | 代替 A1–A5 做专业分析；替人审批；决定 Subagent 内部步骤 |
| **Workflow（WF1/WF2）** | `workflows/*.js` | 阶段调度、派发预算检查、Subagent 并行、依赖、结果收集、机械校验调用、返工/终止停点 | 专业推理；解释业务规则；判断影响是否真实；选择技术方案 |
| **专业 Subagent（A1–A5）** | `agents/*.md` | 在限定上下文和目录内完成专业任务，返回 `STAGE_SCHEMA` | 决定全局流程；调用其他 Subagent；修改流程状态或审批记录；中途停点问人 |
| **确定性适配器** | `lib/*.mjs` | 取数（fetch）、C 规则校验（verify）、B0 冻结（baseline）、派发记录（dispatch）、视图渲染（ART-26/ART-53 等）、矩阵复算 | 专业推理；自行批准；提出状态迁移（`stateAfterSuggested` 恒为 null） |

**派发白名单（C29）**：只有 A1–A5 可被派发；校验、门禁、渲染、取数、归并、汇总一律由确定性 CLI 完成，不派验证类 Agent。

---

## 2. 目录结构

```text
.cac/                            # Claude Code 插件 cac-awf 的根目录（仓库内为 implementation/cac）
├── .claude-plugin/plugin.json   # 插件清单
├── CAC.md                       # 本文件：入口约定
├── cac-config.yaml              # 路径与默认值的唯一事实源（V6）
├── lib/
│   ├── constants.mjs            # 18 状态、C01–C29、RSK、产物、预算、终止口径的唯一事实源
│   ├── checks.mjs               # C01–C29 实现 + ART-43 覆盖矩阵生成
│   ├── gates.mjs                # G1 11 / G2 9 / G3 10 阻断项与前置 + post_gate
│   ├── state.mjs                # 状态迁移、门禁、答案、派发、降级、终止（A0 唯一写入口）
│   ├── baseline.mjs             # B0 需求基线初始化（入口校验、baseline_id、哈希、ART-05）
│   ├── baseline-validate.mjs    # 环境基线有效性（§3.3 单一定义）
│   ├── questions.mjs            # ART-26 问题文档机械投影
│   ├── fetch.mjs                # 确定性取数器（A1 第一步，纯 IO）
│   ├── dispatch.mjs             # 派发预算检查与 ART-00.dispatches[] 记录
│   ├── artifacts.mjs            # 规范化哈希、字段级 diff、冻结哈希
│   ├── yaml.mjs / util.mjs
│   └── verify.mjs               # CLI：--stage A1..A5|B0|G1 / --render ART-XX / --write-coverage
├── workflows/
│   ├── wf1-requirement.js       # WF1：Preflight → fetch → A1 → A2 → 渲染 ART-26 → WAITING_G1
│   └── wf2-design.js            # WF2：入口 C28 → A3(D1→D2/D3/D4/D5→整合) → G2 → A4 → A5 → G3/终止
├── agents/                      # A1–A5 五个专业子代理（无 controller）
├── skills/
│   ├── cac-workflow/            # 领域：状态机、产物协议、C 规则、门禁、装配
│   ├── cac-doc-writing/         # 领域：双产物纪律 + 六类产物模板（含 ART-25）
│   ├── cac-evidence-retrieval/  # 领域：三级检索、证据八型、分析十步、双中枢
│   ├── cac-legacy-saas/         # 领域：多租户、兼容、迁移、权限、计费
│   ├── cac-data-schema/         # 领域：DDL/DML、迁移回滚、申报数据生命周期
│   ├── cac-api-mq/              # 领域：接口/MQ 契约与兼容
│   ├── cac-runtime-evidence/    # 领域：运行时取证通道与授权红线
│   ├── cac-design-review/       # 领域：八层评审、AC 可验证性、修订指令
│   ├── cac-checklists/          # 领域：项目特有检查项（占位）
│   ├── cac-requirement-fetch/   # 领域：US 取数契约（执行体：lib/fetch.mjs）
│   ├── project-index/ + project-*（8 槽位） # 预留：项目通用代码技能（本版未建设）
│   └── cac-start / run / gate / status / rerun / batch   # 操作技能
└── test/                        # run-all.mjs 与各套件
```

**产物体系**：11 个版本化事实源（ART-00/01/04/05/10/20/25/30/40/43/50）+ 7 份按需渲染视图（ART-11/21/26/31/41/51/53）。视图由 `verify.mjs --render` 生成，**不版本化、不参与判定**。

---

## 3. 主链：WF1 → B0 → WF2

```text
WF1：Preflight → fetch.mjs 取数 → A1 识读/归属（≤4 实例，30 张/实例）
     → A2 规则 + 独立 ART-25 验收标准 → 机械校验 → 渲染 ART-26 → WAITING_G1
       （A1/A2 执行期间不中途停点问人；所有疑问写进 gaps/OQ/conflicts 到 G1 一次性回收）
G1：人工确认（十一条阻断项，含 C27 问题文档闭环；回答写入 ART-00.answers[]）
B0：baseline.mjs 确定性冻结 → ART-05（baseline_id、逐文件哈希、launch_manifest）→ BASELINE_FROZEN
WF2：入口 C28/C12/C09 → A3（变更语义单 → 双中枢 → 规则入口 → 调用链 → 静态复核 → 横向七类
     → 缝合 → 六维度敏感性 → 存量对比 → 风险/冲突/owner；D1 屏障 + D2/D3/D4/D5 并行 + 整合）
     → G2 → A4（设计/ADR/file_changes(kind,seq)/ac_test_mapping；不自行计算 ART-43）
     → 机械生成 ART-43 → A5（恒单实例，八层评审，独立检索 ≥10 次，ac_verification）
     → G3（十条前置）→ COMPLETED
```

- **18 状态**：`CREATED`、`BASELINE_CONFIRMED`、`A1_RUNNING`、`A2_RUNNING`、`WAITING_G1`、
  `BASELINE_FROZEN`、`A3_RUNNING`、`WAITING_G2`、`A4_RUNNING`、`A5_RUNNING`、
  `CONDITIONAL_RESOLUTION`、`DESIGN_REVISION`、`REBASELINE`、`WAITING_DEPENDENCY`、
  `WAITING_G3`、`COMPLETED`、`BLOCKED`、`TERMINATED`
  （唯一事实源：`.cac/lib/constants.mjs`）
- **没有运行模式**：门禁恒为必需；快慢只由 `change_tier`（T0/T1/T2）裁剪深度。
- **没有架构状态层**：双 Workflow 归属由流程状态本身表达。
- **返工**：统一计数器 `wf2_rework_round`（US 级累计，上限 3）；达到 3 且再触发 → **TERMINATED + ART-53**（终态，不可恢复）。
- **需求/AC 问题**：`REBASELINE` 交 A0 回 WF1 修复，完成后必须**重新过 B0**（新 `baseline_id`，`supersedes` 旧值）。
- **BLOCKED vs TERMINATED**：`BLOCKED` 是缺东西（补上继续，只需阻断卡）；`TERMINATED` 是这条路走不通（生成 `ART-53` 终止报告，保留部分产物，重做必须新建实例并在 ART-01 引用旧报告）。

---

## 4. V6 检查与门禁

- **C 规则 C01–C29（C18 已退役，编号不复用）**：唯一事实源 `lib/constants.mjs` 的 `CHECKS` / `STAGE_PRE_GATE`。
  新增：C21 敏感性裁决、C22 外部 actor、C23 数据契约、C24 未建模影响源、C25 AC→测试落点与 TDD 顺序、
  C26 AC 可测试性、C27 问题文档闭环、C28 基线冻结一致、C29 派发合规。
- **G1 十一条阻断项**（B11 = C27 未答阻断项）；**G2 九条**（含 owner、change_semantics、unmodeled、external、verified）；
  **G3 十条前置**（P04 含 C25/C26/C27/C28）。
- **门禁纪律**：只有 A0 通过操作技能能写审批记录；审批人必须是真实姓名；未回复、超时、沉默均不等于通过；
  A5 不能给自己放行；没有“部分通过”，非阻断待定项记 `deferred[]`（owner + due）与 `approvals.decisions`。
- **派发预算**：A1≤4、A2=1、A3≤6、A4≤3、A5=1、B0=0；单 US ≤24（返工也计入）。
  超预算先降级（A3→4、A4→1、A1 串行）并写 `degradations[]`；无法降级 → TERMINATED + ART-53（`budget_exhausted`）。

---

## 5. 四条铁律

1. **没有证据不许说「没影响」**（写 `evidence_gap` 四要素）。
2. **人没明确决定不算通过**（A0 只记录真实审批，不能代批）。
3. **图里的接口字段不许丢**（C13）。
4. **专业结论、机械校验、人工批准三者不可互相替代。**

---

## 6. 与 `.claude/` 实现的关系

仓库里还有一套 `.claude/` 实现（单 `awf.js` + `etp-awf-controller` 子代理 + `C01–C24` + `verify_mode` 三值）。
它属于上一代口径，**与 `.cac`（V6）不是同一套规则的不同写法**：状态集、门禁、产物、规则编号都有差异。**选定一套跑，不要混用。**
