# mattpocock/skills —— 技术方案设计参考材料

> **读者**：本项目 A1–A5 的规则维护者、A2/A4 的技能作者。
> **目的**：为「技术方案设计（Specification、Planning）」这条需求提供一套可直接落成规则的外部参照。
> **许可证**：上游 MIT；译稿义务见 [../licenses.md](../licenses.md)，体例见 [../translation-spec.md](../translation-spec.md)。

## 1. 这是什么

一句话定位：Matt Pocock 的日常工程技能集合，即 `SKILL.md` 形态的可加载指令包，核心主张是「把容易失配的环节显式化」——先用 `grilling` 把需求问透，再用 `to-spec` 把共识固化成规格说明，再用 `to-tickets` 拆成带阻塞边的工单，最后交给实现技能。

| 项 | 值 |
| --- | --- |
| 上游仓库 | `mattpocock/skills` |
| star 数 | 约 34.6 万（2026-12-13 经 GitHub API 核验） |
| 许可证 | MIT，`Copyright (c) 2026 Matt Pocock`（`LICENSE` 首行核验） |
| 核验 commit | `7dd7987c1ed67ba8703b93955830fc755546ec21`，2026-12-13 08:56:45 +0000，提交信息 `README: install one skill at a pinned commit (#1589)` |
| 规模 | 40 个 `SKILL.md`：`engineering/` 20、`productivity/` 7、`misc/` 4、`in-progress/` 9，`deprecated/` 为空 |
| 形态 | 技能按桶（bucket）分目录；`engineering/` 与 `productivity/` 是「已晋升」桶，必须同时出现在根 `README.md` 与 `.claude-plugin/plugin.json` |
| 与本项目的关系 | 只有 5 份技能直接进入本项目的参考范围，其余按「可选参照」处理 |

## 2. 上游结构

只列与本项目相关的部分。

```text
mattpocock_skills/
├── README.md                 # 技能总目录；「User-invoked / Model-invoked」二分，含 4 类失败模式的说明
├── GLOSSARY.md               # 上游自己的领域术语表：Issue tracker / Issue / Decision ticket / Triage role
├── SCOPE.md                  # 接收外部议题的准入标准（见 §4、§5）
├── AGENTS.md                 # 维护本仓库自身的约束（docs 页面四节、禁用长破折号、每技能必须可由人显式调用等）
├── docs/<bucket>/<skill>.md  # 面向人的技能说明页，四节固定
├── scripts/                  # link-skills.sh、check-frontmatter.mjs 等工程化脚手架
└── skills/
    ├── engineering/          # 每日编码工作：to-spec、to-tickets、codebase-design、domain-modeling、wayfinder、
    │                         #   implement-spec、implement、code-review、research、tdd、diagnosing-bugs …
    ├── productivity/         # 非编码工作流：grilling、grill-me、handoff、teach、writing-for-agents …
    ├── misc/                 # 保留但不再维护
    ├── in-progress/          # 公测中，不进插件
    └── deprecated/
```

各目录职责与本项目的关系：

| 目录/文件 | 职责 | 本项目是否使用 |
| --- | --- | --- |
| `skills/productivity/grilling/` | 需求访谈的推进算法（设计树 + 前沿） | **已译，重点** |
| `skills/engineering/to-spec/` | 把对话综合成规格说明 | **已译，重点** |
| `skills/engineering/to-tickets/` | 把规格说明拆成带阻塞边的工单图 | **已译，重点** |
| `skills/engineering/codebase-design/` | 深模块 / 接缝 / 适配器的设计词汇 | **已译** |
| `skills/engineering/domain-modeling/` | 术语表与 ADR 的双产物机制 | **已译** |
| `skills/engineering/wayfinder/` | 超出一会话体量时的「决策地图」 | 未译，§4 给价值 |
| `skills/engineering/implement-spec/` | 按工单图并发推进实现 | 未译，§4 给价值 |
| `skills/engineering/research/` | 事实核查型子代理的最小规范 | 未译，§4 给价值 |
| `GLOSSARY.md` / `SCOPE.md` | 上游的术语治理与准入哲学 | 未译，§4 给价值 |
| `skills/engineering/{tdd,code-review,diagnosing-bugs,implement,pr,…}` | 编码与评审循环 | 不在本次范围（本项目不产出代码） |

## 3. 为什么选它

对照本项目的需求表，落在「**技术方案设计（Specification、Planning）**」这条上。同类候选（GSD、BMAD、Spec-Kit 一类「接管流程」的框架）的做法是把流程整包接管；上游明确走相反路线：

> "Approaches like GSD, BMAD, and Spec-Kit try to help by owning the process. But while doing so, they take away your control and make bugs in the process hard to resolve."（根 `README.md`）

这句话决定了它对本项目的适配度：AWF 的状态机、门禁、产物协议都由本项目自己拥有，需要的不是另一套流程，而是**可拆开吸收的局部规则**。

真正的选型理由是下面两点，而不是它的星数：

1. **它把「用户想清楚了」这个假设拆掉。** 上游把软件工程里最常见的失败归为失配（misalignment），并在根 `README.md` 里引了《程序员修炼之道》的「没人确切知道自己想要什么」。`grilling` 的整套机制就是围绕这个前提设计的：需求不是被「收集」的，而是被**访谈**出来的；访谈的组织方式不是平铺问题清单，而是一棵有依赖关系的**设计树**，每轮只问**前沿（frontier）**——前置决策已定、现在就能问的那一层。这直接对应本项目 A2 的 `open_questions` 组织方式，以及 G1 门禁要人裁的「待决策项」。
2. **它把对话结果固化成规格说明。** `to-spec` 明确**不再访谈**（"Do NOT interview the user; just synthesize what you already know"），只做综合，并按固定七节结构落盘。这一步恰好是 A2（`02-requirement/requirement-package.yaml`）到 A4（`04-design/technical-design.md`）之间本项目的薄弱环节：A2 有结构化字段，但缺一个「把已经谈妥的东西写死、并显式声明不做什么」的中间产物形态。

补充一个次要理由：上游的技能是「小而可改」，本身承认自己会被改（"Hack around with them. Make them your own."）。这对本项目意味着可以只吸收机制、不复刻载体——这一点在 §6 展开。

## 4. 关键资产清单

固定链接格式：`https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/<path>`。

### 4.1 已译（5 份）

| 文件 | 行数量级 | 讲了什么 | 是否已译 |
| --- | --- | --- | --- |
| [`skills/engineering/to-spec/SKILL.md`](skills/to-spec/SKILL.md) ｜ [上游原文](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/to-spec/SKILL.md) | 原文 75 行 | 不访谈、只综合；先定测试接缝并请用户确认，再按七节模板写规格说明（问题陈述/方案/用户故事/实现决策/测试决策/范围外/补充说明） | 是（译稿 95 行） |
| [`skills/engineering/to-tickets/SKILL.md`](skills/to-tickets/SKILL.md) ｜ [上游原文](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/to-tickets/SKILL.md) | 原文 105 行 | 曳光弹纵向切片 + 显式阻塞边；大范围重构改走 expand–contract；发布到本地文件或议题跟踪器；**前沿**概念 | 是（译稿 128 行） |
| [`skills/engineering/codebase-design/SKILL.md`](skills/codebase-design/SKILL.md) ｜ [上游原文](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/codebase-design/SKILL.md) | 原文 114 行 | 深模块设计的八个术语（模块/接口/实现/深度/接缝/适配器/杠杆/局部性）、深vs浅、删除测试、可测性三习惯、三条被否决的表述 | 是（译稿 141 行） |
| [`skills/productivity/grilling/SKILL.md`](skills/grilling/SKILL.md) ｜ [上游原文](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/productivity/grilling/SKILL.md) | 原文 30 行 | 设计树 + 前沿 + 每轮问全前沿 + 每题附推荐答案 + 「是即接受推荐」+ 事实归代理、决策归用户 + 前沿为空的终止条件 | 是（译稿 51 行） |
| [`skills/engineering/domain-modeling/SKILL.md`](skills/domain-modeling/SKILL.md) ｜ [上游原文](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/domain-modeling/SKILL.md) | 原文 74 行 | 术语表 + ADR 双产物；五个即时动作；惰性建文件；ADR 三条件 | 是（译稿 94 行） |

同目录还有四份上游附件**未译**，读上述译稿时按需回查上游原文即可：`codebase-design/DEEPENING.md`（37 行，依赖四分类与「替换而非叠加」测试策略）、`codebase-design/DESIGN-IT-TWICE.md`（44 行，并行子代理设计多个备选接口）、`domain-modeling/GLOSSARY-FORMAT.md`（61 行，术语表格式与 `_Avoid_` 约定）、`domain-modeling/ADR-FORMAT.md`（50 行，ADR 模板与淘汰规则）。

### 4.2 未译（4 份，仍建议读）

| 文件 | 行数量级 | 讲了什么 | 是否已译 |
| --- | --- | --- | --- |
| [`skills/engineering/wayfinder/SKILL.md`](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/wayfinder/SKILL.md) | 128 行 | 体量超过一个代理会话时的「决策地图」：地图即一个议题，决策工单是子议题；目的地、迷雾区（Not yet specified）、范围外三段；**计划而非执行**；一会话只解一个工单 | 否（仅 128 行，但概念密度最高，建议整体通读） |
| [`skills/engineering/implement-spec/SKILL.md`](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/implement-spec/SKILL.md) | 42 行 | 把工单当**任务图**而非步骤列表；每完成一张就重算前沿并补派子代理；上下文指针通信而非复制信息 | 否（本项目不写代码，但「重算前沿」这一动作值得看） |
| [`skills/engineering/research/SKILL.md`](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/research/SKILL.md) | 12 行 | 事实核查的最小规范：只信一手来源、每条结论回指来源、写到仓库既有约定位置 | 否（12 行，可与 A3 的检索纪律对照） |
| [`GLOSSARY.md`](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/GLOSSARY.md)（30 行）、[`SCOPE.md`](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/SCOPE.md)（35 行） | 合计 65 行 | 上游用自己发布的技能来治理自己：`GLOSSARY.md` 把 `Issue tracker` / `Decision ticket` 定义到「避免使用某词」的粒度，并保留「Flagged ambiguities」段记录已裁决的歧义；`SCOPE.md` 规定外部议题必须携带**观察到的失败**才被受理，纯「如果……会更好」的提议直接拒 | 否（**最有借鉴价值的两页**：前者是术语治理范式，后者是「需求必须带失败现场」的准入门槛） |

## 5. 学习重点（逐条落到 AWF）

### 5.1 `grilling` 的设计树 + 前沿 + 一轮问全前沿 + 每题附推荐答案 → A2 的 `open_questions` 与 G1 的「待决策项」

现状：`ART-20 requirement-package.yaml` 的 `open_questions[]` 只有 `blocking` 与 `target_gate` 两个约束（`artifact-protocol.md` §11），`ART-22 decision-log.yaml` 有 `options[]` 与 `recommended_option`。也就是说「每题附推荐答案」本项目**已经有了**，缺的是另外两样：

| 缺的东西 | 上游做法 | 落成本项目规则的具体形态 |
| --- | --- | --- |
| 问题之间的依赖关系 | 设计树：`A question whose answer depends on another question still open in this round belongs to a later round` | `open_questions[]` 增 `depends_on: [OQ-xxx]`，并增 `round: N`。`round` 只能由「`depends_on` 全部已裁决」推出，不允许手填 |
| 一轮问全前沿的批次语义 | 每轮把所有前沿问题一次问完，编号连续，一问一推荐 | G1 的摘要页按 `round` 分组呈现；同轮内问题必须一次列全，不得挤牙膏式逐条追问 |
| 终止条件比「无阻断项」更强 | 会话结束于**前沿为空**，而不是「没有未决的 blocking 问题」 | 见下 |

这条差异值得单独立规则：G1 现在的阻断条件是「`open_questions` 中存在 `blocking=true` 且未裁决」（`gates-and-checks.md` §1 第 4 项）。它只能发现**已经写下来的**问题，发现不了**还没被提出来**的问题。`grilling` 的终止条件（设计树每个分支都走过、每个事实都查过、没有任何东西被静默默认）是前者的严格加强版。本项目离它最近的机制是 `ART-49 omissions.md`，但 ART-49 只在 `quick` 下必产、且定位是「遗漏台账」而非「未提的问题」。可吸收的规则是：**G1 前必须给出「设计树已走完」的显式声明**（哪些分支走过、哪些事实查过、哪些分支判定为本 US 不涉及），无此声明视为前沿未空。

另一条同样来自 `grilling`：**事实归代理、决策归用户**（"Finding facts is your job, never the user's"）。本项目已有形状相近的约束（A2 不得自造口径，只能提 OQ），但缺反向的一半——凡是代理自己能查到的（存量行为、既有表结构、历史决策），不得作为待决策项抛给人。这可以直接写成 A2 的检查项：`open_questions[]` 中不得出现可由 L1/L2 知识层或既有产物回答的问题，出现即退回。

### 5.2 `grilling` 的「把问题写成『是』即接受推荐答案」→ `verify_mode: iterative` 只裁 CE 要素的效率目标

`iterative` 的设计意图是「人只裁核心要素 CE-01…CE-09」（`gates-and-checks.md` §0、§5），模糊要素 AE-01…AE-09 不阻断、推迟到 G3 一次性 `deferred[]` 确认。这个设计要成立，前提是**人被问到时回答成本极低**——否则「只裁 9 项」在时间预算上并不比「全裁」省多少，AE 项必然被拖到最后集中爆发，`deferred[]` 变成垃圾场。

`grilling` 的提问格式正是这个前提的实现手段：每题先给代理自己的推荐答案，且问题措辞做成「回答『是』即接受推荐」，人只需一个字就能完成一次裁决；回答「否」才进入讨论。把这条落成本项目规则：

- `ART-22 decision-log.yaml` 的 `recommended_option` 从「可选字段」升为**必填**，且必须是 `options[]` 中的一项；
- G1 摘要按「推荐 X，确认回复是 / 改选请指明」的形式呈现，而不是开放式「请裁决」；
- 允许 `iterative` 下把 AE 项**提前到 G1 一起问**（因为边际成本已被「是即接受」压到极低），而不是一律推到 G3。这比现在「AE 全部 `deferred` 到 G3」更符合 `iterative` 的原意。

风险要一并写进规则：**「是即接受」会放大确认偏差**。上游 `grilling` 没有为这一点设防，本项目必须补一条——推荐答案不得是「最省事的那一个」，代理必须在推荐理由里写出被放弃的备选与放弃理由，否则人无从判断「是」意味着什么。

### 5.3 `to-spec` 的规格说明结构 → 与 `02-requirement/requirement-package.yaml` 字段比对

逐节比对（上游七节 vs 本项目 ART-20 字段）：

| `to-spec` 小节 | 本项目对应字段 | 结论 |
| --- | --- | --- |
| `## Problem Statement`（用户视角的问题） | `summary` | **缺**。`summary` 要求「非空，来自后端范围内的原文，不得加入推断」，即只允许复述原文，不允许写「用户视角的问题是什么」。这是 A2 与用户视角的第一处脱节 |
| `## Solution`（用户视角的方案） | 无（本属 A4） | 合理缺失，但 A4 的 ART-41 §2.1 只写技术推荐方案，不写「用户视角下这个方案让他们能做到什么」。建议 A4 补一句用户视角陈述，作为设计可读性的下限 |
| `## User Stories`（编号、极详尽、`As a <actor>, I want <feature>, so that <benefit>`） | `rules[]` + `acceptance_criteria[]` | **缺叙事层**。AC 是「前置条件/步骤/期望结果」的可执行形态，覆盖了「怎么验」，但没有「谁为了什么」。A1 的边界判定、A5 的需求覆盖都缺一个能对照原始动机的中间层。吸收方式：不必新增字段，可在 ART-21 需求澄清第 1 章要求 3–5 句用户视角陈述 + 至少 1 条 `so that` 动机句 |
| `## Implementation Decisions`（模块、接口、架构决策、模式变更、契约；不写文件路径与代码片段） | A2 明确不许写（职责分离：A2 不评代码、A3 不给方案） | 方向相反且**正确**。本项目必须保持 A2 不写实现决策。可吸收的只是那条纪律本身：「不写具体文件路径与代码片段，它们很快过期」——这条对 A4 的 ART-41 §3.3 同样适用（`design-template.md` 要求「类与方法职责/调用关系」，容易被写成代码片段） |
| `## Testing Decisions`（好测试的定义、测哪些模块、测试先例） | ART-41 §8 测试设计建议（属 A4） | 本项目把它放在 A4 是对的。但「**测试先例**（prior art，代码库中相似类型的测试）」这一项 A4 没有，而这恰恰是最能降低实现分歧的一条。建议 ART-41 §8 增「先例」列，引用 `path:line` |
| `## Out of Scope` | `out_of_scope[]`（至少 1 条，可为「无」并说明） | **缺「明确写出不适用的项」**，见下 |
| `## Further Notes` | `risks[]`、`input_gaps_handled[]` | 部分覆盖，可由 ART-21 第 12 章承担 |

重点说「明确写出不适用的项」。`to-spec` 把 `## Out of Scope` 做成**必填小节**，其语义不只是「我这次不做什么」，还包括「我判断过、并且明确判定这里不需要做」。本项目当前两面都松：

- `out_of_scope[]` 允许写「无」并说明（`artifact-protocol.md` §11），于是「不适用」可以退化成一句「无」；
- 检查项的 `not_applicable` 虽有「必须给理由」的约束（C15），但它挂在 S/D/I 检查项上，不覆盖「本次设计不涉及的表/接口/权限点/租户路径」这类**业务面**的不适用。

后果在 A5 端可见：A5 要判断「未提及」到底是「不需要」还是「漏了」，只能靠 `evidence_gap` 与 `accepted_gaps[]` 兜底。建议吸收为一条规则：ART-20 增 `not_applicable[]`（数组，元素含 `item`、`reason`、`judged_by`），ART-41 增同名节并与 A3 的触点清单做差集校验；`not_applicable` 为空时不得写「无」，必须写「已逐项判断，无」并列出判断范围。这条同时能把 §5.1 的「设计树已走完」落到实处——走完的证据就是「不适用的项被逐条点名」。

### 5.4 `to-tickets` 的任务图 + 前沿（frontier）→ 与 `awf-batch.js` 的「算本轮可推进集合」

两边的数学结构是同一个：**在带阻塞边的有向无环图上，取「所有前驱已完成」的节点子集，再按约束裁剪**。

| 环节 | `to-tickets` / `implement-spec` | 本项目 `awf-batch.js` |
| --- | --- | --- |
| 图节点 | 工单（ticket） | US（`portfolio.yaml` 的 `us_list[]`） |
| 阻塞边 | 工单显式声明 `Blocked by`，平台上优先用原生阻塞关系 | `depends_on[]`（扁平列表）+ `conflict_registry[]` 外挂的 `overlap_key` 串行约束 |
| 前沿定义 | 「阻塞项全部关闭」的工单 | `dependsSatisfied`（上游 US 为 `COMPLETED`/`COMPLETED_AUTO`）且 `blockedByConflict` 为空且工作树校验通过 |
| 裁剪 | 单会话只推进一张（`wayfinder`）/ 按并发补派（`implement-spec`） | `parallel_limit`、`resource_limits`、`maxUs`，按 `priority` 升序取前 N |
| 推进后 | **重算前沿再补派**（`implement-spec` 第 6 步） | 单轮贪心，算完即停，不闭环重算 |

能否借用它对 US 做依赖建模：**能，但只需借三点，且都不是新增机制**。

1. **阻塞边的显式化与校验**。`depends_on[]` 现在只是列表，谁阻塞谁的含义靠人工理解；`conflict_registry` 是外挂的第二种约束类型。`to-tickets` 的做法是把「阻塞边」作为工单的必填字段并要求成图。可吸收为：`us_list[]` 增加 `blocked_by[]`（与 `depends_on[]` 合并或明确二者语义差别），并在 `etp-awf-batch` 的 Preflight 增一条校验——依赖图无环、且每条边指向真实存在的 US。
2. **「前沿」这个词本身**。本项目现在说「本轮可推进集合」，是一段描述；`frontier` 是一个有定义的名词。术语统一后，`WAITING_DEPENDENCY` 状态的语义也更清楚：它就是「不在前沿上的 US」。
3. **推进后重算**。这是实质差距：`awf-batch.js` 明确「脚本不并发执行」，一轮算完就 `stop`，靠人在不同会话按 `nextCommand` 并行；`implement-spec` 是「每完成一张就重算前沿、补派新的子代理」。本项目短期不必改成闭环（脚本无并发原语，这是 CLAUDE.md 已写明的平台事实），但可以在 `etp-awf-batch` 的返回里显式给「下一轮前沿预演」：本轮若不推进任何 US，前沿将如何变化。零成本、纯文本。

**不适合借用的部分**：`to-tickets` 的纵向切片规则（穿过 schema/API/UI 每一层的完整窄切）在本项目不适用——AWF 的 A1–A5 是固定线性状态机，一个 US 内的阶段不可并行，也没有「可演示」这一验收语义。这条只在「同一 US 内能否把 ART-44 的文件清单拆成可并行工作项」这一层有讨论余地，而 A4 是单人设计阶段，拆分反而增加协调成本，不建议。

### 5.5 `codebase-design` 的模块边界与「深模块」→ A4 的分层/包结构设计 与 A5 的「过度设计」检查

A4 的 ART-41 §3.1「模块与职责」现在只有一句要求，没有判定标准；A5 第七层「合理性」（`etp-design-review/SKILL.md`）用的是数量阈值（文件变更数与需求规模是否匹配，默认阈值 25；新增文件是否超过 3 个且无复用理由；是否引入新中间件/新框架能力而无必要性说明）。阈值能拦住「规模失控」，拦不住「形状不对」。深模块词汇补的正是形状：

| 上游原则 | 落成本项目检查项 |
| --- | --- |
| **删除测试**：设想删掉这个模块，复杂度消失了就是透传，在 N 个调用方重新出现才值得存在 | A5 第七层增一条：设计里新增的每个类/接口，回答「删掉它，复杂度去哪」。答「复杂度消失」→ 该抽象无价值，列 `suggestion` 或 `blocking`（视其在强制链路上与否） |
| **一个适配器是假想接缝，两个适配器才是真接缝** | A5 第七层的过度设计判定标准：设计引入了接口/抽象类但**只有一个实现**，且没有测试替身需求 → 过度设计。这一条比「新增文件 > 3」精确得多，且可直接与 Spring 生态对齐（见下） |
| **深度是接口的属性，不是实现的属性** | 对本项目「Controller/Service/Repository 三层」这一强制约定的解释：三层不能减，但可以让 Service 成为**深模块**，Controller 与 Repository 保持**薄**。也就是说「薄」在 Controller/Repository 层是优点，在 Service 层是缺陷。现在 AGENTS.md §1.4 只写了「业务逻辑不进 Controller」，没写「Service 不得是透传」。补上这半句，A4 的分层设计就有了可判定的目标 |
| **接口即测试面**：调用方与测试穿过同一个接缝；想绕过接口去测，说明形状错了 | ART-41 §8 测试设计建议应对齐到接口，而不是逐方法列测试；与 §5.3 里「测试先例」一并落 |
| 术语「接缝/适配器」 | 与 Spring 的对应：接缝 ≈ Service 接口或端口（port），适配器 ≈ Repository 实现、防腐层（ACL）、MQ Producer/Consumer 封装。**用本项目词汇写规则，不要引入 "seam" 这个外来词**——按 `translation-spec.md` §3，表中没有的术语首次出现要写「中文（English）」，规则正文用中文词即可 |

注意上游这份技能的 `## 已否决的表述` 一节，它明确拒绝了 Ousterhout 的「深度 = 实现行数 / 接口行数」比值。这一点对本项目很重要：**不要**把「深模块」做成一个行数比值的量化指标，那是可被注水刷分的指标。

### 5.6 `domain-modeling` 的 GLOSSARY.md + ADR 双产物 → `docs/knowledge/etp/glossary.md` 与 `04-design/adrs/`

本项目的对应物已经齐了：术语表在 `docs/knowledge/etp/glossary.md`（L1 知识层，`content_hash` 登记在 AGENTS.md 第 2 章，哈希不一致时流程停在 `CREATED`），ADR 在 `04-design/adrs/ADR-<nnn>.md`（ART-42，一题一文件，索引在 ART-41 §3.8）。差别在**增补时机**：

| 维度 | 上游 | 本项目 | 判断 |
| --- | --- | --- | --- |
| 增补时机 | **对话中即时增补**（"update `GLOSSARY.md` right there. Don't batch these up: capture them as they happen"） | 事后填表：术语表由 ETP 研发负责人 + 产品维护，A2 只能用表内已定义的名词，无定义只能提 `OQ`，**不得自造** | **上游更好**，且这正是不一致造成的流程卡点 |
| 冲突处理 | 当场挑战：「你的术语表把 X 定义为 A，但你似乎指 B，到底是哪个？」 | 记 `AE-05`（术语/口径歧义），进 `deferred[]`，到 G3 再裁 | 上游把冲突前置到产生它的那一刻，本项目把它推迟到最后一关 |
| 结构 | 定义里对其它术语加粗形成**互链**，每词配 `_Avoid_` 禁用近义词 | 表格五列：术语/英文或字段名建议/定义/口径边界（什么不算）/出处 | 本项目多了「口径边界」与「出处」两列，**比上游更强**（尤其「什么不算」这一列，正是 AE-05 需要的裁决依据）；缺的是互链与 `_Avoid_` |
| ADR 门槛 | 三条件同时成立才提（难回退、无上下文会显得奇怪、是真实取舍的结果）；一个段落即可 | ART-42 有编号与模板，`artifacts` 里未见「过时 ADR 的淘汰规则」 | 上游 `ADR-FORMAT.md` 的「当决策变化时：写新 ADR，把旧方案列进 Considered Options，**删除**旧 ADR，git 保留」值得吸收——否则 ADR 目录只增不减，A5 读到的是历史沉积层而非当前决策 |

**可落地的规则（按代价从低到高）**：

1. 术语表增 `_Avoid_`（禁用近义词）列。ETP 场景里这一列价值极高：「同期资料」与「本地文档」「特殊事项文档」的混用是典型漂移源，把禁用词写下来比事后裁决便宜。
2. A2 的术语校验（AE-05）从「登记冲突」升级为**「当场提出规范术语并请求人工确认」**，确认后在本次产物内先行使用、并在 G1 一并提交术语表增补条目；术语表的实际写入仍由人做（`content_hash` 机制不能破），但增补提案必须是 A2 的交付物之一。这样既不破坏 L1 知识层的哈希纪律，又拿到「即时增补」的效果。
3. ADR 增「取代关系」：新 ADR 在 `supersedes: ADR-00x` 字段里点名它取代了哪一篇，A5 读到旧 ADR 时按链取最新。删除动作交人，规则只要求**声明取代**。

### 5.7 `wayfinder` 的「计划而非执行」「决策工单作为地图」→ 与 A2→A4 的一致性

上游把 wayfinder 的定位写得很硬：`Wayfinder is planning by default`、`produce decisions, not deliverables`。它的每个工单是一个**问题**，解答是一次**决策**（"questions whose resolution is a decision, not slices of a build to execute"），并且明确把「忍不住想直接动手」当作信号：`The pull to just do the work is usually the signal you've reached the edge of the map and it's time to hand off`。

这与本项目 A2→A4 的性质完全一致：A2 产 `requirement-package.yaml`（规则、AC、待决策），A4 产 `technical-design.md` + `adrs/`（设计、契约、迁移），两者都**不产出代码**，`CLAUDE.md` 硬性规则第 5 条也写明「不写业务代码」。所以「计划而非执行」这条纪律本项目已经做到了，不需要移植；需要移植的是它**把决策本身当作一等产品**的组织方式：

| 上游机制 | 本项目的对应/缺口 |
| --- | --- |
| 地图 = 一个长期存活的索引，只 gist 决策并**链接**到承接细节的工单，「一个决策只活在一个地方」 | 本项目 ART-41 §3.8 是 ADR 索引，形状相同。但 ART-41 随 US 归档，不跨 US 存活；`portfolio.yaml` 只登记 US 间依赖与冲突，不登记**决策**。跨 US 复用同一决策时无索引可查 |
| **Fog of war**：「能看出要来、但现在还钉不住」的决策写在 `Not yet specified`，能说清问题就升成工单，不能就留在雾里 | 本项目没有这一层。最近的是 `ART-49 omissions.md`（遗漏台账）与 `risks[]`，但两者语义都是「已知的问题」，而雾区是「**在范围内、但还锐化不到可拆**」。建议 ART-20 增 `fog[]`（`area` + `why_not_sharp` + `revisit_at`），它比 omissions 更早、比 risks 更软 |
| **Out of scope** 单独成节：「范围」而非「锐度」决定它去哪；范围外的工单不再长回来 | 本项目 `out_of_scope[]` 已有，但语义偏「本次不做」。上游的额外价值是那句「被判出界的工单要**关闭**并在地图上留一行说明为什么出界」，即出界也是一个**被记录的判断**。与 §5.3 的 `not_applicable[]` 合并设计即可 |
| 「一个会话最多解一个工单」（research 除外） | 本项目没有对应约束。A2/A3/A4 按阶段派发，天然一节一段，无需移植 |
| 「引用时用名字，不用编号」（`A wall of #42, #43, #44 is illegible`） | 与 `etp-design-doc-writing` §3 规则 7「引用上游时写 ID 和版本」**方向相反**。本项目的产物是给人评审的表格，ID 可追溯性是刚需，**不采纳**这一条 |

**载体差异要点**：wayfinder 的载体是 GitHub issue + 平台原生阻塞关系 + 标签（`wayfinder:map`、`wayfinder:<type>`），因为它的目标就是「让不打开地图的人在跟踪器 UI 里也能看见前沿」。本项目的载体是 YAML 产物（`portfolio.yaml`、`requirement-package.yaml`、`workflow-manifest.yaml`），前沿由 `awf-batch.js` 计算而不是由平台渲染。所以能借的是**概念与结构**（地图/雾区/出界/决策工单），不能借的是**呈现方式**。附带一条：wayfinder 的 `## Not yet specified` 与本项目 ART-49 的差异，本质是「范围问题」与「质量缺口」的差异，不要把两者混成一节。

## 6. 不要照搬的地方

| 上游假设 | 本项目事实 | 处理方式 |
| --- | --- | --- |
| **状态载体是议题跟踪器**（GitHub Issues / Linear / 本地 `.scratch/` markdown）。`to-spec`、`to-tickets`、`wayfinder`、`implement-spec`、`code-review` 全部读写在跟踪器上，阻塞边优先用平台原生关系 | 本项目状态载体是 `00-workflow/workflow-manifest.yaml`（状态唯一事实源）+ `docs/awf/<US-ID>/` 下的 YAML/Markdown 产物；批次状态在 `portfolio.yaml` | 吸收「显式阻塞边 + 前沿」的**结构**，落到 YAML 字段上（§5.4）；不引入跟踪器、不引入标签体系、不引入「工单」这个实体。**`to-tickets` 的「一个工单一个文件」也照搬到本项目的产物粒度** |
| **TypeScript 生态**：`codebase-design` 大量用 TS 举例（`function processOrder(order, paymentGateway)`、`interface` 关键字、`tsconfig` 风格的依赖注入讨论），`to-spec` 的「类型形状」也是 TS 语境 | 本项目是 Java / Spring Boot + Jalor 框架封装，中间件统一走 HIS 平台；强制三层（Controller/Service/Repository），业务逻辑不进 Controller | 例子只读意思，一律换成 Java 语汇：接缝 ≈ Service 接口/端口，适配器 ≈ Repository 实现/防腐层。**不要**把 TS 的 `interface` 关键字当成「接口」的定义（上游自己也在 `## 已否决的表述` 里否决了这种窄化）。OTS 式的「类型形状当决策载体」在本项目对应的是 `schema.sql`（ART-45）与契约文档（ART-47/48），不是代码片段 |
| **技能普遍 `disable-model-invocation: true`**（要人显式敲 `/xxx` 才执行），`grilling`、`to-spec`、`to-tickets`、`wayfinder` 等核心技能都是这个模式；上游 AGENTS.md 还要求每个 `SKILL.md` 必须二者其一，并在 `agents/openai.yaml` 里配 `policy.allow_implicit_invocation: false` | 本项目由状态机自动派发：`awf.js` 的 `STAGES[].checks` 决定派给哪个 `agentType`，技能由子代理**按强制阅读表加载**，不是人敲命令；`CLAUDE.md` 已写明「命令已并入技能」、操作技能由主线程加载 | 只吸收技能正文的**规则**，不吸收其调用模型。译稿里保留的 `disable-model-invocation: true` 仅作原文忠实，**不要**据此推断本项目的技能也应禁止隐式调用 |
| **很多技能依赖 `/setup-matt-pocock-skills` 先注入跟踪器配置**：`to-spec`、`to-tickets`、`wayfinder`、`implement-spec`、`code-review` 都有一句「议题跟踪器与分流标签词表应该已经提供给你了。如果没有，让用户运行 `/setup-matt-pocock-skills`」，`wayfinder` 还多一句「没有跟踪器就默认本地 markdown」 | 本项目没有这一层。配置根是 `.claude/awf-config.yaml`（模板、知识、规范、检查项、运行时模板的路径都登记在此），基线六项由人提供、A0 校验登记；不存在「先跑一个 setup 技能把跟踪器注入进来」的前置步骤 | 遇到译稿里的这句 setup 提示，**直接跳过**，不要让本项目的技能去模仿这种「前置注入」设计——AWF 的等价物是 `awf-config.yaml` + `etp-awf-start` 的基线登记，二者语义不同：前者是工具配置，后者是每次运行的事实登记 |

另外三处需要单独提醒，都不在任务书列举的四条内，但读译稿时会撞上：

- **上游禁止长破折号**（`AGENTS.md`：`No em-dashes anywhere in this repo's prose`）。这条是上游的文体约束，不影响本项目；但译稿里为保持可读性使用了全角破折号，这是本项目体例（`translation-spec.md` §2「中文正文用全角标点」），不算违规。
- **上游的 `## Relationships` 与 `## Flagged ambiguities` 段落**（`GLOSSARY.md`）记录了「backlog 曾被同时用来指工具和工作集，已裁决为 Issue tracker」这类**历史裁决**。本项目术语表没有这一层，可在 §5.6 的增补机制里顺带加一节，成本极低。
- **`SCOPE.md` 的准入门槛**（议题必须携带「观察到的失败」，纯「如果……会更好」不受理）值得本项目借鉴到「A2 收到含糊需求时怎么回」：不是把含糊需求翻译成规则，而是**退回并要求补齐失败现场**。这与 C02「不扩大需求」同源，但给了更可操作的执行口径。

---

## 术语补充

按 `translation-spec.md` §3 要求，译稿中出现但对照表未收录的术语，统一如下（首次出现均按「中文（English）」处理）：

| 英文 | 本目录译法 | 出处 |
| --- | --- | --- |
| design tree | 设计树 | `grilling` |
| frontier | 前沿（frontier） | `grilling`、`to-tickets`、`implement-spec`、`wayfinder` |
| decision ticket | 决策工单 | `wayfinder`、上游 `GLOSSARY.md` |
| issue tracker | 议题跟踪器 | `to-spec`、`to-tickets`、`wayfinder` |
| triage label | 分流标签 | `to-spec`、`to-tickets` |
| tracing/tracer bullet | 曳光弹 | `to-tickets` |
| blocking edges | 阻塞边 | `to-tickets` |
| wide refactor | 大范围重构 | `to-tickets` |
| expand–contract | 扩展—收缩 | `to-tickets` |
| prefactor | 预重构 | `to-tickets` |
| vertical slice | 纵向切片 | `to-tickets` |
| deep module | 深模块 | `codebase-design` |
| shallow module | 浅模块 | `codebase-design` |
| seam | 接缝 | `codebase-design`、`to-spec` |
| adapter | 适配器 | `codebase-design` |
| leverage | 杠杆 | `codebase-design` |
| locality | 局部性 | `codebase-design` |
| deletion test | 删除测试 | `codebase-design` |
| bounded context | 限界上下文 | `domain-modeling` |
| fog of war | 迷雾区 | `wayfinder` |
| destination | 目的地 | `wayfinder` |
| context pointer | 上下文指针 | `implement-spec` |
| primary sources | 一手来源 | `research` |
| misalignment | 失配 | 上游根 `README.md`（研究笔记引用） |
