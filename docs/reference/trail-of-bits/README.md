# Trail of Bits Skills —— 研究笔记

> **许可证提醒**：本目录（`docs/reference/trail-of-bits/`）整体按 **CC BY-SA 4.0** 独立发布，不受本仓库根 Apache-2.0 约束。署名见 [LICENSE](LICENSE)：Trail of Bits, https://www.trailofbits.com/。引用本目录文字到其它文档时必须注明来源与许可证，不得搬进 Apache-2.0 的正文。合规义务的完整口径见 [../licenses.md](../licenses.md) §2–§4。

## 1. 这是什么

**一句话定位**：Trail of Bits 把他们做安全审计时用的评审方法（差异评审、规格到代码合规、对抗建模、报告结构）写成了可加载的技能包，让代理按审计师的工作方式审代码。

| 项 | 内容 |
| --- | --- |
| 上游仓库 | [trailofbits/skills](https://github.com/trailofbits/skills) |
| Star | 8.8k（2026-12-13 核验） |
| 许可证 | **CC BY-SA 4.0**（仓库 README 的 License 节声明，`LICENSE` 文件未给出） |
| 核验 commit | `c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5`（2026-12-10） |
| 上游形态 | Claude 插件市场仓库：`plugins/<plugin>/skills/<skill>/SKILL.md` + `resources/` + `agents/` |
| 与本项目的关系 | 本目录五份上游中**唯一非 MIT**、也是唯一**以评审方法论为主业**的一份 |

它的特殊性在于作者身份：这不是「某位开发者的提示词合集」，而是专业安全审计团队把自己交付报告时遵守的判定标准写成了机器可读的形态。**方法论是被真实审计项目反复磨过的**，不是构想出来的。

## 2. 上游结构

只列与本项目相关的部分（路径均为上游相对路径）：

```text
plugins/
├── differential-review/
│   ├── README.md
│   ├── agents/adversarial-modeler.md          ← 攻击者建模代理
│   ├── commands/diff-review.md
│   └── skills/differential-review/
│       ├── SKILL.md              ★ 已译  入口：原则、规模策略、风险触发、决策树
│       ├── methodology.md        ★ 已译  前置分析 + Phase 0–4
│       ├── reporting.md          ★ 已译  Phase 6 报告规范（九节 + 模板）
│       ├── adversarial.md                 Phase 5 攻击者建模
│       ├── patterns.md                    常见漏洞模式库（重入/溢出/访问控制…）
│       ├── agents/openai.yaml
│       └── assets/trail-of-bits-mark.svg
├── spec-to-code-compliance/
│   ├── README.md
│   ├── agents/spec-compliance-checker.md
│   ├── evals/                             评测用例（documents-contradict 等）
│   ├── workflows/
│   └── skills/spec-to-code-compliance/
│       ├── SKILL.md              ★ 已译  入口：六种裁决、两条机制性质、阅读顺序
│       └── resources/
│           ├── DIVERGENCE_RUBRIC.md   ★ 已译  严重度评分表（本次最重要的一份）
│           ├── WORKED_EXAMPLE.md            三个裁决的追查示例
│           ├── ANALYSIS_FORMAT.md           逐条需求分析的磁盘格式
│           └── DOMAIN_NOTES.md              按领域映射「规格 vs 执行点」
├── second-opinion/skills/second-opinion/SKILL.md     外部 CLI 二次评审
└── review-walkthrough/skills/review-walkthrough/SKILL.md   带评注的走查产物
```

三个目录的职责可分：

- **`differential-review/`** 解决「只看改动、但要看透改动」。给的是**流程**：先建基线、再分诊、再逐 diff 区、再量化影响半径，最后落报告。
- **`spec-to-code-compliance/`** 解决「文档与代码谁对」。给的是**判据**：六种裁决 + 一张严重度评分表。它是把所有材料里唯一真正做「逐条需求给裁决」的东西。
- **`second-opinion/`、`review-walkthrough/`** 解决「让第二方来看」与「把评审过程讲给人听」。本次未译，价值见 §4。

本目录的译稿放在与上游**同级的平铺路径**下（`differential-review/SKILL.md` 而非 `skills/differential-review/SKILL.md`），见 §4 说明。

## 3. 为什么选它

### 3.1 对应需求表里的哪一条

[`../README.md`](../README.md) §1 需求对照表中，本项目五条需求之一是「**技术方案独立评审（证据、验证、审查标准）**」。选 Trail of Bits 是因为它是这份清单里唯一**以「审查标准」本身为产出**的仓库：其它四家教代理怎么把东西**做出来**，这一家教代理怎么判断做出来的东西**够不够**。

### 3.2 本项目 A5 已有的与缺的

A5 的八层评审标准（[`.claude/skills/etp-design-review/SKILL.md`](../../../.claude/skills/etp-design-review/SKILL.md)）已经把「评审什么」写得很细：需求覆盖、影响覆盖、设计正确性、数据与契约、SaaS 与检查项、发布回滚、合理性、跨 US 一致性。加上 `independent_verification` 的检索配额（L1≥10、L2≥3）与 `blocking/condition/suggestion` 三档问题分级，A5 **在广度上并不缺**。

缺的是两样**深度上的判据**：

**(a) 「证据强度」的分级判定 —— 什么算证明了，什么只是命名猜测。**

A5 现在写的是「失败必须给 `file:line` 或 `graph:node`；仅凭命名猜测不算」（第二层），以及「不把 A3 的 `EVIDENCE` 编号当作自己的证据」（第一层）。这两句是对的，但它们是**禁令**，不是**刻度**。缺的是中间地带：给了一个 `file:line`，但这个位置是「声明」还是「执行点」？给了一个 `absent` 结论，但搜索只覆盖了文档里的词汇、没覆盖实现里可能的等价手段？

上游补的正是这一段。`spec-to-code-compliance` 的 SKILL.md 明确指出 `absent` 裁决**完全依赖它的 `searched` 记录**：「执行点常常藏在搜索没去的地方 —— 一个修饰符、一个基类、一个先做校验的调用方」。它还有一条 A5 完全没有的机制性要求：「**绑定返回模式的子代理必须指名它读了哪些行、跑了哪些搜索**」，理由是「这是区分真不存在与搜索过早停止的唯一手段」。`WORKED_EXAMPLE.md` 的第一个例子更是把这件事推到极端：一个写成 `amountIn * 997` 的算式满足了「0.3% 手续费」的需求，而按文档词汇（`fee`、`0.3`、`30`）搜代码**根本找不到**。

也就是说，本项目 A5 的「证据九型」（`ide_index`/`graph_proven`/`static_analysis`/…）解决的是「证据来自哪一级检索」，上游解决的是「**这条证据证明了什么、证明到哪一步停止**」。两者是两个正交的维度，后者正是 A5 的空缺。

**(b) 「规格与实现逐条对齐」的评分化口径。**

A5 的 ART-43 覆盖矩阵已经做到「每条 R/AC/IMPACT 一行，标 `Covered|Partial|Missing`」，由 A0 确定性计算，A5 必须自己复算一遍。这个结构很好，但 `Partial` 是什么、`Missing` 有多严重，目前没有跨条目的可比口径 —— 全部靠评审人现场判断，再落进 `blocking/condition/suggestion`。

`DIVERGENCE_RUBRIC.md` 给的正是一张可判定的坐标：四档严重度，判定依据不是「偏离文本多远」而是「**后果**」；四档之间的分界是**可达性**（信任边界外的人能否触发、是否需要特权角色、是否只在没人测的那条路径上缺失）。它还有两条 A5 现在完全没有的判定纪律：

- **缺口有两个方向**：代码错，或者文档错。代码对而文档写错，**仍然是问题项**。
- **`stronger-than-spec`**：代码强制了文档没写的东西 ——「现在是 Low，以后是回归」。

以及一条对「关键词迷信」的直接反驳：「**既不高也不低**：文档把要求写得多强硬。代码通过不同机制满足的 MUST 不是问题项；而一句措辞平静的、关于核算的描述，可能正描述着系统中最严重的缺口。」这句话对 A5 有直接的操作意义：本项目的规则里带「必须」「严禁」的条目很多，但**规则文本的强硬程度不应参与严重度判定**。

### 3.3 同类仓库里为什么是它

| 备选 | 为什么不选它作为「评审标准」来源 |
| --- | --- |
| ECC（`everything-claude-code`）的 `code-reviewer` | 通用代码评审代理，判据是「代码好不好」，不是「证据够不够、规格对齐没对齐」 |
| Matt Pocock 的 `to-spec` / `grilling` | 解决「把需求写成规格」，是 A2/A4 的输入源，不做评审 |
| superpowers 的评审类技能 | 偏流程编排（派谁去审），不提供判定刻度 |
| 通用 lint / 静态分析 | 只能发现「已知模式」，无法回答「这份设计是否覆盖了这条需求」 |

Trail of Bits 的不可替代性在于两点：**它是给「人写的文档」做评审的**（不是给代码打补丁），以及**它的产出是带严重度的条目化报告**（不是「建议」）。这两点与本项目「只产出文档、产出必须可验收」的形态同构。

## 4. 关键资产清单

行数为译稿/原文的实际行数（`wc -l`），用于估算阅读成本。链接中「已译」指向本目录，「未译」指向固定 commit 的上游原文。

### 4.1 已译（5 份）

| 文件 | 行数（译/原） | 讲了什么 | 为什么值得译 |
| --- | --- | --- | --- |
| [differential-review/SKILL.md](differential-review/SKILL.md) | 270 / 225 | 五条核心原则、按规模的三档策略、按性质的风险触发条件、决策树、质量检查清单、红旗清单 | 「不要自我合理化」表是全文最可搬的部分：把「小 PR 快速看一眼」「我熟悉这个代码库」「影响半径显而易见」逐条反驳并给出必须动作 |
| [differential-review/methodology.md](differential-review/methodology.md) | 289 / 234 | 前置分析（建基线）+ Phase 0–4 的全部命令与产出格式 | 给出「先建基线再看差异」的具体做法，与 A5「不能拿 A3 的证据当自己证据」同构；Phase 2/3 的测试覆盖与影响半径量化口径可直接照搬 |
| [differential-review/reporting.md](differential-review/reporting.md) | 428 / 369 | Phase 6：强制九节报告、每节的 markdown 模板、格式规范、文件命名、通知模板、错误处理 | 第 8 节「分析方法论」是全文最该搬的一段：自曝策略、覆盖率、局限、置信度。对应 A5 报告缺的度量节 |
| [spec-to-code-compliance/SKILL.md](spec-to-code-compliance/SKILL.md) | 109 / 115 | 六种裁决、逐条独立上下文的理由、「反驳由非作者执行」与「记录不能是散文」两条机制性质、阅读顺序 | 「逐条需求给裁决」的唯一完整实现；「三十条需求放一个上下文里，前几条得到真检查、后面得到看起来像的检查」这句话对 A5 直接适用 |
| [spec-to-code-compliance/DIVERGENCE_RUBRIC.md](spec-to-code-compliance/DIVERGENCE_RUBRIC.md) | 73 / 58 | 四档严重度、缺口的两方向、抬高/降低清单、陈述后果的诚实性红线、无法检查的需求 | **本次最重要的一份**。58 行原文直接补上 A5 的两个空缺（见 §3.2），尤其是「两方向」与 `stronger-than-spec` |

### 4.2 未译（4 份，需要时直接读上游）

| 文件 | 行数 | 价值 | 固定链接 |
| --- | --- | --- | --- |
| `differential-review/adversarial.md` | 203 | Phase 5 攻击者建模五步法：攻击者模型、攻击向量、可利用性评级、利用场景、基线交叉引用。**A5 只在提交安全类 US 时才用得上**，一般设计评审可略读 | [上游原文](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/differential-review/skills/differential-review/adversarial.md) |
| `differential-review/patterns.md` | 300 | 漏洞模式库（回归、重入、访问控制、整数溢出等），300 行里**大部分是 Solidity/DeFi 专属**。价值在于它的**组织方式**：每个模式给「模式 → 检测手段 → 真实后果」三件套 | [上游原文](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/differential-review/skills/differential-review/patterns.md) |
| `spec-to-code-compliance/resources/WORKED_EXAMPLE.md` | 99 | **本次最该读的未译件**。三条需求追到裁决，每条对应一种最容易判错的裁决：①算术满足了看起来毫不相似的需求 ②「不存在」的搜索记录本身就是问题项 ③除却一条没人测的路径外处处都有执行点。这是「证据强度」的实操校准 | [上游原文](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/spec-to-code-compliance/skills/spec-to-code-compliance/resources/WORKED_EXAMPLE.md) |
| `spec-to-code-compliance/resources/ANALYSIS_FORMAT.md` | 72 | 逐条需求分析的磁盘格式（一条需求一个文件、固定小节顺序）。搬进 A5 就是 `05-review/requirements/REQ-NNN.md` 的模板 | [上游原文](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/spec-to-code-compliance/skills/spec-to-code-compliance/resources/ANALYSIS_FORMAT.md) |

**另有 2 份超出「4 份未译」范围、但值得知道存在的材料**（本次不译，不计入上表）：

- [`plugins/second-opinion/skills/second-opinion/SKILL.md`](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/second-opinion/skills/second-opinion/SKILL.md)（101 行）—— 把改动交给外部 CLI（Codex / Antigravity）取第二意见。**AWF 无法照搬**（本项目不能调外部 CLI），但它的「把用户要求与仓库内容在评审提示词里分开」是一条可以吸收的输入卫生纪律。
- [`plugins/review-walkthrough/skills/review-walkthrough/SKILL.md`](https://github.com/trailofbits/skills/blob/c8b882174a4a67ef0ff56ea9eb1f02fd62e764e5/plugins/review-walkthrough/skills/review-walkthrough/SKILL.md)（121 行）—— 把评审做成可逐步走查的产物。思路对 G3 门禁时「向人解释评审结论怎么来的」有用，与 AWF 的「门禁层要展示阻断项」同向。

### 4.3 本目录的路径选择

译稿放在 `differential-review/SKILL.md` 这样**去掉 `skills/` 与 `plugin-name/` 前缀**的平铺路径下。理由：本目录只译这一个技能，套用上游的 `plugins/<plugin>/skills/<skill>/` 会让读者在四层重复目录名里找文件；而文件名与技能名一致后，与上游 diff 时仍能直接对上。上游的多级路径已在每份译稿头部的「原文」行里给出，可逐字比对。

## 5. 学习重点（逐条落到 AWF）

以下六条按「哪个上游段落 → 变成 AWF 的什么规则 → 落在哪个产物」写。前三条是**本次真正要补进 A5 的**，后三条是**手段层面的可借力**。

### 5.1 `DIVERGENCE_RUBRIC.md` 的偏离分级 → A5 的 `findings` 分级与 §6 结论判定

**现状**：A5 的 findings 走两套坐标 —— `blocking/condition/suggestion` 三档（决定结论）与 `CRITICAL/HIGH/MEDIUM/LOW` 四档（来自 A3 风险等级）。两套都是**「有多严重」**这一维。

**缺的**：没有**「哪一类不一致」**这一维。同样标成 HIGH 的两条问题，一条是「需求要求 A，代码做了 B」（实现错），另一条是「需求没写，代码却强制了 C」（代码比文档更严），还有一条是「代码是对的，需求写错了」（需求错）。这三条对 AWF 的处理动作完全不同：

- 实现错 → return_to A4，改设计；
- 代码比文档更严 → 若是有意为之，必须在设计文档里**记录**这条隐含约束，否则下一个改这段代码的人会破坏它。这正是上游说的「现在是 Low，以后是回归」；
- 需求错 → return_to A2，改需求，不是改设计。

**建议吸收成规则**：A5 的 `findings[]` 增加 `divergence_kind` 字段，取值对齐上游的六种裁决（`implemented` 不产生条目，其余五种产生）：

| 上游裁决 | AWF 的 `divergence_kind` | 默认 `return_to` |
| --- | --- | --- |
| `partial` | `partial_enforcement`（凡会测的路径都成立，只有一条可达路径缺失） | A4 |
| `contradicted` | `contradicted`（代码做了需求明确排除的事） | A4 |
| `absent` | `absent`（需求要求但代码没有） | A4（若需求本身模糊，则 A2） |
| `stronger-than-spec` | `stronger_than_spec`（代码强制了需求没写的约束） | A4（补记录）或 A2（补需求） |
| `undecidable` / `documentProblem` | `spec_defect`（需求模糊到无法判定，或两条规则互相矛盾） | A2 |

同时吸收三条判定纪律进 `etp-design-review/SKILL.md` §3：

1. **严重度看后果，不看偏离距离**；「用不同手段满足了同一要求」不产生阻断项。
2. **`stronger_than_spec` 不得因为「现在能跑」而判 suggestion 以下** —— 它必须以 condition 形式要求在文档里记录隐含约束。
3. **规则文本的强硬程度不参与严重度判定**。一条平静措辞的核算规则可以是最严重的问题项；一条写着「必须」的规则若已被等价满足，则不是问题项。

### 5.2 `spec-to-code-compliance` 的「逐条需求给裁决」→ 覆盖矩阵（ART-43）与「设计包含 US 未要求的条目」

**现状**：ART-43 每行已有 `status: Covered|Partial|Missing`，且由 A0 确定性计算、A5 必须复算。这套结构已经比多数流程严格。但两处偏软：

- `Partial` 没有判据 —— 是「覆盖了一半的需求点」还是「只在部分路径上成立」？
- **反向覆盖是空白**（即「设计里有、US 里没有」）。A5 第一层虽然写了「设计包含 US 未要求的能力（扩大范围）→ 判失败」，但 ART-43 的行是**由 R/AC/IMPACT 驱动的**，反方向的条目（`DESIGN-NNN` 找不到来源）根本不会进矩阵，只能靠评审人肉眼发现。

**建议吸收**：

1. **给 `Partial` 补一条上游式判据**：`Partial` 的含义限定为「**需求在任何人都会测的路径上成立，在某条可达路径上不成立**」，并强制要求写出那条路径。其余「覆盖了一半」的情况拆成两条独立的 `Missing`。理由：上游明确说 `partial` 常常是报告里最严重的东西，而它之所以最严重，恰恰因为「它活着活到被发现」，这个属性必须在矩阵里可见。
2. **ART-43 增加反方向扫描**：把 `DESIGN-NNN` / `contracts[]` / `schema` 里出现的字段、接口、状态迁移，反查是否能在 A2 的 `R-NNN` / `AC-NNN` 里找到来源。找不到的进 `unsourced[]`，状态 `Undocumented`（对齐上游 `stronger-than-spec`）。计算仍归 A0 controller，A5 只复算与判定。
3. **对 `Missing` 强制要求同行写「搜索记录」**：不止写「找不到」，要写「搜了哪些词、用哪一级检索、结果是什么」。这是上游 `absent` 裁决的硬要求（`searched` 记录就是裁决本身），也是本项目 `etp-code-graph-query` §4 已有的（`retrieval_mode`、`degraded`、`attempts`）—— 需要把两者**接起来**：`Missing` 必须引用那条降级/检索登记，不能只写结论。

### 5.3 `differential-review` 的「先建基线理解再比差异」→ A5 独立复核必须重新检索

**现状**：A5 的第一层已写「不把 A3 的 `EVIDENCE` 编号当作自己的证据」，`etp-code-graph-query` §5.5 已写「A5 必须独立检索：不读 A3 的检索清单与结论，自己跑 L1（≥10 次）+ L2（≥3 次）」。

**缺的**：这两条是**数量要求**（≥10 次），不是**内容要求**（要看什么）。上游的做法给了内容：

- 第一动作不是看 diff，而是**在基线上**建立完整理解：系统级不变量、信任边界与权限层级、校验模式（哪里检查了什么）、关键函数调用图、状态流。理由是「只有知道代码本来该做什么，才能判断改动破坏了什么」。
- 然后**切回来**分析改动。上游在 methodology.md 里把「checkout 基线 → 分析 → checkout 回 head」写成了显式步骤。

**AWF 的等价物已经有了但没被这样用**：本项目每次运行都有 `--worktree` 与 `base_commit`（C12 强制 `head_commit == base_commit`），A5 完全可以「先在基线工作树上建理解，再对照 ART-30 的触点清单看这次设计的假设是否与基线一致」。

**建议吸收**：A5 的 `independent_verification` 增加一个 `baseline_context` 结构，要求四项至少各给一条 `path:line`：

```yaml
baseline_context:
  invariants: [{statement: 关联交易金额合计必须等于明细之和, evidence: [".../AmountCalculator.java:88"]}]
  trust_boundaries: [{boundary: 网关→Controller 的租户上下文, evidence: [".../TenantInterceptor.java:31"]}]
  validation_patterns: [{pattern: 写库前租户非空校验, evidence: [".../TenantGuard.java:44"]}]
  call_graph_entry: [{symbol: DeclService#submit, callers: 3, evidence: [".../DeclController.java:67"]}]
```

这四项与 A5 第二层的「独立检索」是乘法关系：`≥10 次 L1` 是**做了多少**，`baseline_context` 是**看到了什么**。没有后者，前者可以很轻松地被凑满。

### 5.4 「`git blame` 取上下文、数调用方算影响半径、查改动代码有无测试覆盖」→ A3/A5 的同等手段

这三样是上游最"工程"的部分，本项目的载体完全支持，但当前没有写成规则：

| 上游手段 | 上游口径 | AWF 的等价做法 | 落在哪 |
| --- | --- | --- | --- |
| `git blame` 取「被删代码当初为什么存在」 | 删除来自 `fix`/`security`/`CVE` 类 commit → **CRITICAL**；最近加入（<1 月）随即被删 → HIGH | 本项目是设计评审而非代码改动，等价物是：**被设计要改动的每一处，先查它最近一次变更的 commit 与提交信息**。若那处代码来自一次「修复类」提交，设计的改动必须先解释为什么不会重新引入原问题 | A3 的 `impacts[]` 增加 `last_change` 字段（commit + 摘要 + 类型）；A5 独立复核时抽检 |
| 数调用方算影响半径 | 1-5 LOW / 6-20 MEDIUM / 21-50 HIGH / 50+ CRITICAL，与改动风险交叉出 P0–P2 | 本项目已有 `blast_radius` 图谱查询与 `ide_find_references`，但**没有分档口径**，没有阈值，也没有与风险等级交叉的优先级矩阵 | A3 的每个 `IMPACT-NNN` 加 `caller_count` 与 `blast_radius: LOW|MEDIUM|HIGH|CRITICAL`；A5 复算调用方数并比对。阈值**不必照抄 1-5/6-20**（Java 单体服务的调用方差与 Solidity 合约不同），但**必须有阈值且写进配置根** |
| 查改动代码有无测试覆盖 | 新函数无测试 → MEDIUM→HIGH；校验被改而测试未改 → HIGH；复杂逻辑（>20 行）无测试 → HIGH | AWF 的等价物是 **AC-测试映射**（A5 第一层已有「任一 AC 无测试建议 → 失败」）。可借的是**升级规则**：若某 AC 对应的实现路径是「校验类」且测试建议缺失，严重度应上调一档，而不是一律 condition | A5 第一层的 AC-测试映射表增加 `elevated: true|false` 与理由；ART-43 的 AC 行同步 |

注意这三条的**共同点**：它们都不是"多查一点"，而是**把主观判断换成有阈值的定量判断**。这是上游对 AWF 最本质的贡献：A5 现在的许多失败条件是「存在未识别的 X」（存在性判断），而不是「X 的数量超过阈值」（定量判断）。存在性判断无法复核，定量判断可以。

### 5.5 `reporting.md` 的强制报告结构与关键指标 → A5 报告的度量节

**现状**：ART-50 `review-report.yaml` 已有 `independent_verification.budget/actual/queries/findings/missed_impacts/degraded` 这组度量，是全套产物里最"可复算"的一段。ART-51 markdown 由它渲染。

**缺的**：`reporting.md` 第 8 节「分析方法论」要求报告自曝的五件事，A5 现在只有前半：

| 上游要求 | AWF 现状 | 建议 |
| --- | --- | --- |
| 用了哪种策略（DEEP/FOCUSED/SURGICAL） | 有 `change_tier`（T0/T1/T2）但只影响分析深度上限，不写进报告 | ART-50 的 `layers` 旁增加 `strategy: {tier, verify_mode, budget}`（`budget` 已存在，只需在 md 渲染里显式出现） |
| 实际分析了多少、各风险档覆盖率 | 有 `actual.l1/l2/r1/r2`（次数），**没有按风险档的覆盖率** | 增加 `coverage_by_risk: {HIGH: 1.0, MEDIUM: 0.6, LOW: excluded}` —— 关键在 **excluded 必须显式写出**，不能用「没列出来」表示「跳过了」 |
| 局限 | 有 `degraded[]`（通道不可用），但没有「方法局限」 | 增加 `limitations: []`，自由文本，但**不得为空**（至少写"仅做了一跳调用方分析"这类） |
| 置信度 | **完全没有** | 增加 `confidence: {analyzed_scope: HIGH, overall: MEDIUM}`，且与 `conclusion` 分离：`PASS + confidence: MEDIUM` 是合法且诚实的组合，比 `PASS + 不提置信度` 好 |
| 关键指标四行硬数字 | 分散在各节 | 报告开头固定四行：分析了多少触点（X/Y）、多少个 AC 无测试建议、多少个触点属高影响半径、多少个 `stronger_than_spec` |

**还有一条上游的立场声明值得原文照搬进 A5**：「**始终把持久化产物生成置于临时对话输出之上**」。AWF 已经做到（产物落 `docs/awf/<US-ID>/05-review/`，对话里的结论不算交付），但 `etp-design-review` 里没有把这句话写成规则。建议写进 §1 独立性：「只在对话里给出的评审结论，视为未评审。」

### 5.6 上游大量材料是 Solidity / Rust / C++ 语境 → 哪些不适用、哪些可类比

这是**必须明确划线**的一条，否则会把不相关的威胁模型搬进来。

| 上游概念 | Java/Spring Boot 语境下的判断 | 处理 |
| --- | --- | --- |
| **重入（reentrancy）** | **不适用**。合约的外部调用会在状态提交前把控制权交给对方；Java 的同类问题是并发竞态（先查后写、共享缓存重建、状态机并发迁移），语义完全不同 | A5 第三层保留「并发是否有竞态」，**不要**照搬「检查外部调用顺序」的规则 |
| **整数溢出 / 下溢** | **基本不适用**。Java 有固定宽度整型但溢出是静默回绕，与本项目的高频风险无关；真正的高频风险是**精度与舍入**（`BigDecimal` 的 `scale`、除法方向、金额合计与明细不等） | 换成「金额计算口径与舍入」检查项，落在 A5 第四层与 A4 的 `schema.sql`（DECIMAL 精度） |
| **内存安全（Rust/C++ use-after-free、越界）** | **不适用**。JVM 无此问题；同类风险在 Java 里是 `null` 解引用、集合并发修改、资源未关闭 | 不吸收 |
| **价值转移（value transfer）** | **可类比**。对应本项目的资金类字段与申报数据变更；上游的「价值或控制权以文档排除的方式转移」是 A5 最该借的一句判据 | 吸收进 Critical 档的定义 |
| **信任边界（trust boundary）** | **高度适用**。本项目的信任边界是明确的：网关 → Controller → Service、租户上下文、外部系统回调、税局报文入口。上游「信任边界之外的人能否触发」直接对应「未鉴权的入口是否可达」 | 吸收为 Critical/High 的分界判据 |
| **不变量（invariant）** | **高度适用**。本项目的典型不变量：合计 = 明细之和、已申报数据只能追加冲正、租户字段写库前非空、期间归属正确 | 吸收为 §5.3 的 `baseline_context.invariants` |
| **输入校验（validation removal）** | **高度适用**。上游「校验被删除且无替代 → 红旗」在本项目对应「A4 设计去掉了 A3 识别到的既有校验」，且能直接接上「纵深防御」这个概念 | 吸收：A5 第二层增加「是否移除了既有校验且无替代」 |
| **访问控制修饰符（`onlyOwner`、`internal → external`）** | **可类比但不等价**。上游是编译期修饰符，本项目是 `@RequirePermission` / 网关鉴权 / 数据级过滤三层 | 类比为「权限点是否收紧或放宽」，不照搬修饰符语法 |
| **`require(...)` 断言** | **可类比**。对应 `Assert`、`@Valid`、业务前置校验 | 类比，不照搬 |
| **`git blame` 取史** | **完全适用**。Java 仓库同样有 commit 历史，且本项目有 `base_commit` | 直接吸收（见 §5.4） |
| **调用方计数** | **完全适用**。`ide_find_references` 比 `grep -r "functionName("` 更准，因为它能看到接口实现与别名 | 直接吸收，且**用 L1 而不是 grep**（本项目检索纪律第 1 条） |
| **`audit-context-building` 技能** | **不存在**。上游靠这个技能建基线 | 用 A3 的产出 + A5 自己的 `baseline_context` 替代（见 §5.3） |
| **`gh pr view`、`issue-writer`、`second-opinion`** | **不可用**。本项目没有 PR 流程、没有外部 CLI | 不吸收 |

## 6. 不要照搬的地方

### 6.1 语言与威胁模型不同

上游的默认语境是**区块链与内存安全**：Solidity 合约、Rust、C/C++ 固件。它的风险触发条件（认证、加密、价值转移、外部调用）、漏洞模式库（重入、溢出、访问控制修饰符）、攻击者模型（MEV 机器人、前导交易、恶意管理员）都是这个语境的产物。

本项目是**企业 Java 业务系统**：Spring Boot + Jalor 封装、多租户、申报数据、审批流。真实的高频风险完全不同 —— 串租户、已申报数据被改写、计算口径错误、兼容性断裂、幂等缺失、事务边界错误。

**结论**：方法论可借（先建基线、量化影响半径、查测试覆盖、按后果定严重度），威胁清单**不可借**。照搬 `patterns.md` 的漏洞分类会得到一份"看起来专业但与本项目无关"的检查表。

### 6.2 「安全管理员式评审」vs「需求-设计一致性评审」

上游的视角是**漏洞视角**：给定一段改动，问「能被怎么攻破」。它在 SKILL.md 里把这一点写得很直白：五个核心原则的第一个就是「风险优先：聚焦认证、加密、价值转移、外部调用」，「何时不要使用」一节明确排除了「仅文档改动」与「格式化」。

本项目的视角是**一致性视角**：给定一份需求与一份设计，问「设计是否覆盖了需求、是否引入了需求没有的东西、是否与存量系统冲突」。这个视角下：

- **纯文档问题也可能阻断**（需求自相矛盾、AC 无法验收）。上游会说「那是 docs ticket」，本项目不能 —— 因为本项目的产物就是文档，文档不可验收等于整条流程失效。
- **「没有安全影响」不构成降级理由**。一个功能在本项目里可以因为「扩大范围」而失败，这在上游的坐标里没有位置。
- **覆盖缺失本身是阻断项**，不因为它"不可被攻击"而降低。

**结论**：`DIVERGENCE_RUBRIC.md` 的严重度四档可以借，但**它的降低理由清单不能全部照搬**。特别是「碰巧有第二个机制强制了同一件事」这一条 —— 在本项目里，A4 依赖「框架隐式兜底」而没有显式设计，往往正是要在评审里被指出的问题（对应 `etp-code-graph-query` 盲区 B10「平台封装的隐式行为」）。**依赖隐式兜底不是降低严重度的理由，反而是需要显式记录的证据。**

### 6.3 全英文输出模板 vs 本项目的中文与产物协议

`reporting.md` 的九节模板、`DIVERGENCE_RUBRIC.md` 的分档用词、`SKILL.md` 的六种裁决标识符，全部是英文，且假定的读者是**外部审计师的客户**（模板里有「联系方式」节、有「发给干系人的 polished 文档」）。

本项目不能照搬：

- **输出必须中文**，且严重度词保留英文大写（`CRITICAL`/`HIGH`/`MEDIUM`/`LOW`）以便与 A3 对齐。
- **必须满足 C 规则与产物协议**：ART-50 的字段是**封闭集合**（`conclusion` 只能取 `PASS`/`CONDITIONAL_PASS`/`FAIL`；`category` 只能取枚举值），不能因为上游模板有某一节就新增一节。上游的 `APPROVE/REJECT/CONDITIONAL` 与本项目的 `PASS/CONDITIONAL_PASS/FAIL` 是三对三的**近似映射**而非等价：上游的 `CONDITIONAL` 表示「有条件批准合并」，本项目的 `CONDITIONAL_PASS` 表示「有条件可交付」，且必须写 `conditions[]`。
- **文件名与位置固定**：上游的三级回退（工作目录 → 桌面 → `~/.claude/skills/...`）在本项目完全没有意义。产物只在 `docs/awf/<US-ID>/05-review/`，且必须 YAML + Markdown 双产物（C13/C09 校验一致性）。
- **不得新增未在配置根登记的文件**。想加一节报告内容，改 `.claude/skills/etp-awf-workflow/references/artifact-protocol.md`，不改上游模板。

### 6.4 上游没有「人工门禁」概念

这是最根本的一处差异，值得单独说。

上游的产物是**给审计师看的报告**：报告写完，技能结束，人自己决定怎么办。它的质量检查清单最后一项是「已用摘要通知用户」——通知即可，不需要人批准。

本项目的 A5 是**门禁链中的一环**：G1/G2/G3 必须拿到人的明确决定才能写审批记录，`quick` 模式的 `AUTO_SKIPPED` 语义是「未评审」而非「通过」，且**不得交付**。这意味着：

- A5 的 `conclusion: PASS` **不是终点**，只是「A5 认为可以交给人裁决」。G3 由操作技能（`etp-awf-gate`）记录人的结论，模型不能自行写。
- 上游「用户明确只要快速摘要（他接受风险）」这种**跳过路径在本项目不存在**。`quick` 模式不是"用户接受风险后的快速通道"，而是「全产物 DRAFT、禁交付、缺口进 ART-49」的另一条流程。
- 上游允许「评审人在报告里给出最终推荐」，本项目**不允许 A5 给出推荐并据此过关**。`recommendation` 字段可以写，但它不是审批。

**结论**：`reporting.md` 的第 1 节（执行摘要）与第 7 节（建议）在本项目里分别对应 `conclusion` 与 `recommendations[]`，两者都必须**可被 A0 结构校验与 `etp-awf-gate` 复核**，不能是自由文本。上游那种「评审人写一段总结性推荐」的写法，在本项目会直接导致 C15 判 `fail`。

### 6.5 其它需要注意的差异

| 差异 | 上游假设 | 本项目约束 |
| --- | --- | --- |
| 执行能力 | 可以 `git checkout`、跑 `grep`、写任意文件 | 被分析代码在独立工作树中**只读**；检索优先 L1 语义层而非 grep；写盘仅限 `docs/awf/<US-ID>/` |
| 并发 | 单代理线性执行 | A1–A5 多阶段、A5 必须独立于 A3，但**子代理不能再派发**（上游的"逐条需求各派一个代理"在此不可实现，只能靠主线程串行 + 严格记录） |
| 基线 | 评审人自己选 baseline commit | `base_commit` **由人提供**，A0 只校验不取值；C12 强制 `head_commit == base_commit` |
| 取证 | 读代码即可 | 动态配置/条件装配/反射/MQ 拓扑必须走四通道取证，不可用则写 `needs_runtime_confirm`，不得猜 |
| 上游评测数据 | `routes-not-inline` Δ +1.00 等 | 上游自述，本项目**未复现**，不作为选型依据 |

**当前状态**：本目录 5 份译稿全部为 **AI 初译，待人工校对**。术语已按 [`../translation-spec.md`](../translation-spec.md) §3 统一（finding=问题项、severity=严重度、blast radius=影响半径、invariant=不变量、trust boundary=信任边界、differential review=差异评审、divergence=偏离），技术准确性需人工核对后才能作为对外材料使用。

上游更新的动作（记新 commit、`git diff` 已译文件、重译受影响小节、更新头部 commit 与校对状态）统一按 [`../licenses.md`](../licenses.md) §5 执行；上游若变更许可证，**立即停止增量翻译**并交人工判断已发布译稿的处置 —— BY-SA 的传染范围变化会波及整个目录。后续若继续译 §4.2 的未译件，优先译 `WORKED_EXAMPLE.md`（补证据强度的实操校准）与 `ANALYSIS_FORMAT.md`（补产物格式），`patterns.md` 价值最低（Solidity 专属）。
