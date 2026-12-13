> **原文**：`trailofbits/skills` @ `c8b882174a4a` — `plugins/differential-review/skills/differential-review/reporting.md`
> **许可证**：`CC BY-SA 4.0`，原作者 **Trail of Bits**（https://www.trailofbits.com/）。本译稿为演绎作品，按同一许可证发布；合规义务见 [../../licenses.md](../../licenses.md) 与本目录 [LICENSE](../LICENSE)
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`（人工校对后改为 `已人工校对 <日期> <校对者>`）

<!-- 译注：本文件无 front matter；它是 differential-review 技能 Phase 6 的报告规范，由 SKILL.md 的决策树按需读取。文件内全部 markdown 模板代码块保留英文原文不改，块下方给中文对照。 -->

## 要点速览

- 本文件是 Phase 6 的报告规范：**强制九节**（执行摘要、改了什么、关键问题项、测试覆盖、影响半径、历史上下文、建议、方法论、附录）加格式规范、文件命名与用户通知模板。
- 最核心的一条是第 8 节「分析方法论」：报告必须自曝**用了哪种策略（DEEP/FOCUSED/SURGICAL）、实际分析了多少、各风险档的覆盖百分比、局限是什么、置信度多少**。这一节把「声称做了完整分析」变成可核对的结构化自述。
- 执行摘要的**关键指标**是四行硬数字：分析了 X/Y 个文件（Z%）、多少函数无测试覆盖、多少函数属于高影响半径、检测到多少个安全回归。这是全文最值得搬进 AWF 的部分——把评审从「一堆结论」变成「一组可复算的度量」。
- 每个 CRITICAL/HIGH 问题项必须同时给六件东西：文件与行号、commit、影响半径（含调用方数）、测试覆盖状态（YES/NO/PARTIAL）、历史上下文（谁在何时为何引入）、攻击场景。缺任一项即不达标。
- 第 7 节把建议分三层：立即（阻断合并）、上线前（跟踪项）、技术债（未来），对应本项目的 blocking / condition / suggestion。
- 「错误处理」一节的最后一句是全篇的立场声明：**持久产物优先于转瞬即逝的对话输出**。对话里的结论不算交付。
- 对应 AWF：A5 的 `review-report.yaml` + `review-report.md` 双产物结构、`independent_verification` 的度量节、G3 前自查的「覆盖诚实性」。

---

# 报告生成（Phase 6）

完整的 markdown 报告结构与格式规范。

---

## 报告结构

生成含以下**强制章节**的 markdown 报告：

### 1. 执行摘要

- 严重度分布表
- 风险评估（CRITICAL/HIGH/MEDIUM/LOW）
- 最终结论（APPROVE/REJECT/CONDITIONAL）
- 关键指标（测试缺口、影响半径、红旗）

**模板：**
```markdown
# Executive Summary

| Severity | Count |
|----------|-------|
| 🔴 CRITICAL | X |
| 🟠 HIGH | Y |
| 🟡 MEDIUM | Z |
| 🟢 LOW | W |

**Overall Risk:** CRITICAL/HIGH/MEDIUM/LOW
**Recommendation:** APPROVE/REJECT/CONDITIONAL

**Key Metrics:**
- Files analyzed: X/Y (Z%)
- Test coverage gaps: N functions
- High blast radius changes: M functions
- Security regressions detected: P
```

> 注释译文：块内英文小标题对照 —— `Severity`=严重度、`Count`=数量；`Overall Risk`=总体风险；`Recommendation`=结论；`Key Metrics`=关键指标；`Files analyzed`=已分析文件数；`Test coverage gaps`=测试覆盖缺口（函数数）；`High blast radius changes`=高影响半径改动（函数数）；`Security regressions detected`=检测到的安全回归数。末句意：详见上方模板。

---

### 2. 改了什么

- 提交时间线（可视化）
- 文件汇总表
- 行数变更统计

**模板：**
```markdown
## What Changed

**Commit Range:** `base..head`
**Commits:** X
**Timeline:** YYYY-MM-DD to YYYY-MM-DD

| File | +Lines | -Lines | Risk | Blast Radius |
|------|--------|--------|------|--------------|
| file1.sol | +50 | -20 | HIGH | CRITICAL |
| file2.sol | +10 | -5 | MEDIUM | LOW |

**Total:** +N, -M lines across K files
```

> 注释译文：块内英文小标题对照 —— `What Changed`=改了什么；`Commit Range`=commit 区间；`Commits`=提交数；`Timeline`=时间线；表头 `File`/`+Lines`/`-Lines`/`Risk`/`Blast Radius` = 文件 / 新增行 / 删除行 / 风险 / 影响半径；`Total`=合计（K 个文件共 +N、-M 行）。

---

### 3. 关键问题项

对每个 HIGH/CRITICAL 问题：

```markdown
### [SEVERITY] Title

**File**: path/to/file.ext:lineNumber
**Commit**: hash
**Blast Radius**: N callers (HIGH/MEDIUM/LOW)
**Test Coverage**: YES/NO/PARTIAL

**Description**: [clear explanation]

**Historical Context**:
- Git blame: Added in commit X (date)
- Message: "[original commit message]"
- [Why this code existed]

**Attack Scenario**:
[Concrete exploitation steps from adversarial.md]

**Proof of Concept**:
```code demonstrating issue```

**Recommendation**:
[Specific fix with code]
```

> 注释译文：块内英文小标题对照 —— `Title`=标题；`File`=文件与行号；`Commit`=提交；`Blast Radius`=影响半径（N 个调用方，HIGH/MEDIUM/LOW 之一）；`Test Coverage`=测试覆盖（YES/NO/PARTIAL，即 有/无/部分）；`Description`=描述（清晰的解释）；`Historical Context`=历史上下文（`Git blame` 行说明它在哪个 commit、哪一天被加入；`Message` 行是原始提交信息；第三行说明这段代码当初为什么存在）；`Attack Scenario`=攻击场景（取自 `adversarial.md` 的具体利用步骤）；`Proof of Concept`=概念验证（能复现问题的代码）；`Recommendation`=建议（带代码的具体修复）。

**示例：**
```markdown
### 🔴 CRITICAL: Authorization Bypass in Withdraw

**File**: TokenVault.sol:156
**Commit**: abc123def
**Blast Radius**: 23 callers (HIGH)
**Test Coverage**: NO

**Description**:
Removed `require(msg.sender == owner)` check allows any user to withdraw funds.

**Historical Context**:
- Git blame: Added 2024-06-15 (commit def456)
- Message: "Add owner check per audit finding #45"
- Code existed to prevent unauthorized withdrawals

**Attack Scenario**:
1. Attacker calls `withdraw(1000 ether)`
2. No authorization check (removed)
3. 1000 ETH transferred to attacker
4. Protocol funds drained

**Proof of Concept**:
```solidity
// As any address
vault.withdraw(vault.balance());
// Success - funds stolen
```

**Recommendation**:
```solidity
function withdraw(uint256 amount) external {
+   require(msg.sender == owner, "Unauthorized");
    // ... rest of function
}
```
```

> 注释译文：块内英文小标题与正文对照 —— 标题：CRITICAL 级——提款功能中的授权绕过；`File`：`TokenVault.sol:156`；`Commit`：`abc123def`；`Blast Radius`：23 个调用方（HIGH）；`Test Coverage`：NO；`Description`：删除 `require(msg.sender == owner)` 校验后，任何用户都能提取资金；`Historical Context`：`git blame` 显示它于 2024-06-15 由 commit `def456` 加入，提交信息为「按审计问题 #45 添加 owner 校验」，这段代码原本用于阻止未授权提款；`Attack Scenario`：1 攻击者调用 `withdraw(1000 ether)`；2 没有授权校验（已被删除）；3 1000 ETH 转入攻击者地址；4 协议资金被抽干；`Proof of Concept`：以任意地址身份调用 `vault.withdraw(vault.balance())`，调用成功，资金被窃；`Recommendation`：在 `withdraw` 函数开头加回 `require(msg.sender == owner, "Unauthorized")` 授权校验。

---

### 4. 测试覆盖分析

- 覆盖统计
- 未测试改动清单
- 风险评估

**模板：**
```markdown
## Test Coverage Analysis

**Coverage:** X% of changed code

**Untested Changes:**
| Function | Risk | Impact |
|----------|------|--------|
| functionA() | HIGH | No validation tests |
| functionB() | MEDIUM | Logic untested |

**Risk Assessment:**
N HIGH-risk functions without tests → Recommend blocking merge
```

> 注释译文：块内英文小标题对照 —— `Test Coverage Analysis`=测试覆盖分析；`Coverage`=覆盖率（改动代码的 X%）；`Untested Changes`=未测试改动，表头 `Function`/`Risk`/`Impact` = 函数 / 风险 / 影响；`Risk Assessment`=风险评估，末句意：有 N 个 HIGH 风险函数没有测试，建议阻断合并。

---

### 5. 影响半径分析

- 高影响函数表
- 依赖图
- 影响量化

**模板：**
```markdown
## Blast Radius Analysis

**High-Impact Changes:**
| Function | Callers | Risk | Priority |
|----------|---------|------|----------|
| transfer() | 89 | HIGH | P0 |
| validate() | 45 | MEDIUM | P1 |
```

> 注释译文：块内英文小标题对照 —— `Blast Radius Analysis`=影响半径分析；`High-Impact Changes`=高影响改动，表头 `Function`/`Callers`/`Risk`/`Priority` = 函数 / 调用方数 / 风险 / 优先级。

---

### 6. 历史上下文

- 与安全相关的删除
- 回归风险
- commit 信息红旗

**模板：**
```markdown
## Historical Context

**Security-Related Removals:**
- Line 45: `require` removed (added 2024-03 for CVE-2024-1234)
- Line 78: Validation removed (added 2023-12 "security hardening")

**Regression Risks:**
- Code pattern removed in commit X, re-added in commit Y
```

> 注释译文：块内英文小标题对照 —— `Historical Context`=历史上下文；`Security-Related Removals`=与安全相关的删除，条目意：第 45 行 `require` 被删除（该行于 2024-03 为 CVE-2024-1234 加入）；第 78 行校验被删除（该行于 2023-12「安全加固」时加入）；`Regression Risks`=回归风险，条目意：某代码模式在 commit X 被删除、又在 commit Y 被加回。

---

### 7. 建议

- 立即动作（阻断）
- 上线前（跟踪）
- 技术债（未来）

**模板：**
```markdown
## Recommendations

### Immediate (Blocking)
- [ ] Fix CRITICAL issue in TokenVault.sol:156
- [ ] Add tests for withdraw() function

### Before Production
- [ ] Security audit of auth changes
- [ ] Load test blast radius functions

### Technical Debt
- [ ] Refactor validation pattern consistency
```

> 注释译文：块内英文小标题对照 —— `Recommendations`=建议；`Immediate (Blocking)`=立即（阻断），条目意：修复 `TokenVault.sol:156` 的 CRITICAL 问题、为 `withdraw()` 函数补测试；`Before Production`=上线前，条目意：对认证相关改动做安全审计、对高影响半径函数做负载测试；`Technical Debt`=技术债，条目意：重构校验模式的一致性。

---

### 8. 分析方法论

- 使用的策略（DEEP/FOCUSED/SURGICAL）
- 已分析文件
- 覆盖估算
- 应用的技术
- 局限
- 置信水平

**模板：**
```markdown
## Analysis Methodology

**Strategy:** FOCUSED (80 files, medium codebase)

**Analysis Scope:**
- Files reviewed: 45/80 (56%)
- HIGH RISK: 100% coverage
- MEDIUM RISK: 60% coverage
- LOW RISK: Excluded

**Techniques:**
- Git blame on all removals
- Blast radius calculation
- Test coverage analysis
- Adversarial modeling for HIGH RISK

**Limitations:**
- Did not analyze external dependencies
- Limited to 1-hop caller analysis

**Confidence:** HIGH for analyzed scope, MEDIUM overall
```

> 注释译文：块内英文小标题对照 —— `Analysis Methodology`=分析方法论；`Strategy`=策略（FOCUSED，80 个文件，中等规模代码库）；`Analysis Scope`=分析范围（`Files reviewed`=已评审 45/80，56%；`HIGH RISK`=高风险覆盖 100%；`MEDIUM RISK`=中风险覆盖 60%；`LOW RISK`=低风险已排除）；`Techniques`=使用的技术（对所有删除做 git blame、影响半径计算、测试覆盖分析、对高风险做对抗建模）；`Limitations`=局限（未分析外部依赖、仅限一跳调用方分析）；`Confidence`=置信度（已分析范围内为 HIGH，整体为 MEDIUM）。

---

### 9. 附录

- commit 参考表
- 关键定义
- 联系方式

---

## 格式规范

**表格：** 结构化数据用 markdown 表格

**代码块：** 始终标注语法高亮
```solidity
// Solidity code
```
```rust
// Rust code
```

> 注释译文：两个代码块内的注释分别是「Solidity 代码」与「Rust 代码」，仅示范语法高亮标注的写法。

**状态标识：**
- ✅ 已完成
- ⚠️ 警告
- ❌ 失败/被阻断

**严重度：**
- 🔴 CRITICAL
- 🟠 HIGH
- 🟡 MEDIUM
- 🟢 LOW

**前后对照：**
```markdown
**BEFORE:**
```code
old code
```

**AFTER:**
```code
new code
```
```

> 注释译文：`BEFORE`=改动前、`AFTER`=改动后；`old code`/`new code` 为占位符，分别替换为旧代码与新代码。

**行号引用：** 始终给出
- 格式：`file.sol:L123`
- 关联 commit：`file.sol:L123 (commit abc123)`

---

## 文件命名与位置

**输出的优先级顺序：**
1. 当前工作目录（若为项目仓库）
2. 用户的桌面
3. `~/.claude/skills/differential-review/output/`

**文件名格式：**
```
<PROJECT>_DIFFERENTIAL_REVIEW_<DATE>.md

Example: VeChain_Stargate_DIFFERENTIAL_REVIEW_2025-12-26.md
```

> 注释译文：格式为「项目名_DIFFERENTIAL_REVIEW_日期.md」；示例文件名为「VeChain_Stargate_DIFFERENTIAL_REVIEW_2025-12-26.md」。

---

## 用户通知模板

生成报告后：

```markdown
Report generated successfully!

📄 File: [filename]
📁 Location: [path]
📏 Size: XX KB
⏱️ Review Time: ~X hours

Summary:
- X findings (Y critical, Z high)
- Final recommendation: APPROVE/REJECT/CONDITIONAL
- Confidence: HIGH/MEDIUM/LOW

Next steps:
- Review findings in detail
- Address CRITICAL/HIGH issues before merge
- Consider chaining with issue-writer for stakeholder report
```

> 注释译文：报告已成功生成；文件、位置、大小、评审耗时；摘要：X 个问题项（其中 Y 个 CRITICAL、Z 个 HIGH）、最终结论（APPROVE/REJECT/CONDITIONAL）、置信度（HIGH/MEDIUM/LOW）；下一步：逐条细看问题项、合并前处理 CRITICAL/HIGH 问题、可考虑接 `issue-writer` 生成面向干系人的报告。

---

## 与 issue-writer 的集成

生成差异评审后，转成审计报告：

```bash
issue-writer --input DIFFERENTIAL_REVIEW_REPORT.md --format audit-report
```

这会生成面向非技术干系人的正式文档。

---

## 错误处理

如果文件写入失败：
1. 尝试桌面位置
2. 尝试临时目录
3. 最后手段：把完整报告输出到对话
4. 通知用户手动保存

**始终把持久化产物生成置于临时对话输出之上。**

---

<!-- 译注：第 8 节「分析方法论」与末尾的「持久产物优先」是全篇对本项目最有价值的两条。AWF 的 A5 已有 `independent_verification` 度量节，但没有「按风险档分别报覆盖率」与「显式列出局限与置信度」的字段；报告落盘位置在 AWF 中固定为 `docs/awf/<US-ID>/05-review/`，不适用本文的三级回退路径。 -->

## 术语补充

| 英文 | 译法 | 出现位置 |
| --- | --- | --- |
| executive summary | 执行摘要 | §1 |
| proof of concept | 概念验证 | §3 |
| stakeholder | 干系人 | 用户通知模板、集成节 |
| persistent artifact | 持久化产物 | 错误处理 |
| ephemeral output | 临时对话输出 | 错误处理 |
