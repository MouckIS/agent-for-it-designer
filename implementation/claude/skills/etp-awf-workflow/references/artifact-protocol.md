# 产物协议（Artifact Protocol）

**读者与使用时机**：A1–A5 落盘前、`etp-awf-controller` 做文件与字段校验时、人工修改产物前。它规定「放在哪、叫什么、写哪些字段、什么算一次新版本」。产物路径清单的唯一事实源是 `orchestration-rules.md` §8 指向的 §9.1 表；本文件与之逐行对应。

## 1. 目录结构

```text
docs/awf/
├── portfolio.yaml                     ART-04 批次（多 US 时）
└── <US-ID>/
    ├── 00-workflow/
    │   ├── workflow-manifest.yaml      ART-00 状态、门禁、轮次、失效
    │   ├── analysis-baseline.yaml      ART-01 基线（人工提供）+ 工作树 + 知识层 + 通道
    │   ├── artifact-manifest.yaml      ART-02 版本、sha256、依赖
    │   ├── workflow-report.md          ART-03 执行与人工操作记录
    │   └── omissions.md                ART-49 遗漏清单（quick 必产）
    ├── 01-source/
    │   ├── source-package.yaml         ART-10 原始需求快照与归属
    │   ├── backend-scope.md            ART-11 后端范围说明
    │   ├── raw.md                      原始正文快照（只读）
    │   └── assets/                     图片与附件
    ├── 02-requirement/
    │   ├── requirement-package.yaml    ART-20 结构化需求
    │   ├── requirement-clarification.md ART-21 需求澄清文档
    │   └── decision-log.yaml           ART-22 需求决策
    ├── 03-impact/
    │   ├── impact-package.yaml         ART-30 结构化影响
    │   ├── impact-analysis.md          ART-31 影响分析报告
    │   └── evidence-manifest.yaml      ART-32 证据清单
    ├── 04-design/
    │   ├── technical-design-package.yaml ART-40 结构化设计
    │   ├── technical-design.md           ART-41 正式设计方案
    │   ├── adrs/ADR-<nnn>.md             ART-42 技术决策
    │   ├── design-coverage.yaml          ART-43 覆盖矩阵（A0 计算）
    │   ├── expected-file-changes.yaml    ART-44 预期文件清单
    │   ├── schema/schema.sql             ART-45 可执行 DDL/DML（SQL 即事实）
    │   ├── schema/rollback.sql           ART-45 成对回滚脚本
    │   ├── data-design.md                ART-46 数据设计说明
    │   └── contracts/
    │       ├── api-spec.md               ART-47 接口说明书
    │       └── mq-spec.md                ART-48 MQ 说明书
    └── 05-review/
        ├── review-report.yaml          ART-50 结构化评审
        ├── review-report.md            ART-51 评审报告
        ├── revision-instructions.yaml  ART-52 修订指令
        ├── revision-history/           每轮评审与修订留档
        └── DISPUTE.md                  超轮次争议报告（仅 BLOCKED 时）
```

`04-design/schema/`、`04-design/contracts/`、`00-workflow/omissions.md` 是本次新增的三处结构性变化，A4 与 A0 的输出目录白名单必须包含它们。

## 2. ART 清单与产生者

| 编号 | 名称 | 产生者 | 文件 | 格式 |
| --- | --- | --- | --- | --- |
| ART-00 | Workflow Manifest | A0 | `00-workflow/workflow-manifest.yaml` | YAML |
| ART-01 | Analysis Baseline | 人工提供 + A0 登记 | `00-workflow/analysis-baseline.yaml` | YAML |
| ART-02 | Artifact Manifest | A0 | `00-workflow/artifact-manifest.yaml` | YAML |
| ART-03 | Workflow Report | A0 | `00-workflow/workflow-report.md` | Markdown（追加） |
| ART-04 | Portfolio | 人工 + A0 | `docs/awf/portfolio.yaml` | YAML |
| ART-10 | Source Package | A1 | `01-source/source-package.yaml` | YAML |
| ART-11 | Backend Scope | A1 | `01-source/backend-scope.md` | Markdown（由 ART-10 渲染） |
| ART-20 | Requirement Package | A2 | `02-requirement/requirement-package.yaml` | YAML |
| ART-21 | Requirement Clarification | A2 | `02-requirement/requirement-clarification.md` | Markdown |
| ART-22 | Decision Log | A2 + G1 | `02-requirement/decision-log.yaml` | YAML |
| ART-30 | Impact Package | A3 | `03-impact/impact-package.yaml` | YAML |
| ART-31 | Impact Analysis | A3 | `03-impact/impact-analysis.md` | Markdown |
| ART-32 | Evidence Manifest | A3 | `03-impact/evidence-manifest.yaml` | YAML |
| ART-40 | Technical Design Package | A4 | `04-design/technical-design-package.yaml` | YAML |
| ART-41 | Technical Design | A4 | `04-design/technical-design.md` | Markdown（由 ART-40 渲染） |
| ART-42 | ADR | A4 | `04-design/adrs/ADR-<nnn>.md` | Markdown（每题一文件） |
| ART-43 | Design Coverage | **A0 controller 确定性计算** | `04-design/design-coverage.yaml` | YAML（只读） |
| ART-44 | Expected File Changes | A4 | `04-design/expected-file-changes.yaml` | YAML |
| ART-45 | Data Schema Script | A4 | `04-design/schema/schema.sql` + `rollback.sql`（必要时 `data-fix.sql`） | SQL（无 YAML 事实源） |
| ART-46 | Data Design Spec | A4 | `04-design/data-design.md` | Markdown |
| ART-47 | API Spec | A4 | `04-design/contracts/api-spec.md` | Markdown（无 YAML 事实源） |
| ART-48 | MQ Spec | A4 | `04-design/contracts/mq-spec.md` | Markdown（无 YAML 事实源） |
| ART-49 | Omissions Log | A0（汇总各阶段上报） | `00-workflow/omissions.md` | Markdown |
| ART-50 | Review Report | A5 | `05-review/review-report.yaml` | YAML |
| ART-51 | Review Report (md) | A5 | `05-review/review-report.md` | Markdown（由 ART-50 渲染） |
| ART-52 | Revision Instructions | A5 | `05-review/revision-instructions.yaml` | YAML |

**ART-43 的产生者已变更**：不再由 A4 自述，而是 controller 从 ART-30 的 `impacts[]`、ART-40 的 `designs[].impact_refs`、ART-44 的 `design_refs[]` 计算引用闭包后写出。A4 与 A5 都只能读它；A5 必须自己复算一遍再比对差异。

## 3. Bundle、版本与 ID

- 每个阶段的产物组成一个 bundle，ID 固定为 `A1-001`、`A2-001`、`A3-001`、`A4-001`、`A5-001`。
- 引用一律写成 `A2-001:v2`；bundle 内所有文件的 `version` 必须相同。
- 新版本 = 旧版本 + 1。追加新版本前，`artifact-manifest.yaml` 必须已有旧版本的 sha256 记录。
- 实体 ID 在单个 US 内唯一，编号从 001 开始；批次级 ID 在批次内唯一：

| 前缀 | 含义 | 产生者 |
| --- | --- | --- |
| `USYYYYMMXXXXXX` | 需求 | 输入 |
| `BATCH-NNN` / `CONFLICT-NNN` | US 批次 / 批次内冲突 | A0 |
| `BASE-NNN` / `WT-NNN` / `WF-NNN` | 分析基线 / 工作树 / 工作流实例（`workflow-manifest.yaml` 的 `id`） | 人工提供，A0 登记（`WF` 由 A0 生成） |
| `SRC-NNN` / `BLK-NNN` / `ASSET-NNN` / `GAP-NNN` | 来源 / 内容块 / 附件 / 获取缺口 | A1 |
| `R-NNN` / `AC-NNN` / `OQ-NNN` / `DEC-NNN` / `GLOSS-NNN` | 规则 / 验收标准 / 待澄清问题 / 需求决策 / 术语表条目引用 | A2（`DEC` 由 A2 + G1；`GLOSS` 指向 `docs/knowledge/etp/glossary.md`，只引用不新建） |
| `IMPACT-NNN` / `CONTRACT-NNN` / `EVIDENCE-NNN` | 影响触点 / 契约触点 / 证据 | A3 |
| `ADR-NNN` / `DESIGN-NNN` / `FILE-NNN` / `CHK-NNN` | 技术决策 / 设计项 / 文件变更 / 检查项结论 | A4 |
| `CE-NN` / `AE-NN` / `C-NN` / `S|D|I-NN` | 核心要素 / 模糊要素 / 检查规则 / 检查项 | 只引用，不新建（**两位数**，如 `S01`/`D01`/`I01`） |
| `REVIEW-NNN` / `REV-NNN` / `COND-NNN` | 评审问题 / 修订指令 / 条件 | A5 |
| `IV-NNN` | A5 独立复核的差异发现（`independent_verification.findings[]`） | A5；需回流时另起 `REVIEW-NNN` 进 `issues[]` |

> **ID 只有这一张表**。出现表外前缀视为格式缺陷（八步校验第 2 步 `fail`）。证据一律用 `EVIDENCE-NNN`，`EVD-` 是历史别名，不得在新产物中出现。

## 4. 公共头字段

所有结构化 YAML 首层必须包含：

```yaml
artifact:
  id: A2-001          # bundle id
  type: requirement    # source | requirement | impact | design | review
  version: 1
  generated_by: A2
  generated_at: 2026-12-04T21:00:00+08:00
  baseline_id: BASE-001
  status: DRAFT        # DRAFT | VALID | STALE | INVALIDATED
  mode: iterative      # quick | iterative | final
  dependencies:
    - {artifact_id: A1-001, version: 1}
  skills:
    requirement_fetch: v0.1
    etp-awf-workflow: 2
```

`status` 的四个值语义固定：`DRAFT`（未评审，禁交付；`quick` 下全部产物只能是它）、`VALID`（可交付）、`STALE`（上游变更导致失效）、`INVALIDATED`（结论被否定，必须重做）。三态旧写法 `draft|final|STALE` 读到时映射为 `DRAFT|VALID|STALE` 并告警。

## 5. ART-00 workflow-manifest.yaml

```yaml
id: WF-001
us_id: US-2026-011
verify_mode: iterative        # quick | iterative | final（必填，只能升级）
portfolio_id: null            # 批次模式必填 BATCH-001
status: WAITING_G1
current_stage: A2
baseline_id: BASE-001
review_rounds: 0
frozen_at: null
mode_upgrades: []             # [{from, to, at, by, reason}]
artifacts:
  A1: {bundle_id: A1-001, version: 1, status: VALID}
  A2: {bundle_id: A2-001, version: 1, status: DRAFT}
approvals:
  G1: {status: not_started, mode: null, elements_reviewed: []}
  G2: {status: not_started, mode: null, elements_reviewed: []}
  G3: {status: not_started, mode: null, elements_reviewed: []}
stale: []                     # [{stage, ref, reason, at}]
human_edits: []               # [{stage, file, type, at, recheck_gate}]
blocked_reasons: []
counters: {revision_round: 0, baseline_rerun: 0, g1_rejection: 0, g2_rejection: 0, g3_rejection: 0}
```

审批记录字段：`status ∈ APPROVED | PARTIALLY_APPROVED | REJECTED | NOT_STARTED | AUTO_SKIPPED`（`AUTO_SKIPPED` 仅 `quick`），另含 `mode`、`approver`、`decided_at`、`notes`、`elements_reviewed[]`、`decisions`、`accepted_gaps`、`rejected_to`。

## 6. ART-01 analysis-baseline.yaml

```yaml
baseline:
  id: BASE-001
  us_id: US-2026-011
  provided_by: 张工
  provided_at: 2026-12-04T09:00:00+08:00
  repository:
    name: fincloud-etp
    remote: git@git.company.com/fincloud/etp.git
    base_branch: release/10.x
    base_commit: 8f3a9c2
  worktree:
    path: /home/dev/wt/etp-wt-US-2026-011
    branch: awf/US-2026-011
    base_commit: 8f3a9c2
    head_commit: 8f3a9c2        # 必须 == repository.base_commit，否则阻断
    created_at: 2026-12-04T09:05:00+08:00
    created_by: etp-awf-start
    ide_opened: false           # A3 首次 L1 检索成功并完成 ide_open_project 后置真
  knowledge_graph:
    provider: mcp
    version: graph-20261204-001
    commit: 8f3a9c2
    lag_policy: 允许落后一个发布窗口
  platform_context:
    l0: {path: AGENTS.md, section: 财经云系统架构, content_hash: "sha256:..."}
    l1: {path: AGENTS.md, section: ETP 关联交易, content_hash: "sha256:..."}
    l2: [{module: etp-declaration, path: docs/knowledge/modules/etp-declaration.md, content_hash: "sha256:..."}]
  platform_capabilities:
    catalog: .claude/skills/etp-platform-capability/references/capability-index.md
    version: v1.2
    content_hash: "sha256:..."
    capabilities_used: [HIS-MQ-01, HIS-CACHE-03]
  documentation: {version: docs-20261201-001, sources: [docs/knowledge/etp, docs/knowledge/modules]}
  skills:
    etp-awf-workflow: 2
    etp-code-graph-query: 3
    etp-platform-capability: 1
    etp-runtime-evidence: 1
    etp-data-schema-design: 1
    etp-api-mq-design: 1
    etp-legacy-saas-analysis: 1
    etp-design-doc-writing: 2
    etp-design-review: 2
    etp-project-checklist: 1
    etp-requirement-fetch: 1
  runtime_channels:
    R1_dbx: {available: true, connections: [etp_dev_readonly]}
    R2_debugger: {available: true, project: etp-wt-US-2026-011}
    R3_platform: {available: false, reason: 配置中心查询入口未登记}
    R4_observability: {available: true, entry: docs/knowledge/observability.md}
  capabilities: {git_history: true, ide_index: true}
```

规则：

- 基线由人工提供，A0 只校验与登记，不得自行取当前 HEAD 或切换图谱版本。
- 硬判定（C12）：`worktree.head_commit == repository.base_commit` 且工作树路径在 `git worktree list` 可见；`knowledge_graph.commit` 等于 `base_commit` 或在 `lag_policy` 内；被引用的 `documentation`/`skills`/`platform_capabilities` 全为 ACTIVE 且 `content_hash` 与磁盘一致；无 `reference_unverified` 证据。任一不满足 → 不得进入 A1（`quick` 也一样）。
- `runtime_channels` 四项必须显式声明 `available`；`available: false` 时 `reason` 必填。未启用的通道必须写 `evidence_gap`，不得默认「无影响」。
- `platform_context.l0/l1` 缺失 → 停在 `CREATED`（A1 的范围判断本身依赖它）。

## 7. ART-02 artifact-manifest.yaml

```yaml
artifacts:
  - bundle_id: A2-001
    stage: A2
    version: 1
    status: DRAFT              # DRAFT | VALID | STALE | INVALIDATED
    files:
      - {path: 02-requirement/requirement-package.yaml, sha256: "..."}
      - {path: 02-requirement/requirement-clarification.md, sha256: "..."}
    dependencies: [{artifact_id: A1-001, version: 1}]
    review_status: pending
```

## 8. ART-04 portfolio.yaml（多 US 批次）

```yaml
batch_id: BATCH-001
created_at: 2026-12-04T09:00:00+08:00
verify_mode: iterative        # 批次级缺省，单个 US 可升级不可降级
parallel_limit: 3
us_list:
  - us_id: US-2026-011
    title: 关联交易申报表新增同期资料校验
    worktree: {path: ../etp-wt-US-2026-011, branch: awf/US-2026-011, base_commit: 8f3a9c2}
    depends_on: []
    conflicts_with: [US-2026-013]
    priority: 1
    status: A3_RUNNING
  - us_id: US-2026-013
    title: 关联方信息批量导入
    worktree: {path: ../etp-wt-US-2026-013, branch: awf/US-2026-013, base_commit: 8f3a9c2}
    depends_on: []
    conflicts_with: [US-2026-011]
    priority: 2
    status: CREATED
conflict_registry:
  - conflict_id: CONFLICT-001
    us_pair: [US-2026-011, US-2026-013]
    overlap_type: table          # table | api | mq | file | config | permission | tenant_rule | report_schema
    overlap_key: ETP_RELATED_PARTY
    resolution: serial           # serial | merge_gate | ignore
    decided_by: 张工
    decided_at: 2026-12-04T10:00:00+08:00
    status: open                 # open | closed
resource_limits:
  ide_windows: 2
  dbx_connections: [etp_dev_readonly]
  max_concurrent_runtime_queries: 4
```

字段约束：

- `overlap_type` 取 `table | api | mq | file | config | permission | tenant_rule | report_schema`。ETP 的真实冲突多发生在「同一张表 / 同一份报文」而非「同一个文件」，所以比旧的 `file_claims` 更细。
- `resolution`：`serial` = 两个 US 不得同时进入 A4；`merge_gate` = 允许并行分析，但 G2 必须合并评审；`ignore` = 已确认无实质重叠，需 `decided_by`。
- `resource_limits` 是真实瓶颈登记，批次调度器据此限流（IntelliJ 每工作树一窗口、`dbx` 连接数、模型并发配额）。
- 未登记的重叠由 A3 输出 `CONFLICT-NNN` 回写；A3 不得自行改排程。
- 批次完成条件：每个 US 各自达 DoD，且 `conflict_registry` 全部 `status: closed`。

## 9. ART-10 source-package.yaml

必备字段：

| 字段 | 约束 |
| --- | --- |
| `source` | `platform`、`url`、`fetched_at`、`platform_updated_at`、`content_hash` 均非空 |
| `snapshot.ref` | 指向 `01-source/raw.md`，文件存在 |
| `snapshot.assets[]` | 每个附件/图片含 `id/path/type/parse_status`；图片（`type=image`）为多模态识读卡，另需 `original_name/kind/text/description/backend_signals[]/related_blocks[]/confidence`，非 `parsed` 时 `missing_parts` 非空；非图片附件（`pdf`/`doc`/`sheet`/`zip`）只需 `id/path/original_name/type/parse_status` 与 `text` 或失败原因 |
| `blocks[]` | 每块含 `id/title/location/scope/reason`；`scope ∈ backend/shared/frontend/out_of_scope/unknown` |
| `excluded[]` | `frontend` 与 `out_of_scope` 块必须在此给出理由 |
| `links[]` | `url/status/summary`；不可访问时 `status=failed` |
| `gaps[]` | `id/block_id/type/impact/action`，`impact` 说明是否影响后端范围判断 |
| `backend_scope` | `block_ids[]` 与计数 |
| `boundary_notes[]` | 跨子产品边界说明；与 ART-20 的 `boundary_notes` 必须一致 |

```yaml
requirement_source:
  id: A1-001
  version: 1
  us_id: US-2026-011
  baseline_id: BASE-001
  platform_context_ref:
    l0: {path: AGENTS.md, section: 财经云系统架构, content_hash: "sha256:..."}
    l1: {path: AGENTS.md, section: ETP 关联交易, content_hash: "sha256:..."}
  source: {platform: internal-requirement-platform, url: "https://...", fetched_at: 2026-12-04T09:10:00+08:00, platform_updated_at: 2026-12-02T09:30:00+08:00, content_hash: "sha256:9f2c..."}
  snapshot:
    ref: 01-source/raw.md
    assets:
      - id: ASSET-001
        path: 01-source/assets/image-01-sync-doc.png
        original_name: 同期资料校验弹窗.png
        type: image
        kind: prototype
        parse_status: parsed
        confidence: high
        text: |-
          是否需同期资料：是 / 否
          [保存] [取消]
        description: 同期资料开关弹窗；无状态分支标注。
        backend_signals: [字段 syncDocRequired, 枚举 Y/N, POST /api/related-party/save]
        related_blocks: [BLK-001]
  blocks:
    - {id: BLK-001, title: 同期资料校验规则, location: "2.3", scope: backend, reason: 描述申报前校验逻辑}
    - {id: BLK-002, title: 弹窗交互, location: "3.1", scope: frontend, reason: 页面组件与交互态}
  excluded:
    - {block_id: BLK-002, scope: frontend, reason: 前端负责，仅作背景}
  gaps:
    - {id: GAP-001, block_id: BLK-008, type: image_partial, impact: 影响：驳回分支规则无法确认，影响后端范围判断, action: 人工补充完整截图或状态机文档}
  boundary_notes:
    - {topic: 申报表样归口, note: 表样由相邻子产品维护，本 US 只读取}
  backend_scope: {block_ids: [BLK-001], total_blocks: 24, backend_blocks: 15}
```

## 10. ART-11 backend-scope.md

由 ART-10 渲染，章节固定：

1. 需求来源
2. 快照信息（来源、时间、哈希）
3. 内容结构与归属总览
4. 后端范围清单
5. 共用约定（接口/字段/错误码）
6. **子产品边界**（与 L0/L1 的 ETP 边界对照，跨子产品部分单列）
7. 前端范围（仅背景）
8. 剔除项与理由
9. 外部参考资料摘要
10. 附件与图片解析结果
11. 获取缺口与处理建议

## 11. ART-20 requirement-package.yaml

必备字段：

| 字段 | 约束 |
| --- | --- |
| `requirement.id/version/us_id/baseline_id` | 与 bundle 一致 |
| `requirement.source_ref` | 指向 `A1-001:vN` |
| `summary` | 非空，来自后端范围内的原文，不得加入推断 |
| `scope.in_scope[] / out_of_scope[]` | 至少各 1 条，out 可为「无」并说明 |
| `boundary_notes[]` | 与 ART-10 一致的跨子产品边界说明 |
| `roles[]` | 非空 |
| `rules[]` | ≥1，字段见下 |
| `acceptance_criteria[]` | 每条非 rejected 规则至少 1 条 AC |
| `open_questions[]` | 含 `blocking` 与 `target_gate` |
| `risks[]` | 含 `severity` |
| `baseline_behavior[]` | 现存行为，不得混入 `rules[]` |
| `conflicts[]` | US 与规范/历史决策冲突 |
| `scope_errors[]` | 与 ART-11 归属不一致的块，需退回 A1 |
| `input_gaps_handled[]` | ART-10 每个 gap 的处理结论 |

规则字段：

```yaml
- id: R-001
  description: 关联交易金额超过阈值时必须要求同期资料
  source: {type: explicit, reference: US-2026-011#2.3}
  confidence: high            # high | medium | low
  behavior_change: true       # true | false | unknown
  confirmation_required: false
  decision_status: confirmed  # confirmed | pending | rejected | assumption
  category: functional        # functional|data|api|permission|tenant|billing|non_functional|compatibility
  risk: MEDIUM
  source_block: BLK-001
```

`source.type` 只能是：`explicit`（US 原文）、`specification`（现行规范）、`existing`（代码现状，仅用于 `baseline_behavior`）、`inferred`（推断）、`unknown`（无法确认）、`human`（人工确认后）。

AC 字段：`id, rule_ids[], preconditions, steps, expected, role_scope?, tenant_scope?`。

## 12. ART-22 decision-log.yaml

```yaml
decisions:
  - id: DEC-001
    question: 同期资料校验是否阻断申报提交
    source: R-002
    options: [阻断提交, 仅提示但不阻断, 按租户配置决定]
    recommended_option: 仅提示但不阻断
    status: pending            # pending | decided | deferred | rejected
    decided_by: null
    decision: null
    decided_at: null
deferred: []                   # iterative 专用：[{dec_id, reason, target_gate: G3}]
```

## 13. ART-30 impact-package.yaml

```yaml
impact_analysis:
  id: A3-001
  version: 1
  baseline_id: BASE-001
  requirement_ref: A2-001:v2
  summary: {mandatory_changes: 3, potential_changes: 2, high_risks: 1, risk: HIGH}
  platform_context_ref:
    l0: {path: AGENTS.md, section: 财经云系统架构, content_hash: "sha256:..."}
    l1: {path: AGENTS.md, section: ETP 关联交易, content_hash: "sha256:..."}
    l2: [{module: etp-declaration, path: docs/knowledge/modules/etp-declaration.md, content_hash: "sha256:..."}]
    capabilities_used: [HIS-MQ-01]
  impacts:
    - id: IMPACT-001
      rule_refs: [R-001]
      acceptance_refs: [AC-001]
      target: {module: etp-declaration, file: etp-declaration/.../DeclarationService.java, symbol: DeclarationService.check, line: 120}
      impact_type: mandatory   # mandatory | potential | read_only
      evidence:
        - {type: ide_index, reference: "ide:com.etp.DeclarationService#check@etp-declaration/.../DeclarationService.java:120", relation: reference, confidence: high}
        - {type: static_analysis, reference: "etp-declaration/.../DeclarationService.java:120", confidence: high}
      affected_features: [关联交易申报]
      risk: HIGH               # BLOCKER|HIGH|MEDIUM|LOW|INFO
      risk_rule_hits: [HIGH-①] # 模型只能提命中项，等级由 controller 取最高
      reason: 需要调整申报前校验逻辑
      constraints: [保持原有无同期资料的申报行为]
      status: confirmed        # confirmed | pending | unconfirmed
      evidence_gap: null
      retrieval_mode: ide_index  # ide_index | graph | graph_export | static
  data_touchpoints:
    - {table: ETP_RELATED_PARTY, fields: [sync_doc_required], access: write, declared_period_locked: true, ref: IMPACT-001}
  contract_touchpoints:
    - {kind: api, key: POST /api/related-party/save, direction: in, external: false, version: v1, known_consumers: [etp-web], ref: IMPACT-001}
  platform_capability_usage:
    - {capability_id: HIS-MQ-01, entry_point: "com.his.mq.HisTransactionProducer#sendInTransaction", used_by: IMPACT-001, follows_wrapper: true}
  retrieval_stats: {ide_index: 42, graph: 11, static: 8, dbx: 3, logpoint: 1, degraded: [], budget: {ide_index_max: 60, graph_max: 20, dbx_max: 10, logpoint_max: 5}}
  in_flight_conflicts: []      # 批次外分支冲突
  cross_us_conflicts: []       # [{other_us, overlap_type, overlap_key, handled}]
  runtime_evidence_requests: []
  evidence_gaps: []
  open_confirmations: []       # needs_runtime_confirm 且未关闭
  checklist: {skill_version: v1, results: []}
```

证据类型固定为九型：`ide_index`、`graph_proven`、`static_analysis`、`runtime_proven`、`configuration_proven`、`git_history`、`heuristic`、`needs_runtime_confirm`、`evidence_gap`（详见 §18）。

## 14. ART-32 evidence-manifest.yaml

```yaml
evidence_manifest:
  id: A3-001
  baseline_id: BASE-001
  items:
    - id: EVIDENCE-001
      type: graph_proven
      source: graph-node-001
      relation: calls
      target: RefundRepository.save
      description: DeclarationService 调用 DeclarationRepository
      impact_refs: [IMPACT-001]
      confidence: high
    - id: EVIDENCE-002
      type: ide_index
      source: "ide:com.etp.DeclarationService#check@etp-declaration/.../DeclarationService.java:120"
      relation: reference
      description: 符号 check 有 5 处引用
      impact_refs: [IMPACT-001]
      confidence: high
  channels:
    - {channel: R1_dbx, used: true, connection: etp_dev_readonly, item_refs: [EVIDENCE-003]}
    - {channel: R3_platform, used: false, reason: 配置中心查询入口未登记}
```

## 15. ART-40 technical-design-package.yaml

```yaml
technical_design:
  id: A4-001
  version: 1
  baseline_id: BASE-001
  requirement_ref: A2-001:v2
  impact_ref: A3-001:v2
  platform_context_ref:
    l0: {path: AGENTS.md, section: 财经云系统架构, content_hash: "sha256:..."}
    l1: {path: AGENTS.md, section: ETP 关联交易, content_hash: "sha256:..."}
  decisions: [ADR-001]
  designs:
    - id: DESIGN-001
      impact_refs: [IMPACT-001]
      description: 在申报前校验中增加同期资料判断
      status: proposed
      rules: [R-001]
      approach: 扩展现有校验链
  file_changes:
    - {path: etp-declaration/.../DeclarationService.java, operation: modify, impact_refs: [IMPACT-001], design_refs: [DESIGN-001], reason: 增加校验, touches_platform_wrapper: false}
  migration:
    required: true
    steps: [加列, 回填默认值, 加索引]
    order: [1, 2, 3]
    rollback: 04-design/schema/rollback.sql
  compatibility:
    required: true
    strategy: 保持原有无同期资料申报行为
    contracts: [{kind: api, key: POST /api/related-party/save, compatibility: backward, version: v1}]
    legacy_behavior: []
    deviations: []                # framework_deviations[]
  data_design:
    schema_script: 04-design/schema/schema.sql
    spec: 04-design/data-design.md
    tables_touched: [ETP_RELATED_PARTY]
  contract_design:
    api_spec: 04-design/contracts/api-spec.md
    mq_spec: null                  # 无 MQ 变更时 null 并在 notes 说明
  observability: {logging: required, metrics: required, tracing: existing, audit: required, gray: 按租户+申报周期}
  rollback: {strategy: 回退应用版本, data_rollback: 04-design/schema/rollback.sql, release_order: [1, 2], gray_strategy: 按租户灰度}
  check_results:
    - {id: C05, result: pass, evidence: "DESIGN-001..003 覆盖全部 mandatory"}
    - {id: D03, result: pass, evidence: "04-design/data-design.md#tenant"}
    - {id: I02, result: pass, evidence: "权限点 etp:related-party:save 已在权限清单"}
    - {id: S03, result: not_applicable, reason: 不涉及金额计算}
  cross_us:
    depends_on: []
    conflicts_with: []
  skill_versions: {etp-awf-workflow: 2, etp-data-schema-design: 1, etp-api-mq-design: 1}
  test_plan: []
```

`operation` ∈ `add|modify|delete`；`migration.required=false` 时 `reason` 必填；`check_results[]` 必须覆盖适用于 A4 的全部 C 规则与 S/D/I 检查项，`result ∈ pass|fail|not_applicable`。

## 16. ART-42 / ART-43 / ART-44

- ADR 每个文件一条：`id, title, status, context[], options[]（≥2，含 selected 与 reason）、consequences[], references[]（必须含 IMPACT/DESIGN/R）。`
- ART-43 覆盖矩阵由 controller 计算，A4/A5 只读。每行：`{ref_id, ref_type: R|AC|IMPACT, design_id, section, status: Covered|Partial|Missing, note}`，文件头写 `computed_by: A0`、`source_artifacts: [A3-001:v2, A4-001:v1, A4-044:v1]`。
- ART-44 文件清单每行：`{path, operation, impact_refs[], design_refs[], reason, verified, touches_platform_wrapper}`，`verified` 表示该路径在基线仓库中是否存在。

## 17. ART-45–49（新增产物）

| 产物 | 硬要求 | 由谁校验 |
| --- | --- | --- |
| ART-45 `schema/schema.sql` | 可直接执行：语句顺序可执行、每条带注释（改了什么、为什么）、建表/变更/索引/初始数据分离、库名与 schema 用占位符并在 ART-46 声明、无伪代码与「根据实际情况补充」 | C20（与 ART-40 一致、有 rollback）、D08/D09、A5 + DBA |
| ART-45 `schema/rollback.sql` | 与 `schema.sql` 成对；若确实不可回滚，必须在 ART-46 写显式声明与人工预案 | D09、C20 |
| ART-46 `data-design.md` | 表清单（新增/变更/不变但受影响）、字段级说明、索引与容量评估、迁移与回滚、数据兼容、租户与主体维度、审计字段、性能影响 | D01–D12、A5 + G3 |
| ART-47 `contracts/api-spec.md` | 接口清单 + 每接口 URL/方法/鉴权/请求响应字段表/错误码表/幂等与超时/限流/兼容策略/变更影响 | I01–I12（I11 判「能否直接联调」） |
| ART-48 `contracts/mq-spec.md` | Topic 清单（含环境映射）、消息体字段表（含版本）、分区键与顺序保证、生产时机与事务边界、消费幂等、重试死信、消费组清单（含跨仓库）、灰度回滚、监控指标 | I01–I12、A5 |
| ART-49 `00-workflow/omissions.md` | `quick` 必产；每条未闭合的 CE/AE 必须有 `reason`、`impact_if_wrong`、`suggested_owner`；页首标 `RISK_UNREVIEWED` 或 `HIGH_RISK_UNREVIEWED` | C18 |

ART-49 的行格式（A0 汇总，条目来源为 A1–A5 上报的缺口）：

```markdown
| 要素 | 阶段 | 说明 | reason | impact_if_wrong | suggested_owner |
| --- | --- | --- | --- | --- | --- |
| CE-04 | A4 | POST /api/related-party/save 契约变更未做兼容策略 | verify_mode=quick 未评审契约策略 | 旧版消费方解析失败 | 张工（接口 owner） |
```

## 18. 证据类型与写法

九型 + `evidence_gap`，写法固定（A3/A5 产物中的 `evidence[].type` 只能取其中之一）：

| 类型 | 写法 | 适用 | 谁产生 |
| --- | --- | --- | --- |
| `ide_index` | `ide:<symbol 全名>@<path>:<line>` + `relation ∈ reference|implementation|call|override` | 语义级引用、实现集合、调用链、继承关系 | A3/A4/A5 |
| `graph_proven` | `graph:<node-id>` + 关系 + target | 图谱确认的跨模块关系 | A3/A5 |
| `static_analysis` | `<path>:<line>` | 代码可见事实（配置、SQL、注解、字面量） | A3/A4/A5 |
| `configuration_proven` | `<config-path>#<key>` | 配置项与默认值 | A3/A4 |
| `git_history` | `git:<commit>` + 文件 | 历史依据 | A3/A4 |
| `runtime_proven` | `runtime:<channel>/<id>` | 运行时事实（R1–R4 四通道） | A3/A5 |
| `heuristic` | 说明推断链 | 无法直接验证 | 任意，**不得单独支撑 HIGH 及以上风险** |
| `needs_runtime_confirm` | 说明缺什么数据 | 动态/反射/租户差异 | 任意 |
| `evidence_gap` | 说明「缺什么、为什么缺、建议谁补」 | 无法获取 | 任意，必带风险影响 |
| `reference_unverified` | 由 controller 附加，标明哪条引用核对失败 | 行号不存在、图谱节点不在基线、`runtime id` 不可解析 | A0 controller |

`runtime_proven` 的四种通道写法：

- R1 数据库只读：`runtime:dbx/<connection>/<sql_hash>@<rowcount>` + 脱敏结果摘要。
- R2 JVM 实值：`runtime:logpoint/<类#方法>:<行>@<时间戳>` + 命中栈摘要。
- R3 中间件平台：`runtime:platform/<capability_id>/<key>@<read_at>`。
- R4 可观测：`runtime:trace/<trace_id>` 或 `runtime:sql-audit/<id>`。

**检索阶梯必须可登记**：L1 `intellij-index` → L2 知识图谱 → L3 静态降级，三级都要能在产物里写 `retrieval_mode ∈ ide_index|graph|graph_export|static`。凡「找引用/找实现/找调用链/找定义」四类问题未调用 L1 直接给 grep 结果，该证据视为未证据化（检索违规）；降级必须同时写 `degraded[]`、`reason`、`impact_on_confidence`，缺任一项 C15 判 `fail`。

## 19. ART-50 / ART-52

评审结论只能取 `PASS`、`CONDITIONAL_PASS`、`FAIL`。每个问题：

```yaml
- id: REVIEW-001
  category: contract            # requirement|impact|design|data|contract|compatibility|saas|release|complexity|observability|checklist|cross_us
  description: 未说明旧版消费方如何解析新增字段
  references: [R-001, IMPACT-001, DESIGN-001]
  evidence: ["etp-declaration/.../DeclarationService.java:118"]
  violated_rule: I04
  recommendation: 补充双读与迁移窗口
  return_to: A4
  status: open                 # open | closed | accepted
  blocking: true
  check: C07
```

修订指令：`{id: REV-001, review_id: A5-001, target_agent: A4, round: 1, issues[{review_id, target_section, instruction, required_evidence[], expected_output[]}], invalidated_artifacts[], preserved_artifacts[]}`。

### 19.1 ART-50 review-report.yaml（根结构）

```yaml
review:
  id: A5-001
  version: 1
  requirement_ref: A2-001:v2
  impact_ref: A3-001:v2
  design_ref: A4-001:v1
  conclusion: PASS             # PASS | CONDITIONAL_PASS | FAIL
  layers:                      # 八层审查，每层必须给结论
    L1_requirement_coverage: pass
    L2_impact_coverage: pass
    L3_evidence_recheck: pass
    L4_design_correctness: pass
    L5_data_design: pass
    L6_contract: pass
    L7_saas: pass
    L8_overdesign: pass
  blocking_issues: []
  suggestions: []
  conditions: [{id: COND-001, description: 高风险证据缺口需确认, status: open, closed_at: null}]
  coverage: {requirement_coverage: complete, impact_coverage: complete, design_coverage: complete, recomputed: true}
  checklist: {skill_version: v1, total: 42, executed: 42, failed_items: []}
  independent_verification:
    budget: {l1_required: 10, l2_required: 3, r1_required: 1, r2_required: 1}  # 本模式声明的下限
    actual: {l1: 14, l2: 4, r1: 1, r2: 1}                                       # 实际次数，逐级不得低于 budget
    queries:                                                                    # 逐条检索记录（数组，不是计数）
      - {level: L1, tool: ide_find_references, term: "<检索词>", result_count: 5, note: ""}
    findings:                                                                   # 独立复核发现的差异，IV-NNN
      - {id: IV-001, target: IMPACT-001, method: ide_find_references, result: 一致, detail: 5 个引用方，A3 列了 5 个, evidence: []}
      - {id: IV-002, target: IMPACT-007, method: ide_call_hierarchy, result: 缺失, detail: A3 漏了 2 个跨模块调用, evidence: [".../DeclarationService.java:118"]}
    missed_impacts: [IMPACT-007]
    degraded: [{level: L2, reason: 图谱不可用, impact_on_confidence: ""}]
    saas: {passed: true, items: []}
  cross_us: {checked: true, conflicts: []}
  round: 1
```

`independent_verification` 是硬性字段：没有这些数字，「独立复核」就会退化成一句话，C15 判 `fail`。

**字段纪律**（A5 代理、`etp-awf-review`、controller 三处必须一致，不得各写一套）：

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `budget` | 对象 | 本模式的检索下限（`iterative` 与 `final` 相同；`T1` 的 A5 配额减半见 `change_tier` 表） |
| `actual` | 对象 | 实际执行次数；任一级低于 `budget` 即 C15 `fail` |
| `queries` | **数组** | 每条含 `level` / `tool` / `term` / `result_count`；「做了独立复核」这句话不算证据 |
| `findings` | 数组 | 每条 `{id: IV-NNN, target, method, result, detail, evidence[]}`；差异需转成评审问题时另起 `REVIEW-NNN` 进 `issues[]` |
| `degraded` | 数组 | 通道不可用的降级登记，三项（`level` / `reason` / `impact_on_confidence`）必须齐备（C15） |

## 20. 双产物与人工修改

- Markdown 只能由 YAML 渲染，标题层级与章节名必须与模板一致；共享 `artifact_id` 与 `version`；C13/C09 校验一致性。
- 修改 YAML 后必须同步重渲染 Markdown，并更新 sha256；两者版本号必须相同。
- **双产物规则的例外**：ART-45（`.sql`）、ART-47/48（`.md`）、ART-49（`.md`）**没有 YAML 事实源**。SQL 本身就是事实；ART-47/48 的接口/topic 清单必须与 ART-40 `contracts[]` 一致，由 **C20** 校验（清单不一致即失败）；ART-46 是 ART-45 的说明，二者不一致时以 SQL 为准并回改 ART-46。
- 人工修改检测：比对 `artifact-manifest.yaml` 的 sha256 与当前文件；不一致即视为人工修改。
- 原始需求快照（`01-source/raw.md` 与 assets）只读，人工不得直接改写；需要修正必须重新获取或补充材料并生成新版本。
- 人工修改分类与处理：

| 修改位置 | 类型 | 处理 |
| --- | --- | --- |
| 内容块归属/剔除项 | 获取语义 | 新版本 + 重跑 A1→A5 + 重验 G1/G2/G3 |
| 规则/范围/AC | 需求语义 | 新版本 + 重跑 A2→A5 + 重验 G1/G2/G3 |
| 影响触点/证据 | 影响语义 | 新版本 + 重跑 A3→A5 + 重验 G2/G3 |
| `data_touchpoints`/`contract_touchpoints` | 影响语义 | 新版本 + 重跑 ART-45/46 或 ART-47/48 + A4/A5 + 重验 G3 |
| 设计/ADR/文件清单 | 设计语义 | 新版本 + 重跑 A4/A5 + 重验 G3 |
| `schema.sql` | 设计语义 | 新版本 + 重跑 ART-46 与 A5 + 重验 G3 |
| ART-47/48 | 设计语义 | 新版本 + 重跑 A5 + 重验 G3 |
| 评审结论/问题 | 评审语义 | 新版本 + 重跑 A5 + 重验 G3 |
| 仅措辞 | 文本 | 记录并重渲染，不重跑 |

- 人工修改必须在 `workflow-manifest.yaml.human_edits` 留痕；关键修改后未重新确认的，C10 判 FAIL。

## 21. STALE 与冻结

- 上游产物新版本导致下游依赖失效时，下游 `status` 置 `STALE`，`stale[]` 记录原因与时间。
- STALE 产物不得用于 G3，不得标记 `VALID`/冻结。
- **知识层与通道变化也触发失效**（映射见 `orchestration-rules.md` §4）：L0/L1/L2 或 capability catalog 的 `content_hash` 变化 → 引用该知识的产物 `STALE`，重跑对应阶段与门禁；`runtime_channels` 由不可用变可用 → ART-32 与 ART-40 `open_confirmations` `STALE`，重跑 A3/A4/A5 与 G3。
- G3 通过后，全部 bundle 置 `VALID`（`final` 模式另记 `frozen_at`）；之后任何修改都必须产生新版本并重新走门禁。
- `quick` 产物永远停在 `DRAFT`，不存在冻结动作；它们的「完成」是 `COMPLETED_AUTO`。

## 22. 交付判定

交付包合格需同时满足：目录与文件名齐全（含 `schema/`、`contracts/`、`omissions.md` 三处新结构）、必填字段非空、引用闭合、版本与 sha256 一致、无 STALE、A5 无 open 阻断项、检查项（S/D/I）全部有结论、C01–C24 中适用于本模式的规则全通过、G1/G2/G3 记录完整（`AUTO_SKIPPED` 不算记录）、文档无 `DRAFT` 标记；批次模式下 ART-04 `conflict_registry` 全部 `closed`。
