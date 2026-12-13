> **原文**：`trailofbits/skills` @ `c8b882174a4a` — `plugins/differential-review/skills/differential-review/methodology.md`
> **许可证**：`CC BY-SA 4.0`，原作者 **Trail of Bits**（https://www.trailofbits.com/）。本译稿为演绎作品，按同一许可证发布；合规义务见 [../../licenses.md](../../licenses.md) 与本目录 [LICENSE](../LICENSE)
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`（人工校对后改为 `已人工校对 <日期> <校对者>`）

<!-- 译注：本文件无 front matter；它是 differential-review 技能的展开文档，由 SKILL.md 的决策树按需读取。 -->

## 要点速览

- 本文件是 `differential-review` 的技能执行手册，覆盖「前置分析 + Phase 0 到 Phase 4」五个环节的全部动作与命令。
- **第一动作不是看 diff，而是建基线**：checkout 基线 commit，在基线代码上跑 `audit-context-building`，抓出不变量、信任边界、校验模式、调用图、状态流。理由是——只有知道代码「本来该做什么」，才能判断改动「破坏了什么」。
- Phase 0 是取改动与按**代码性质**给每个文件打风险分，而不是按文件数量或代码行数。
- Phase 1 逐 diff 区做四段式记录（BEFORE / AFTER / CHANGE / SECURITY），并用 `git log -S` 与 `git blame` 追「被删掉的代码当初为什么存在」；来自 `fix`/`security`/`CVE` 提交的删除直接 **CRITICAL**。
- Phase 2 把测试覆盖不足转成**风险升级规则**：新函数无测试 MEDIUM→HIGH、校验被改而测试未动 = HIGH、复杂逻辑（>20 行）无测试 = HIGH。
- Phase 3 用调用方计数把影响半径量化成四档（1-5 LOW / 6-20 MEDIUM / 21-50 HIGH / 50+ CRITICAL），再与风险等级交叉出优先级矩阵。
- Phase 4 是「深度上下文」：函数流程、内部调用、外部调用与信任边界、不变量、五问根因，以及跨切的校验模式删除检测。
- 对应 AWF：A5 独立复核「必须自己重新检索、不能拿 A3 的结论当自己结论」的纪律，与本文「先建基线再看差异」同构；Phase 3 的量化口径可直接用于 A3 的影响半径字段。

---

# 差异评审方法

面向安全评审的逐阶段详细工作流。

## 前置分析：建立基线上下文

**第一个动作 —— 建立完整的基线理解：**

如果 `audit-context-building` 技能可用：

```bash
# Checkout baseline commit
git checkout <baseline_commit>

# Invoke audit-context-building skill on baseline codebase
# Scope = entire relevant project (e.g., packages/contracts/contracts/ for Solidity, src/ for Rust, etc.)
audit-context-building --scope [entire project or main contract directory] --focus invariants,trust-boundaries,validation-patterns,call-graphs,state-flows

# Examples:
# For Solidity: audit-context-building --scope packages/contracts/contracts
# For Rust: audit-context-building --scope src
# For full repo: audit-context-building --scope .
```

> 注释译文：切到基线 commit；在基线代码库上调用 audit-context-building 技能；范围 = 整个相关项目（如 Solidity 的 `packages/contracts/contracts/`、Rust 的 `src/` 等）；关注点为不变量、信任边界、校验模式、调用图、状态流；示例：Solidity 用 `--scope packages/contracts/contracts`，Rust 用 `--scope src`，全仓用 `--scope .`。

**从基线分析中记录：**
- 系统级不变量（什么必须在全部代码中**始终**成立）
- 信任边界与权限层级（谁能做什么）
- 校验模式（哪里检查了什么 —— 纵深防御）
- 关键函数的完整调用图（谁调用谁）
- 状态流图（状态如何变化）
- 外部依赖与信任假设

**为什么这很重要：**
- 在改动发生前理解代码**本来应该**做什么
- 识别基线中的隐含安全假设
- 检测改动何时违反了基线不变量
- 分辨哪些模式是系统级的、哪些是局部的
- 抓住改动破坏纵深防御的情形

**把基线上下文存下来，供差异分析期间对照引用。**

基线分析完成后，切回 head commit 分析改动。

---

## Phase 0：接收与分诊

**提取改动：**
```bash
# For commit range
git diff <base>..<head> --stat
git log <base>..<head> --oneline

# For PR
gh pr view <number> --json files,additions,deletions

# Get all changed files
git diff <base>..<head> --name-only
```

> 注释译文：针对 commit 区间——`git diff <base>..<head> --stat` 看文件级统计、`git log <base>..<head> --oneline` 看提交列表；针对 PR——`gh pr view <number> --json files,additions,deletions`；取全部改动文件名——`git diff <base>..<head> --name-only`。

**评估代码库规模：**
```bash
find . -name "*.sol" -o -name "*.rs" -o -name "*.go" -o -name "*.ts" | wc -l
```

**划分复杂度：**
- **SMALL**：<20 文件 → 深度分析（读全部依赖）
- **MEDIUM**：20-200 文件 → 聚焦分析（一跳依赖）
- **LARGE**：200+ 文件 → 外科式（只做关键路径）

**给每个文件打风险分：**
- **HIGH**：认证、加密、外部调用、价值转移、校验被删除
- **MEDIUM**：业务逻辑、状态变更、新增公开 API
- **LOW**：注释、测试、UI、日志

---

## Phase 1：改动代码分析

对每个改动文件：

1. **读两个版本**（基线与改动后）

2. **逐个 diff 区分析：**
   ```
   BEFORE: [exact code]
   AFTER: [exact code]
   CHANGE: [behavioral impact]
   SECURITY: [implications]
   ```

   > 对照：改动前代码、改动后代码、行为影响、安全含义。

3. **对被删除代码做 `git blame`：**
   ```bash
   # When was it added? Why?
   git log -S "removed_code" --all --oneline
   git blame <baseline> -- file.sol | grep "pattern"
   ```

   > 注释译文：它是何时被加入的？为什么加入？

   **红旗：**
   - 删除的代码来自 "fix"、"security"、"CVE" 类 commit → CRITICAL
   - 最近才加入（<1 个月）随即被删除 → HIGH

4. **检查回归（代码被重新加回）：**
   ```bash
   git log -S "added_code" --all -p
   ```

   > 注释译文：查看该字符串在全部历史中的增删补丁。

   模式：代码加入 → 因安全问题被删除 → 现在又被加回 = 回归

5. **对每处改动做微对抗分析：**
   - 被删掉的代码原来阻止了什么攻击？
   - 新代码暴露了什么新攻击面？
   - 改动后的逻辑能否被绕过？
   - 检查是否变弱了？边界情况是否覆盖？

6. **生成具体的攻击场景：**
   ```
   SCENARIO: [attack goal]
   PRECONDITIONS: [required state]
   STEPS:
     1. [specific action]
     2. [expected outcome]
     3. [exploitation]
   WHY IT WORKS: [reference code change]
   IMPACT: [severity + scope]
   ```

   > 对照：场景（攻击目标）、前置条件（所需状态）、步骤（1 具体动作、2 预期结果、3 利用动作）、为什么成立（引用对应代码改动）、影响（严重度 + 范围）。

---

## Phase 2：测试覆盖分析

**识别覆盖缺口：**
```bash
# Production code changes (exclude tests)
git diff <range> --name-only | grep -v "test"

# Test changes
git diff <range> --name-only | grep "test"

# For each changed function, search for tests
grep -r "test.*functionName" test/ --include="*.sol" --include="*.js"
```

> 注释译文：生产代码改动（排除测试）——`git diff <range> --name-only | grep -v "test"`；测试改动——`git diff <range> --name-only | grep "test"`；对每个改动函数搜测试——`grep -r "test.*functionName" test/ --include="*.sol" --include="*.js"`。

**风险升级规则：**
- 新函数 + 无测试 → 风险 MEDIUM→HIGH
- 校验被改 + 测试未改 → HIGH 风险
- 复杂逻辑（>20 行）+ 无测试 → HIGH 风险

---

## Phase 3：影响半径分析

**计算影响：**
```bash
# Count callers for each modified function
grep -r "functionName(" --include="*.sol" . | wc -l
```

> 注释译文：统计每个被改函数的调用方数量。

**划分影响半径：**
- 1-5 个调用：LOW
- 6-20 个调用：MEDIUM
- 21-50 个调用：HIGH
- 50+ 个调用：CRITICAL

**优先级矩阵：**

| 改动风险 | 影响半径 | 优先级 | 分析深度 |
| --- | --- | --- | --- |
| HIGH | CRITICAL | P0 | 深度 + 全部依赖 |
| HIGH | HIGH/MEDIUM | P1 | 深度 |
| HIGH | LOW | P2 | 标准 |
| MEDIUM | CRITICAL/HIGH | P1 | 标准 + 调用方 |

---

## Phase 4：深度上下文分析

**如果 `audit-context-building` 技能可用**，对每个高风险改动函数调用它，帮助回答下面全部问题：

```bash
# Run audit-context-building on the changed function and its dependencies
audit-context-building --scope [file containing changed function] --focus flow-analysis,call-graphs,invariants,root-cause
```

> 注释译文：对改动函数及其依赖运行 `audit-context-building`，范围 = 包含改动函数的文件，关注点为流程分析、调用图、不变量、根因。

**`audit-context-building` 技能会帮你回答：**

1. **绘制完整函数流程：**
   - 入口条件（前置条件、`requires`、修饰符）
   - 状态读取（访问了哪些变量）
   - 状态写入（修改了哪些变量）
   - 外部调用（对合约、API、系统的调用）
   - 返回值与副作用

2. **追踪内部调用：**
   - 列出所有被调用函数
   - 递归绘制它们的流程
   - 构建完整调用图

3. **追踪外部调用：**
   - 识别跨越了哪些信任边界
   - 列出对外部行为的假设
   - 检查重入风险

4. **识别不变量：**
   - 什么必须**始终**成立？
   - 什么**绝不能**发生？
   - 改动后不变量是否仍被维持？

5. **五问根因：**
   - **为什么**这段代码被改？
   - **为什么**原来那段代码存在？
   - **为什么**可能被这处改动破坏？
   - **为什么**选这个方案？
   - **为什么**在生产环境可能失败？

**如果 `audit-context-building` 技能不可用**，用 Read、Grep 与代码追踪手工完成上面的逐行分析。

**跨切模式检测：**
```bash
# Find repeated validation patterns
grep -r "require.*amount > 0" --include="*.sol" .
grep -r "onlyOwner" --include="*.sol" .

# Check if any removed in diff
git diff <range> | grep "^-.*require.*amount > 0"
```

> 注释译文：找出重复出现的校验模式（如 `require.*amount > 0`、`onlyOwner`）；再检查 diff 中是否有被删除的同类校验。

**若删除导致纵深防御被破坏，必须标出。**

---

**下一步：**
- 高风险改动 → 继续读 [adversarial.md（未译，见上游）](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/differential-review/skills/differential-review/adversarial.md)
- 生成报告 → 见 [reporting.md](reporting.md)

---

<!-- 译注：本节大量命令是 Solidity 语境（`--include="*.sol"`、`require`、`onlyOwner`、重入）。在 AWF 的 Java/Spring Boot 语境下要换等价物：`*.sol` → `*.java`/`*.xml`；`require` → `Assert`/入参校验/`@Valid`；`onlyOwner` → 权限点注解；重入风险 → 并发与「先查后写」。方法（先建基线、量化影响半径、查测试覆盖）可照搬，具体命令与漏洞类型不可照搬。 -->

## 术语补充

| 英文 | 译法 | 出现位置 |
| --- | --- | --- |
| intake | 接收 | Phase 0 标题 |
| defense-in-depth | 纵深防御 | 前置分析、Phase 4 |
| state flow | 状态流 | 前置分析记录项 |
| root cause | 根因 | Phase 4 五问 |
| cross-cutting pattern | 跨切模式 | Phase 4 |
| surface scan | 表层扫描 | 本文未出现，见 SKILL.md 示例 |
