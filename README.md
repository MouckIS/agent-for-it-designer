# agent-for-it-designer

用 Claude Code 类 coding agent 完成存量 Spring Boot SaaS 系统的**需求澄清、代码影响分析、技术设计、设计评审**。

本仓库交付的是可直接落地的 **subagent / workflow / skill / command** 资产，不是应用代码。使用方式见 [USAGE.md](USAGE.md)，设计依据见 [Agent技术方案设计-DS-V5.md](Agent技术方案设计-DS-V5.md)，演进路线见 [未来规划-可迁移技术分析系统.md](未来规划-可迁移技术分析系统.md)。

## 1. 它是什么

| 组成 | 位置 | 作用 |
| --- | --- | --- |
| 入口约定 | `CLAUDE.md` | 何时启用、角色边界、硬性规则 |
| 工作流 | `.claude/workflows/awf.js`、`.claude/workflows/awf-batch.js` | 单 US 编排（`{name:"awf"}`）与多 US 批次调度（`{name:"awf-batch"}`）；流程规则见 `.claude/skills/etp-awf-workflow/references/orchestration-rules.md` |
| 子代理 | `.claude/agents/*.md` | A0 执行（Preflight/校验/登记）、A1 获取、A2 澄清、A3 影响、A4 设计、A5 评审 |
| 技能 | `.claude/skills/*/SKILL.md` | **操作技能**：`etp-awf-start`/`-run`/`-batch`/`-gate`/`-status`/`-rerun`/`-review`（主线程加载）；**领域技能**：流程协议、SaaS 检查、文档模板、三级检索、数据设计、接口/MQ 设计、平台能力、运行时证据、评审标准 |
| 知识层 | `AGENTS.md` 第 1–3 章、`docs/knowledge/` | 财经云架构（L0）、ETP 边界（L1）、模块知识（L2）、术语表、检索纪律 |
| 参考资料 | `docs/reference/` | 五个开源仓库（Superpowers / Everything Claude Code / Matt Pocock Skills / Trail of Bits / Spring Boot Skills）的中文研究笔记与核心译稿，按 A1–A5 逐条对照可吸收的做法，见 [docs/reference/README.md](docs/reference/README.md) |

命令已并入技能：`.claude/commands/` 不再存在，原七条 `/etp-awf-*` 命令现为 `.claude/skills/etp-awf-*/SKILL.md`，由主线程显式加载。

A0（编排）由 `.claude/workflows/awf.js` 脚本 + 主线程共同承担：脚本负责按状态编排各阶段的 `agent` 调用，状态机、产物版本、门禁与一致性校验仍在主线程执行，因为 Claude Code 的子代理不能再次派发子代理。脚本没有文件系统，读 manifest、算 sha256、跑校验、写登记这些文件层工作交给 `etp-awf-controller` 子代理（A0 执行层，只写 `00-workflow/`）。A1–A5 各自在独立上下文中工作，只写本阶段产物。

## 1.1 作为 DeepSeek Harness 插件运行

同一套流程也做成了 DSH 插件：`plugins/dsh-awf/`。装上之后不再依赖 `.claude/` 目录约定——

| 能力 | 形态 |
| --- | --- |
| 4 个模型工具 | `awf_start`、`awf_run`、`awf_status`、`awf_gate` |
| 6 条人工命令 | `/etp-awf-start`、`/etp-awf-run`、`/etp-awf-status`、`/etp-awf-gate`、`/etp-awf-rerun`、`/etp-awf-review`（DSH 侧仍以命令注册） |
| 18 个技能 | `.claude/skills/` 的同步副本（`plugins/dsh-awf/skills/`，两侧 `diff -r` 必须为空） |
| 规则引擎 | C01–C24 二十四条一致性规则由插件复算（`lib/checks.js`） |
| 状态机 | 17 状态，与 `.claude/` 完全一致（含 `WAITING_RUNTIME_EVIDENCE`/`CONDITIONAL_RESOLUTION`/`COMPLETED_AUTO`） |
| 验证模式 | `verify_mode` 三值：`quick`（不停门禁、产物禁交付）/ `iterative` / `final` |

与 `.claude/` 版本的关键差异，都是平台事实逼出来的：

- **状态由插件写**，不是由子代理写：`ctx.tools` / `ctx.commands` 是唯一入口，门禁记录要求真实审批人姓名，阻断项未清零时拒绝 `APPROVED`。
- **没有 `agentType`**：DSH 的 workflow 引擎把它列为 deferred option，阶段角色改为写在 prompt 里（这本来也符合「子代理无持久记忆」）。
- **决策层脚本进程内执行**：本 profile 把 `workflow-ptc` 放在 agent 预设的隔离组里，根作用域拿不到 `workflowEngine`，所以 `lib/runner.js` 用 `node:vm` 跑同一份脚本，`agent()` 绑定到 `ctx.subagents`。
- **自包含**：YAML 读写（`lib/yaml.js`）、技能副本（`skills/`）、文档（`docs/DETAIL.md`）都随包发布，不 import 工作区依赖。

**两侧一致性契约**（本插件不是另起一套规则，而是同一套规则的另一种载体）：

| 契约 | 保证方式 |
| --- | --- |
| 规则语义唯一事实源 | `.claude/skills/etp-awf-workflow/references/`；插件 `skills/` 是同步副本，`diff -r` 为空 |
| 状态集一致 | 插件 `STATES` 17 项 == `orchestration-rules.md` 状态表 17 项，顺序也一致 |
| C 规则编号与语义 | 插件 `CHECKS` C01–C24；C01–C16 沿用，C17–C20 为本版新增，C21–C24 是原 C17–C20 让号重编 |
| 产物路径 | 插件 `ARTIFACTS` 含 ART-45…ART-49，与 `artifact-protocol.md` 一致 |

已知的**载体差异**（不是规则差异）：插件用进程内 Node 实现度量与状态写入，`.claude/` 用 workflow 脚本 + controller 子代理；插件侧门禁强制要求真实审批人姓名，`.claude/` 侧由操作技能向用户索取。

安装：在 **Plugins** 里添加本地目录 `plugins/dsh-awf`，或让 agent 调 `plugin_manager` 的 `install_bundle`。自测：`node plugins/dsh-awf/test/plugin.test.mjs`（54 项）。

## 2. 快速开始

把 `.claude/`、`CLAUDE.md` 放到你的存量系统仓库根目录，然后：

```text
# 加载 etp-awf-start（参数：US-2026-001 docs/requirements/US-2026-001.md --verify iterative）
# 再加载 etp-awf-run

# 到达 G1 后查看阻断项与待决策项
# 加载 etp-awf-status
# 加载 etp-awf-gate（参数：G1）

# 继续 A2 → G2 → A3 → A4
# 加载 etp-awf-run
# 加载 etp-awf-gate（参数：G2）
# 加载 etp-awf-run
# 加载 etp-awf-gate（参数：G3）
```

产物在 `docs/awf/US-2026-001/`：

```text
00-workflow/     workflow-manifest、analysis-baseline、artifact-manifest、workflow-report
01-source/       source-package.yaml、backend-scope.md、raw.md、assets/
02-requirement/  requirement-package.yaml、requirement-clarification.md、decision-log.yaml
03-impact/       impact-package.yaml、impact-analysis.md、evidence-manifest.yaml
04-design/       technical-design-package.yaml、technical-design.md、adrs/、design-coverage.yaml、expected-file-changes.yaml
05-review/       review-report.yaml、review-report.md、revision-instructions.yaml
```

## 3. 流程

```mermaid
flowchart LR
    US --> B[基线] --> A1 --> G1 --> A2 --> G2 --> A3 --> A4
    A4 -->|FAIL| R[定向回流 A1/A2/A3] --> A4
    A4 -->|PASS| G3 --> D[交付]
```

17 个状态：`CREATED`、`BASELINE_CONFIRMED`、`A1_RUNNING`、`A2_RUNNING`、`WAITING_G1`、`A3_RUNNING`、`WAITING_RUNTIME_EVIDENCE`、`WAITING_G2`、`A4_RUNNING`、`A5_RUNNING`、`CONDITIONAL_RESOLUTION`、`DESIGN_REVISION`、`WAITING_DEPENDENCY`、`WAITING_G3`、`COMPLETED_AUTO`、`COMPLETED`、`BLOCKED`。

三个门禁均为人工：G1 需求确认、G2 高风险影响确认、G3 设计审批。操作技能只计算阻断项与展开待决策项，不会替用户通过。

- `quick` 模式**不进入** `WAITING_G*`，A5 通过后落 `COMPLETED_AUTO`（禁交付）。
- `CONDITIONAL_PASS` 落 `CONDITIONAL_RESOLUTION`，条件由人逐条关闭后跑 `etp-awf-review` 重跑 A5，不直接进 G3。
- 运行时通道不可用落 `WAITING_RUNTIME_EVIDENCE`，超 SLA 且无 `BLOCKER` 才能打 `needs_runtime_confirm` 继续。

## 4. 关键机制

### 双产物

每个阶段同时产出 YAML（机器校验、追溯）与 Markdown（阅读、评审），同 Artifact ID 同版本；Markdown 由 YAML 渲染，人工修改 YAML 后必须重渲染。

### 事实与推断分离

每条业务规则带 `source.type`（explicit / specification / existing / inferred / unknown / human）、置信度、是否改变存量行为、是否需要人工确认。推断项在 G1 裁决前必须是 `pending`，C02 会拦截「推断被当成需求」。

### 证据链

每个影响点必须带证据：`ide:<symbol>@<path>:<line>`、`graph:<node>`、`file:line`、`doc:id#clause`、`git:commit`、`runtime:<channel>/<id>`、`human:<decision>`。缺证据写 `evidence_gap`；通道不可用写 `needs_runtime_confirm`，禁止断言「无影响」。

### 三级检索与四类运行时通道

找定义/引用/实现/调用链**必须**先用 L1 `intellij-index`（grep 看不到别名、重写、实现、间接调用）；L2 图谱负责跨模块广度；L3 grep 只是降级路径，进入即须登记 `retrieval_mode: static` 与 `degraded`。

动态配置、条件装配、反射、MQ 运行时拓扑按四通道取证：R1 `dbx` 只读查询、R2 `ij-debugger` logpoint 实值、R3 平台数据（入口须登记，未登记即不可用）、R4 可观测数据。`dbx` 永远不加 `--allow-writes`。

### 门禁与一致性

G1/G2/G3 阻断项与 **C01–C24** 的判定口径在 `gates-and-checks.md`：

- C01–C16：沿用原语义（来源完整性、推断拦截、触点有需求依据、设计覆盖、契约兼容、评审结论等）。
- **C17–C20（本版新增）**：C17 核心要素 CE-01…CE-09 闭合；C18 `quick` 下 ART-49 三要素完整；C19 风险等级与规则表一致（BLOCKER 不得被接受）；C20 契约文档与 ART-40 一致且 ART-45 有回滚。
- **C21–C24**：原 C17–C20 让号重编，语义不变（覆盖矩阵可复算、双产物三字段一致、引用文档 ACTIVE、迁移与回滚成对）。

检查项分三类：S01–S15（SaaS）、D01–D12（数据）、I01–I12（契约）。

### 知识层与工作树

`AGENTS.md` 第 1/2/3 章分别是财经云架构（L0）、ETP 边界（L1）、检索纪律，**缺失时流程停在 `CREATED`**（C12）。每个 US 必须有独立 git 工作树（`awf/<US-ID>`），`head_commit` 必须等于基线 `base_commit`，否则拒绝推进；产物写回本仓库 `docs/awf/<US-ID>/`，工作树内代码只读。

### 回流与增量重跑

A4 FAIL 输出 `revision-instructions.yaml`，按 `return_to` 只重跑最早受影响阶段；最多两轮，超限写 `DISPUTE.md` 并 `BLOCKED`。人工修改按字段/章节分类，只失效下游，不默认全量重跑。

## 5. 接入你的仓库

| 需要 | 做法 |
| --- | --- |
| 知识层 | 填 `AGENTS.md` 第 1 章（财经云架构）与第 2 章（ETP 边界）；模块知识放 `docs/knowledge/modules/`，术语表放 `docs/knowledge/etp/glossary.md`，全部在 `analysis-baseline.yaml` 登记哈希 |
| 代码检索 | 三级阶梯：L1 `intellij-index` 语义检索（找引用/实现/调用链**必须**先用）→ L2 知识图谱 → L3 grep 静态降级（必须登记 `degraded`） |
| 框架封装约定 | 在仓库 `CLAUDE.md`/`AGENTS.md` 写清 Controller/Service/Repository/异常/事务/缓存/MQ/权限/租户规范，A3 必须遵循 |
| SaaS 检查项 | 按团队实际修改 `.claude/skills/etp-legacy-saas-analysis/references/saas-checklist.md` |
| 文档模板 | 按团队评审习惯调整 `.claude/skills/etp-design-doc-writing/references/*.md`，但章节号需与协议一致 |
| 运行时通道 | 在 `.claude/skills/etp-runtime-evidence/references/platform-query.md` 登记平台入口，在 `etp-platform-capability` 的 `capability-index.md` 填 HIS 封装入口；未登记即视为不可用，相关结论标 `needs_runtime_confirm` |
| 工作树 | 被测代码仓库执行 `git worktree add <path> -b awf/<US-ID> <base-branch>`（由 `etp-awf-start` 做），产物仓库与代码仓库分开 |

## 6. 设计取舍

1. **A0 拆成脚本 + 主线程**：编排放在 `.claude/workflows/awf.js`，状态写入与门禁留在主线程，因为子代理不能再派发；这样门禁只由主线程写状态，避免子代理越权推进。
2. **YAML 优先**：覆盖矩阵、追溯、门禁都要求机器可读；只写 Markdown 会让校验退化成人工阅读。
3. **不内置校验脚本**：全部规则以 checklist + 字段约束表达，避免把工作流绑定到某个运行时；需要自动化时可在 CI 里对 YAML 做 JSON Schema 校验。
4. **三种验证模式**：`quick`（不停门禁、产物 `DRAFT`、禁交付）、`iterative`（只审核心要素）、`final`（全审）。旧的 `draft|final` 二分已废弃，`draft` 参数按 `quick` 语义处理。

## 7. 非目标

- 不生成业务代码、不做 Code Review、不做发布（A5–A8 不在本期）。
- 不替代人工需求判断与架构决策；它只负责把决策过程结构化、把证据摆出来。
- 不保证「一次生成即正确」；质量来自门禁、证据与独立评审，而不是模型自信。

## 7.1 未来演进

本文档描述的是**当前**实现。模型半年一升级，需要提前回答「换模型时什么要重做、什么不该重做」：

| 层 | 内容 | 换模型后 |
| --- | --- | --- |
| 资产层 | 代码图谱、业务知识、工程工具、技术约束、产物规范、评测集 | **不该过期** |
| 编排层 | 17 状态机、G1/G2/G3、C01–C24、ART 协议 | 可用（与模型能力无关） |
| 执行层 | A1–A5 拆几个子代理、prompt、上下文装配、检索配额 | **可能整体作废** |

判定「能不能砍掉执行层」的唯一依据是**历史需求评测集**，不是直觉。完整方案（五项资产怎么建、评测集怎么标、模型升级时怎么切换、什么条件下才允许删架构）见 [未来规划-可迁移技术分析系统.md](未来规划-可迁移技术分析系统.md)。

当前状态：评测集尚未建立（DS-V5 的 `INF-09` 标为二期），因此**现阶段任何「新模型更好」「加图谱更好」的结论都没有数据支撑**。

## 8. 兼容其他 coding agent

结构与 Claude Code 一致。若使用 `.codebuddy/` 或其他目录约定，把 `.claude/agents`、`.claude/skills`、`.claude/commands`、`.claude/workflows` 同步复制过去即可；入口约定以 `AGENTS.md`/`CLAUDE.md` 为准。

## 9. 参考资料目录

`docs/reference/` 存放五个上游开源仓库的研究资料（**不是本工作流的一部分**，是设计参考）：

| 需求 | 仓库 | 本地入口 |
| --- | --- | --- |
| US 需求澄清 | Superpowers | [brainstorming](docs/reference/superpowers/skills/brainstorming/SKILL.md) |
| 代码影响分析 | Everything Claude Code | [change-impact](docs/reference/everything-claude-code/skills/change-impact/SKILL.md) |
| 技术方案设计 | Matt Pocock Skills | [to-spec](docs/reference/matt-pocock-skills/skills/to-spec/SKILL.md) |
| 技术方案独立评审 | Trail of Bits | [differential-review](docs/reference/trail-of-bits/differential-review/SKILL.md) |
| Java 技术实现 | Spring Boot Skills | [multi-tenancy](docs/reference/spring-boot-skills/multi-tenancy/SKILL.md) |

全部译稿为 **AI 初译，待人工校对**。体例见 [translation-spec.md](docs/reference/translation-spec.md)，许可证义务见 [licenses.md](docs/reference/licenses.md)（`trail-of-bits/` 为 CC BY-SA 4.0，与本仓库 Apache-2.0 分离）。
