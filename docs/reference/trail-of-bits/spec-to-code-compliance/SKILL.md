> **原文**：`trailofbits/skills` @ `c8b882174a4a` — `plugins/spec-to-code-compliance/skills/spec-to-code-compliance/SKILL.md`
> **许可证**：`CC BY-SA 4.0`，原作者 **Trail of Bits**（https://www.trailofbits.com/）。本译稿为演绎作品，按同一许可证发布；合规义务见 [../../licenses.md](../../licenses.md) 与本目录 [LICENSE](../LICENSE)
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`（人工校对后改为 `已人工校对 <日期> <校对者>`）

---
name: spec-to-code-compliance
description: Check code against the documentation that specifies it - which requirements hold, which the code contradicts, which are absent, and what the code does that no document mentions. Use when comparing an implementation against a whitepaper, protocol spec, or design document.
allowed-tools: Workflow Task Read Grep Glob
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」。 -->

## 要点速览

- 本技能解决的是「**两份材料互相矛盾，要找出矛盾在哪**」：文档说系统做什么，代码决定它实际做什么，每一处缺口要么是缺陷、要么是文档该改，判定是哪一种本身就是问题项。
- 与常规代码评审的根本区别：它**只找一类问题**——代码与文档不一致。两份材料都没提到的 bug 不在范围内；文档明确背书的行为反而是「针对文档的问题项」。
- 最有价值的机制是**六种裁决**：`implemented` / `partial` / `contradicted` / `stronger-than-spec` / `absent` / `undecidable`。其中 `partial`（能测到的路径都成立、没人测的那条失败）通常是最严重的；`stronger-than-spec`（代码强制了文档没写的东西）是「现在能跑、以后必回归」的典型。
- 它坚持**逐条需求独立上下文判定**，理由说得很直白：三十条需求放在一个上下文里，前几条得到真检查、后面得到「看起来像」的检查，而两种产物的文字读起来一模一样。这条理由对 AWF 的 A5 直接可用。
- 「被作者之外的代理反驳」与「结论不能是散文」两条被明确标为**指令做不到、只有机制能给**的东西：分歧要交给没产出它的代理去推翻；`absent` 裁决必须附上搜过的模式与结果。
- 阅读裁决结果时有明确的顺序要求：先读 `notChecked` / `unverified` / `unreadableDocuments`，再读 `absent` 的 `searched` 记录，否则会把不完整的报告当成完整报告。
- 严重度判定见 [DIVERGENCE_RUBRIC.md](DIVERGENCE_RUBRIC.md)：严重度是**后果**，不是偏离文本的距离。
- 对应 AWF：A5 第一层「需求覆盖」与 ART-43 覆盖矩阵的逐条裁决、以及「设计包含 US 未要求的条目」这类反模式。

---

# 规格到代码合规

两份产物互相矛盾，任务就是找出矛盾在哪。文档说系统做什么；代码决定它实际做什么。它们之间的每一处缺口，要么是缺陷，要么是文档该修，而**判定是哪一种，就是问题项本身**。

## 何时使用

你同时拥有描述预期行为的文档，和本应实现它的代码。白皮书对协议、设计说明对服务、README 宣称的保证对其背后的函数。

当文档具有权威性时最有用 —— 由客户撰写、公开发布，或被作为审计依据 —— 因为此时偏离才算缺陷，而非过时的文字。

## 何时不要使用

不适用于没有「预期行为文档」的代码。没有可比对的东西，而从代码反推出来的需求是在拿代码检查它自己。先用 `audit-context-building` 建系统模型。

不适用于泛泛找 bug。本技能只找一类：代码与文档不一致处。两份材料都没提到的 bug 不在范围内；而文档明确背书的行为，则是对文档的问题项。

不适用于撰写或改进文档，尽管它会产出「需要修什么」的清单。

## 不要在这个上下文里检查需求

运行 `/spec-to-code-compliance:spec-compliance <path>`。斜杠命令接受一个路径；要直接指定规格说明或扩大扇出，就带上这些值来要求运行 —— 「run spec-compliance on ./contracts against SPEC.md, checking 20 requirements」—— 它们会以 `{path, spec, limit}` 送达脚本。在斜杠命令后直接打出该对象不起作用；它会作为字符串抵达并变成路径。

它会找到文档、把文档拆成可单独检查的需求、为每条需求分配独立代理去搜代码、让独立代理在报告之前尝试反驳每一处偏离，并写出 `spec-compliance/REPORT.md` 以及 `spec-compliance/requirements/` 下每条需求一个文件。回到这里的只有紧凑记录。

对单条需求，则直接派发 `spec-to-code-compliance:spec-compliance-checker` 代理。

这不是关于产出落在哪里的偏好。**如果诚实做完，这个检查放不进一个上下文窗口**：判定一条需求意味着读它的执行点、它的被调用方与它的调用方，而对三十条需求这么做意味着同时持有三十条调用链。若试图内联完成，前几条得到真检查，其余得到「看起来像」的检查 —— 而两种情况下的记录读起来一模一样，因为「基于一个看似有戏的函数名得出的裁决」与「基于真正读过函数得出的裁决」在文字上无法区分。逐条需求、各自独立上下文，正是让这个差别可见的手段。

有两条性质来自脚本而非来自指令，在这里拿不到：

- **由问题项作者之外的人执行的反驳。** 被要求复核时，Claude 会偏向自己产出的问题项。工作流把每处偏离送到没有产出它的代理那里 —— 一个重读代码、一个重读文档 —— 任何一方驳倒的都丢弃。
- **不能是散文的记录。** 绑定返回模式的子代理必须指名它读了哪些行、跑了哪些搜索。一个 `absent` 裁决会连带附上尝试过的模式与其结果，而这是区分「真不存在」与「搜索过早停止」的唯一手段。

在 `routes-not-inline` 评测上测得：装了这个插件，每次运行都会派发该工作；不装则从不 — Δ +1.00。删掉本节而保留工作流不会有任何变化，因为工作流是一个会被自行找到并派发的真实命令。请把这理解为「机制承载行为，而不是这段文字」：本节存在的意义是让人知道跑了什么、为什么跑，而不是因为路由依赖它。

## 返回什么，以及怎么读

每条需求得到六种裁决之一：`implemented`、`partial`、`contradicted`、`stronger-than-spec`、`absent` 或 `undecidable`。有意思的是中间四种。

- **`partial`** 通常是报告中最严重的东西。需求在任何人都能测到的路径上成立，却在没人测的那条路径上失败 —— 这正是它能存活到被发现的原因。
- **`absent`** 完全依赖它的 `searched` 记录。去读它。执行点常常藏在搜索没去的地方 —— 一个修饰符、一个基类、一个先做校验的调用方。
- **`undecidable`**，以及任何 `documentProblem`，都是关于文档的问题项。一条模糊到无法检查的需求，是客户无法据此追责任何人的需求。
- **`stronger-than-spec`** 是未写入文档的约束。它今天能用，但没有任何东西告诉下一个改这段代码的人：曾有功能依赖过它。

报告还包含**反向** —— 代码有而任何文档都没提到的行为 —— 这一方向是逐条需求流程在构造上无法发现的，因为它由文档驱动。

在把报告当作完整之前，先读 `notChecked`、`unverified` 和 `unreadableDocuments`。扇出截断线以下的需求从未被检查；而反驳代理双方都未能推翻的偏离是「未核实」而非「已确认」。

## 工作流不替你做的判断

严重度是**后果**，不是偏离文本的距离：见 [DIVERGENCE_RUBRIC.md](DIVERGENCE_RUBRIC.md)。一个让资金池缓慢漏出的取整步骤，权重高于一个「换了别的手段满足了 MUST」；而无行为后果的文档漂移只是文档工单。

裁决不等于问题项。对**强制**需求判 `absent` 是问题项；对描述路线图某一项的那句话判 `absent` 不是。判定哪是哪，正是本技能存在的理由，而工作流把做这个判定所需的证据交给你。

## 目标不一定是合约

问题到处都一样 —— 这条需求要求什么、它会在哪里被执行、它是否在每条路径上都被执行 —— 但「什么算规格说明」与「执行点藏在哪」都会变。[DOMAIN_NOTES.md（未译，见上游）](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/spec-to-code-compliance/skills/spec-to-code-compliance/resources/DOMAIN_NOTES.md) 把这一点映射到合约、C 与 C++、服务以及反编译固件，也覆盖「规格说明其实是 RFC 或标准而非项目文档」的情形。当目标不是合约时读它，以及在对大型标准做范围界定时读它。

## 参考

- [ANALYSIS_FORMAT.md（未译，见上游）](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/spec-to-code-compliance/skills/spec-to-code-compliance/resources/ANALYSIS_FORMAT.md) —— 逐条需求分析的磁盘格式。扩展本插件或判断某条记录是否可信时读。
- [WORKED_EXAMPLE.md（未译，见上游）](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/spec-to-code-compliance/skills/spec-to-code-compliance/resources/WORKED_EXAMPLE.md) —— 三条需求一路追到裁决，每个都对应一种容易判错的裁决：看起来毫不相似的算术其实满足了需求、搜索记录本身就是问题项的「不存在」、以及除却没人测的那条路径外处处都有执行点。
- [DOMAIN_NOTES.md（未译，见上游）](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/spec-to-code-compliance/skills/spec-to-code-compliance/resources/DOMAIN_NOTES.md) —— 按领域映射规格说明与执行点。
- [DIVERGENCE_RUBRIC.md](DIVERGENCE_RUBRIC.md) —— 严重度，以及缺口的两方向。

---

<!-- 译注：本技能依赖 `/spec-to-code-compliance:spec-compliance` 斜杠命令、`Workflow` 与 `Task` 工具以及子代理绑定返回模式，这些在 AWF 中都不是现成能力（AWF 的子代理不能再派发）。可吸收的是**判定口径与阅读顺序**，不是执行机制。原文中的评测数据（`routes-not-inline`、Δ +1.00）属上游自述，本项目未复现。resources/ 下只译了 DIVERGENCE_RUBRIC.md，其余三份未译，见 [../README.md](../README.md) 的关键资产清单。 -->

## 术语补充

| 英文 | 译法 | 出现位置 |
| --- | --- | --- |
| verdict | 裁决 | 全篇（六种裁决） |
| divergence | 偏离 | 全篇，与本项目术语表的「偏离」一致 |
| refutation / refute | 反驳 / 推翻 | 两条机制性质 |
| fan-out | 扇出 | 不要在此上下文检查需求、参考节 |
| documentProblem | 文档问题（保留原文标识符） | 返回什么一节 |
| whitepaper | 白皮书 | 何时使用 |
