> **原文**：`trailofbits/skills` @ `c8b882174a4a` — `plugins/differential-review/skills/differential-review/SKILL.md`
> **许可证**：`CC BY-SA 4.0`，原作者 **Trail of Bits**（https://www.trailofbits.com/）。本译稿为演绎作品，按同一许可证发布；合规义务见 [../../licenses.md](../../licenses.md) 与本目录 [LICENSE](../LICENSE)
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`（人工校对后改为 `已人工校对 <日期> <校对者>`）

---
name: differential-review
description: "Performs security-focused differential review of code changes. Adapts analysis depth to codebase size, uses git blame for context, calculates blast radius by counting callers, checks test coverage of modified code, and generates a markdown report. Use when reviewing a PR, commit, or diff for security vulnerabilities, checking whether a change re-introduces a previously fixed bug, asking what else a change could break, or finding which modified code has no test covering it."
allowed-tools: Read Write Grep Glob Bash
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」。allowed-tools 是运行时字段，同样保留英文。 -->

## 要点速览

- 本技能把「看一段代码改动」变成一份**可验收的差异评审报告**：从基线理解、风险分诊、逐文件分析、测试覆盖、影响半径，到对抗分析与报告产出，六阶段固定顺序。
- 核心主张是五条原则：风险优先、证据驱动、按代码库规模自适应、**如实说明覆盖范围与置信水平**、必须落成报告文件而不是只在对话里说结论。
- 「不要自我合理化」表是全文最有价值的部分：把「小 PR 快速看一眼」「我熟悉这个代码库」「影响半径显而易见」这类跳步理由逐条反驳，并给出必须执行的动作。
- 风险分级不看改动大小，看**改动性质**：认证、加密、外部调用、价值转移、校验被删除 = HIGH，与 PR 只有两行无关。
- 三个阶段最容易在 AWF 里复用：Phase 1 用 `git blame` 取「这段被删掉的代码当初为什么存在」、Phase 2 判断「改动的代码有没有测试覆盖」、Phase 3 用调用方计数把影响半径量化。
- 对应 AWF：A5 独立复核的**证据强度与覆盖诚实性**（本项目八层评审的「证据优先且分级」）、A3 的影响半径量化、以及 A5 报告中的度量节。

---

# 差异安全评审

面向 PR、commit 与 diff 的安全评审。

## 核心原则

1. **风险优先**：聚焦认证、加密、价值转移、外部调用
2. **证据驱动**：每个问题项都由 git 历史、行号、攻击场景支撑
3. **自适应**：按代码库规模伸缩（SMALL/MEDIUM/LARGE）
4. **诚实**：明确写出覆盖范围的限制与置信水平
5. **输出驱动**：始终生成完整的 markdown 报告文件

---

## 自我合理化（不要跳过）

| 合理化说辞 | 为什么错 | 必须执行的动作 |
| --- | --- | --- |
| 「小 PR，快速看一眼」 | Heartbleed 只有 2 行 | 按**风险**分级，不按大小 |
| 「我了解这个代码库」 | 熟悉会产生盲区 | 建立显式的基线上下文 |
| 「查 git 历史太慢」 | 历史能暴露回归 | 绝不跳过 Phase 1 |
| 「影响半径显而易见」 | 你会漏掉传递调用方 | 定量计算 |
| 「没有测试不关我的事」 | 缺测试 = 风险等级上调 | 在报告中标注，并上调严重度 |
| 「只是重构，没有安全影响」 | 重构会破坏不变量 | 先按 HIGH 分析，直到能证明是 LOW |
| 「我口头说明就行」 | 没有产物 = 问题项丢失 | 始终写报告 |

---

## 快速参考

### 代码库规模策略

| 代码库规模 | 策略 | 做法 |
| --- | --- | --- |
| SMALL（<20 文件） | DEEP | 读全部依赖，完整 `git blame` |
| MEDIUM（20-200） | FOCUSED | 一跳依赖，优先文件 |
| LARGE（200+） | SURGICAL | 只做关键路径 |

### 风险等级触发条件

| 风险等级 | 触发条件 |
| --- | --- |
| HIGH | 认证、加密、外部调用、价值转移、校验被删除 |
| MEDIUM | 业务逻辑、状态变更、新增公开 API |
| LOW | 注释、测试、UI、日志 |

---

## 工作流总览

```
Pre-Analysis → Phase 0: Triage → Phase 1: Code Analysis → Phase 2: Test Coverage
    ↓              ↓                    ↓                        ↓
Phase 3: Blast Radius → Phase 4: Deep Context → Phase 5: Adversarial → Phase 6: Report
```

---

## 决策树

**准备开始一次评审？**

```
├─ Need detailed phase-by-phase methodology?
│  └─ Read: methodology.md
│     (Pre-Analysis + Phases 0-4: triage, code analysis, test coverage, blast radius)
│
├─ Analyzing HIGH RISK change?
│  ├─ Read: adversarial.md
│  │  (Phase 5: Attacker modeling, exploit scenarios, exploitability rating)
│  └─ Or delegate to: differential-review:adversarial-modeler agent
│     (Autonomous attacker modeling with concrete exploit scenarios)
│
├─ Writing the final report?
│  └─ Read: reporting.md
│     (Phase 6: Report structure, templates, formatting guidelines)
│
├─ Looking for specific vulnerability patterns?
│  └─ Read: patterns.md
│     (Regressions, reentrancy, access control, overflow, etc.)
│
└─ Quick triage only?
   └─ Use Quick Reference above, skip detailed docs
```

> 注：本块是原文的导航模板文本，保留原文以便对照上游；中文含义见下方逐行对照。
>
> 对照：需要逐阶段的详细方法 → 读 `methodology.md`（前置分析 + Phase 0-4：分诊、代码分析、测试覆盖、影响半径）；在分析高风险改动 → 读 `adversarial.md`（Phase 5：攻击者建模、利用场景、可利用性评级）或委派给 `differential-review:adversarial-modeler` 代理（带具体利用场景的自主攻击者建模）；在写最终报告 → 读 `reporting.md`（Phase 6：报告结构、模板、格式规范）；在找特定漏洞模式 → 读 `patterns.md`（回归、重入、访问控制、溢出等）；只做快速分诊 → 用上面的快速参考，跳过详细文档。

---

## 代理

**`differential-review:adversarial-modeler`** —— 为高风险代码改动建模攻击者视角并
构建利用场景。遵循五步对抗方法论（攻击者模型、攻击向量、可利用性评级、
利用场景、基线交叉引用），产出结构化的漏洞报告。当高风险改动需要 Phase 5
分析时委派给该代理，并以完整命名空间名作为 `subagent_type` 传入 —— 裸的
`adversarial-modeler` 是未注册的，派发会在运行期失败。

---

## 质量检查清单

交付前：

- [ ] 所有改动文件都已分析
- [ ] 对被删除的安全相关代码做了 `git blame`
- [ ] 对 HIGH 风险计算了影响半径
- [ ] 攻击场景是具体的（不是泛泛而谈）
- [ ] 问题项引用了具体行号 + commit
- [ ] 报告文件已生成
- [ ] 已用摘要通知用户

---

## 集成

**audit-context-building 技能：**
- 前置分析：建立基线上下文
- Phase 4：对高风险改动做深度上下文

**issue-writer 技能：**
- 把问题项转成正式审计报告
- 命令：`issue-writer --input DIFFERENTIAL_REVIEW_REPORT.md --format audit-report`

---

## 使用示例

### 快速分诊（小 PR）
```
Input: 5 file PR, 2 HIGH RISK files
Strategy: Use Quick Reference
1. Classify risk level per file (2 HIGH, 3 LOW)
2. Focus on 2 HIGH files only
3. Git blame removed code
4. Generate minimal report
Time: ~30 minutes
```

> 对照：输入一个 5 文件的 PR，其中 2 个 HIGH 风险文件；策略是用快速参考；逐文件分级（2 HIGH、3 LOW），只聚焦 2 个 HIGH 文件，对被删除代码做 `git blame`，生成最小报告；约 30 分钟。

### 标准评审（中等代码库）
```
Input: 80 files, 12 HIGH RISK changes
Strategy: FOCUSED (see methodology.md)
1. Full workflow on HIGH RISK files
2. Surface scan on MEDIUM
3. Skip LOW risk files
4. Complete report with all sections
Time: ~3-4 hours
```

> 对照：输入 80 个文件、12 处 HIGH 风险改动；策略 FOCUSED（见 `methodology.md`）；对 HIGH 风险文件走完整工作流，对 MEDIUM 做表层扫描，跳过 LOW 风险文件，产出含全部章节的完整报告；约 3-4 小时。

### 深度审计（大型、关键改动）
```
Input: 450 files, auth system rewrite
Strategy: SURGICAL + audit-context-building
1. Baseline context with audit-context-building
2. Deep analysis on auth changes only
3. Blast radius analysis
4. Adversarial modeling
5. Comprehensive report
Time: ~6-8 hours
```

> 对照：输入 450 个文件、认证系统重写；策略 SURGICAL + `audit-context-building`；用 `audit-context-building` 建基线上下文，只对认证相关改动做深度分析，做影响半径分析，做对抗建模，产出全面报告；约 6-8 小时。

---

## 何时不要使用本技能

- **全新代码**（没有基线可比）
- **仅文档改动**（无安全影响）
- **格式化/lint**（表面改动）
- **用户明确只要快速摘要**（他接受风险）

这些情况改用常规代码评审。

---

## 红旗（停下来调查）

**立即升级的触发条件：**
- 删除的代码来自 "security"、"CVE" 或 "fix" 类 commit
- 访问控制修饰符被移除（`onlyOwner`、`internal → external`）
- 校验被删除且无替代
- 新增外部调用但没有检查
- 高影响半径（50+ 调用方）叠加 HIGH 风险改动

即使在做快速分诊，这些模式也必须做对抗分析。

---

## 最佳实践提示

**要做的：**
- 从对被删除代码的 `git blame` 开始
- 尽早计算影响半径以排定优先级
- 生成具体的攻击场景
- 引用具体行号与 commit
- 如实说明覆盖范围的限制
- 始终生成输出文件

**不要做的：**
- 跳过 git 历史分析
- 无证据给出泛化问题项
- 在时间受限时声称做了完整分析
- 忘记检查测试覆盖
- 漏掉高影响半径的改动
- 只在对话里输出报告（必须落文件）

---

## 配套文档

- **[methodology.md](methodology.md)** —— 逐阶段详细工作流（Phase 0-4）
- **[adversarial.md（未译，见上游）](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/differential-review/skills/differential-review/adversarial.md)** —— 攻击者建模与利用场景（Phase 5）
- **[reporting.md](reporting.md)** —— 报告结构与格式（Phase 6）
- **[patterns.md（未译，见上游）](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/differential-review/skills/differential-review/patterns.md)** —— 常见漏洞模式参考

---

**首次使用者：** 从 [methodology.md](methodology.md) 开始，理解完整工作流。

**有经验者：** 用本页的快速参考与决策树直接定位到需要的内容。

---

<!-- 译注：本技能假定评审者能 checkout 基线 commit、能运行 Bash、能写文件。AWF 的被分析代码在独立工作树中只读，A3/A5 只能读取与检索；「git blame 取上下文」可以用（本项目有 `--worktree` 与 `base_commit`），但报告必须落在 `docs/awf/<US-ID>/05-review/`，不是任意工作目录。 -->

## 术语补充

| 英文 | 译法 | 出现位置 |
| --- | --- | --- |
| rationalization | 自我合理化 | 原文 `## Rationalizations (Do Not Skip)` |
| triage | 分诊 | Phase 0 |
| surgical | 只做关键路径（外科式） | 代码库规模策略表 |
| regression | 回归 | Phase 1、patterns |
| exploit scenario | 利用场景 | Phase 5 |
| red flag | 红旗 | 同节标题 |
