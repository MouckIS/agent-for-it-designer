# 技术方案设计工作流（AWF）

本仓库通过 Claude Code 的多 Agent 能力运行 AWF，把「US 获取 → 需求澄清 → 代码影响分析 → 技术设计 → 独立评审 → 正式交付」标准化为一条可追溯、可中断、可回流的流程。

**本文件服务于在被分析的存量系统仓库中运行本工作流的场景**，不描述工作流自身的开发。工作流资产在 `.claude/`（工作流脚本、子代理、技能），产物在 `docs/awf/<US-ID>/`，被分析的业务代码在独立工作树里且**只读**。

必读：

1. 仓库根 `AGENTS.md`——第 1 章财经云架构（L0）、第 2 章 ETP 边界（L1）、第 3 章检索纪律。**这三章是流程的先验知识，缺失即锚点失效。**
2. `.claude/skills/etp-awf-workflow/SKILL.md`
3. `.claude/skills/etp-awf-workflow/references/orchestration-rules.md`（状态与派发、八步校验、门禁、增量重跑、批次、异常处理）
4. `.claude/workflows/awf.js`（单 US 编排）、`.claude/workflows/awf-batch.js`（多 US 批次）

## 约定配置（改内容不改代码）

模板、知识、规范、检查项、运行时模板的**路径与默认值**统一登记在 `.claude/awf-config.yaml`（配置根）。它是唯一事实源，其它位置只引用键名。

- 加一条平台能力 / 一条 D 或 I 检查项 / 一个运行时查询模板 / 一份产物模板 → 改对应登记文件，**不改任何 `.js`**
- 加一个可配置项 → 配置根加一行
- 唯一需要改代码的场景：状态迁移（`awf.js` 的 `ROUTE` + `orchestration-rules.md` §1）与 C 规则（`gates-and-checks.md` §4 + `awf.js` 的 `STAGES[].checks`）
- `verify_mode` 无默认值，必须每次显式给出；其余项都有内建默认值，装好即可跑

## 何时启用

- 输入产品 US / 需求，要求做需求澄清、影响分析或技术方案设计
- 从内部平台取回 US（含附件、图片、外部参考）并过滤出后端范围
- 评估某个改动的代码影响范围、兼容性、多租户风险
- 对已有技术方案做评审或评审整改
- 输入 `etp-awf-start`、`etp-awf-run`、`etp-awf-batch`、`etp-awf-gate`、`etp-awf-status`、`etp-awf-rerun`、`etp-awf-review`

普通编码、修 bug、写单测不触发本工作流。

## 运行平台事实（决定一切设计的约束）

| 原语 | 能做 | 不能做 |
| --- | --- | --- |
| Workflow 脚本 | 状态路由、`agent()` 派发、收结构化结果、返回停点 | 无文件系统、无网络、**不能阻塞等人**、不能嵌套 |
| 子代理 | 独立上下文执行一个阶段，可读写工作区 | **不能再派发**、无记忆、可能返回 `null` |
| 技能 | 可复用规则、模板与操作流程，由主线程或子代理显式加载 | 不会被自动加载，靠强制阅读表；是文档不是代码，不能自己执行 |

**命令已并入技能**：原先的 `.claude/commands/etp-awf-*.md` 现在都是 `.claude/skills/etp-awf-*/SKILL.md`，与其它技能同一形态。区别只在**由谁加载、做什么**：

- `etp-awf-workflow` 等**领域技能**提供规则与模板，供 A1–A5 子代理读取；
- `etp-awf-start` / `-run` / `-gate` / `-status` / `-rerun` / `-review` / `-batch` 是**操作技能**，由主线程加载，负责改状态、写审批、建工作树这些"要等人、要写盘"的活。

由此：A0 必须拆成**决策层（脚本）/ 执行层（`etp-awf-controller`）/ 门禁层（操作技能）**；`workflow-manifest.yaml` 的 `status` 只允许主线程加载操作技能与 controller 写；所有等待都是「停点」。

## 角色

| 角色 | 载体 | 职责 | 写哪里 |
| --- | --- | --- | --- |
| A0 决策层 | `.claude/workflows/awf.js`、`awf-batch.js` | 状态路由、派发顺序、停点、上限与预算守卫 | 不写文件 |
| A0 执行层 | `etp-awf-controller` 子代理 | Preflight（含工作树/知识层校验）、八步校验、C01–C24、sha256 登记、ART-43 覆盖矩阵计算、ART-49 汇总、读修订指令 | 只写 `00-workflow/` |
| A0 门禁层 | `etp-awf-*` 操作技能 | 展示阻断项、记录人工结论、改状态、建工作树 | manifest 与产物目录 |
| A1 | `etp-requirement-collector` | 取 US、固化快照、多模态识图、按 L0/L1 判边界、过滤后端范围 | `01-source/` |
| A2 | `etp-requirement-analyst` | 规则与来源、AC、范围、术语校验、待决策、冲突 | `02-requirement/` |
| A3 | `etp-impact-analyst` | 三级检索阶梯 + 运行时四通道 → 触点、风险、证据、数据与契约事实 | `03-impact/` |
| A4 | `etp-technical-designer` | 设计、ADR、`schema.sql`、接口/MQ 说明、兼容迁移、文件清单 | `04-design/` |
| A5 | `etp-design-reviewer` | 八层独立复核、独立复算覆盖矩阵与 D/I 检查项、修订指令 | `05-review/` |

## 三种验证模式（与 change_tier 正交）

| 模式 | 人的介入 | 门禁 | 产物 |
| --- | --- | --- | --- |
| `quick` | 无 | 不进 G1/G2/G3，记 `approval_status: AUTO_SKIPPED`（**含义是「未评审」**） | 全 `DRAFT`，**禁交付**；缺口进 ART-49 |
| `iterative` | 只裁核心要素 CE-01…CE-09 | 进 G1/G2/G3 | `VALID`，可交付 |
| `final` | 全部模糊要素 AE-01…AE-09 | 进 G1/G2/G3，全审 | `VALID`，G3 后冻结 |

`verify_mode` **没有默认值**，由人在 `etp-awf-start --verify` 每次显式给出，缺失即拒绝启动。`change_tier`（T0/T1/T2）只决定分析深度，可由 `--tier` 指定，缺省取配置根 `defaults.change_tier`（T1）；**两个维度都只能升级不能降级**。

## 硬性规则

1. **人工门禁不可自动通过**：G1/G2/G3 必须拿到用户明确决定才写审批记录；`quick` 的 `AUTO_SKIPPED` 是「未评审」，不是「通过」。
2. **基线由人工提供**：repository（含 `base_commit`）、knowledge_graph、L0/L1 知识层、documentation、skills、runtime_channels 六项由人给出；A0 只校验、登记、判定失效，不取当前 HEAD、不切换图谱版本。
3. **每个 US 一棵工作树**：分支 `awf/<US-ID>`，`head_commit` 必须等于 `base_commit`（C12）；产物写回本仓库 `docs/awf/<US-ID>/`，工作树内代码只读。
4. **原始需求快照只读**：`01-source/raw.md` 与 `assets/` 不得改写；内容块不得静默丢弃，剔除必须有理由（C13）。
5. **不写业务代码**：只产出文档与结构化产物；`dbx` 永远只读，IDE 写操作类工具一律不授予。
6. **证据优先且分级**：找定义/引用/实现/调用链必须先 L1（intellij-index 语义检索），降级到 grep 必须登记 `degraded`；无证据写 `evidence_gap`，不得断言「无影响」。
7. **运行时事实不靠猜**：动态配置/条件装配/反射/MQ 拓扑按四通道取证；通道未登记即不可用；不可用写 `needs_runtime_confirm`。
8. **不扩大需求**：发现遗漏只能提问题，不能把推断写成已确认需求（C02）。
9. **职责分离**：A1 不解释需求，A2 不评代码，A3 不给方案，A4 不扩范围且不自算覆盖矩阵，A5 不改设计。
10. **检查项逐条留痕**：S01–S15、D01–D12、I01–I12 适用项必须给 `pass/fail/not_applicable`，后者需理由（C15）。
11. **版本不覆盖**：每次产出或人工修改都递增版本；旧版本靠 git 与 `revision-history/` 保留。
12. **`quick` 产物不得交付**：`COMPLETED_AUTO` 不是交付态，需可交付时改 `--verify iterative|final` 重走门禁。

## 技能表

带 `-start/-run/-status/-gate/-rerun/-review/-batch` 后缀的是**操作技能**（主线程加载，即原 `etp-awf-*` 命令的替代）；其余是**领域技能**（规则与模板，由子代理按需读取）。

| Skill | 何时读 | 提供什么 |
| --- | --- | --- |
| `etp-awf-workflow` | 每次加载操作技能、每个子代理启动 | 状态机、产物协议、C01–C24 与 CE/AE 要素、门禁、上下文装配、编排规则 |
| `etp-awf-start` | 启动工作流 | 登记基线、建工作树、初始化产物目录与 manifest |
| `etp-awf-run` | 推进阶段 | 按状态机派发 A1–A5，停在门禁/运行时等待/阻断 |
| `etp-awf-status` | 查进度 | 状态、版本、失效与遗漏、C 规则结果、下一步建议（只读） |
| `etp-awf-gate` | 人工门禁 | 展示阻断项与待决策项、记录审批人结论、改状态 |
| `etp-awf-rerun` | 增量重跑 | 检测变化、按依赖标失效、重置门禁、回到最早受影响阶段 |
| `etp-awf-review` | 强制重审 | 人工改设计后、关门禁条件后、`COMPLETED_AUTO` 升级后补审 A5 |
| `etp-awf-batch` | 多 US 批次 | 按依赖/冲突/资源算本轮可推进集合，逐个跑单 US |
| `etp-requirement-fetch` | A1 取 US | 平台对接（当前占位，待接平台接口） |
| `etp-project-checklist` | A3/A4/A5 执行检查项 | 项目特有检查项（当前占位，待接在线文档） |
| `etp-code-graph-query` | A3/A5/A4 检索前后 | **三级检索阶梯**：IDE 语义 → 图谱 → 静态降级；证据九型（含 `ide_index`） |
| `etp-platform-capability` | A3/A4/A5 判断「是否用了/是否绕过平台封装」 | HIS 能力目录（封装入口、约束、检索关键词、常见坑） |
| `etp-runtime-evidence` | A3/A5 需要运行时事实 | 四通道（`dbx` / `ij-debugger` / 平台入口 / 可观测）、授权红线、证据格式 |
| `etp-data-schema-design` | A4 数据设计、A5 数据专项 | DDL/DML 规范（渐进式）、可直接执行 SQL 模板、D01–D12 |
| `etp-api-mq-design` | A4 契约设计、A5 契约专项 | 接口/MQ 规范（渐进式）、给开发者的文档模板、I01–I12 |
| `etp-legacy-saas-analysis` | A2–A5 SaaS 判断 | 多租户、存量兼容、迁移、权限、计费、MQ、可观测性；S01–S15 |
| `etp-design-doc-writing` | A1–A4 落盘文档前 | 双产物规范与模板（含 ART-46/47/48） |
| `etp-design-review` | A5 评审、G3 前自查 | 八层评审标准、问题分级、修订指令格式 |

## 产物位置

`docs/awf/<US-ID>/` 下 `00-workflow` … `05-review`；批次另有 `docs/awf/portfolio.yaml`（ART-04）。结构见 `.claude/skills/etp-awf-workflow/references/artifact-protocol.md`。

按适用性产出的专项产物：**ART-45** `04-design/schema/schema.sql`(+`rollback.sql`)、**ART-46** `04-design/data-design.md`、**ART-47** `04-design/contracts/api-spec.md`、**ART-48** `04-design/contracts/mq-spec.md`、**ART-49** `00-workflow/omissions.md`（`quick` 必产）。不适用时必须在产物里写明不适用理由，不能靠「文件不存在」蒙混。

状态以 `00-workflow/workflow-manifest.yaml` 为唯一事实来源；状态集、C 规则、产物路径的唯一事实源是 `orchestration-rules.md` 与 `artifact-protocol.md`，**其它位置只能引用，不得复写第二份定义**。
