# ART-30 模板（A3 影响分析 · V6）

> ART-30 是 A3 唯一的事实源：触点、证据、缺口、冲突、变更语义单、业务功能字典与映射、业务影响、外部 actor 台账、数据契约、接口↔表映射边、未建模影响源、owner 汇总都在这个文件里。
> ART-31（影响分析视图）由适配器 `--render ART-31` 生成，**不手工写**。

## ART-30 · `03-impact/impact-package.yaml`

```yaml
artifact:
  id: ART-30
  bundle_id: A3-001
  type: impact-package
  version: 1
  baseline_id: BASE-US-2026-001-01
  status: draft
  content_hash: sha256:...

baseline_id: BASE-US-2026-001-01
requirement_ref: A2-002:v2
acceptance_ref: A2-002:v2
baseline_ref: BASE-US-2026-001-01

# ── 0. 变更语义单（入口 A 平台事件 / 入口 B 人工语义单，双入口缺一不可） ──
change_semantics:
  entry: B                        # A（平台事件：DDL / 契约 diff / 配置）| B（人工语义单）
  entity: order_main.amount
  interface: GET /api/order/detail
  before: "下单时写入快照，精度 2 位，实时读"
  after: "按明细实时汇总，精度 4 位，200ms 缓存"
  unchanged: [字段名, 类型BigDecimal, 接口路径, 表结构]
  dimension_prejudge:             # 六维度预判；与 A3 裁决不一致时必须解释差异
    value_domain: true
    precision: true
    timing: false
    historical_data: true
    performance: true
    idempotency: false
  source_ref: OQ-007              # 来自 G1 答复时必须回指

# ── 1. 业务功能字典（人维护，A3 只读引用）与接口→功能映射 ──
biz_functions:
  - id: BIZ-0012
    name: "订单退款"
    aliases: [退款申请, 退货退款]
    domain: trade
    owner: 张工
    actors: [财务, 客服, 消费者]
    importance: high              # 由人给，A3 不得自评
    change_frequency: high        # 由人给，A3 不得自评
    modeled: true
    knowledge_source: contract_registry

entry_points:
  - id: ENTRY-003
    rule_refs: [R-004]
    biz_function_ref: BIZ-0012
    kind: rest                    # rest | dubbo | job | mq | ui_action
    reference: "file:src/main/java/com/xxx/CsRefundController.java:31"
    evidence_type: static_analysis
    confidence: high

# ── 2. 触点（两层：target 代码坐标 + owner/business/external 影响面） ──
impacts:
  - id: IMPACT-007
    rule_refs: [R-004]
    acceptance_refs: [AC-004]
    dimensions: [D2, D3]          # 报出它的维度（整合者填）
    horizontal_kinds: [db]        # 属哪些横向类别（db/cache/mq/api/permission/tenant/external）；无则 []
    target:
      module: refund
      file: src/main/java/com/xxx/RefundService.java
      symbol: applyRefund
      line: 142
    impact_type: mandatory        # mandatory | potential | read_only
    evidence:
      - type: static_analysis
        reference: "file:src/main/java/com/xxx/RefundService.java:142"
        confidence: high
        # contract_declared 时必填 registry_id 与 verified；且不能单独支撑 mandatory
    affected_features: [退款申请, 余额校验]
    owner: 张工                    # 必填：影响分析的终点是「通知到人」
    owner_team: trade-team
    business:
      biz_function_refs: [BIZ-0012]   # 必填（引用人给的功能字典）
      knowledge_source: contract_registry  # business_graph | l0_l1 | code_entry_mapping | contract_registry | project_skill | unavailable
      entry_points: [ENTRY-003]
      confidence: medium
    external_refs: [EXT-001, EXT-004]
    data_contract_refs: [DC-002]
    sensitivity:                  # mandatory 触点不得为 null（C21）
      value_domain: true
      precision: true
      timing: false
      historical_data: true
      performance: true
      idempotency: true
      verdict: sensitive          # sensitive | insensitive | unknown
      insensitive_reason:         # 每个 false 的维度必须有理由
        timing: "该消费方每次调用都实时查库，未走缓存"
      reason: "精度 2→4 位，参与对账"
    reason: "现有实现不校验余额，需求要求校验"
    constraints: [ "退款流程已在生产运行 3 年，不得改变成功路径的行为" ]
    risk: HIGH                    # 由整合者按 RSK 算出，维度不填
    risk_rule_hits: [RSK-05]      # 只允许 RSK-NN
    status: confirmed             # confirmed | pending | unconfirmed
    evidence_gap: null            # 四要素或 null

# ── 3. 业务影响汇总（整合者按 owner 汇总） ──
biz_impact:
  - biz_function_ref: BIZ-0012
    biz_function_name: "订单退款"
    impact_summary: "退款金额口径由快照改为实时汇总，精度 2→4 位"
    impact_kind: data_semantic    # behavior_change | data_semantic | contract | permission | non_functional
    affected_actors: [财务, 客服]
    impact_ids: [IMPACT-007, IMPACT-008]
    external_actor_refs: [EXT-001]
    sensitivity_verdict: sensitive
    owner: 张工
    notify_required: true
    acceptance_note: "需财务确认对账口径"   # 给 owner 的一句话：他要确认什么
    knowledge_source: contract_registry
    confidence: medium

# ── 4. 外部 actor 台账（D5 产出，独占 external 横向类别） ──
external_coverage:
  complete: true                # false 时 unmodeled[] 必须有对应条目（C22）
  source: "平台任务清单快照 + 网关日志近 30 天"    # 核对依据
  snapshot_ref: "platform-snapshot-2026-12-15"

external_actors:
  - id: EXT-001
    kind: scheduler               # scheduler | integration | manual_dba | low_code | external_system
    reference: "TASK_ORDER_DAILY" # 平台任务 ID / 作业 ID / 表名 / 账号
    platform: scheduler-center
    target:
      type: api                   # api | table | topic | middle_platform
      ref: "GET /api/order/detail"
    direction: read               # read | write | read_write
    freq: "daily 02:00"
    batch_scale: 100000           # null = 未知；>10000 时性能结论不得只靠在线压测
    idempotent: false             # 决定 RSK-14 是否命中
    owner: "李工"
    owner_team: integration-team
    notify_channel: "钉钉群-集成平台告警"   # 必填
    evidence_type: configuration_proven    # contract_declared 且 verified=false 只能挂 potential 触点
    snapshot_ref: "scheduler-snapshot-2026-12-15"
    verified: true
    note: "失败重试 3 次，接口非幂等 → 重跑产生脏数据"

# ── 5. 数据契约（D3 产出） ──
data_contracts:
  - id: DC-002
    table: order_main
    field: amount
    semantic: "订单应付金额（含税）"
    contract: external            # internal | external —— 决定能否改语义
    owner: trade-team
    writers:
      - { type: app, ref: order-service }
      - { type: external_actor, ref: EXT-001 }
    readers:
      - { type: lineage, ref: auto }
      - { type: report, ref: "财务对账日报" }
    reconciliation: true          # 参与对账则 RSK-16
    change_policy: "external 字段只允许新增，禁止改语义"
    last_verified_at: 2026-12-15
    snapshot_ref: "lineage-snapshot-2026-12-15"

# ── 6. 接口 ↔ 表.字段 映射边（D3 产出；缝合双中枢的关键） ──
interface_table_edges:
  - id: ITE-001
    interface: "POST /api/refund/apply"
    table: refund_record
    field: channel
    access: write                 # read | write | read_write
    evidence:
      - type: static_analysis
        reference: "file:src/main/resources/mapper/RefundMapper.xml:42"
        confidence: high
    note: null

# ── 7. 未建模影响源与四类固定检查清单（D5/整合者） ──
unmodeled:
  - id: UM-001
    kind: unregistered_writer    # unregistered_writer | unregistered_consumer | manual_dba | wild_script | oral_agreement | unmodeled_business
    what: "binlog 显示账号 dw_etl_03 近 30 天对 order_main.amount 有 1200 次 UPDATE"
    why_unavailable: "该账号未登记在外部 actor 台账，归属团队未知"
    impact_if_wrong: "若它写的是快照值，本次改实时汇总会造成两套口径同时写"
    how_to_clarify: "DBA 提供账号归属；或临时回收该账号写权限观察影响"
    owner: 待定

unmodeled_check:
  manual_dba: { checked: true, source: "DBA 账号清单", hit: false }
  wild_script: { checked: true, source: "crontab 全量扫描", hit: false }
  unregistered_consumer: { checked: true, source: "网关日志近 30 天", hit: true, ref: UM-001 }
  oral_agreement: { checked: true, source: "业务方访谈", hit: false }

# ── 8. 按 owner 汇总与分发 ──
owner_rollup:
  - owner: 张工
    owner_team: trade-team
    impact_ids: [IMPACT-007, IMPACT-008, IMPACT-011]
    biz_function_refs: [BIZ-0012]
    external_actor_refs: [EXT-001]
    summary: "退款金额口径变更，3 处代码 + 1 个调度消费方需同步"
    action_required: "确认对账口径；确认调度任务是否需改批量策略"
    risk: HIGH
    deadline: 2026-12-20
  - owner: 李工
    owner_team: integration-team
    impact_ids: []
    external_actor_refs: [EXT-001]
    summary: "调度任务 TASK_ORDER_DAILY 消费 GET /api/order/detail"
    action_required: "确认任务是否需要停跑或改路径"
    risk: HIGH

# ── 9. 检索与分析留痕（十步 + 五维度） ──
retrieval:
  mode: semantic                  # semantic | static
  static_reviewed: true           # 第 4 步静态复核，必须 true
  degraded: []                    # mode=static / 项目技能缺失时留痕
  stats:
    change_semantics: true
    dual_hub: true
    entry_point_mapping: true
    blast_radius: true
    static_review: true
    runtime_evidence: false
    horizontal_check: true
    stitching: true
    sensitivity_adjudication: true
    baseline_compare: true
    risk_and_conflict: true
    horizontal: { db: 1, cache: 0, mq: 0, api: 1, permission: 0, tenant: 0, external: 1 }  # 必须是触点/外部 actor 的投影
  dimensions:                     # 集合、必做步骤与横向归属的唯一事实源是 constants.mjs 的 A3_DIMENSIONS
    D1:
      status: produced            # produced | degraded | failed
      steps: { entry_point_mapping: true, static_review: true, baseline_compare: true }
      horizontal: {}
      knowledge_source: code_entry_mapping
      business_chain_confidence: medium   # 非 business_graph 不得写 high
    D2: { status: produced, steps: { blast_radius: true, static_review: true }, horizontal: {} }
    D3: { status: produced, steps: { static_review: true, horizontal_check: true, interface_table_edge: true }, horizontal: { db: 1, cache: 0, mq: 0, api: 1 } }
    D4: { status: produced, steps: { static_review: true, baseline_compare: true, horizontal_check: true, sensitivity_adjudication: true }, horizontal: { permission: 0, tenant: 0 } }
    D5: { status: produced, steps: { external_actor_survey: true, unmodeled_exposure: true }, horizontal: { external: 1 } }

degradations:                     # 超预算/能力降级留痕
  - type: instance_merged         # instance_merged | budget_trimmed | skill_missing
    dimension_merged: [D2, D3]    # 降级为 4 实例时记录
    reason: "A3 实例预算超限，D2 与 D3 合并"

cross_checks:                     # 整合者必填；每条必须有 finding，且必须含 requirement_code_match
  - type: requirement_code_match
    finding: "R-004 的余额校验缺口在 applyRefund:142 有静态证据，需求与代码证据一致"
  - type: business_graph_gap
    finding: "业务知识图谱未建：上下游业务链路与历史行为结论降级为 potential"

conflicts:
  - id: CONFLICT-002
    type: in_flight               # in_flight | cross_us | contract
    us_ids: [US-2026-002]
    description: "US-2026-002 也改 RefundService.applyRefund"
    disposition: "与 US-2026-002 串行，先做本 US"

evidence_gaps:
  - gap_id: GAP-007
    impact_id: IMPACT-011
    what: "退款失败后是否回滚库存"
    why_static_insufficient: "库存扣减在 MQ 消费端，静态无法确定消费失败是否重试"
    would_mislead: "若不回滚而设计成幂等重试，会造成库存少扣"
    how_to_fill: "查预发环境 refund-fail 主题的消费日志，或由业务确认"
    owner: 张工
    due: 2026-12-01

checklist:
  - id: S05
    result: pass                  # pass | fail | not_applicable
    reason: null
```

### 字段纪律（V6）

- `change_semantics` 缺失或入口 B 无变/不变清单与六维度预判 → G2-B06（C24 前的门禁阻断项）；`dimension_prejudge` 六维度与 A3 裁决不一致时必须解释差异。
- 每个 `mandatory` 触点必须有 `owner`、`business.biz_function_refs`、完整 `sensitivity` 六维度（`false` 的每维度有 `insensitive_reason`；`verdict=unknown` 挂 `evidence_gap`，C21）。无 owner → G2-B05。
- `mandatory` 至少一条 `graph_proven` / `static_analysis` / `runtime_proven` / `configuration_proven`；`needs_runtime_confirm` 不能单独支撑 mandatory；`contract_declared` 不能单独支撑 mandatory（必须与 `configuration_proven` 配对）。
- `risk` 必须等于 `risk_rule_hits` 算出的最高等级；无命中不得低于 `MEDIUM`；`risk_rule_hits` 只写 `RSK-NN`（RSK 规则表见 `cac-evidence-retrieval` 与 `constants.mjs`；V6 新增 RSK-13~16）。
- `retrieval.stats.horizontal` 七项必须都有值（0 也要写），且必须等于从 `impacts[].horizontal_kinds` 与外部 actor 重算的计数；`external` 归 D5 独占。
- `evidence_gaps[]` 四要素齐全；BLOCKER/HIGH 缺口为空或 G2 `accepted_gaps` 带 `mitigation`。
- 每个触点必须写 `dimensions` 与 `horizontal_kinds`（不属任何类别写 `[]`）；横向七类归属唯一：`db`/`cache`/`mq`/`api` 归 D3，`permission`/`tenant` 归 D4，`external` 归 D5。
- 顶层 `static_reviewed` / `stats.*` 不得掩盖任一维度未做（适配器逐维度复算）；`status=degraded` 必须写 `degraded_reason` + `evidence_gap`；`status=failed` 不得当作已完成。
- `biz_impact[]` 覆盖全部受影响业务功能，每条有 `acceptance_note`；`entry_points[]` 与 `biz_functions[]` 的 ID 引用闭合。
- `external_actors[]` 每条有 `notify_channel`、`owner`、`freq`、`evidence_type`；`verified=true` 有 `snapshot_ref`；`contract_declared` 且 `verified=false` 只能挂 `potential` 触点；`external_coverage.complete=false` 时 `unmodeled[]` 必须有对应条目。
- `data_contracts[]` 必须覆盖被变更触及语义的 `表.字段`；`contract=external` 且语义改变必须有 `change_policy=add_only` 的替代方案或 `semantic_change_waiver`（RSK-13 / C23）；同一字段不得有两个冲突的 `semantic` 声明。
- `unmodeled[]` 必须存在（允许为空数组），每条含 `kind`/`what`/`why_unavailable`/`impact_if_wrong`/`how_to_clarify`/`owner`；`unmodeled_check` 四类均 `checked: true`（C24）；非空时 `ART-31` 首屏与 G2 审批页渲染该行。
- `owner_rollup[]` 的 `owner` 必须落到真实姓名；`impact_ids` 可为空但 `external_actor_refs` 必须非空。
- `cross_checks[]` 每条必须有 `finding`，且必须含 `requirement_code_match`。

## 分片格式（维度实例写 `03-impact/shards/D<N>.yaml`）

```yaml
dimension: D2
role: code
status: produced              # produced | degraded | failed
steps:
  blast_radius: true
  static_review: true
horizontal: {}                # 只写本维度独占的类别；无则 {}
degraded_reason: null         # status=degraded 必填
evidence_gap: null            # status=degraded/failed 必填四要素
# D1 专属
entry_points: []
biz_functions_used: []
knowledge_source: null
business_chain_confidence: null
# D3 专属
data_contracts: []
interface_table_edges: []
# D5 专属
external_actors: []
unmodeled: []
unmodeled_check: {}
impacts:
  - temp_id: D2-001           # 临时 ID，正式 IMPACT-NNN 由整合者分配
    rule_refs: [R-004]
    acceptance_refs: [AC-004]
    horizontal_kinds: []
    target: { module: refund, file: src/..., symbol: applyRefund, line: 142 }
    impact_type: mandatory
    evidence: [ ... ]
    owner: 张工
    business: { biz_function_refs: [BIZ-0012] }
    sensitivity: null          # mandatory 触点须补全六维度
    reason: "..."
    constraints: []
    risk_rule_hits: [RSK-05]  # 不填 risk
    evidence_gap: null
```

**分片实例不得写 `impact-package.yaml`；整合者不得改分片。** 降级为 4 实例时 D2/D3 合并为一份分片，并在 `ART-30.degradations[]` 记 `dimension_merged: [D2,D3]`。

## ART-31 视图 · `03-impact/impact-analysis.md`（**不手工写**）

由适配器 `node .cac/lib/verify.mjs --us <US> --render ART-31` 从 ART-30 现取现生成。视图不版本化、不参与判定。首屏必须渲染「未建模/未确认的影响源：N 个」及依据。章节骨架：

```markdown
# 影响分析

## 0. 未建模/未确认的影响源（首屏必现）
## 1. 分析范围与输入版本
## 2. 变更语义单（change_semantics）
## 3. 检索过程（十步逐项留痕 + 五维度状态 D1–D5）
## 4. 必改触点（mandatory）
## 5. 可能触点（potential）与不改的理由
## 6. 只读触点
## 7. 横向七类检查结论（db/cache/mq/api/permission/tenant/external）
## 8. 业务影响（biz_functions / biz_impact / entry_points）
## 9. 外部 actor 台账与未建模源
## 10. 数据契约与接口↔表映射边
## 11. 存量行为约束
## 12. 风险分级（RSK 命中，含 RSK-13~16）
## 13. 冲突
## 14. 证据缺口与降级留痕
## 15. 按 owner 汇总（owner_rollup）
```

> 原 ART-32 证据清单已并入 `ART-30.impacts[].evidence[]`，不再单独成文件。
