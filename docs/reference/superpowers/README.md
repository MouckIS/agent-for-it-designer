# obra/superpowers 研究笔记

> 本文件是本项目的研究产物，不是译文。译文见 [`skills/brainstorming/SKILL.md`](skills/brainstorming/SKILL.md)。
> 固定链接一律用 `https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/<path>` 形式。

## 1. 这是什么

一句话：**一套面向编码代理的「先想清楚再动手」方法论**，由 15 个可组合技能（`SKILL.md` 指令包）+ 会话启动时的强制加载引导（`using-superpowers`）组成，把「头脑风暴 → 写计划 → 执行 → TDD → 评审 → 收尾」串成一条默认会触发的流水线。

| 项 | 值 |
| --- | --- |
| 上游仓库 | `obra/superpowers`（作者 Jesse Vincent / Prime Radiant） |
| 核验 commit | `522986dabe61efd8bee711a6ffe30df679cf6195`（2026-12-11，Release v7.1.0） |
| 许可证 | MIT，`Copyright (c) 2025 Jesse Vincent`；译文合规义务见 [../licenses.md](../licenses.md) |
| star 数 | 约 337k（2026-12-13 经 GitHub API 核验，见 [../README.md](../README.md) §2） |
| 形态 | 分发为多 harness 插件：Claude Code、Codex、Cursor、Gemini CLI、OpenCode、Pi、Muse 等十余种 |
| 核心命题 | 代理的默认失败模式是「按自己以为的需求直接开写」，所以要在构建前强制插入澄清与设计环节 |

与同类仓库（`everything-claude-code`、`matt-pocock-skills`、`spring-boot-skills`）相比，它的独特之处是：**技能之间互相调用、构成闭环**（`brainstorming` 末尾强制转 `writing-plans`，`writing-plans` 末尾强制转执行类技能），而不是一堆可自由取用的提示词集合。

## 2. 上游结构

只列与本项目相关的部分：

```
obra_superpowers/
├── README.md                            方法论总览、安装、The Basic Workflow 七步
├── AGENTS.md                            贡献者须知（含「AI 代理必须先读」一节）
├── skills/                              15 个技能，每个一个目录
│   ├── brainstorming/                   ★ 本轮已译
│   │   ├── SKILL.md                     主技能，355 行
│   │   ├── visual-companion.md          可选浏览器可视伴读（311 行）
│   │   ├── builder-check-prompt.md      派子代理试读设计文档的提示词
│   │   └── scripts/                     可视伴读的本地服务器脚本
│   ├── using-superpowers/SKILL.md       会话启动引导：强制「先查技能再回答」
│   ├── writing-plans/SKILL.md           把设计拆成 bite-sized 任务的计划规范
│   ├── test-driven-development/         RED-GREEN-REFACTOR 强制循环
│   ├── verification-before-completion/  「没有新鲜验证证据不许说完成」
│   ├── systematic-debugging/            四阶段根因排查
│   ├── subagent-driven-development/     每任务派新子代理 + 独立评审
│   ├── executing-plans/  dispatching-parallel-agents/
│   ├── requesting-code-review/  receiving-code-review/
│   ├── using-git-worktrees/  finishing-a-development-branch/
│   ├── writing-skills/  diagnosing-superpowers/
├── hooks/                               SessionStart 钩子，注入 using-superpowers 引导
├── docs/                                plans/、superpowers/ specs 落盘示例、各 harness 说明
└── .claude-plugin/                      插件清单（marketplace.json / plugin.json）
```

目录职责速记：

- `skills/<name>/SKILL.md` = 该技能的**全部规则**；同目录其它文件是被它引用的**附属材料**（提示词模板、参考文档、脚本），主技能从不内联它们。
- `hooks/` + `using-superpowers` = **调度层**。上游认为「技能在磁盘上但从不被调用 = 死资产」，所以用会话启动钩子把「先查技能」变成不可绕过的第一步。
- `docs/superpowers/specs/`、`docs/superpowers/plans/` = 上游规定的**产物落盘位置**（设计文档与计划），本项目对应的是 `docs/awf/<US-ID>/`。

## 3. 为什么选它

### 3.1 对应本项目的哪条需求

本项目的 AWF 把技术方案设计拆成 A1 取需求 → A2 需求澄清 → A3 影响分析 → A4 技术设计 → A5 独立评审，并用 G1/G2/G3 三道人工门禁卡住。其中**最薄的一环是 A2**：A1 已把 US 快照固化，A3 已能用 IDE 语义检索查到代码事实，但**「把 US 里没写、人脑子里有的隐性需求问出来」**这件事，目前只靠 `etp-requirement-analyst` 的一张检查清单（模糊描述、缺前置条件、不可验证要求、状态不完整、异常场景遗漏、角色权限不清、数据边界不清、规则冲突）。

清单能保证**覆盖面**，但保证不了**提问质量**：
- 什么时候该问人，什么时候该自己查代码回答？
- 一次问几个问题？
- 拿到回答之后，怎么确认自己理解的和人说的一致？
- 什么情况下可以「先给一个推荐答案让人确认」，什么情况下必须开放式提问？

`brainstorming` 恰好是这四件事上游做得最成熟的一份材料，355 行里有大量可操作的判据（见 §5）。

### 3.2 同仓库其它值得后续研究的技能（本轮不译）

| 技能 | 路径 | 一句价值判断 |
| --- | --- | --- |
| `writing-plans` | [`skills/writing-plans/SKILL.md`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/writing-plans/SKILL.md)（204 行） | 对 A4「把设计拆成可评审的任务粒度」有直接参考价值：它的 `Task Right-Sizing`（任务边界＝「评审者可以只否掉这一个而批准旁边那个」的地方切）与 `What a Step Contains`（每步只允许实施者写出**唯一一种**合理实现）两条判据，可直接借来约束 A4 的改造点清单粒度。 |
| `using-superpowers` | [`skills/using-superpowers/SKILL.md`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/using-superpowers/SKILL.md)（65 行） | 研究「技能如何被强制加载」的机制。其中 `SUBAGENT-STOP`（被派去执行具体任务的子代理应忽略本技能）与本项目「A1–A5 子代理只读领域技能、不重新派发」的约束同构，值得对照它如何避免引导在子代理层递归。 |
| `verification-before-completion` | [`skills/verification-before-completion/SKILL.md`](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/verification-before-completion/SKILL.md)（120 行） | 「没有本轮新鲜跑过的验证命令，就不许声称通过」——本项目 C 规则（C15 检查项逐条留痕、C19 风险与规则一致）在**执行侧**缺的正是这条纪律；A5 独立复算覆盖矩阵前应有对应的「不许复用上一轮证据」表述。 |

**为什么本轮只译 `brainstorming`**：A2 是本项目当前最缺方法论支撑、且最容易用一份材料补齐的阶段；上述三个技能的吸收面（A4 粒度、加载机制、验证纪律）相对更窄，适合在 A2 落地验证之后再逐个引入，避免一次性引入过多相互耦合的规则。

## 4. 关键资产清单

| 文件 | 行数量级 | 讲了什么 | 是否已译 |
| --- | --- | --- | --- |
| `skills/brainstorming/SKILL.md` | 355 行 / 17.7 KB | 澄清方法论的**全部规则**：入口三分类、先看再问、第一条消息模板、对话纪律、回放、尺寸分档、书面设计六要素、`<HARD-GATE>`、危险信号表、可视伴读 | ✅ **已译**（[译文](skills/brainstorming/SKILL.md)） |
| `skills/brainstorming/visual-companion.md` | 311 行 | 浏览器可视伴读的完整操作手册（本地服务器、`screen_dir`/`state_dir`、按问题而非按会话决定是否用浏览器） | ❌ 未译（依赖浏览器与本地脚本，本项目不适用，见 §6） |
| `skills/brainstorming/builder-check-prompt.md` | 短 | 派子代理以「构建者」身份试读设计文档的提示词模板 | ❌ 未译（可借鉴其「三堆分类」，见 §5.6） |
| `skills/writing-plans/SKILL.md` | 204 行 | 计划规范：`Interfaces` 块、每步唯一解、Self-Review 五项、执行方式二选一 | ❌ 未译（后续研究，见 §3.2） |
| `skills/using-superpowers/SKILL.md` | 65 行 | 技能加载强制规则 + 12 条危险信号表 + 「用户指令 > 技能 > 默认行为」优先级 | ❌ 未译（后续研究） |
| `skills/verification-before-completion/SKILL.md` | 120 行 | 铁律 `NO COMPLETION CLAIMS WITHOUT FRESH VERIFICATION EVIDENCE` + 五步 Gate Function | ❌ 未译（后续研究） |
| `README.md` | 400 行 | 方法论总览、`The Basic Workflow` 七步、`What's Inside` 技能目录、`Philosophy` 四条 | ❌ 不译（安装说明占大半，本轮只作背景分析） |
| `AGENTS.md` | 短 | 贡献者须知；明确「技能内容改动需 eval 证据」，说明上游把技能当**代码**而非散文 | ❌ 不译 |

## 5. 学习重点（逐条落到 AWF 的具体动作）

### 5.1 「先问自己已经知道什么」→ A2 必须区分「可自查」与「必须问人」

上游在 `## First: What Do You Actually Know?`（[原文](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/brainstorming/SKILL.md)）给了三档分流：

> 「**所有要紧的信息都在请求里**……直接做」「**一件能装进单个文件的独立新东西**……直接构建」「**缺少了某些并非无关紧要的东西。** 那就开启对话」

**吸收成 A2 规则**：A2 在产出 `open_questions[]` 之前，必须先对每个候选问题自问一句「这个答案能否从 US 原文、L0/L1 知识层、或代码检索中得到」。能得到的**不进 `open_questions`，转成 A3 的检索任务**；只有「答案会改变要建什么、且请求与项目都答不了」的才进 OQ。

这条正是本项目当前的一个真实风险点：A2 若把「现有代码是怎么实现的」当成问题问人，就是把 **A3 该做的检索变成了问人**，既浪费人的时间，也违反 AGENTS.md 第 3 章「能查的不问人」。上游的判据可以写成 A2 的强制自检项：

| 候选问题类型 | 处置 |
| --- | --- |
| 答案在 US 原文里 | 不生成 OQ，写进 `rules[]` |
| 答案在 L0/L1 知识层 | 不生成 OQ，引 `GLOSS-`/知识层条款 |
| 答案只能靠代码检索得到 | **转 A3 任务**，OQ 里最多留一条带 `target_stage: A3` 的占位 |
| 答案只在人脑子里（口径、优先级、边界归属） | 生成 OQ，`blocking` 视是否影响主流程 |

### 5.2 「Lay out the approaches / 先摆方案再让人选」→ A2 的 `open_questions` 与 G1 的「待决策项」

上游规定 `Lay out the approaches`（[原文](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/brainstorming/SKILL.md)）：

> 「想出若干个真正的备选，砍掉弱的那些……把剩下的两三个画到能想象出画面的程度……**推荐其中一个并说明为什么**，然后问他们想走哪条」

**吸收成 A2 规则**：`open_questions[]` 与 `decision-log.yaml` 的每个 `DEC`，不应只有一句「待确认：XXX」，而应给出：
1. **两三个真实可选项**（不是「做/不做」这种伪选项）；
2. 每项的**取舍**（在存量系统语境下＝影响面、兼容性、多租户风险、改动成本）；
3. **A2 自己的推荐**及其理由。

这与本项目 G1 门禁的「待决策项」设计完全吻合：`gates-and-checks.md` §1 阻断项第 4 条要求 `open_questions` 中 `blocking=true` 且未裁决即阻断，人工裁决时需要 `decision-log.yaml` 里每条 pending `DEC` **选一个 option**。若 OQ 里没有编号的 options，「选一个」这个动作在形式上就无法完成——上游这条恰好补上了「options 从哪来、长什么样」的方法论缺口。

**注意与 C02 的张力**：给出推荐答案不等于把推荐当成已确认需求（见 §5.5）。

### 5.3 「Look Before You Ask」→ AGENTS.md 第 3 章检索纪律

上游 `## Look Before You Ask`（[原文](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/brainstorming/SKILL.md)）：

> 「在发第一条消息之前先钻进去。读他们提到的东西，以及与之相连的代码或材料，**一直读到你能讲清相关部分今天是怎么工作的、这次改动会碰到什么为止**。凡是项目或他们的上下文已经能回答的，绝不去问；他们已经决定过的，绝不重新打开。」

**吸收成 A2 规则**：这条几乎可以逐字对应 AGENTS.md 第 3 章——只不过上游的「读代码」是 grep 级别的，本项目要求的是 `intellij-index` MCP 的语义检索。落地表述：

- 对每一条 `boundary_notes[]`、每一处术语冲突，A2 **先引用一段代码事实**（`path:line`）说明「现状是什么」，再问人「你要的是不是这个」；
- 没有代码事实支撑的问题，不得标 `blocking=true`（因为可能是 A3 的活）；
- 「他们已经决定过的，绝不重新打开」→ 对应 `decision-log.yaml` 里已 `confirmed` 的 `DEC` 不得在后续轮次重新提问。

### 5.4 「尺寸分档（一句话能说清 / 单文件 / 复杂）」→ `change_tier` 的 T0/T1/T2 判定

上游 `## Size the Work`（[原文](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/brainstorming/SKILL.md)）的三档：

| 上游尺寸 | 设计文档要求 |
| --- | --- |
| 「你整份展示过的改动」 | 无——展示出来的改动就是设计 |
| 「一个小改动」 | 一份短的：把已经一起过过的内容写下来 |
| 「一个项目」 | 完整的书面设计（意图/目标/反目标/约束/方案/留给构建者的部分） |

**吸收成 AWF 规则**：本项目 `change_tier` 已经有 T0/T1/T2 三档（`gates-and-checks.md` §0.1），但**分级依据是「是否触及契约/数据/权限/租户」这类技术面判据**，缺一个「产物深度」维度。上游的三档给出的是**产物形态**判据，可作补充：

- 上游「整份展示过就不写文档」≈ 本项目 **T0**（仅配置值、文案调整）——但**不能照搬「不写文档」**，本项目 T0 仍须产精简设计 + 涉及表时必产 ART-45，因为交付物是文档而非可运行代码；
- 上游「一个小改动 → 短设计」≈ **T1**；
- 上游「一个项目 → 完整设计 + builder check」≈ **T2**（含四通道运行时证据与数据/契约专章）。

另有一条**高价值机制**：上游写「如果任务中途变大了，停下来、说出来，并上调一档尺寸」。本项目已有「`change_tier` 只能升不能降」，但**触发升级的责任人**在上游很明确是执行者主动上报；本项目对应 A3 `change_tier_hits[]` 由模型提出、controller 取最高——两者同构，可以在 A2 阶段就补一条「若澄清过程中发现 US 实际触及契约/数据，立即上报 `change_tier_hits` 升档」。

### 5.5 原文「先给推荐答案再让人确认」→ 与本项目「不扩大需求（C02）」的关系与冲突点

上游在 `## The Conversation` 里是明确的：

> 「否则就把你的判断和理由说成一个他们可以纠正的提案，并把工作往前推」「一个他们可以纠正的提案，加上你的理由，往往胜过一个问题」
> 「如果他们没告诉你为什么想要它，而请求与项目已足够说明，就用『我认为』开头写一行……作为他们可以纠正的解读」
> 「如果他们说了『你猜吧』或『你觉得呢？』，就提出具体的东西」

**关系（可吸收的部分）**：本项目 A2 的 `source.type=inferred` 规则 + `confirmation_required=true` + G1 裁决后转 `human`，本质上就是上游这套「提案-纠正」机制的**结构化版本**。差别在于上游靠对话收口，本项目靠 `DEC` + 门禁收口。因此可以直接借它的**表述纪律**：

- 提案必须以「我认为/我建议」开头，且**显式列出自己的理由**——对应 `rules[].source.reference` 必须写清推断依据；
- 提案必须有「他们可以纠正」的形态——对应每条 `inferred` 规则都必须挂一条 `DEC`（`decision_status: pending`），不得直接 `confirmed`。

**冲突点（必须改造的部分）**：

| 冲突 | 上游做法 | 本项目约束 | 处置 |
| --- | --- | --- | --- |
| 推荐答案的效力 | 「如果这样听着对，你说一声，我就照这个往下走」——一句话批准即进入下一步 | C02：不存在「inferred + confirmation_required=true + confirmed」；必须有时序上的 `DEC` 或 `human` 来源 | 保留「先给推荐」，但**推荐只能进 `DEC` 的 option，不能直接进 `rules[]`**；人必须在 G1 明确选 option |
| 沉默即同意 | 上游允许「没意见就是同意」的暗示 | 本项目：门禁不可自动通过，`AUTO_SKIPPED` 只表示「未评审」 | 禁止把「人没反驳」解读为批准 |
| 提案的范围 | 「如果它只是他们请求的一个局限、或一条能走得更远的做法，那是一条备注：一行，且范围仍以他们为准」 | C02：发现遗漏只能提问题，不能把推断写成已确认需求 | 前半句可直接吸收（备注一行、不扩大范围）；后半句就是 C02 的原文表述，二者一致，**无冲突** |

也就是说：上游「先给推荐答案」与本项目 C02 **并不矛盾**，矛盾只在「推荐的落地效力」——上游可以一步进实现，本项目必须多跨一道 `DEC` 裁决。这条差异要写进 A2 子代理的提示词，避免子代理借「上游允许先给建议」为由把推断写成 confirmed。

### 5.6 「Play It Back / 回放」与 builder check → A2 的复述确认与 A5 的独立试读

两条可迁移机制：

1. **回放（Play It Back）**：上游要求「一旦某一部分你理解到足以描述的程度，就用约 200–300 词把这一部分回述一遍……**只有他们说过的话，才算作他们的；你补进去的任何东西，都作为你的提案写，并附上理由**」。
   → 吸收成 A2 产物的写作纪律：`requirement-package.yaml` 里每条规则都要能追溯到 `source.type`，推断项必须显式标 `inferred`；A2 的 `02-requirement/` 文档开头应有一段「我们理解的需求是什么」的复述块，供 G1 的人快速核对。

2. **构建者校验（Builder check）**：上游派一个**全新的子代理**以「要据此动手的构建者」身份试读设计文档，然后把问题分成三堆——「已经答过的（写进文档）/ 次要的（自己定并标成你的判断）/ 该他们答的（带回给人）」。
   → 吸收成 A5 的评审动作：A5 独立复算时，可要求评审者以「A4 的接手者」身份问「这份设计能不能不问作者就照着实现」；产出问题的三分法可直接映射为本项目 A5 的 `findings[]` + `severity`：
   - 「已经答过的」→ 设计文档补充（`low`）
   - 「次要的」→ A4 自行补齐并标注（`medium`）
   - 「该他们答的」→ 上升为 `DEC`/OQ（`high`/`blocker`）

   注意：上游明确「That's the only round of questions the check produces」——**只产生一轮问题**。本项目的评审循环容易失控，这条「限定轮次」的精神值得吸收（本项目已有 A5 → 修订 → 复审的循环上限机制，可对齐表述）。

### 5.7 `<HARD-GATE>` → 与 G1 门禁同构

上游 `<HARD-GATE>`（[原文](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/brainstorming/SKILL.md)）：

> 「在你的对话对象批准设计之前，什么都不建」「构建包括写产品代码、搭脚手架、安装依赖、创建工程，以及调用实现类技能」「阅读与探查不受限制」

**吸收成 AWF 表述**：本项目 G1 是「人未批准需求之前不进入 A3/A4」。上游这条给出了两条本项目还没写明的边界：

- **门禁只约束「写」，不约束「读」**——A2 阶段做检索、读代码、读知识层是允许的（这与本项目「能查的不问人」一致，但如果 A2 因为「还没过 G1」而不敢检索，就会犯 §5.1 的错误）；
- **「调用实现类技能」也算构建**——本项目对应「A2 未过 G1 不得派发 A3/A4 子代理」，可在 `etp-awf-run` 的派发前检查里显式化。

## 6. 不要照搬的地方

| 上游假设 | 本项目现实 | 结论 |
| --- | --- | --- |
| **从零开始的新特性**（greenfield）：设计文档要「让一位有才华的构建者无须回头再问就能据此制定计划」 | **存量系统**：本项目产出的是文档（需求包、影响分析、技术设计），不改业务代码；「构建者」角色由 A4/A5 子代理承担，不是外部工程师 | 设计文档的**六要素骨架可沿用**，但「留给构建者的部分」要改成「留给 A4 决策的部分」，并补上本项目特有的数据/契约/兼容/回滚四类内容 |
| **大量对话预算**：一次澄清可以聊几十轮，允许 200–300 词的回放块反复交替 | **门禁式流程**：A2 的一次产出要撑起 G1 的一次裁决，人的时间是稀缺资源 | 保留「一次一个问题」「苏格拉底式提问」的**质量要求**，但**不要照搬「反复交替回放」的节奏**；应把回放压缩成 A2 产物里的复述块（§5.6） |
| **默认用 TDD 交付**：设计批准后强制 `test-driven-development`，每个任务先写失败测试 | 本项目**不写业务代码**、不跑测试；验证方式是 C 规则、门禁与 A5 独立复算 | 删掉所有 TDD 相关链路（`brainstorming` 里「凡是有行为可测的地方先写测试」一句不适用）；`verification-before-completion` 的「新鲜证据」原则可保留，但对象是「检查项与检索证据」而非测试输出 |
| **`visual-companion` 依赖浏览器可视伴读**：起本地 HTTP 服务器、写 HTML 片段、读点击事件 | 本项目在 CLI/无头环境跑，产物是 Markdown + YAML；且 `visual-companion.md` 需要 `scripts/start-server.sh` 与浏览器交互 | **明确不适用**。译文保留原文（规范 §2 禁止删节），但 A2 规则中不引入；「展示，别描述」的精神可降级为「用一段伪代码/表格代替文字描述」，不使用浏览器 |
| **链式设计：每个技能末尾强制调用下一个技能**（`brainstorming` → `superpowers:writing-plans` → 执行类技能 → `requesting-code-review` → `finishing-a-development-branch`） | 本项目的阶段推进由 `workflow-manifest.yaml` 状态机 + `awf.js` 的 `ROUTE` 承担，技能是**领域规则**、操作技能才改状态 | **不要照抄链式调用**。若在 A2 技能末尾写「调用 A3 技能」，会与状态机形成双头控制；应改为「A2 产出后由 controller 判定 C01/C02 通过并推进状态」 |
| **「技能必须自动触发」**（`hooks/` + `using-superpowers` 引导，未自动触发视为集成失败） | 本项目技能**不会被自动加载**，靠 CLAUDE.md 的「强制阅读表」+ 子代理启动时显式读取 | 不引入 hooks；但上游「技能在磁盘上却从不被调用 = 死资产」的警句值得记下——本项目的对策是把「读哪些技能」写进每个子代理的启动清单，并用 C 规则检查产物是否体现了技能要求 |
| **插件式分发**（十余种 harness 的 marketplace/extension） | 本项目是单仓库内的 `.claude/` 资产 | 完全无关，仅作了解 |
| **贡献流程**（94% PR 拒绝率、PR 模板、eval 证据要求） | 不向上游贡献 | 无关；仅说明上游把 `SKILL.md` 当**代码**对待、改动需 eval 证据——这一点在本项目自建技能时同样适用 |

## 7. 引用与行号约定

- 本笔记引用的上游原文，统一用 `522986dabe61efd8bee711a6ffe30df679cf6195` 的固定链接，不用 `main` 分支；
- 译文内部的相对链接只指向本目录（见 [译文](skills/brainstorming/SKILL.md)），需要看原文时用本文件的固定链接；
- 术语译法以 [../translation-spec.md](../translation-spec.md) §3 为准，本稿新增术语已回填在译文末尾「术语补充」一节。
