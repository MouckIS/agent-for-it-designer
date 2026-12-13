# AWF 入口（`.cac` 实现）

本文件是 **AWF 技术方案设计工作流**在目标系统仓库中运行时各级代理的第一入口。

- **不写业务代码、不做 Code Review、不做发布。**

---

## 0. 一分钟上手

```text
# 安装（详见 README.md）
/plugin marketplace add <owner>/agent-for-it-designer
/plugin install cac-awf --marketplace <owner>/agent-for-it-designer

# 1. 启动（base_commit 由人定，只有 master 最新节点可默认；run_mode 无默认值）
/cac-awf:start US-2026-001 --run-mode final --tier T1 --worktree /abs/path/wt

# 2. 推进
/cac-awf:run

# 3. 到门禁后
/cac-awf:gate G1          # 先预览阻断项与待决策项
/cac-awf:gate G1 --decision APPROVED --approver 张工

# 4. 查进度（只读）
/cac-awf:status
```

产物在 `docs/awf/<US-ID>/`。

**六个操作技能带 `disable-model-invocation: true`**：模型不能自行触发，只有用户能用斜杠命令调用。
它们写全局状态、记录人工门禁——模型能自己调 `gate` 就等于能给自己放行（P6）。

---

## 1. 三个责任层（不是同一职责的三种叫法）

| 责任层 | 载体 | 负责 | 不负责 |
| --- | --- | --- | --- |
| **Main Agent（A0）** | 主线程 + `cac-*` 操作技能 | 用户沟通、Workflow 启动与恢复、澄清协同、异常协调、最终交付 | 代替 A1–A5 做专业分析；替人审批；决定 Subagent 内部步骤 |
| **Workflow（WF1/WF2）** | `.cac/workflows/*.js` | 阶段调度、Subagent 并行、阶段依赖、结果收集、机械质量检查、返工循环 | 专业推理；解释业务规则；判断影响是否真实；选择技术方案 |
| **专业 Subagent（A1–A5）** | `.cac/agents/*.md` | 在限定上下文和目录内完成专业任务 | 决定全局流程；调用其他 Subagent；修改流程状态或审批记录 |

**确定性校验适配器**（`.cac/lib/verify.mjs`）是第四种东西：它读文件、校验 C 规则、算哈希、生成覆盖矩阵，返回结构化结果。**它不是 A0 的执行层，也不是第六个专业 Subagent，不做专业推理，不自行批准。**

---

## 2. 目录结构

```text
.cac/                            # Claude Code 插件 cac-awf 的根目录
├── .claude-plugin/
│   ├── plugin.json               # 插件清单
│   └── icon.png                  # 512×512 图标
├── CAC.md                        # 本文件：入口约定
├── cac-config.yaml               # 路径与默认值的唯一事实源
├── lib/                          # 确定性校验适配器
│   ├── constants.mjs             # 状态、C 规则、RSK、产物、枚举的唯一事实源
│   ├── checks.mjs                # C01–C20 实现 + ART-43 覆盖矩阵生成
│   ├── gates.mjs                 # 门禁阻断项计算 + post_gate（C04/C10）
│   ├── state.mjs                 # 状态迁移与审批记录（A0 唯一写入口）
│   ├── artifacts.mjs             # 规范化哈希、字段级 diff
│   ├── yaml.mjs                  # 零依赖 YAML 子集
│   ├── util.mjs
│   └── verify.mjs                # CLI：node .cac/lib/verify.mjs --us … --stage A3
├── workflows/
│   ├── wf1-requirement.js        # WF1：A1 → A2 → G1 停点
│   └── wf2-design.js             # WF2：A3 → G2 → A4 → A5 → G3 停点
├── agents/
│   ├── a1-requirement-collector.md
│   ├── a2-requirement-analyst.md
│   ├── a3-impact-analyst.md    # 定义五个平级角色：D1 业务 / D2 代码 / D3 数据与接口 / D4 非功能 / 整合者
│   ├── a4-technical-designer.md
│   └── a5-design-reviewer.md
├── skills/
│   ├── cac-workflow/             # 领域：状态机、产物协议、C 规则、门禁、装配
│   ├── cac-doc-writing/          # 领域：双产物纪律 + 五类产物模板
│   ├── cac-evidence-retrieval/   # 领域：三级检索阶梯、证据七型、RSK
│   ├── cac-legacy-saas/          # 领域：多租户、兼容、迁移、权限、计费
│   ├── cac-data-schema/          # 领域：DDL/DML、迁移回滚、申报数据生命周期
│   ├── cac-api-mq/               # 领域：接口/MQ 契约与兼容
│   ├── cac-runtime-evidence/     # 领域：运行时取证通道与授权红线
│   ├── cac-design-review/        # 领域：八层评审与修订指令
│   ├── cac-checklists/           # 领域：项目特有检查项（占位）
│   ├── cac-requirement-fetch/    # 领域：US 取数契约（执行体：lib/fetch.mjs）
│   ├── cac-start/                # 操作：登记基线、初始化
│   ├── cac-run/                  # 操作：按状态推进
│   ├── cac-gate/                 # 操作：G1/G2/G3 人工门禁
│   ├── cac-status/               # 操作：只读查状态
│   ├── cac-rerun/                # 操作：增量重跑
│   └── cac-batch/                # 操作：多 US 批次
└── test/
    ├── adapter.test.mjs          # C 规则正负例 + 状态/门禁（82 项）
    ├── e2e.test.mjs              # 读盘链路、哈希、ART-43 写入（14 项）
    └── workflow.test.mjs         # 编排约束静态断言（22 项）
```

---

## 3. 两条固定主链

```text
WF1：Preflight → A1 取 → A2 清 → A0 组织澄清/G1 → 冻结需求基线
WF2：A3 查（D1 屏障 → D2/D3/D4 并行 → 整合）→ G2 → A4 设 → A5 评 → G3 → A0 交付
```

**只有 WF1、WF2 两个业务 Workflow**。不由模型临时生成流程；专业步骤变化只调整对应 Subagent 的任务模板。

设计/影响问题由 WF2 定向返工；**需求问题经 A0 回 WF1**（`RETURN_TO_WF1` 交接包，禁止在 WF2 内嵌套 WF1）。

---

## 4. 四层状态（不得混用）

| 层 | 字段 | 写入者 |
| --- | --- | --- |
| 架构状态 | `workflow-manifest.yaml.orchestration` | A0 通过操作技能 |
| 流程状态（17 状态） | `workflow-manifest.yaml.status` | **只有 A0 通过操作技能；Workflow 只提议迁移** |
| 产物状态 | `artifact.status` | 专业 Subagent 产出，适配器核验登记 |
| 评审结论 | `review-report.yaml.conclusion` | A5，不能替代 G3 |

`DRAFT`/`FINAL` 是**运行模式**（`run_mode`），不是产物状态。

**唯一事实源**：`.cac/lib/constants.mjs`。状态集、C 规则、产物路径改那里，引用它们的技能与文档表格必须同步。

---

## 5. 硬性规则

1. **人工门禁不可自动通过**：G1/G2/G3 必须拿到人明确决定才写审批记录；审批人必须是**真实姓名**（不填角色名、不填 Agent 名）。
2. **基线只有一个锚点 `base_commit`**：人定 `base_commit`，`knowledge_graph`、`platform_context`（L0/L1）、`documentation`、`skills`、`runtime_channels` 都是这个 commit 的内容投影，由 A0 从工作树推导。A0 只校验、登记、判定失效，**不替人写内容、不即席探测运行时通道**。仅「在 `master` 且 HEAD 是其最新节点」可默认 `base_commit`，其他分支必须问人。
3. **每个 US 一棵工作树**：分支 `awf/<US-ID>`，`head_commit` 必须等于 `base_commit`（C12）；产物写回本仓库 `docs/awf/<US-ID>/`，**工作树内代码只读**。
4. **原始需求快照只读**：`01-source/raw.md` 与 `assets/` 不得改写；内容块不得静默丢弃，剔除必须有理由（C13）。
5. **不写业务代码**：只产出文档与结构化产物；数据库永远只读；IDE 写操作类工具一律不授予。
6. **证据优先且分级**：找定义/引用/实现/调用链必须先 L1 语义检索，降级要登记 `degraded`；无证据写 `evidence_gap`，**不得断言「无影响」**。
7. **运行时事实不靠猜**：动态配置/条件装配/反射/MQ 拓扑按通道取证；通道未登记即不可用；不可用写 `needs_runtime_confirm`。
8. **不扩大需求**：发现遗漏只能提问题，不能把推断写成已确认需求（C02）。
9. **职责分离**：A1 不解释需求，A2 不评代码，A3 不给方案，A4 不扩范围且**不自算覆盖矩阵**，A5 不改设计。
10. **A3 按维度拆分时，协调者是 Workflow**：子代理不能再派发，所以 D1–D4 与整合者是五个平级实例，由 WF2 分波次派发；D1 是屏障（规则→入口映射先完成），整合者不替维度声明完成，横向六类归属唯一。
11. **检查项逐条留痕**：适用项必须给 `pass`/`fail`/`not_applicable`，后者需理由（C15）。
12. **版本不覆盖**：每次产出或人工修改都递增版本；旧版本靠 git 与历史记录保留。
13. **`draft` 产物不得交付**：`COMPLETED_AUTO` 不是交付态。

---

## 6. 确定性校验适配器

```bash
# 校验某阶段的产物（退出码 0 = 通过，1 = 有规则 FAIL，2 = 输入错误）
node .cac/lib/verify.mjs --us US-2026-001 --stage A3

# 只生成/复算覆盖矩阵（不写盘）
node .cac/lib/verify.mjs --us US-2026-001 --coverage

# 机械生成并写入 ART-43（仅 A4）
node .cac/lib/verify.mjs --us US-2026-001 --stage A4 --write-coverage

# 只读 manifest 摘要
node .cac/lib/verify.mjs --us US-2026-001 --manifest

# 打印 C01–C20 与阶段归属
node .cac/lib/verify.mjs --list-checks
```

输出 `VERIFY_SCHEMA`：`{passed, stage, checks[], failures[], pendingHuman[], coverage, stateAfterSuggested: null}`。

**三条纪律**：

- 判不了 → 进 `pendingHuman`，**不默认通过**
- 空集通过 → `vacuous: true`，避免「没检查」被读成「检查通过」
- `stateAfterSuggested` 恒为 `null`——**适配器不提状态迁移**

**机器可判定的事不交给 LLM**（P9）：存在性、包含、相等、闭合一律脚本判定；语义判断才交模型或人。

---

## 7. 自测

```bash
node .cac/test/adapter.test.mjs    # C 规则正负例 + 状态/门禁
node .cac/test/e2e.test.mjs        # 读盘链路、哈希、ART-43 写入
node .cac/test/workflow.test.mjs   # 编排约束静态断言
```

---

## 8. 何时启用

**启用**：

- 输入产品 US / 需求，要求做需求澄清、影响分析或技术方案设计
- 从内部平台取回 US（含附件、图片、外部参考）并过滤出后端范围
- 评估某个改动的代码影响范围、兼容性、多租户风险
- 对已有技术方案做评审或评审整改

**不启用**：普通编码、修 bug、写单测。

---

## 9. 知识层

| 层 | 位置 | 缺失后果 |
| --- | --- | --- |
| L0 平台架构 | `AGENTS.md` 第 1 章 | 文件不存在则停在 `CREATED`，不得开始 A1（C12）；**内容未填完不拦** |
| L1 子产品边界 | `AGENTS.md` 第 2 章 | 同上 |
| L2 模块知识 | `docs/knowledge/modules/<module>.md` | 按 `applicable_modules` 命中才读；缺失记 `evidence_gap` |
| 术语表 | `docs/knowledge/etp/glossary.md` | 规则里出现的业务名词必须有定义，否则只能提 OQ，**不得自造口径** |

---

## 10. 四条铁律

1. **没有证据不许说「没影响」**（写 `evidence_gap`）。
2. **人没明确决定不算通过**（A0 只记录真实审批，不能代批）。
3. **图里的接口字段不许丢**（C13）。
4. **专业结论、机械校验、人工批准三者不可互相替代。**

---

## 11. 与 `.claude/` 实现的关系

仓库里还有一套 `.claude/` 实现（单 `awf.js` + `etp-awf-controller` 子代理 + C01–C24 + `verify_mode` 三值）。

| 项 | `.cac`（本实现） | `.claude/`（既有） |
| --- | --- | --- |
| 编排 | **两个固定 Workflow**（WF1/WF2） | 单 `awf.js` + batch |
| 子代理 | A1–A5 五类，**无 controller** | 五类 + `etp-awf-controller` |
| 机械校验 | **确定性适配器**（Node 脚本） | controller 子代理 |
| C 规则 | **C01–C20** | C01–C24 |
| 模式 | `run_mode`（`draft`/`final`）+ `change_tier` | `verify_mode`（`quick`/`iterative`/`final`） |
| 覆盖矩阵 | 适配器机械生成，**A4 不自算** | controller 计算 |

两者**不是同一套规则的不同写法**，不要混用：状态字段、门禁阻断项、产物路径都有差异。选定一套跑。
