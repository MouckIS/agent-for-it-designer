> **原文**：`mattpocock/skills` @ `7dd7987c1ed6` — `skills/engineering/to-tickets/SKILL.md`
> **许可证**：`MIT`（合规义务见 [licenses.md](../../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: to-tickets
description: Break a plan, spec, or the current conversation into a set of tracer-bullet tickets, each declaring its blocking edges, published to the configured tracker (edges as text in one file per ticket locally, or native blocking links on a real tracker).
disable-model-invocation: true
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- 解决什么问题：规格说明回答「做什么」，但不回答「先做哪块、哪块能并行」。to-tickets 把工作拆成一组**曳光弹工单**（tracer-bullet ticket），每张显式声明自己的**阻塞边**（blocking edges，即必须先完成的其它工单）。
- 切分规则：每张都是穿过每一层的**纵向**完整切片，能独立演示或验证，且能塞进一个全新的上下文窗口；预重构（prefactor）排在最前。
- 例外：**大范围重构**（wide refactor）不适用纵向切片，改按「扩展—迁移—收缩」（expand–contract）排序，迁移批次按**影响半径**（blast radius）切分。
- 交互：拆完先给用户看编号列表（标题、被谁阻塞、交付什么行为），就粒度与阻塞边提问，反复迭代到用户认可。
- 发布载体二选一：本地 Markdown 文件（`.scratch/<feature-slug>/issues/<NN>-<slug>.md`，一工单一个文件）或真实议题跟踪器（GitHub、Linear，用平台原生阻塞关系）。
- 核心概念：**前沿（frontier）**=所有阻塞项都已完成的工单集合；线性链条上就是从上到下依次推进。
- 在 AWF 里对应：`awf-batch.js` 的「算本轮可推进集合」用的是同一套数学结构；可作为 US 之间依赖建模的参照。

---

# To Tickets（转工单）

把一份计划、规格说明或对话，拆成一组**工单**（ticket）：曳光弹式的纵向切片，每张都声明有哪些工单**阻塞**它。

议题跟踪器与分流标签词表应该已经提供给你了。如果没有，让用户运行 `/setup-matt-pocock-skills`。

## 过程

### 1. 收集上下文

以对话上下文中已有的内容为工作基础。如果用户传入了引用（规格说明路径、议题编号或 URL）作为参数，把它取回来，读它完整的正文与评论。

### 2. 探查代码库（可选）

如果你还没探查过代码库，去探查，以理解代码现状。工单标题与描述应使用项目领域术语表的词汇，并遵守你所触及区域的 ADR。

寻找预重构（prefactor）代码的机会，让实现更容易。「先把改动变简单，再做这个简单的改动。」

### 3. 起草纵向切片

把工作拆成**曳光弹**工单。

<vertical-slice-rules>

- 每片都切出一条窄但**完整**的路径，穿过每一层（模式、API、UI、测试）：是纵向的，而不是某一层的横向切片
- 完成后的切片可独立演示或验证
- 每片的大小要能塞进一个全新的上下文窗口
- 任何预重构都应先做

</vertical-slice-rules>

给每张工单指定它的**阻塞边**：必须先完成、它才能开始的其它工单。没有阻塞项的工单可以立即开始。

**大范围重构是纵向切片的例外。**所谓**大范围重构**，指的是一个机械性改动（重命名一列、改变一个共享符号的类型），其**影响半径**扇出到整个代码库，以至于单次修改会同时打断成千上万个调用点，任何纵向切片都无法以「绿」的状态落地。不要硬把它塞进曳光弹；按**扩展—收缩**排序。先扩展：把新形式加在旧形式旁边，让什么都不坏。然后按影响半径切分批次迁移调用点（按包、按目录），每个批次自成一个工单、被扩展工单阻塞；因为旧形式仍在，CI 在批次之间保持绿色。最后收缩：在没有任何调用方之后删掉旧形式，这张工单被所有迁移批次阻塞。当连批次也无法各自保持绿色时，保留这个顺序，但让它们共享一条集成分支，全部被一张最终的「集成并验证」工单阻塞；只在那一处承诺绿色。

### 4. 向用户提问核验

把提议的拆分以编号列表呈现。对每张工单显示：

- **标题（Title）**：简短的描述性名称
- **被谁阻塞（Blocked by）**：必须先行完成的其它工单（如果有）
- **交付什么（What it delivers）**：这张工单让哪个端到端行为工作起来

问用户：

- 这个粒度感觉对吗？（太粗 / 太细）
- 阻塞边是否正确：每张工单是否只依赖真正卡住它的工单？
- 是否有工单应当合并，或进一步拆分？

反复迭代，直到用户认可这个拆分。

### 5. 把工单发布到已配置的跟踪器

发布已认可的工单。**怎么发**取决于 `/setup-matt-pocock-skills` 配置的跟踪器；两种方式下工单本身相同，只有阻塞边的形态不同：

- **本地文件** → 在 `.scratch/<feature-slug>/issues/<NN>-<slug>.md` 下每张工单写一个文件，按依赖顺序从 `01` 开始编号（阻塞项在前）。每个文件的「Blocked by」列出它依赖的编号/标题。使用下面的单工单文件模板：一个文件一张工单，绝不要合成单个文件。
- **真实议题跟踪器（GitHub、Linear 等）** → 按依赖顺序（阻塞项在前）为每张工单发布一个议题，这样每张工单的阻塞边可以引用真实标识符。平台有原生阻塞关系时就用它；否则把每张工单的「Blocked by」设为阻塞它的议题。如果来源是一个已存在的议题，把每张工单做成它的子议题（按跟踪器文档的操作）。除非另有指示，打上 `ready-for-agent` 分流标签；这些工单在构造上就是代理可以抓取的。

处理**前沿**：任何阻塞项都已完成的工单。对纯线性链条，这意味着从上到下依次推进。

**不要**关闭或修改任何父议题。

<local-ticket-template>

# <NN>: <Ticket title>

**What to build:** the end-to-end behaviour this ticket makes work, from the user's perspective, not a layer-by-layer implementation list.

**Blocked by:** the numbers/titles of the tickets that gate this one, or "None (can start immediately)".

**Status:** ready-for-agent

- [ ] Acceptance criterion 1
- [ ] Acceptance criterion 2

</local-ticket-template>

> 注释译文：本地单工单模板的字段含义——`# <NN>: <Ticket title>` 编号与工单标题；`**What to build:**` 要构建什么：从用户视角描述这张工单让哪个端到端行为工作起来，而不是逐层的实现清单；`**Blocked by:**` 被谁阻塞：卡住本工单的那些工单的编号/标题，或写「None (can start immediately)」（无，可立即开始）；`**Status:**` 状态：`ready-for-agent`；下面的复选框是验收标准 1、验收标准 2。

<issue-template>

## Parent (optional)

The parent issue's title followed by its reference on the tracker.

## What to build

The end-to-end behaviour this ticket makes work, from the user's perspective, not layer-by-layer implementation.

## Acceptance criteria

- [ ] Criterion 1
- [ ] Criterion 2

## Blocked by

- A reference to each blocking ticket, or "None (can start immediately)". Omit this section when blockers were set as native edges.

</issue-template>

> 注释译文：议题模板的字段含义——`## Parent (optional)` 父议题（可选）：父议题标题加上它在跟踪器上的引用；`## What to build` 要构建什么：这张工单让哪个端到端行为工作起来，从用户视角写，不逐层写实现；`## Acceptance criteria` 验收标准：复选框列出的标准 1、标准 2；`## Blocked by` 被谁阻塞：对每个阻塞工单的引用，或写「None (can start immediately)」（无，可立即开始）；当阻塞项已设为原生边时省略本节。

两种形态下都要避免具体文件路径或代码片段：它们很快会过期。例外：如果原型产出的片段比文字更精确地编码了某个决策（状态机、reducer、schema、类型形状），把它内联进来，并简要说明该片段来自原型。只要决策密集的部分，不要可运行的演示，只要要紧的片段。
