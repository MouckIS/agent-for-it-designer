> **原文**：`mattpocock/skills` @ `7dd7987c1ed6` — `skills/productivity/grilling/SKILL.md`
> **许可证**：`MIT`（合规义务见 [licenses.md](../../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: grilling
description: Grill the user relentlessly about a plan, decision, or idea. Use when the user wants to stress-test their thinking, or uses any 'grill' trigger phrases.
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- 解决什么问题：代理默认会「猜」用户意图，把没问清的地方用假设补上。grilling 的设计前提是「用户并没有想清楚」，用持续访谈把这层假设拆掉。
- 核心结构：把待定决策组织成一棵**设计树**（design tree），每个决策向下分出依赖它的子决策。
- 推进单位是**轮**：每轮只问**前沿（frontier）**，即所有前置决策已定、现在就能问的问题；一轮把整个前沿问完，每题编号并附自己的推荐答案。
- 提问写法：把问题写成「回答『是』即接受推荐答案」。
- 职责边界：查**事实**是代理的活（派子代理去查），做**决策**是用户的活；代理不得替用户作答，也不得回头拿能自己查到的事去问用户。
- 终止条件：前沿为空，即设计树每个分支都走过、每个事实都查过、没有任何东西被静默默认。
- 在 AWF 里对应：A2 需求澄清的 `open_questions` 组织方式与 G1 门禁的「待决策项」；本文件的提问格式可直接复用为 A2 的提问模板。

---

不厌其烦地访谈用户，直到达成共识。把这次访谈画成一棵**设计树**（design tree）：每个决策都向下分出挂在它下面的决策。

按**轮**推进这棵树。**前沿（frontier）**是所有前置条件已定的决策：指你现在就能问、而不必去猜那些你还没听到的答案的问题。一轮里把整个前沿都问完：给每个问题编号，并给出你推荐的答案。然后等用户回答，再进入下一轮。

一轮的格式如下：

```
❓ **Q1** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>

---

❓ **Q2** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>
```

> 此格式可直接用于本项目 A2 的提问模板。

把每个问题都写成这样：用户回答「是」就等于接受你的推荐答案。

用户每一轮的答复都会重塑这棵树：已定的决策把前沿向外推，解锁依赖它们的问题。重新计算前沿，再问下一轮。某个问题的答案依赖本轮中另一个尚未解决的问题时，它属于**更晚**的一轮，而不属于本轮。

找**事实**是你的活，永远不是用户的活。当前沿上的问题需要来自环境（文件系统、工具等）的事实时，派一个带全新上下文窗口的子代理去查；凡是自己能查到的，都不要拿去问用户。**决策**是用户的：逐个交给他们，然后等待。

前沿为空时，这次会话才算结束：设计树的每个分支都走过、每个事实都查过、没有任何东西被静默默认。在用户确认你们已达成共识之前，不要据此行动。
