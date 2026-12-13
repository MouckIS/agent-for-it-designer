> **原文**：`mattpocock/skills` @ `7dd7987c1ed6` — `skills/engineering/codebase-design/SKILL.md`
> **许可证**：`MIT`（合规义务见 [licenses.md](../../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: codebase-design
description: Shared vocabulary for designing deep modules. Use when the user wants to design or improve a module's interface, find deepening opportunities, decide where a seam goes, make code more testable or AI-navigable, or when another skill needs the deep-module vocabulary.
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- 解决什么问题：设计评审最大的噪音来自「词不一样」——有人说 component、有人说 service、有人说 boundary，讨论无法收敛。这份技能先统一八个词，再谈设计。
- 核心命题：**深模块**（deep module）= 大量行为藏在小接口后面，放在干净的**接缝**（seam）上，并通过这个接口可测。
- 八个术语：模块、接口、实现、深度、接缝、适配器、杠杆、局部性；每个都配了「避免使用的近义词」，因为用错词等于想错事。
- 三个判定工具：删掉测试（deletion test，删了模块复杂度消失＝它只是个透传）、接口即测试面、一个适配器只是假想接缝、两个适配器才是真接缝。
- 三个可测性设计习惯：依赖注入而非自建、返回结果而非制造副作用、缩小表面积。
- 本节含大量 TypeScript 代码与 `tsconfig` 风格的例子：本项目是 Java/Spring Boot，读意思即可，代码块保留原文不改。
- 在 AWF 里对应：A4 的分层与包结构设计（ART-41 §3.1 模块与职责），以及 A5 第七层「合理性」对**过度设计**的检查。

---

# Codebase Design（代码库设计）

设计**深模块**：大量行为藏在小的接口后面，放在干净的接缝上，可通过那个接口测试。凡是在设计或重构代码的地方，都使用这套语言与这些原则。目标是给调用方**杠杆**（leverage）、给维护者**局部性**（locality）、给所有人**可测性**。

## 术语表

精确使用这些术语：不要替换成 "component"、"service"、"API" 或 "boundary"。语言一致正是全部要点。

**模块（Module）**：任何有接口与实现的东西。刻意做成尺度无关的：一个函数、一个类、一个包，或一个跨层切片。**避免使用**：unit、component、service。

**接口（Interface）**：调用方要正确使用这个模块所必须知道的一切：类型签名，但还包括不变量、顺序约束、错误模式、必需的配置与性能特征。**避免使用**：API、signature（太窄，它们只指类型层面的表面）。

**实现（Implementation）**：模块内部的东西，它的代码主体。与**适配器（Adapter）**不同：一个东西可以是小适配器配大实现（Postgres 仓储），也可以是大适配器配小实现（内存假实现）。接缝是话题时用 "adapter"，否则用 "implementation"。

**深度（Depth）**：接口处的杠杆。调用方（或测试）每学习一单位接口，能撬动多少行为。当大量行为藏在一个小接口后面时，模块是**深的**；当接口几乎和实现一样复杂时，是**浅的**。

**接缝（Seam）** *(Michael Feathers)*：一个你可以在不修改该处代码的前提下改变行为的地方；也就是模块接口所在的**位置**。接缝放在哪，本身是一个与「接缝后面放什么」不同的设计决策。**避免使用**：boundary（与 DDD 的限界上下文一词重叠）。

**适配器（Adapter）**：在某个接缝上满足某个接口的具体东西。描述的是**角色**（填哪个槽位），不是实体（里面是什么）。

**杠杆（Leverage）**：调用方从深度中得到的东西。每学习一单位接口，获得更多能力。一份实现回报到 N 个调用点与 M 个测试上。

**局部性（Locality）**：维护者从深度中得到的东西。改动、缺陷、知识与验证集中在一处，而不是散布到各个调用方。修一次，处处已修。

## 深与浅

**深模块** = 小接口 + 大量实现：

```
┌─────────────────────┐
│   Small Interface   │  ← Few methods, simple params
├─────────────────────┤
│                     │
│  Deep Implementation│  ← Complex logic hidden
│                     │
└─────────────────────┘
```

> 注释译文：图中文字依序为——「Small Interface」小接口，旁边的注释是「Few methods, simple params」方法少、参数简单；「Deep Implementation」深实现，旁边的注释是「Complex logic hidden」复杂逻辑被隐藏。

**浅模块** = 大接口 + 少量实现（要避免）：

```
┌─────────────────────────────────┐
│       Large Interface           │  ← Many methods, complex params
├─────────────────────────────────┤
│  Thin Implementation            │  ← Just passes through
└─────────────────────────────────┘
```

> 注释译文：图中文字依序为——「Large Interface」大接口，旁边的注释是「Many methods, complex params」方法多、参数复杂；「Thin Implementation」薄实现，旁边的注释是「Just passes through」只是透传。

设计接口时，问：

- 我能减少方法的数量吗？
- 我能简化参数吗？
- 我能把更多复杂度藏到里面吗？

## 原则

- **深度是接口的属性，不是实现的属性。** 深模块内部可以由小的、可 mock 的、可替换的部件组合而成；它们只是不属于接口的一部分。一个模块可以有**内部接缝**（对其实现私有、供自己的测试使用），也有位于其接口处的**外部接缝**。
- **删除测试。** 设想删掉这个模块。如果复杂度随之消失，它只是个透传。如果复杂度在 N 个调用方那里重新出现，它就在挣自己的位置。
- **接口就是测试面。** 调用方与测试穿过同一个接缝。如果你想**绕过**接口去测，模块的形状大概是错的。
- **一个适配器只意味着假想的接缝。两个适配器才意味着真实的接缝。** 除非确实有东西会在接缝两侧发生变化，否则不要引入接缝。

## 为可测性而设计

好的接口让测试变自然：

1. **接受依赖，不要自己创建依赖。**

   ```typescript
   // Testable
   function processOrder(order, paymentGateway) {}

   // Hard to test
   function processOrder(order) {
     const gateway = new StripeGateway();
   }
   ```

   > 注释译文：第一段注释为「可测」，第二段注释为「难以测试」。

2. **返回结果，不要产生副作用。**

   ```typescript
   // Testable
   function calculateDiscount(cart): Discount {}

   // Hard to test
   function applyDiscount(cart): void {
     cart.total -= discount;
   }
   ```

   > 注释译文：第一段注释为「可测」，第二段注释为「难以测试」。

3. **小的表面积。** 方法越少 = 需要的测试越少。参数越少 = 测试搭建越简单。

## 关系

- 一个**模块**恰好有一个**接口**（它呈现给调用方与测试的表面）。
- **深度**是**模块**的属性，相对于它的**接口**衡量。
- **接缝**是**模块**的**接口**所在之处。
- **适配器**坐落在一个**接缝**上，并满足那个**接口**。
- **深度**为调用方产生**杠杆**，为维护者产生**局部性**。

## 已否决的表述

- **把深度当作「实现行数 / 接口行数」的比值**（Ousterhout）：这会奖励把实现注水。我们改用「深度即杠杆」。
- **把 "Interface" 当作 TypeScript 的 `interface` 关键字或类的公开方法**：太窄；这里的接口包含调用方必须知道的每一项事实。
- **"Boundary"**：与 DDD 的限界上下文一词重叠。请说**接缝**或**接口**。

## 更进一步

- **在给定依赖的前提下加深一簇模块**，见 [DEEPENING.md](../../README.md)：依赖分类、接缝纪律，以及「替换而非叠加」的测试策略。
- **探索备选接口**，见 [DESIGN-IT-TWICE.md](../../README.md)：并行起多个子代理，用几种截然不同的方式设计同一个接口，再按深度、局部性与接缝位置比较。

> 译注：本节引用的 `DEEPENING.md`（37 行）与 `DESIGN-IT-TWICE.md`（44 行）两份附件本次未译，上方链接指向 [../../README.md](../../README.md) §4.1，那里有上游固定链接。
