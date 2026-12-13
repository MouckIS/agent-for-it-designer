# 产物协议（9 个版本化事实源 + 5 份人读视图）

> 唯一事实源：`.cac/lib/constants.mjs` 的 `ARTIFACTS`（版本化）与 `RENDERS`（视图）。
> 本文解释**怎么写**，不改那里登记的路径。

## 1. 产物总表

### 1.1 版本化事实源（机器判定只读它们）

| ID | 名称 | 产生 | 消费 | 格式 | 目录 |
| --- | --- | --- | --- | --- | --- |
| ART-00 | 工作流清单 | A0 | 全体 | YAML | `00-workflow/` |
| ART-01 | 分析基线 | 人工提供，A0 登记 | A1–A5 | YAML | `00-workflow/` |
| ART-04 | 批次清单 | 人/A0 | A1–A5 | YAML | `00-workflow/` |
| ART-10 | 需求快照包（含后端范围） | A1 | A2 / G1 | YAML | `01-source/` |
| ART-20 | 结构化需求包（含规则、AC、决策、待定项） | A2 | A3 / G1 | YAML | `02-requirement/` |
| ART-30 | 影响包（含触点、证据、缺口、冲突） | A3 | A4 / G2 | YAML | `03-impact/` |
| ART-40 | 设计包（含设计、ADR、文件清单、迁移回滚） | A4 | A5 / G3 | YAML | `04-design/` |
| ART-43 | 覆盖矩阵 | **适配器机械生成**；A4 只提供 note | A5 / G3 | YAML | `04-design/` |
| ART-50 | 评审报告（含修订指令） | A5 | G3 / 回流 | YAML | `05-review/` |

**为什么是 9 个**：一个阶段一个事实源。正文、ADR、证据、文件清单、决策记录、修订指令
都写进本阶段那一个 YAML —— 它们共享同一个写者、同一份版本、同一次读盘。
拆成多文件只会增加读写次数与版本对账，不增加任何机器可判定性。

### 1.2 人读视图（按需渲染，不版本化）

| ID | 名称 | 来源 | 何时生成 |
| --- | --- | --- | --- |
| ART-11 | 后端范围（视图） | ART-10 | `--render ART-11` 或门禁前 `--render-all` |
| ART-21 | 需求澄清（视图） | ART-20 | 同上 |
| ART-31 | 影响分析（视图） | ART-30 | 同上 |
| ART-41 | 技术设计（视图） | ART-40 | 同上 |
| ART-51 | 评审报告（视图） | ART-50 | 同上 |

视图**不是产物**，只是事实源的一次投影：

- 不带 `artifact` 头、不带 `source_hash` / `render_revision`
- 不参与任何 C 规则；写坏它不会让检查变红，删掉它也不会
- 每次渲染都从当前事实源重算，所以永远不需要「连锁重渲染」
- 目录里可有可无；缺了不算缺陷，写了也一定不比事实源新

**编号纪律**：ART-11/21/22/31/32/41/42/44/51/52 这些编号已发布过，不得复用、不得改义。
它们现在是「视图」或「已并入上游」，编号本身继续保留其历史含义。

## 2. 目录结构

```text
docs/awf/US-2026-001/
├── 00-workflow/
│   ├── workflow-manifest.yaml          # ART-00
│   ├── analysis-baseline.yaml          # ART-01
│   └── portfolio.yaml                  # ART-04（批次模式）
├── 01-source/
│   ├── source-package.yaml             # ART-10（事实源，含后端范围）
│   ├── backend-scope.md                # ART-11（视图，可缺）
│   ├── raw.md                          # 只读快照
│   └── assets/                         # 只读附件
├── 02-requirement/
│   ├── requirement-package.yaml        # ART-20（事实源，含决策记录）
│   └── requirement-clarification.md    # ART-21（视图，可缺）
├── 03-impact/
│   ├── impact-package.yaml             # ART-30（事实源，含证据清单）
│   ├── impact-analysis.md              # ART-31（视图，可缺）
│   └── shards/                         # A3 四维度分片（D1/D2/D3/D4）
├── 04-design/
│   ├── technical-design-package.yaml   # ART-40（事实源，含 ADR 与文件清单）
│   ├── technical-design.md             # ART-41（视图，可缺）
│   ├── design-coverage.yaml            # ART-43（适配器生成）
│   └── shards/                         # A4 数据/契约专项中间件
└── 05-review/
    ├── review-report.yaml              # ART-50（事实源，含修订指令）
    ├── review-report.md                # ART-51（视图，可缺）
    └── DISPUTE.md                      # 争议报告（仅 BLOCKED 时）
```

并行分片的中间文件放 `shards/`，归并后由同角色汇总实例并入正式产物。

## 3. 事实源与渲染件

| 项 | 规定 |
| --- | --- |
| 事实源 | YAML。**所有机器判定读 YAML**。 |
| 人读视图 | Markdown。由 `verify.mjs --render` 从事实源现取现生成，**不作为判定依据**。 |
| 一致性 | 不再有「双产物一致性」规则（C18 已退役）：视图不版本化，没有可对账的字段 |
| 渲染时机 | 按需。要看的时候渲染，不需要在每次改 YAML 后连锁重渲染 |
| 人工修改 | 写 `human_edits[]`，记 `{file, type, at, field_summary, recheck_gate}` |

### 3.1 事实源公共头

```yaml
artifact:
  id: ART-40
  bundle_id: A4-001
  type: design-package
  version: 2
  baseline_id: BASE-001
  content_hash: sha256:9f2a...   # 本文件去掉 content_hash 字段后的规范化哈希
```

**`content_hash` 覆盖整个文件**（公共头 + 全部正文），不是只有公共头——否则手工改正文不会被抓到。

规范化定义：键按字典序排序、缩进 2 空格、行尾 LF、无注释。同一份语义内容必然得到同一个哈希。

**谁来判**：`SRC-HASH` 自检项（A2–A5 每阶段跑）复算哈希并与声明值比对。
原先这件事由 C18 顺带做，C18 退役后单独留一个自检项接住，不让这条防线消失。

### 3.2 视图没有公共头

人读视图顶部只有三行 HTML 注释（视图 ID、来源路径、内容哈希），**不是** `artifact` 头：

```markdown
<!-- 人读视图 ART-41 · 由 ART-40 渲染 · 不是版本化产物，不参与判定 -->
<!-- source: 04-design/technical-design-package.yaml -->
<!-- content_hash: sha256:9f2a... -->
```

那行哈希只是给人核对「我看到的是不是最新的」，**不参与任何判定**：改它不会让检查变红。

### 3.3 三条渲染纪律

1. 视图由 `node .cac/lib/verify.mjs --us <US> --render <ART-ID>` 生成，禁止手工编辑正文（改了下次渲染就没了）。
2. 改内容只能改事实源；改完把事实源的 `version` 递增。
3. `01-source/raw.md` 与 `01-source/assets/` **只读**，任何修正都必须重新获取并生成新版本。

## 4. bundle 与版本

引用格式：`requirement_ref: A2-001:v2`、`impact_ref: A3-001:v3`。

### 六条版本纪律

1. bundle 内**所有文件版本相同**——精简后每个 bundle 只有一个文件，这条自动成立。
2. 新版本 = 旧版本 + 1，**不跳号**。
3. 追加新版本前，旧版本必须留在 git 里可查（`sha256` 由 git 历史保证，不覆盖历史）。
4. 被替代的旧版本：`status: SUPERSEDED`（已被新版本替代）或 `status: STALE`（上游变了，本阶段要重算）。**两者不同**：`SUPERSEDED` 是「这版已经不用了」，`STALE` 是「这版要重做但还没做」。
5. `final` 是终态，不可原地修改；要改必须新版本，旧版本保持 `final` 与 `frozen_at`。
6. 视图没有版本号，因此不需要「渲染版本」这一层；重渲染永远不触发下游失效。

### 编号纪律

编号一旦发布**不得复用、不得改义**。新增产物只能追加段号（A1 段 1x、A2 段 2x……），**不得插号**。

## 5. 追溯链

每条需求必须能走完整条链，**任一环断开即为不完整**：

```text
US 原文块 (BLK-003)
  → 规则 (R-004)        [A2: rule.source.reference 指向 BLK]
  → 验收 (AC-004)       [A2: AC.rule_ids 含 R-004]
  → 触点 (IMPACT-007)   [A3: impact.rule_refs 含 R-004]
  → 设计 (DESIGN-002)   [A4: design.impact_refs 含 IMPACT-007]
  → 文件 (RefundService.java)  [A4: file_change.impact_refs 含 IMPACT-007]
  → 检查项结论 (CHK-xx)  [A4/A5: checklist]
```

**断链的处置**：断链不一定是错误（可能本期不做），但**必须有 `note` 说明**。无说明的断链 = 漏覆盖（C11/C17 拦）。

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
2. **A4 不自行计算或声明最终矩阵**。WF2 的确定性适配器基于 A2/A3/A4 事实源机械生成并复算；A5 独立复核语义覆盖是否真实。**Workflow 不补写缺失的设计理由**。
3. **覆盖率不设统一阈值**。`Missing` 有合理理由才可提交 G3 裁决；强行要求 100% 会逼出假覆盖。

**为什么 `Missing` 不自动阻断**：存量系统的很多需求是「本期只改一半」，强行 100% 覆盖会逼出假覆盖。真正该做的是**让缺口可见**，由人在 G3 决定接不接受。

## 7. ART-01 分析基线（唯一锚点 `base_commit`）

人只定 `base_commit`；其余各项都是这个 commit 的内容投影，由 A0 从工作树推导，不向人索取。

```yaml
baseline_id: BASE-001
repository: fincloud-etp/release/10.x@8f3a9c2     # 人定的唯一锚点，必须含 base_commit
knowledge_graph:
  status: unavailable                            # 归档在仓库 docs/ 下；未建则 unavailable
  commit: 8f3a9c2                                # 恒等于 base_commit
  path: docs/
  lag_commits: 0                                 # 同 commit，不存在滞后
platform_context: AGENTS.md#L0,L1@sha256:...       # L0/L1 章节标识与 content_hash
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
worktree:
  path: /abs/path/wt-etp-US-2026-001
  branch: awf/US-2026-001
  base_commit: 8f3a9c2
  head_commit: 8f3a9c2        # 必须等于 base_commit
```

**A0 不替人写内容，也不即席探测运行时通道。** L0/L1 由人维护，A0 不验收它是否填完——文件存在即登记 `content_hash`。`knowledge_graph: unavailable` 与通道 `off` 都是合法状态，不阻断启动。

### 规范库三条硬规则

1. **只有 `ACTIVE` 可被引用**。引用 `DEPRECATED`/`DRAFT` 由 C19 判 FAIL。
2. **`applicable_modules` 必须与本 US 的模块交集非空**才可引用；跨模块引用需在证据里说明理由。
3. **`content_hash` 参与基线一致性**。规范内容变化等同基线变化，触发 `cac-rerun` 的 `checklist` 类型。

## 8. ART-00 工作流清单

```yaml
us_id: US-2026-001
run_mode: final               # draft | final（无默认值）
change_tier: T1
baseline_id: BASE-001
status: A3_RUNNING            # 17 状态
orchestration: WF2_RUNNING    # 架构状态
approvals:
  G1: { status: APPROVED, approver: 张工, decided_at: ..., decisions: [], accepted_gaps: [], prev_approval_hash: sha256:... }
  G2: { status: not_started }
  G3: { status: not_started }
counters: { baseline_rerun_count: 0, impact_rerun_count: 0, revision_round: 0, evidence_retry_count: 0 }
transitions: [{ at, from, to, run_id, reason, operator, checks: [] }]
failed_transitions: []
stale: [{ stage, ref, reason, at, run_id }]
human_edits: [{ file, type, at, field_summary, recheck_gate }]
blocked_reasons: [{ id, type, stage, summary, detail, return_to, needs, owner, created_at, resolution, resolved_by, resolved_at }]
frozen_at: null
```

## 9. 审批记录格式

```yaml
approvals:
  G2:
    status: APPROVED              # not_started | APPROVED | PARTIALLY_APPROVED | REJECTED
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
- `accepted_gaps` 只装 `impact_id`，具体承诺写 `decisions`；**没有 `mitigation` 的 `accepted_gaps` 无效**
- `prev_approval_hash` 是上一条审批记录的哈希；断链即视为记录被改动

## 10. `draft` 与 `final` 的区别

| 项 | `draft` | `final` |
| --- | --- | --- |
| 门禁 | G1/G2/G3 可跳过（记 `not_started` 并在报告标 `DRAFT`） | 全部必须通过 |
| 产物状态 | 全部 `draft` | 全部 `final` + `frozen_at` |
| 基线有效性 | C12 不校验 | 必须满足 |
| 用途 | 内部推演、方案对比 | 开发交接 |
| 交付 | **不得交付**，报告首行必须有 `DRAFT` 横幅 | 可交付 |

**`draft` 不是「随便跑」**：C13/C14/C01/C02/C03/C05 等**与门禁无关的质量规则仍要跑**，因为这些是「产物是否自洽」，不是「人是否批准」。
