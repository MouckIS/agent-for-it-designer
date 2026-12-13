> **原文**：`mattpocock/skills` @ `7dd7987c1ed6` — `skills/engineering/domain-modeling/SKILL.md`
> **许可证**：`MIT`（合规义务见 [licenses.md](../../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: domain-modeling
description: Build and sharpen a project's domain model. Use when discussing codebase terminology, writing or editing a GLOSSARY.md, or recording or editing an ADR.
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- 解决什么问题：术语漂移。同一个「账户」在不同人嘴里指客户、指用户、指订单主体，讨论越久分歧越大，产物落盘时口径已经变形。
- 核心区别：**读** `GLOSSARY.md` 取词是任何技能都能做的一行习惯；这份技能是**改**模型——挑战用词、造边界场景、术语一确定就写下来。
- 五个即时动作：对照术语表挑战冲突用词、把模糊说法锐化成规范术语、用具体场景压测领域关系、与代码交叉验证、术语一敲定就就地更新 `GLOSSARY.md`。
- 文件结构：单上下文仓库一个根 `GLOSSARY.md`；多上下文用 `GLOSSARY-MAP.md` 指向各自目录；文件**惰性创建**，有东西要写时才建。
- 双产物机制：`GLOSSARY.md` 只放术语，绝不掺实现细节；ADR 只在三条件同时成立时才提（难回退、无上下文会显得奇怪、是真实取舍的结果）。
- 在 AWF 里对应：`docs/knowledge/etp/glossary.md` 与 `04-design/adrs/`；上游「对话中即时增补」比本项目「事后填表」更能防术语漂移。

---

# Domain Modeling（领域建模）

在设计过程中主动构建并锐化项目的领域模型。这是**主动的**纪律：挑战用词、编造边界场景、在每个术语与决策一旦定型的当下就写下来。（仅仅**读取** `GLOSSARY.md` 取词汇，不算这份技能：那只是一行谁都能做的习惯。这份技能用于你在**改动**模型时，而不只是消费它。）

## 文件结构

大多数仓库在 DDD 意义上只有一个[限界上下文](https://martinfowler.com/bliki/BoundedContext.html)：

```
/
├── GLOSSARY.md
├── docs/
│   └── adr/
│       ├── 0001-event-sourced-orders.md
│       └── 0002-postgres-for-write-model.md
└── src/
```

如果仓库根存在 `GLOSSARY-MAP.md`，说明这个仓库有多个上下文。这张图指向每个上下文所在位置：

```
/
├── GLOSSARY-MAP.md
├── docs/
│   └── adr/                          ← system-wide decisions
├── src/
│   ├── ordering/
│   │   ├── GLOSSARY.md
│   │   └── docs/adr/                 ← context-specific decisions
│   └── billing/
│       ├── GLOSSARY.md
│       └── docs/adr/
```

> 注释译文：第一张图中 `docs/adr/` 下两个示例 ADR 文件名分别为「0001-事件溯源订单」「0002-写模型用 Postgres」。第二张图中 `docs/adr/` 旁的注释是「全系统级决策」；`ordering/` 与 `billing/` 各自 `docs/adr/` 旁的注释是「上下文专属决策」。

**惰性**创建文件：只在你有东西要写时才建。如果没有 `GLOSSARY.md`，在第一个术语被确定时创建它。如果没有 `docs/adr/`，在需要第一个 ADR 时创建它。

## 会话进行中

### 对照术语表挑战

当用户使用的术语与 `GLOSSARY.md` 中的现有语言冲突时，立即指出来。「你的术语表把 'cancellation' 定义为 X，但你似乎指的是 Y。到底是哪个？」

### 锐化模糊语言

当用户使用含糊或含义过载的术语时，提出一个精确的规范术语。「你说的是 'account'：你指的是 Customer 还是 User？这是两个不同的东西。」

### 讨论具体场景

讨论领域关系时，用具体场景压测它们。编造能刺探边界情况、并迫使用户对概念之间边界给出精确表述的场景。

### 与代码交叉验证

当用户陈述某件事如何工作时，检查代码是否认同。如果发现矛盾，把它挑明：「你的代码会取消整个 Order，但你刚说部分取消是可能的。哪个是对的？」

### 就地更新 GLOSSARY.md

当一个术语被确定，**当场**更新 `GLOSSARY.md`。不要攒着批量处理：事情发生时就记下来。使用 [GLOSSARY-FORMAT.md](../../README.md) 中的格式。

`GLOSSARY.md` 应当完全不含实现细节。不要把 `GLOSSARY.md` 当作规格说明、草稿本或实现决策的仓库。它是术语表，仅此而已。

### 谨慎地提出 ADR

只有当以下三条**全部**成立时，才提议创建 ADR：

1. **难以回退**：以后改主意的代价是实质性的
2. **无上下文会显得奇怪**：未来的读者会想「他们当初为什么要这么做？」
3. **是真实取舍的结果**：存在真正的备选方案，而你出于具体理由选了其中一个

三条中有任何一条缺失，就跳过这篇 ADR。使用 [ADR-FORMAT.md](../../README.md) 中的格式。

> 译注：本节引用的 `GLOSSARY-FORMAT.md`（61 行）与 `ADR-FORMAT.md`（50 行）两份附件本次未译，上方链接指向 [../../README.md](../../README.md) §4.1，那里有上游固定链接。
