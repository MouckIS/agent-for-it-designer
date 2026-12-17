/**
 * AWF V6 常量：状态、产物、C 规则、RSK 规则、枚举、预算与终止口径。
 *
 * 覆盖范围：统一枚举 / C 规则总表 / RSK / 证据模型 / 产物总表 / 状态定义 / 关键转换。
 *
 * 纪律：本文件是实现侧的唯一事实源；技能与文档只能引用这里的键，不得复写第二份定义。
 * 改动状态集或 C 规则语义时，技能与文档里引用它们的表格必须同步更新。
 */

/**
 * V6 状态集（18 状态），数组顺序即状态表顺序（§13.2）。
 * 终态只有 COMPLETED 与 TERMINATED。
 */
export const STATES = [
  'CREATED',
  'BASELINE_CONFIRMED',
  'A1_RUNNING',
  'A2_RUNNING',
  'WAITING_G1',
  'BASELINE_FROZEN',
  'A3_RUNNING',
  'WAITING_G2',
  'A4_RUNNING',
  'A5_RUNNING',
  'CONDITIONAL_RESOLUTION',
  'DESIGN_REVISION',
  'REBASELINE',
  'WAITING_DEPENDENCY',
  'WAITING_G3',
  'COMPLETED',
  'BLOCKED',
  'TERMINATED',
]

/** V6 终态：没有出边，不可恢复（重做必须新建实例）。 */
export const TERMINAL_STATES = ['COMPLETED', 'TERMINATED']

/** 每个状态归属哪个环节（状态表的「归属」列，§13.2）。 */
export const STATE_OWNER = {
  CREATED: 'A0',
  BASELINE_CONFIRMED: 'WF1',
  A1_RUNNING: 'WF1',
  A2_RUNNING: 'WF1',
  WAITING_G1: 'A0',
  BASELINE_FROZEN: 'B0',
  A3_RUNNING: 'WF2',
  WAITING_G2: 'A0',
  A4_RUNNING: 'WF2',
  A5_RUNNING: 'WF2',
  CONDITIONAL_RESOLUTION: 'A0',
  DESIGN_REVISION: 'WF2',
  REBASELINE: 'A0',
  WAITING_DEPENDENCY: 'A0',
  WAITING_G3: 'A0',
  COMPLETED: 'A0',
  BLOCKED: 'A0',
  TERMINATED: 'A0',
}

/** 三层状态各自的枚举（不得混用，§0.2）。 */
export const ARTIFACT_STATUS = ['draft', 'final', 'STALE', 'SUPERSEDED']
export const CHANGE_TIERS = ['T0', 'T1', 'T2']
export const RISKS = ['BLOCKER', 'HIGH', 'MEDIUM', 'LOW', 'INFO']
export const IMPACT_TYPES = ['mandatory', 'potential', 'read_only']
export const EVIDENCE_TYPES = [
  'graph_proven',
  'static_analysis',
  'runtime_proven',
  'configuration_proven',
  'contract_declared',
  'git_history',
  'heuristic',
  'needs_runtime_confirm',
]
export const CONFIDENCE = ['high', 'medium', 'low']
export const RULE_SOURCE_TYPES = ['explicit', 'specification', 'existing', 'inferred', 'unknown', 'human']
export const DECISION_STATUS = ['confirmed', 'pending', 'rejected', 'assumption']
export const APPROVAL_STATUS = ['not_started', 'APPROVED', 'REJECTED']
export const PARSE_STATUS = ['parsed', 'partial', 'unreadable', 'unsupported']
export const BLOCK_SCOPE = ['backend', 'shared', 'frontend', 'out_of_scope', 'unknown']
export const CHECK_RESULTS = ['pass', 'fail', 'not_applicable']
export const CONCLUSIONS = ['PASS', 'CONDITIONAL_PASS', 'FAIL']
export const BEHAVIOR_CHANGE = ['YES', 'NO', 'UNKNOWN']
export const COVERAGE_STATUS = ['Covered', 'Partial', 'Missing']
export const AC_LEVELS = ['unit', 'integration', 'contract']
export const ASSERTION_KINDS = ['exception', 'return', 'data', 'call_count', 'log', 'http_status']
export const FILE_CHANGE_KINDS = ['production', 'test', 'migration', 'config']
export const CONTRACT_KINDS = ['internal', 'external']
export const EXTERNAL_ACTOR_KINDS = ['scheduler', 'integration', 'manual_dba', 'low_code', 'external_system']
export const SENSITIVITY_DIMENSIONS = ['value_domain', 'precision', 'timing', 'historical_data', 'performance', 'idempotency']
export const SENSITIVITY_VERDICTS = ['sensitive', 'insensitive', 'unknown']
export const UNMODELED_KINDS = ['unregistered_writer', 'unregistered_consumer', 'manual_dba', 'wild_script', 'oral_agreement', 'unmodeled_business']
export const UNMODELED_CHECK_KINDS = ['manual_dba', 'wild_script', 'unregistered_consumer', 'oral_agreement']

/** 派发白名单与预算（§2.11）。@type {readonly string[]} */
export const DISPATCH_ROLES = ['A1', 'A2', 'A3', 'A4', 'A5']
export const DISPATCH_PURPOSES = ['produce', 'revise', 'merge']
export const DISPATCH_RESULTS = ['produced', 'null', 'timeout', 'out_of_scope']
export const DISPATCH_BUDGET_PER_US = 24
export const DISPATCH_BUDGET = { A1: 4, A2: 1, A3: 6, A4: 3, A5: 1, B0: 0 }

/** 终止路径（§14.4）。 */
export const TERMINATION_REASONS = [
  'rework_limit_exceeded',
  'g1_rejected_3_times',
  'g2_rejected_3_times',
  'g3_rejected_2_times',
  'budget_exhausted',
  'unrecoverable_defect',
]

/** RSK 风险规则。hits 只允许写这些 ID，写中文标签即 C 规则 FAIL。 */
export const RSK_RULES = {
  'RSK-01': { level: 'BLOCKER', when: '触点命中 tenant_context_paths，且同时命中 data_read_write_paths 的写路径' },
  'RSK-02': { level: 'BLOCKER', when: 'file_changes[].operation=delete 作用于数据表/字段/对外接口；或 DDL 含 DROP/TRUNCATE' },
  'RSK-03': { level: 'BLOCKER', when: '触点命中 permission_checkpoints，且变更移除了校验注解/条件' },
  'RSK-04': { level: 'BLOCKER', when: '变更文件所属模块 ∈ billing_modules，且触及金额/账务字段' },
  'RSK-05': { level: 'HIGH', when: 'data_read_write_paths 中 write=true 的路径被修改' },
  'RSK-06': { level: 'HIGH', when: '权限点新增/删除/改名（permission_checkpoints 集合变化）' },
  'RSK-07': { level: 'HIGH', when: '契约类触点（Controller/API/Listener/Producer/Consumer/MQ/Feign）发生变化' },
  'RSK-08': { level: 'HIGH', when: '动态配置（feature_flags / config_references）控制主流程分支' },
  'RSK-09': { level: 'HIGH', when: '命中 special_tenant_logic 且变更影响该分支' },
  'RSK-10': { level: 'MEDIUM', when: '间接依赖 / Job / 缓存 / 只读表 / 异步链路' },
  'RSK-11': { level: 'LOW', when: '边缘引用 / 仅日志监控' },
  'RSK-12': { level: 'INFO', when: '仅参考，不产生变更' },
  'RSK-13': { level: 'BLOCKER', when: '变更字段 contract=external，且 sensitivity.precision/value_domain/historical_data 任一为真' },
  'RSK-14': { level: 'HIGH', when: '变更接口存在调度类消费方（external_actors[].kind=scheduler），且该消费方 idempotent=false' },
  'RSK-15': { level: 'HIGH', when: '变更字段存在 binlog 观测到但未登记的写入账号' },
  'RSK-16': { level: 'HIGH', when: '变更字段参与对账规则（data_contracts[].reconciliation=true），或该表存在对账作业' },
}

/** 风险计算规则：无命中不得低于 MEDIUM。 */
export const RISK_FLOOR = 'MEDIUM'

/** 可用于 mandatory 的证据类型（needs_runtime_confirm / contract_declared 不能单独支撑）。 */
export const EVIDENCE_FOR_MANDATORY = ['graph_proven', 'static_analysis', 'runtime_proven', 'configuration_proven']

/** 各证据类型的额外必填字段。 */
export const EVIDENCE_REQUIRED_FIELDS = {
  graph_proven: ['graph_version', 'commit'],
  static_analysis: ['reference'],
  runtime_proven: ['reference'],
  configuration_proven: ['reference'],
  contract_declared: ['reference', 'registry_id', 'verified'],
  git_history: ['reference'],
  heuristic: ['inference_chain'],
  needs_runtime_confirm: ['evidence_gap'],
}

/** evidence_gap 四要素（缺一即无效）。 */
export const EVIDENCE_GAP_FIELDS = ['what', 'why_static_insufficient', 'would_mislead', 'how_to_fill']

/** 按风险的证据数量下限。 */
export const EVIDENCE_MIN_COUNT = { BLOCKER: 2, HIGH: 2, MEDIUM: 1, LOW: 1, INFO: 1 }
/** BLOCKER/HIGH 至少含一条可复核硬证据。 */
export const EVIDENCE_HARD_TYPES = ['static_analysis', 'runtime_proven']

/** evidence_gap 占 mandatory 比例上限，超过必须 BLOCKED。 */
export const EVIDENCE_GAP_RATIO_LIMIT = 0.3

/** BLOCKER/HIGH 的 evidence_gap 必须为空或在 G2 记入 accepted_gaps。 */
export const GAP_FORBIDDEN_RISKS = ['BLOCKER', 'HIGH']

/** 变更分级。T0 削减检索预算，T2 加严；降级只能由人在 G1 显式确认。 */
export const TIER_BUDGET = {
  T0: { a3_retrieval_max: 20, a5_sample_layer2: true, expected_file_changes_max: 3, single_approver: true, sla_half: true },
  T1: { a3_retrieval_max: null, a5_sample_layer2: false, expected_file_changes_max: null, single_approver: false, sla_half: false },
  T2: { a3_retrieval_max: null, a5_sample_layer2: false, expected_file_changes_max: null, single_approver: false, sla_half: false, a5_full_eight_layers: true, g3_architect_required: true },
}

/** A5 独立性下限（检索/读文件/图谱查询合计）。 */
export const A5_MIN_INDEPENDENT_QUERIES = 10

/** 单个 A1 实例一次调用的读图上限。 */
export const A1_MAX_IMAGES = 30
/** 超过该张数不再拆实例，改为分批串行（§5.3.6）。 */
export const A1_MAX_IMAGES_SERIAL = 120

/** 文件变更数默认阈值；新增文件阈值（超阈值需 ADR 说明）。 */
export const FILE_CHANGES_MAX = 25
export const NEW_FILES_MAX = 3

/** 门禁 SLA（工作日），超时只提醒升级，绝不自动通过。 */
export const GATE_SLA_DAYS = { G1: 2, G2: 1, G3: 3 }
export const GATE_ESCALATE_DAYS = { G1: 5, G2: 3, G3: 5 }

/** 单次调用动作上限。 */
export const MAX_ACTIONS_DEFAULT = 8
export const MAX_ACTIONS_CAP = 20
/** 预算地板。 */
export const MIN_BUDGET_LEFT = 50000

/**
 * V6 轮次与重试上限（唯一返工计数器 + 独立门禁退回计数器，§3.7 / §10.7）。
 * 旧的 baseline_rerun / impact_rerun / revision_round / evidence_retry 已删除。
 */
export const LIMITS = {
  wf2_rework_round: 3,
  g1_rejection: 3,
  g2_rejection: 3,
  g3_rejection: 2,
  agent_null_retry: 1,
}

/** 门禁退回计数上限（与 LIMITS 对齐，供 gates/state 复用）。 */
export const GATE_REJECTION_LIMITS = { G1: 3, G2: 3, G3: 2 }

/** 终止配置（§3.7 / §14.4）。 */
export const TERMINATION = {
  on_rework_exceeded: 'terminate',
  report: 'ART-53',
  notify: [],
  preserve_partial: true,
}

/**
 * 产物总表：**版本化事实源**（11 个，§12.1.1）。bundle 为同一阶段的产物集合；
 * bundle 内所有文件版本相同。
 *
 * 判据（§12.1.3）：有独立读者 / 有独立写者 / 不能机械投影。
 * 人读视图不进本表（见 RENDERS）：它们不是版本化产物，也不参与判定。
 */
export const ARTIFACTS = {
  'ART-00': { name: '工作流清单', stage: 'A0', dir: '00-workflow', file: 'workflow-manifest.yaml', kind: 'yaml', producer: 'A0' },
  'ART-01': { name: '分析基线', stage: 'A0', dir: '00-workflow', file: 'analysis-baseline.yaml', kind: 'yaml', producer: 'human' },
  'ART-04': { name: '批次清单', stage: 'A0', dir: '00-workflow', file: 'portfolio.yaml', kind: 'yaml', producer: 'human' },
  'ART-05': { name: '需求基线冻结单', stage: 'B0', dir: '00-workflow', file: 'baseline-freeze.yaml', kind: 'yaml', producer: 'baseline.mjs' },
  'ART-10': { name: '需求快照包', stage: 'A1', dir: '01-source', file: 'source-package.yaml', kind: 'yaml', producer: 'A1' },
  'ART-20': { name: '结构化需求包', stage: 'A2', dir: '02-requirement', file: 'requirement-package.yaml', kind: 'yaml', producer: 'A2' },
  'ART-25': { name: '验收标准包', stage: 'A2', dir: '02-requirement', file: 'acceptance-criteria.yaml', kind: 'yaml', producer: 'A2' },
  'ART-30': { name: '影响包', stage: 'A3', dir: '03-impact', file: 'impact-package.yaml', kind: 'yaml', producer: 'A3' },
  'ART-40': { name: '设计包', stage: 'A4', dir: '04-design', file: 'technical-design-package.yaml', kind: 'yaml', producer: 'A4' },
  'ART-43': { name: '覆盖矩阵', stage: 'A4', dir: '04-design', file: 'design-coverage.yaml', kind: 'yaml', producer: 'adapter' },
  'ART-50': { name: '评审报告', stage: 'A5', dir: '05-review', file: 'review-report.yaml', kind: 'yaml', producer: 'A5' },
}

/**
 * 人读视图（7 份，按需渲染，不版本化，§12.1.2）。
 *
 * 视图由 `verify.mjs --render ART-XX` 从事实源现取现生成，产物目录里可有可无；
 * 缺了不算缺陷，写了也不比事实源新。例外：ART-53 仅在 TERMINATED 时必须显式渲染。
 */
export const RENDERS = {
  'ART-11': { name: '后端范围（视图）', from: 'ART-10', dir: '01-source', file: 'backend-scope.md' },
  'ART-21': { name: '需求澄清（视图）', from: 'ART-20', dir: '02-requirement', file: 'requirement-clarification.md' },
  'ART-26': { name: '问题文档（视图）', from: ['ART-10', 'ART-20', 'ART-25', 'ART-00'], dir: '02-requirement', file: 'open-questions.md' },
  'ART-31': { name: '影响分析（视图）', from: 'ART-30', dir: '03-impact', file: 'impact-analysis.md' },
  'ART-41': { name: '技术设计（视图）', from: 'ART-40', dir: '04-design', file: 'technical-design.md' },
  'ART-51': { name: '评审报告（视图）', from: 'ART-50', dir: '05-review', file: 'review-report.md' },
  'ART-53': { name: '终止报告（视图）', from: ['ART-00', 'ART-50', 'ART-30', 'ART-40'], dir: '05-review', file: 'termination-report.md' },
}

/**
 * 阶段 → 实际加载的产物（loadUs 的唯一依据）。
 * `ART-00`/`ART-01` 是跨阶段上下文；`ART-04` 只在批次模式由 verify 单独加载。
 */
export const LOAD_BY_STAGE = {
  A1: ['ART-00', 'ART-01', 'ART-10'],
  A2: ['ART-00', 'ART-01', 'ART-10', 'ART-20', 'ART-25'],
  A3: ['ART-00', 'ART-01', 'ART-05', 'ART-10', 'ART-20', 'ART-25', 'ART-30'],
  A4: ['ART-00', 'ART-01', 'ART-05', 'ART-10', 'ART-20', 'ART-25', 'ART-30', 'ART-40', 'ART-43'],
  A5: ['ART-00', 'ART-01', 'ART-05', 'ART-10', 'ART-20', 'ART-25', 'ART-30', 'ART-40', 'ART-43', 'ART-50'],
  /** 覆盖矩阵复算与门禁计算需要全量上游，但不需要 A5 报告。 */
  coverage: ['ART-10', 'ART-20', 'ART-25', 'ART-30', 'ART-40', 'ART-43'],
  gate: ['ART-00', 'ART-01', 'ART-04', 'ART-05', 'ART-10', 'ART-20', 'ART-25', 'ART-30', 'ART-40', 'ART-43', 'ART-50'],
  /** G1 门禁前置校验：C27 问题文档闭环。 */
  G1: ['ART-00', 'ART-01', 'ART-10', 'ART-20', 'ART-25'],
  /** B0 冻结与 WF2 入口校验：C28 基线冻结一致 + C12/C09。 */
  B0: ['ART-00', 'ART-01', 'ART-05', 'ART-10', 'ART-20', 'ART-25'],
}

/** 只读文件：任何修正都必须重新获取并生成新版本。 */
export const READONLY_PATHS = ['01-source/raw.md', '01-source/assets']

/** 每个阶段的 bundle ID 前缀。 */
export const BUNDLE_PREFIX = { A1: 'A1', A2: 'A2', A3: 'A3', A4: 'A4', A5: 'A5' }

/**
 * C 规则总表（C01–C29；C18 已退役，编号保留不复用）。
 * strength: A 自动 / B 半自动 / C 人工
 * timing: pre_gate / post_gate
 * 规则语义以本表为准，改义等于改规则本身：技能、模板与测试里的描述必须同步。
 */
export const CHECKS = {
  C01: { name: '每条非 rejected 规则都被 ART-25 某个 acceptance_criteria[].rule_ids 覆盖', strength: 'A', timing: 'pre_gate' },
  C02: { name: '不存在 inferred + confirmation_required=true + confirmed；推断转 confirmed 必须有 DEC 或 human 来源', strength: 'A', timing: 'pre_gate' },
  C03: { name: '每个 impact_type=mandatory 的 rule_refs 或 acceptance_refs 至少一个指向存在的 A2 条目', strength: 'A', timing: 'pre_gate' },
  C04: { name: '存在 BLOCKER/HIGH 时 G2 已完成', strength: 'A', timing: 'post_gate' },
  C05: { name: '每个 mandatory 触点都出现在某个 designs[].impact_refs，且出现在某个 file_changes[].impact_refs', strength: 'A', timing: 'pre_gate' },
  C06: { name: '每个 DESIGN 至少被一个 ADR 的 references[] 覆盖；migration.required=true 时必须存在 ADR', strength: 'A', timing: 'pre_gate' },
  C07: { name: '存在契约类触点时 compatibility.required=true、strategy 非空、contracts[] 覆盖这些触点', strength: 'A', timing: 'pre_gate' },
  C08: { name: 'A5 结论非 FAIL 且无 status=open 的 blocking 问题；条件未关不得进 G3', strength: 'A', timing: 'pre_gate' },
  C09: { name: 'A2–A5 的 *_ref 与当前上游版本一致；*_text 类重渲染可豁免', strength: 'A', timing: 'pre_gate' },
  C10: { name: '关键人工修改后，对应门禁已重新确认，且 decided_at 晚于修改时间', strength: 'A', timing: 'post_gate' },
  C11: { name: '每个 DESIGN 的 impact 引用有效且可回溯到规则/AC；每个文件变更都挂 DESIGN 与 IMPACT', strength: 'A', timing: 'pre_gate' },
  C12: { name: '所有产物 baseline_id 一致；环境基线有效（§3.3 单一定义）', strength: 'A', timing: 'pre_gate' },
  C13: { name: 'ART-10 每个内容块有 scope；frontend/out_of_scope 在 excluded[] 给理由；图片独有信息已单独成块', strength: 'B', timing: 'pre_gate' },
  C14: { name: 'ART-10 的 source 含 source_url/fetched_at/content_hash 且快照存在；assets[] 路径存在非空；图片 parse_status 合规且非 parsed 时 missing_parts 非空并登记 gap', strength: 'A', timing: 'pre_gate' },
  C15: { name: '适用当前阶段的检查项全部有结论；not_applicable 均有理由', strength: 'A', timing: 'pre_gate' },
  C16: { name: '批次模式下触点重叠的 US 均已在 ART-04 登记并以 depends_on 或 conflicts_with 处理', strength: 'A', timing: 'pre_gate' },
  C17: { name: '覆盖矩阵 ART-43 每一行可复算：ref_id 存在于上游（含 ART-25 AC）、design_id 存在于 ART-40.designs[]、section 与 designs[].section 一致；status=Missing 必须有 note', strength: 'A', timing: 'pre_gate' },
  C18: { name: '已退役：视图不再参与判定', strength: 'A', timing: 'pre_gate', retired: true, retired_reason: '人读视图按需渲染、不参与判定；编号保留不复用（§3.6.2）' },
  C19: { name: '引用文档 status=ACTIVE；applicable_modules 与本 US 模块交集非空', strength: 'A', timing: 'pre_gate' },
  C20: { name: '迁移与回滚成对：migration.required=true 时 migration.rollback 与 rollback.data_rollback 非空；不可逆 DDL 需人工签署 risk_acceptance', strength: 'B', timing: 'pre_gate' },
  C21: { name: '六维度敏感性裁决逐点完成：每个 mandatory 触点的 sensitivity 六维度全部为布尔值；false 的每维度必须有 insensitive_reason；verdict=unknown 必须挂 evidence_gap', strength: 'A', timing: 'pre_gate' },
  C22: { name: '外部 actor 已登记且与平台快照核对：每条含 kind/reference/owner/freq/evidence_type；contract_declared 必须有 verified=true 与 snapshot_ref；external_coverage.complete=false 时必须在 unmodeled[] 有对应条目', strength: 'A', timing: 'pre_gate' },
  C23: { name: '数据契约已登记且口径唯一：被变更触及语义的 表.字段 必须在 data_contracts[] 存在；contract=external 且语义改变时必须有 change_policy=add_only 的替代方案或 semantic_change_waiver；同一字段不得存在两个冲突的 semantic 声明', strength: 'A', timing: 'pre_gate' },
  C24: { name: '未建模影响源已显式暴露：unmodeled[] 必须存在（允许为空数组）；每条含 kind/what/why_unavailable/impact_if_wrong；非空时视图首屏与 G2 审批页必须渲染该行', strength: 'A', timing: 'pre_gate' },
  C25: { name: 'AC→测试落点闭合（TDD 门）：可自动化 AC 被 kind=test 文件变更覆盖；ac_test_mapping 的 ac_id 存在；每个设计的测试变更 seq 早于首个生产变更；coverage=partial/none 必须有 note', strength: 'A', timing: 'pre_gate' },
  C26: { name: 'AC 可测试性：title/rule_ids/preconditions/steps/then 非空，then 有 assertion_kind（六值）与 expected；automatable=true 要有完整 test_hint；false 要有 non_automatable_reason 与 manual_verification；level 合法；资金/权限/租户规则至少一条负向 AC', strength: 'A', timing: 'pre_gate' },
  C27: { name: '问题文档闭环：blocking=true 的条目全部有对应答复（ART-00.answers[] 中 q_id 匹配且 answer 非空）；每个答复有 answered_by 与 answered_at；非阻断项未答复时必须在 deferred[] 登记责任人与期限', strength: 'A', timing: 'pre_gate' },
  C28: { name: '需求基线冻结一致：ART-05 存在且 passed=true；baseline_id 在 ART-20/ART-25 与 ART-05 一致；ART-05.inputs[].content_hash 与磁盘实算值逐一相等；ART-05.g1_approval_hash 与 approvals.G1 的 prev_approval_hash 衔接', strength: 'A', timing: 'pre_gate' },
  C29: { name: '派发合规：dispatches[] role ∈ {A1..A5}；purpose=merge 仅 A3/A4；各阶段实例数 ≤ 预算；单 US 总数 ≤ per_us；dispatches[] 非空；超预算必须在 degradations[] 有 instance_merged/budget_trimmed 留痕', strength: 'A', timing: 'pre_gate' },
}

/**
 * 执行时机的唯一事实源（不得在别处复写第二份）。
 *
 *   阶段产物落盘后 → 该阶段的 pre_gate 规则
 *   门禁通过后     → post_gate 规则（C04 / C10）
 *   B0 / WF2 入口  → C28 + C12 + C09
 *   状态迁移前     → 全量重跑适用子集（防「上次通过了这次不算」）
 */
export const STAGE_PRE_GATE = {
  A1: ['C13', 'C14'],
  A2: ['C01', 'C02', 'C19', 'C26'],
  G1: ['C27'],
  B0: ['C28', 'C09'],
  A3: ['C03', 'C21', 'C22', 'C23', 'C24'],
  A4: ['C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C19', 'C20', 'C25'],
  A5: ['C08', 'C09', 'C12', 'C15'],
}

/** 门禁通过后判定。 */
export const POST_GATE = ['C04', 'C10']

/**
 * 状态迁移前重跑适用子集。
 * C12（基线一致）与 C29（派发合规）在每个阶段迁移前都要复算；C16 只在批次模式下适用。
 */
export const TRANSITION_SWEEP = ['C12', 'C29']
export const BATCH_SWEEP = ['C16']

/** 某阶段在某个时点应跑的规则 ID（稳定排序，便于报告与测试比对）。 */
export function checksForStage(stage, timing = 'pre_gate') {
  if (timing === 'post_gate') return [...POST_GATE].sort()
  const base = STAGE_PRE_GATE[stage] ?? []
  const sweep = [...TRANSITION_SWEEP]
  return [...new Set([...base, ...sweep])].sort()
}

/** G1 十一条阻断项（§6.7 / §11.2）。 */
export const G1_BLOCKERS = [
  'G1-B01 有 rules[] 无 source.type 或 source.reference',
  'G1-B02 有 rules[] 无对应 AC（ART-25）',
  'G1-B03 存在 inferred + confirmation_required=true + confirmed',
  'G1-B04 存在 blocking=true 且 status=open 的 OQ',
  'G1-B05 存在 decision_status=pending 且未列入待定清单、无责任人',
  'G1-B06 后端范围清单为空，或 scope=unknown 未处置',
  'G1-B07 CONFLICT 未处理',
  'G1-B08 scope=unknown 或 excluded[] 无理由',
  'G1-B09 scope_errors[] 未关闭',
  'G1-B10 gaps[] 未逐条处理且影响后端判断',
  'G1-B11 ART-26 中仍有未答复的 blocking 条目（C27）',
]

/** G2 九条阻断项（§8.12）。 */
export const G2_BLOCKERS = [
  'G2-B01 BLOCKER 未经人工确认',
  'G2-B02 BLOCKER/HIGH 且 evidence_gap 非空，未补证也未记入 accepted_gaps',
  'G2-B03 mandatory 无有效证据',
  'G2-B04 高风险缺口未处理',
  'G2-B05 存在无 owner 的影响点（M16 < 1.00 时触发）',
  'G2-B06 change_semantics 缺失：入口 B 的变更没有变/不变清单与六维度预判',
  'G2-B07 unmodeled[] 未暴露：存在观测到的未登记写入方或调用方，但 unmodeled[] 为空且 unmodeled_check 无对应留痕（C24）',
  'G2-B08 contract=external 字段语义改变未处置（RSK-13 命中且无 add_only 替代方案或无 semantic_change_waiver）',
  'G2-B09 external_actors[] 中 verified=false 的 actor 挂了 mandatory 触点',
]

/** G2 必须确认的九项（§8.12）。 */
export const G2_MUST_CONFIRM = [
  '影响面是否完整（对照 A3 分析十步逐项核对）',
  '风险分级是否合理（对照 RSK 命中，含 RSK-13~16）',
  'mandatory 是否都是真必改',
  'potential 是否已明确"不改"的理由',
  '证据缺口是否接受',
  '跨 US 冲突如何排期',
  'biz_impact[] 是否覆盖了所有受影响业务功能，且每个 acceptance_note 都写清了"要他确认什么"',
  '外部 actor 是否已逐条与平台快照核对',
  '未建模影响源是否已逐类过检查清单',
]

/** G3 十条前置（§11.4）。 */
export const G3_PREREQUISITES = [
  'G3-P01 A5 结论为 PASS，或 CONDITIONAL_PASS 且 conditions[] 全部 closed',
  'G3-P02 无 status=open 的 blocking 问题',
  'G3-P03 G1、G2 均为 APPROVED',
  'G3-P04 C01/C02/C03/C05/C06/C07/C11/C15/C17/C19/C20/C25/C26/C27/C28 全通过',
  'G3-P05 rollback 四段（strategy/data_rollback/release_order/gray_strategy）均有内容',
  'G3-P06 无 STALE 产物',
  'G3-P07 批次模式下 ART-04 冲突全部关闭',
  'G3-P08 compatibility.deviations[] 每项有 waiver_ref（架构师签署）',
  'G3-P09 不可逆 DDL 有 risk_acceptance',
  'G3-P10 accepted_gaps[] 每项有 mitigation',
]

/** G3 前置要求必须通过的 C 规则集合（与 G3-P04 一致）。 */
export const G3_REQUIRED_CHECKS = ['C01', 'C02', 'C03', 'C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C19', 'C20', 'C25', 'C26', 'C27', 'C28']

/** G3 审批对象（必须含事实源）。 */
export const GATE_SUBJECTS = {
  G1: ['ART-20', 'ART-25', 'ART-26'],
  G2: ['ART-30'],
  G3: ['ART-40', 'ART-43', 'ART-50'],
}

/** 退回只能去这四个阶段。 */
export const REJECT_TARGETS = ['A1', 'A2', 'A3', 'A4']

/** 变化分类 → 重跑范围与重置门禁（与 cac-rerun 技能口径一致，§13.6）。 */
export const CHANGE_CLASSES = {
  source: { rerun_from: 'A1', gates: ['G1', 'G2', 'G3'], semantic: true, rebaseline: true },
  a1_scope: { rerun_from: 'A1', gates: ['G1', 'G2', 'G3'], semantic: true, rebaseline: true },
  a2_rules: { rerun_from: 'A2', gates: ['G1', 'G2', 'G3'], semantic: true, rebaseline: true },
  a2_ac: { rerun_from: 'A2', gates: ['G1', 'G2', 'G3'], semantic: true, rebaseline: true },
  a2_decision: { rerun_from: 'A2', gates: ['G1', 'G2', 'G3'], semantic: true, rebaseline: true },
  a2_text: { rerun_from: null, gates: [], semantic: false, rebaseline: false, render_only: true },
  a3_impacts: { rerun_from: 'A3', gates: ['G2', 'G3'], semantic: true, rebaseline: false },
  a3_text: { rerun_from: null, gates: [], semantic: false, rebaseline: false, render_only: true },
  a4_design: { rerun_from: 'A4', gates: ['G3'], semantic: true, rebaseline: false },
  a5_review: { rerun_from: 'A5', gates: ['G3'], semantic: true, rebaseline: false },
  checklist: { rerun_from: 'per-check', gates: ['per-stage'], semantic: true, rebaseline: true },
  code: { rerun_from: 'A3', gates: ['G2', 'G3'], semantic: true, rebaseline: false },
  none: { rerun_from: null, gates: [], semantic: false, rebaseline: false },
}

/** 判定「仅措辞」的四类自然语言字段（只涉及这些才算，§13.7）。 */
export const TEXT_ONLY_FIELDS = ['description', 'notes', 'reason', 'title']

/** A5 八层评审。 */
export const REVIEW_LAYERS = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8']
export const REVIEW_LAYER_NAMES = {
  L1: '需求覆盖',
  L2: '影响覆盖',
  L3: '设计正确性',
  L4: '数据与契约',
  L5: 'SaaS 与检查项',
  L6: '发布与回滚',
  L7: '合理性',
  L8: '跨 US 一致性',
}

/** 评审问题 14 类。 */
export const REVIEW_CATEGORIES = [
  'requirement_coverage',
  'impact_coverage',
  'design_correctness',
  'data_contract',
  'saas_checklist',
  'release_rollback',
  'over_design',
  'cross_us',
  'evidence_quality',
  'version_consistency',
  'baseline',
  'tenant_isolation',
  'permission',
  'other',
]

/** A3 分析十步（顺序不可颠倒，§8.3）。 */
export const A3_TEN_STEPS = [
  '变更语义单（change_semantics）',
  '双中枢锚定（接口 + 表.字段）',
  '规则→入口映射（find_entry_points）',
  '调用链与数据读写（blast_radius / data_read_write_paths）',
  '静态代码复核（Read/Grep 关键文件）',
  '运行时证据（可选）',
  '横向逐项检查（DB / 缓存 / MQ / API / 权限 / 租户 / 外部 actor）',
  '缝合：接口↔表边 + 按 owner 去重（stitching）',
  '敏感性裁决：逐消费方过六维度（sensitivity_adjudication）',
  '存量行为对比（baseline_compare）',
  '风险分级（RSK）+ 冲突检测 + owner 汇总（risk_and_conflict）',
]

/**
 * 十步在 `retrieval.stats` 里的留痕键（唯一一份，checks.mjs 与各维度共用）。
 * 第 5 步「运行时证据」是可选的，不设留痕键：有证据写 evidence，没有写 needs_runtime_confirm。
 */
export const A3_STEP_KEYS = [
  'change_semantics',
  'dual_center_anchor',
  'entry_point_mapping',
  'blast_radius',
  'static_review',
  'horizontal_check',
  'interface_table_edge',
  'stitching',
  'sensitivity_adjudication',
  'external_actor_survey',
  'unmodeled_exposure',
  'baseline_compare',
  'risk_and_conflict',
]

/**
 * 横向七类（唯一一份）。历史事故高发区，「没查」与「查了没有」是不同的事实，必须逐项留痕。
 * 归属见 A3_DIMENSIONS[].horizontal —— 每一类只归一个维度，避免并行后重复计数。
 */
export const A3_HORIZONTAL_KINDS = ['db', 'cache', 'mq', 'api', 'permission', 'tenant', 'external']

/** A3 的分析模式：single = 单实例走完（仅 T0）；dimensions = 五维度拆分 + 整合。 */
export const A3_ANALYSIS_MODES = ['single', 'dimensions']

/**
 * A3 五维度（唯一一份定义，§8.3.1）。
 * required   —— 该维度必须标记完成的步骤（缺一即 FAIL）
 * horizontal —— 该维度独占的横向类别（其它维度不得再写，避免顶层计数失真）
 */
export const A3_DIMENSIONS = {
  D1: {
    role: 'business',
    name: '业务影响',
    required: ['entry_point_mapping', 'static_review', 'baseline_compare'],
    horizontal: [],
  },
  D2: {
    role: 'code',
    name: '代码影响',
    required: ['blast_radius', 'static_review'],
    horizontal: [],
  },
  D3: {
    role: 'data_contract',
    name: '数据与接口影响',
    required: ['static_review', 'horizontal_check', 'interface_table_edge'],
    horizontal: ['db', 'cache', 'mq', 'api'],
  },
  D4: {
    role: 'non_functional',
    name: '非功能及运行影响',
    required: ['static_review', 'baseline_compare', 'horizontal_check', 'sensitivity_adjudication'],
    horizontal: ['permission', 'tenant'],
  },
  D5: {
    role: 'external_dependency',
    name: '外部依赖影响',
    required: ['external_actor_survey', 'unmodeled_exposure'],
    horizontal: ['external'],
  },
}

/** 整合者必须标记完成的步骤（不属于任何维度，不参与维度留痕比对）。 */
export const A3_INTEGRATOR_REQUIRED = ['stitching', 'risk_and_conflict']

/** 维度状态。failed 不得当作已完成（缺一整类影响）。 */
export const A3_DIMENSION_STATUS = ['produced', 'degraded', 'failed']

/**
 * D1 业务影响分析的知识来源（唯一一份，§0.3 / §8.3.1）。
 * 只有 business_graph 可给 high；contract_registry / project_skill 封顶 medium。
 */
export const A3_BUSINESS_KNOWLEDGE_SOURCES = ['business_graph', 'l0_l1', 'code_entry_mapping', 'contract_registry', 'project_skill', 'unavailable']

/** 整合者必须做的交叉校验类型。 */
export const A3_CROSS_CHECK_TYPES = [
  'requirement_code_match', // 需求依据与代码证据是否匹配（必做，缺失即 FAIL）
  'duplicate_impact', // 多个维度报出同一触点
  'evidence_conflict', // 两个维度对同一位置的结论相反
  'dimension_gap', // 某条规则没有任何维度认领
  'business_graph_gap', // 业务图谱不可用导致业务链路结论降级
]

/** 三类冲突。 */
export const CONFLICT_TYPES = ['in_flight', 'cross_us', 'contract']

/** 阻断类型（写进 ART-00.blocked_reasons[].type，§14.2）。 */
export const BLOCKED_TYPES = ['human_decision', 'missing_input', 'dependency', 'limit_exceeded', 'baseline_invalid', 'baseline_mismatch']

/** BLOCKED 必须产出的输出（§14.2）；ART-53 仅在 TERMINATED 时产出。 */
export const BLOCKED_OUTPUTS = ['阻断卡（ART-00.blocked_reasons[]）', '用户可见的一句话摘要（cac-status 首行）']

/** 成功度量（阈值仅供报告，不反向驱动产物，§1.7 / §16）。 */
export const METRICS = {
  M1: { name: 'C 规则通过率', threshold: '闸门 100%', phase: 1 },
  M2: { name: '引用失效率', threshold: '≤ 0.02', phase: 1 },
  M3: { name: '覆盖缺口数', threshold: '观察值', phase: 1 },
  M4: { name: '事实源哈希自洽率', threshold: '= 1.00', phase: 1 },
  M5: { name: '独立评审有效性', threshold: '≥ 0.15', phase: 1 },
  M6: { name: '门禁一次通过率', threshold: '≥ 0.60', phase: 1 },
  M7: { name: '回流率', threshold: '≤ 0.30', phase: 1 },
  M8: { name: '人工修改未复核数', threshold: '= 0', phase: 1 },
  M9: { name: '影响召回率', threshold: '二期', phase: 2 },
  M10: { name: '影响精确率', threshold: '二期', phase: 2 },
  M11: { name: '语义幻觉率', threshold: '三期', phase: 3 },
  M12: { name: '交付周期', threshold: '观察值', phase: 1 },
  M13: { name: '接口↔表映射覆盖率', threshold: '二期', phase: 2 },
  M14: { name: '外部 actor 登记率', threshold: '二期', phase: 2 },
  M15: { name: '未建模影响源可见性', threshold: '观察值', phase: 1 },
  M16: { name: 'owner 触达率', threshold: '≥ 0.95', phase: 1 },
  M17: { name: 'AC 可自动化率', threshold: '观察值，一期不设闸门', phase: 1 },
  M18: { name: 'AC→测试落点覆盖率', threshold: '闸门 1.00', phase: 1 },
  M19: { name: '单 US 派发次数', threshold: '闸门 ≤24', phase: 1 },
  M20: { name: '返工收敛率', threshold: '观察值，TERMINATED 不进分母', phase: 1 },
}

/** 指标只有在采集点存在之后才能进闸门（§16.3）。 */
export const GATE_METRICS = {
  1: ['M1', 'M2', 'M4', 'M16', 'M18', 'M19'],
  2: ['M9', 'M10', 'M13', 'M14'],
  3: ['M11'],
}

/** 十三条核心原则（解释分歧时以此为准，§1.6）。 */
export const PRINCIPLES = {
  P1: '需求真实性',
  P2: '证据优先',
  P3: '存量行为保护',
  P4: '决策可解释',
  P5: '审查独立性',
  P6: '人工最终决策',
  P7: '全流程可追溯',
  P8: '自动化不等于无门禁',
  P9: '机器可判定的事不交给 LLM',
  P10: '双中枢而非单中枢',
  P11: '双入口而非单入口',
  P12: '登记即卡点',
  P13: '派发即成本，专业才派发',
}
