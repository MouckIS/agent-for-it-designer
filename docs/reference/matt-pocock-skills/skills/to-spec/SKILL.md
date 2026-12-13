> **原文**：`mattpocock/skills` @ `7dd7987c1ed6` — `skills/engineering/to-spec/SKILL.md`
> **许可证**：`MIT`（合规义务见 [licenses.md](../../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: to-spec
description: "Turn the current conversation into a spec and publish it to the project issue tracker: no interview, just synthesis of what you've already discussed."
disable-model-invocation: true
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- 解决什么问题：对话里已经澄清过的内容会散落在上下文中，几轮之后谁也说不清共识到底是哪几条。to-spec 把这些内容固化成一份可归档、可交接的规格说明。
- 关键前提：**不访谈**。它假设澄清已经在 `grilling` 一路做完了，这里只做「综合」，不补问。
- 三个步骤：先读代码现状与术语表/ADR → 划出测试接缝（seam）并请用户确认 → 按模板写规格说明并发布到议题跟踪器。
- 输出结构七节：问题陈述、方案、用户故事、实现决策、测试决策、范围外、补充说明。
- 两条纪律：实现决策里**不写具体文件路径与代码片段**（很快过期），唯一例外是原型产出的、比文字更精确的决策编码片段。
- 在 AWF 里对应：A2 把对话结果固化成 `requirement-package.yaml` 的那一步，是 A2 产出到 A4 `technical-design.md` 之间缺的「把共识写死」环节。

---

这份技能拿当前对话上下文与对代码库的理解，产出一份规格说明（spec）。**不要**访谈用户；只综合你已知的东西。

议题跟踪器与分流标签（triage label）词表应该已经提供给你了。如果没有，让用户运行 `/setup-matt-pocock-skills`。

## 过程

1. 如果还没做过，先探查仓库以理解代码库的现状。规格说明全程使用项目领域术语表的词汇，并遵守你所触及区域的任何 ADR。

2. 勾勒出你打算在哪些接缝（seam）上测试这个特性。已有的接缝优先于新建接缝。用尽可能高的接缝。如果需要新接缝，就在你能做到的最高位置提出它们。整个代码库里的接缝越少越好——理想数量是一个。

与用户确认这些接缝符合他们的预期。

3. 用下面的模板写规格说明，然后把它发布到项目的议题跟踪器。打上 `ready-for-agent` 分流标签——不需要再做额外的分流。

<spec-template>

## Problem Statement

The problem that the user is facing, from the user's perspective.

## Solution

The solution to the problem, from the user's perspective.

## User Stories

A LONG, numbered list of user stories. Each user story should be in the format of:

1. As an <actor>, I want a <feature>, so that <benefit>

<user-story-example>
1. As a mobile bank customer, I want to see balance on my accounts, so that I can make better informed decisions about my spending
</user-story-example>

This list of user stories should be extremely extensive and cover all aspects of the feature.

## Implementation Decisions

A list of implementation decisions that were made. This can include:

- The modules that will be built/modified
- The interfaces of those modules that will be modified
- Technical clarifications from the developer
- Architectural decisions
- Schema changes
- API contracts
- Specific interactions

Do NOT include specific file paths or code snippets. They may end up being outdated very quickly.

Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it within the relevant decision and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.

## Testing Decisions

A list of testing decisions that were made. Include:

- A description of what makes a good test (only test external behavior, not implementation details)
- Which modules will be tested
- Prior art for the tests (i.e. similar types of tests in the codebase)

## Out of Scope

A description of the things that are out of scope for this spec.

## Further Notes

Any further notes about the feature.

</spec-template>

> 注释译文：模板七节的标题与说明文字含义如下——`## Problem Statement` 问题陈述：用户视角下面临的问题；`## Solution` 方案：用户视角下的解决办法；`## User Stories` 用户故事：一份**很长的**编号列表，每条写成「作为 <角色>，我想要 <特性>，以便 <收益>」，示例是「作为一名手机银行客户，我想要查看账户余额，以便对自己的支出做出更明智的决定」，这份列表要极度详尽、覆盖特性的所有方面；`## Implementation Decisions` 实现决策：记录已做出的实现决策，可包括将要新建/修改的模块、这些模块中被修改的接口、开发者给出的技术澄清、架构决策、模式变更、API 契约、具体交互——**不要**写具体文件路径或代码片段，它们会很快过期；例外情况：若原型产出的片段比文字更精确地编码了某个决策（状态机、reducer、schema、类型形状），把它内联到相关决策里，并简要说明该片段来自原型；只要决策密集的部分，不要可运行的演示，只要要紧的片段；`## Testing Decisions` 测试决策：记录已做出的测试决策，包括「什么算好的测试」的描述（只测外部行为，不测实现细节）、哪些模块会被测试、测试的先例（即代码库中相似类型的测试）；`## Out of Scope` 范围外：说明哪些内容不在本规格说明范围内；`## Further Notes` 补充说明：关于该特性的其它补充说明。
