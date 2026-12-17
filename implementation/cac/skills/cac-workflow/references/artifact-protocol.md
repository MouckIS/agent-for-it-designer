# 产物协议（11 个版本化事实源 + 7 份人读视图）

> 唯一事实源：`.cac/lib/constants.mjs` 的 `ARTIFACTS`（版本化）与 `RENDERS`（视图）。
> 本文解释**怎么写**，不改那里登记的路径；字段语义以设计基线 V6 §7/§12/§15 为准。

## 1. 产物总表

### 1.1 版本化事实源（11 个，机器判定只读它们）

| ID | 名称 | 产生 | 消费 | 主要内容 | 目录 |
| --- | --- | --- | --- | --- | --- |
| ART-00 | 工作流清单 | A0 | 全体 | 状态、`approvals`、`answers[]`、`dispatches[]`、`degradations[]`、`stale[]`、`blocked_reasons[]`、`counters`、`transitions[]` | `00-workflow/` |
| ART-01 | 分析基线 | 人工提供，A0 登记 | A1–A5 | 六项基线 + `baseline_id`（含 `prior_termination_ref`） | `00-workflow/` |
| ART-04 | 批次清单 | 人/A0 | A1–A5 | 批次依赖与冲突（仅批次模式） | `00-workflow/` |
| **ART-05** | **需求基线冻结单** | **B0（`baseline.mjs`）** | **WF2 / A3–A5 / C28** | **`baseline_id`、`content_hash`、`g1_approval`、`inputs[]`、`supersedes`、`launch_manifest`** | `00-workflow/` |
| ART-10 | 需求快照包 | A1（`fetch.mjs` 产骨架） | A2 / G1 | 快照、内容块、附件、后端范围（固定 10 章）、缺口 | `01-source/` |
| ART-20 | 结构化需求包 | A2 | A3 / G1 | 规则、决策、待定项、冲突、存量行为 | `02-requirement/` |
| **ART-25** | **验收标准包** | **A2** | **A4 / A5 / G1 / B0 / UT 生成器** | **AC 全量，独立 AC/TDD 契约（`then[]` + `assertion_kind` + `test_hint`）** | `02-requirement/` |
| ART-30 | 影响包 | A3 | A4 / G2 | 触点、证据、缺口、冲突、变更语义单、业务功能字典与映射、业务影响汇总、外部 actor 台账、数据契约、接口↔表映射边、未建模影响源、owner 汇总 | `03-impact/` |
| ART-40 | 设计包 | A4 | A5 / G3 | 设计项、ADR、文件清单（含 `kind`/`seq`）、**AC→测试映射 `ac_test_mapping[]`**、迁移回滚、检查项 | `04-design/` |
| ART-43 | 覆盖矩阵 | **适配器机械生成**；A4 只提供 `note` | A5 / G3 | 需求（含 AC）→设计→文件的落点 | `04-design/` |
| ART-50 | 评审报告 | A5 | G3 / 回流 | 结论、问题、条件、独立检索、修订指令、**`ac_verification[]`** | `05-review/` |

**为什么是 11 个**：每个阶段一个事实源；V6 新增的 `ART-05` 与 `ART-25` 都满足「有独立写者 / 独立读者 / 不能机械投影」判据（`ART-05` 的写者是适配器不是 Agent；`ART-25` 的读者包含未来 UT 生成器与 CI）。

### 1.2 人读视图（7 份，按需渲染，不版本化）

| ID | 名称 | 来源 | 何时生成 |
| --- | --- | --- | --- |
| ART-11 | 后端范围（视图） | ART-10 | `--render ART-11` 或 `--render-all` |
| ART-21 | 需求澄清（视图） | ART-20 | 同上 |
| **ART-26** | **问题文档（视图）** | **ART-10.gaps + ART-20.oq/conflicts + ART-00.answers + 未定归属块** | **`--render ART-26`，G1 问答单** |
| ART-31 | 影响分析（视图） | ART-30 | `--render ART-31` 或 `--render-all` |
| ART-41 | 技术设计（视图） | ART-40 | 同上 |
| ART-51 | 评审报告（视图） | ART-50 | 同上 |
| **ART-53** | **终止报告（视图）** | **ART-00 / ART-50 / ART-30 / ART-40** | **仅 `TERMINATED` 时必有，且必须显式 `--render ART-53`**（`--render-all` 不含它） |

视图**不是产物**，只是事实源的一次机械投影：

- 不带 `artifact` 头、不参与任何 C 规则；写坏它不会让检查变红，删掉它也不会
- 每次渲染都从当前事实源重算，所以永远不需要「连锁重渲染」
- 目录里可有可无；缺了不算缺陷，写了也一定不比事实源新
- **例外**：`TERMINATED` 状态下 `ART-53` 是唯一交付物，必须显式渲染，不能省

**ART-26 的渲染来源**（全部机械、无模型参与，不新增信息）：`ART-10.gaps[]`、`ART-10.blocks[scope=unknown]`、`ART-20.open_questions[]`、`ART-20.conflicts[]`、`ART-20.rules[confidence=low]`、`ART-20.decisions[status=pending]`。人答完后 A0 只把答复录入 `ART-00.answers[]`，再重渲染 `ART-26`（带答复）。

**编号纪律（历史）**：历史编号 ART-02/03/11/21/22/31/32/41/42/44/51/52 已发布过，保留历史含义、不得复用、不得改义；其中 11/21/31/41/51 降级为视图，02/03/22/32/42/44/52 并入上游事实源。V6 新增的视图只有 ART-26（问题文档）与 ART-53（终止报告）。

## 2. 目录结构

```text
docs/awf/US-2026-001/
├── 00-workflow/
│   ├── workflow-manifest.yaml          # ART-00
│   ├── analysis-baseline.yaml          # ART-01
│   ├── portfolio.yaml                  # ART-04（仅批次模式）
│   └── baseline-freeze.yaml            # ART-05（B0 生成，含 launch_manifest）
├── 01-source/
│   ├── source-package.yaml             # ART-10（事实源，含后端范围）
│   ├── backend-scope.md                # ART-11（视图，可缺）
│   ├── raw.md                          # 只读快照
│   └── assets/                         # 只读附件
├── 02-requirement/
│   ├── requirement-package.yaml        # ART-20（事实源，含决策记录）
│   ├── acceptance-criteria.yaml        # ART-25（事实源，独立 AC/TDD 契约）
│   ├── requirement-clarification.md    # ART-21（视图，可缺）
│   └── open-questions.md               # ART-26（视图，G1 问答单）
├── 03-impact/
│   ├── impact-package.yaml             # ART-30（事实源）
│   ├── impact-analysis.md              # ART-31（视图，可缺）
│   └── shards/                         # A3 五维度分片 D1–D5
│       ├── D1.yaml                     # 业务影响（屏障）
│       ├── D2.yaml                     # 代码影响
│       ├── D3.yaml                     # 数据与接口影响
│       ├── D4.yaml                     # 非功能及运行影响
│       └── D5.yaml                     # 外部依赖影响
├── 04-design/
│   ├── technical-design-package.yaml   # ART-40（事实源，含 ADR/文件清单/ac_test_mapping）
│   ├── technical-design.md             # ART-41（视图，可缺）
│   ├── design-coverage.yaml            # ART-43（适配器生成）
│   └── shards/                         # A4 数据/契约专项中间件（触点数 ≥5 时启用）
│       ├── data.yaml
│       └── contract.yaml
└── 05-review/
    ├── review-report.yaml              # ART-50（事实源）
    ├── review-report.md                # ART-51（视图，可缺）
    └── termination-report.md           # ART-53（视图；仅 TERMINATED 时，必有，显式渲染）
```

并行分片的中间文件放 `shards/`，由**该阶段既有的整合角色**（A3 整合者 / A4 主实例）并入正式产物；降级为 4 实例时 D2/D3 合并为一份分片，并在 `degradations[]` 留痕。**不再有争议报告**：超限终止的交付物是 `ART-53`，`BLOCKED` 的交付物是阻断卡。

## 3. 事实源与渲染件

| 项 | 规定 |
| --- | --- |
| 事实源 | YAML，带公共 `artifact` 头。**所有机器判定读 YAML**。 |
| 人读视图 | Markdown。由 `verify.mjs --render` 从事实源现取现生成，**不作为判定依据**。 |
| 一致性 | 原「双产物一致性」规则已退役（编号保留不复用）：视图不版本化，没有可对账的字段 |
| 渲染时机 | 按需；`--render ART-26` 用于 G1 问题文档，`--render ART-53` 仅 `TERMINATED` 时；`--render-all` 渲染六份非终止视图 |
| 人工修改 | 写 `ART-00.human_edits[]`，记 `{file, type, at, field_summary, recheck_gate}`；事后被改动由 `SRC-HASH` + C28 兜住 |

### 3.1 事实源公共头

```yaml
artifact:
  id: ART-40
  bundle_id: A4-001
  type: design-package
  version: 2
  baseline_id: BASE-US-2026-001-01
  content_hash: sha256:9f2a...   # 本文件去掉 content_hash 字段后的规范化哈希
```

**`content_hash` 覆盖整个文件**（公共头 + 全部正文），不是只有公共头——否则手工改正文不会被抓到。
规范化定义：键按字典序排序、缩进 2 空格、行尾 LF、无注释。同一份语义内容必然得到同一个哈希。

**谁来判**：`SRC-HASH` 自检项（A1–A5 每阶段跑）复算哈希并与声明值比对；冻结后由 **C28** 在 B0 与 WF2 入口比对 `ART-05.inputs[].content_hash` 与磁盘实算值。

### 3.2 视图没有公共头

人读视图顶部只有几行 HTML 注释（视图 ID、来源路径、内容哈希），**不是** `artifact` 头：

```markdown
<!-- 人读视图 ART-41 · 由 ART-40 渲染 · 不是版本化产物，不参与判定 -->
<!-- source: 04-design/technical-design-package.yaml -->
<!-- content_hash: sha256:9f2a... -->
```

那行哈希只是给人核对「我看到的是不是最新的」，**不参与任何判定**：改它不会让检查变红。

### 3.3 三条渲染纪律

1. 视图由 `node .cac/lib/verify.mjs --us <US> --render <ART-ID>` 生成（一次渲染全部用 `--render-all`），禁止手工编辑正文（改了下次渲染就没了）。
2. 改内容只能改事实源；改完把事实源的 `version` 递增。
3. `01-source/raw.md` 与 `01-source/assets/` **只读**，任何修正都必须重新获取并生成新版本。

## 4. bundle 与版本

引用格式：`requirement_ref: A2-001:v2`、`acceptance_ref: A2-001:v2`、`impact_ref: A3-001:v3`、`baseline_ref: BASE-US-2026-001-01`。

**六条版本纪律**：

1. bundle 内**所有文件版本相同**——`ART-20` 与 `ART-25` 同属 `A2-001`，全部 v2；`ART-10` 属 `A1-001`。
2. 新版本 = 旧版本 + 1，**不跳号**。
3. 追加新版本前，旧版本必须留在 git 里可查（不覆盖历史）。
4. 被替代的旧版本：`status: SUPERSEDED`（已被新版本替代）或 `status: STALE`（上游变了，本阶段要重算）。**两者不同**：`SUPERSEDED` 是「这版已经不用了」，`STALE` 是「这版要重做但还没做」。
5. `final` 是终态，不可原地修改；要改必须新版本，旧版本保持 `final` 与 `frozen_at`。
6. 视图不版本化：重渲染不改变任何事实源 `version`，也不触发下游失效。

**`baseline_id` 与 `version` 是两个维度**：`version` 是「这个文件改了几次」，`baseline_id` 是「这一批输入被一起冻结成了哪一份基线」。同一个 `baseline_id` 下各文件 `version` 可以不同；重新冻结产生新 `baseline_id`，文件版本不一定变。

## 5. 追溯链

每条需求必须能走完整条链，**任一环断开即为不完整**：

```text
US 原文块 (BLK-003)
  → 规则 (R-004)              [ART-20: rule.source.reference 指向 BLK]
  → 验收 (AC-004)             [ART-25: AC.rule_ids 含 R-004]
  → 触点 (IMPACT-007)         [ART-30: impact.rule_refs 含 R-004, acceptance_refs 含 AC-004]
  → 设计 (DESIGN-002)         [ART-40: design.impact_refs 含 IMPACT-007, ac_refs 含 AC-004]
  → 文件 (RefundService.java) [ART-40: file_change.impact_refs 含 IMPACT-007]
  → 测试 (RefundServiceBalanceTest.java) [ART-40: file_change.ac_refs 含 AC-004, kind=test]
  → 检查项结论 (CHK-xx)        [ART-40/A5: checklist]
```

**V6 在追溯链上多了两环**：`AC` 与 `测试文件`——没有验收这一环回答不了「这段代码为什么存在」，没有测试这一环回答不了「怎么证明它对」。

**终止时追溯链会被截断，这是允许的，但必须可见**：`TERMINATED` 的 US 可能在「触点→设计」之间截断，`ART-53` 的「哪些部分仍然可用」必须写明每条已确认需求走到了哪一环。

**断链的处置**：断链不一定是错误（可能本期不做），但**必须有 `note` 说明**。无说明的断链 = 漏覆盖（C11/C17/C25 拦）。

## 6. ART-43 覆盖矩阵

```yaml
rows:
  - ref_id: R-004
    ref_type: R              # R | AC | IMPACT
    design_id: DESIGN-002
    section: "DESIGN-002（ART-41 §8.3）"
    status: Covered          # Covered | Partial | Missing
    note: null
  - ref_id: IMPACT-009
    ref_type: IMPACT
    design_id: null
    section: null
    status: Missing
    note: "该触点属客服入口，本期不改；已在 G2 accepted_gaps 记录"
```

| `status` | 含义 | 是否阻断交付 |
| --- | --- | --- |
| `Covered` | 有设计、有文件 | 否 |
| `Partial` | 有设计、文件不全 | 否，但必须写 `note` |
| `Missing` | 无设计 | 否，但必须写 `note` 并由 G3 明确知悉 |

### 三条要求

1. `status=Missing` 必须有 `note`（C17），否则视为漏覆盖。
2. **A4 不自行计算或声明最终矩阵**。WF2 调用适配器 `verify.mjs --stage A4 --write-coverage` 机械生成并复算（保留 A4 写的 `note`）；`--coverage` 只复算不写盘。A5 独立复核语义覆盖是否真实。
3. **覆盖率不设统一阈值**。`Missing` 有合理理由才可提交 G3 裁决；强行要求 100% 会逼出假覆盖。

**V6 的补充**：行来源增加 `ART-25.acceptance_criteria`，`ref_type` 含 `AC`——AC 是需求的一部分，只查规则会出现「规则被设计覆盖但对应 AC 没人管」的空洞。

## 7. ART-01 分析基线（唯一锚点 `base_commit`）

人只定 `base_commit`；其余各项都是这个 commit 的内容投影，由 A0 从工作树推导，不向人索取。A0 不替人写内容，也不即席探测运行时通道。

```yaml
baseline_id: BASE-US-2026-001-01
provided_by: <基线提供人真实姓名>
repository: fincloud-etp/release/10.x@8f3a9c2     # 人定的唯一锚点，必须含 base_commit
knowledge_graph:
  status: unavailable                            # 归档在仓库 docs/ 下；未建则 unavailable
  commit: 8f3a9c2                                # 恒等于 base_commit
  path: docs/
  lag_commits: 0
platform_context: AGENTS.md#L0,L1@sha256:...
documentation:
  docs:
    - doc_id: SPEC-003
      title: 多租户数据隔离规范
      version: "2.1"
      status: ACTIVE
      effective_from: 2026-06-01
      applicable_modules: [refund]
      content_hash: sha256:...
      path: docs/spec/tenant-isolation.md
skills: cac-awf@1.0.0                            # 读自 plugin.json
runtime_channels: R1_dbx=on,R2_debugger=off,R3_platform=off,R4_observability=off
modules: [refund]
prior_termination_ref: null                      # 重做实例必须引用旧 ART-53（§14.4.3）
worktree:
  path: /abs/path/wt-etp-US-2026-001
  branch: awf/US-2026-001
  base_commit: 8f3a9c2
  head_commit: 8f3a9c2        # 必须等于 base_commit
```

**规范库三条硬规则**：

1. **只有 `ACTIVE` 可被引用**。引用 `DEPRECATED`/`DRAFT` 由 C19 判 FAIL。
2. **`applicable_modules` 必须与本 US 的模块交集非空**才可引用；跨模块引用需在证据里说明理由。
3. **`content_hash` 参与基线一致性**。规范内容变化等同基线变化，触发 `cac-rerun` 的 `checklist` 类型。

## 8. ART-00 工作流清单

```yaml
artifact: { id: ART-00, type: workflow-manifest, version: 1 }
us_id: US-2026-001
change_tier: T1
baseline_id: BASE-US-2026-001-01
status: A3_RUNNING              # 18 状态，唯一事实源 constants.mjs
approvals:
  G1: { status: APPROVED, approver: 张工, decided_at: ..., decisions: [], accepted_gaps: [], prev_approval_hash: sha256:... }
  G2: { status: not_started }
  G3: { status: not_started }
counters:
  wf2_rework_round: 0
  g1_rejection_count: 0
  g2_rejection_count: 0
  g3_rejection_count: 0
  evidence_retry_count: 0
answers: []                     # [{q_id, answer, answered_by, answered_at, source}]
dispatches: []                  # [{id, at, run_id, stage, role, purpose, instance_label, round, input_refs, write_scope, result, counted_against}]
degradations: []                # [{at, stage, kind, detail, impact, confidence_change}]
stale: []                       # [{stage, ref, reason, at, run_id}]
transitions: []                 # [{at, from, to, run_id, reason, operator, checks[]}]
failed_transitions: []
human_edits: []                 # [{file, type, at, field_summary, recheck_gate}]
blocked_reasons: []             # [{id, type, stage, summary, detail, return_to, needs, owner, created_at, resolution, resolved_by, resolved_at}]
termination: null               # {reason, at, report_ref, preserved[]}；仅 TERMINATED 时非空
frozen_at: null
```

- **没有架构状态字段，也没有运行模式字段**（三层状态见 `cac-workflow` §3）。
- `answers[]` 是问题答复的唯一写入口（由 A0 记录，A2 消费）；人直接改 `open-questions.md` 不生效。
- `dispatches[]` 由 Workflow 在每次 `agent()` 调用后写入（或通过 `node .cac/lib/dispatch.mjs --us <US> ... --record` 记录），每条 `DSP-NNN`；C29 机械校验其角色、预算与降级留痕。
- `degradations[]` 记录降级（能力不可用、实例合并、预算裁剪等），降级必须留痕且不改变门禁结论。

## 9. ART-05 需求基线冻结单（B0 产出）

```yaml
artifact:
  id: ART-05
  type: baseline-freeze
  version: 1
  baselined_at: ...
  content_hash: sha256:...

baseline_id: BASE-US-2026-001-01
us_id: US-2026-001
passed: true
frozen_at: 2026-12-17T10:20:00Z
frozen_by: baseline.mjs              # 执行体，不是人
change_tier: T1

g1_approval:
  status: APPROVED
  approver: 张工
  decided_at: 2026-12-17T10:10:00Z
  approval_hash: sha256:...          # 与 approvals.G1.prev_approval_hash 衔接

inputs:
  - artifact: ART-01
    path: 00-workflow/analysis-baseline.yaml
    version: 1
    content_hash: sha256:aa11...
  - artifact: ART-10
    path: 01-source/source-package.yaml
    version: 2
    content_hash: sha256:bb22...
  - artifact: ART-20
    path: 02-requirement/requirement-package.yaml
    version: 2
    content_hash: sha256:cc33...
  - artifact: ART-25
    path: 02-requirement/acceptance-criteria.yaml
    version: 2
    content_hash: sha256:dd44...
  - artifact: ART-26
    path: 02-requirement/open-questions.md
    version: 2
    content_hash: sha256:ee55...
  - artifact: ART-00.approvals.G1
    path: 00-workflow/workflow-manifest.yaml#approvals.G1
    content_hash: sha256:ff66...
  - artifact: SPEC-SET
    path: docs/spec/
    content_hash: sha256:0077...

spec_set:
  docs: [SPEC-003, SPEC-011]
  content_hash: sha256:0077...

supersedes: null                     # 重冻结时填上一版 baseline_id
superseded_by: null

checks:
  - {id: C27, passed: true}
  - {id: C12, passed: true}
  - {id: SRC-HASH, passed: true}

launch_manifest:                     # WF2 的唯一启动输入
  workflow: wf2-design
  baseline_id: BASE-US-2026-001-01
  required_inputs: [ "A2-002:v2", "A1-002:v2" ]
  frozen_hashes: { ART-20: sha256:cc33..., ART-25: sha256:dd44... }
  forbidden_reads: [ "05-review/*", "04-design/*" ]   # A3 不得预读设计
```

**B0 纪律**：入口校验 G1/C27/C01/C02/C19/C26/C12；分配 `baseline_id`（序号递增 `BASE-<US>-<NN>`，不读时钟）；回填 `ART-20/ART-25` 的 `baseline_id` 并递增版本（发生在算哈希之前）；逐文件算哈希写 `ART-05`；生成 `launch_manifest`；`passed=false` 时不写半份、状态仍停 `WAITING_G1`。重冻结新 `baseline_id` 并 `supersedes` 旧值，**不得覆盖旧历史**。

## 10. 审批记录格式

```yaml
approvals:
  G2:
    status: APPROVED              # not_started | APPROVED | REJECTED
    approver: 张工                 # 真实姓名
    decided_at: 2026-11-26T14:30:00Z
    notes: "影响面认可；IMPACT-011 的缺口按 mitigation 执行"
    decisions:
      - IMPACT-011: "接受缺口，上线前预发验证"
    accepted_gaps: [IMPACT-011]
    rejected_to: null
    prev_approval_hash: sha256:...   # 哈希链，防断链
```

**字段纪律**：

- `approver` 为空 → 记录无效，不得推进
- `approver` 不得填角色名（`架构师`）或 Agent 名 → 记录无效
- `status=APPROVED` 但有未处置的阻断项 → 记录无效
- **门禁结论只有 APPROVED / REJECTED**：非阻断项可在 G1 通过时仍 `deferred`，但必须列责任人与期限并记入 `approvals.G1.decisions`；状态只有 `APPROVED`
- `accepted_gaps` 只装 `impact_id`，具体承诺写 `decisions`；**没有 `mitigation` 的 `accepted_gaps` 无效**
- `prev_approval_hash` 是上一条审批记录的哈希；断链即视为记录被改动；G1 的这条哈希会被 B0 抄进 `ART-05.g1_approval_hash`，C28 用它证明「冻结的基线确实对应这次审批」

## 11. `draft` / `final` 只是产物状态

没有运行模式。`draft`/`final` 是产物生命周期状态：

- 专业 Subagent 产出时 `status: draft`；G3 `APPROVED` 后所有 bundle 置 `final` 并写 `frozen_at`。
- 所有 C 规则（包括 C13/C14/C01/C02/C03/C05/C21–C29 等）在任何阶段都照常执行，与门禁无关。
- 门禁恒为三道（G1/G2/G3），与 `change_tier` 无关，**没有跳门禁的快速模式**。
