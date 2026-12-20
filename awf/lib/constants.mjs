/**
 * AWF 常量与枚举的唯一事实源。
 *
 * 状态机、C 规则、风险规则、产物路径、派发预算、门禁阻断项与 AC 契约都只在这里登记。
 * 其他模块与文档只引用这里的键名，不另立第二份语义。
 */

// ── 流程状态（§13）────────────────────────────────────────────────────────────

export const STATES = [
  '已创建',
  '基线已确认',
  '需求获取中',
  '需求结构化中',
  '等待需求确认',
  '基线已冻结',
  '影响分析中',
  '等待影响确认',
  '技术设计中',
  '独立评审中',
  '条件关闭中',
  '设计返工',
  '重建基线',
  '等待依赖',
  '等待交付确认',
  '已完成',
  '阻塞',
  '已终止',
]

export const STATE_OWNER = {
  已创建: 'A0',
  基线已确认: 'WF1',
  需求获取中: 'WF1',
  需求结构化中: 'WF1',
  等待需求确认: 'A0 / WF1 暂停',
  基线已冻结: 'B0（已完成）',
  影响分析中: 'WF2',
  等待影响确认: 'A0 / WF2 暂停',
  技术设计中: 'WF2',
  独立评审中: 'WF2',
  条件关闭中: 'A0 / WF2 暂停',
  设计返工: 'WF2；跨域经 A0',
  重建基线: '无，等待交接',
  等待依赖: '当前环节暂停',
  等待交付确认: 'A0 / WF2 暂停',
  已完成: 'A0',
  阻塞: 'A0',
  已终止: 'A0',
}

export const TERMINAL_STATES = ['已完成', '已终止']

/** 允许的流程迁移边（T1–T26）。终态没有出边。 */
export const ALLOWED_TRANSITIONS = {
  已创建: ['基线已确认', '等待依赖', '阻塞', '已终止'],
  基线已确认: ['需求获取中', '等待依赖', '阻塞', '已终止'],
  需求获取中: ['需求结构化中', '等待依赖', '阻塞', '已终止'],
  需求结构化中: ['等待需求确认', '需求获取中', '等待依赖', '阻塞', '已终止'],
  // 等待需求确认 → 需求结构化中/需求获取中：回答 G1 问题后的恢复（§2.5.3）或驳回（T7）
  等待需求确认: ['基线已冻结', '需求结构化中', '需求获取中', '等待依赖', '阻塞', '已终止'],
  基线已冻结: ['影响分析中', '重建基线', '等待依赖', '阻塞', '已终止'],
  影响分析中: ['影响分析中', '等待影响确认', '等待依赖', '阻塞', '已终止'],
  等待影响确认: ['技术设计中', '影响分析中', '等待依赖', '阻塞', '已终止'],
  技术设计中: ['独立评审中', '设计返工', '等待依赖', '阻塞', '已终止'],
  独立评审中: ['等待交付确认', '条件关闭中', '设计返工', '等待依赖', '阻塞', '已终止'],
  条件关闭中: ['独立评审中', '等待交付确认', '设计返工', '等待依赖', '阻塞', '已终止'],
  // 按 ART-50.revision_instructions 定向回 A3/A4，或置重新基线
  设计返工: ['影响分析中', '技术设计中', '重建基线', '等待依赖', '阻塞', '已终止'],
  重建基线: ['需求获取中', '需求结构化中', '基线已冻结', '等待依赖', '阻塞', '已终止'],
  // 解除依赖后回原阶段（原阶段由 wait_return_status 记录；允许任何非终态）
  等待依赖: STATES.filter((s) => !TERMINAL_STATES.includes(s)),
  等待交付确认: ['已完成', '设计返工', '重建基线', '影响分析中', '技术设计中', '独立评审中', '阻塞', '已终止'],
  // 人工解除后回到指定状态（T25）
  阻塞: STATES.filter((s) => !TERMINAL_STATES.includes(s)),
  已完成: [],
  已终止: [],
}

// ── 产物与视图（§12）──────────────────────────────────────────────────────────

export const ARTIFACTS = {
  'ART-00': {
    id: 'ART-00',
    name: '工作流清单',
    dir: '00-workflow',
    file: 'workflow-manifest.yaml',
    type: 'workflow-manifest',
    writer: 'A0',
    sources: [],
  },
  'ART-10': {
    id: 'ART-10',
    name: '需求快照包',
    dir: '01-source',
    file: 'source-package.yaml',
    type: 'source-package',
    writer: 'A1',
    sources: [],
  },
  'ART-20': {
    id: 'ART-20',
    name: '需求包（含 AC）',
    dir: '02-requirement',
    file: 'requirement-package.yaml',
    type: 'requirement-package',
    writer: 'A2',
    sources: ['ART-10'],
  },
  'ART-30': {
    id: 'ART-30',
    name: '影响包',
    dir: '03-impact',
    file: 'impact-package.yaml',
    type: 'impact-package',
    writer: 'A3',
    sources: ['ART-10', 'ART-20'],
  },
  'ART-40': {
    id: 'ART-40',
    name: '设计包',
    dir: '04-design',
    file: 'technical-design-package.yaml',
    type: 'technical-design-package',
    writer: 'A4',
    sources: ['ART-20', 'ART-30'],
  },
  'ART-50': {
    id: 'ART-50',
    name: '评审报告',
    dir: '05-review',
    file: 'review-report.yaml',
    type: 'review-report',
    writer: 'A5',
    sources: ['ART-10', 'ART-20', 'ART-30', 'ART-40'],
  },
}

/** 按需渲染视图：不是版本化产物，不参与任何判定。 */
export const VIEWS = {
  'ART-11': { id: 'ART-11', name: '后端范围视图', dir: '01-source', file: 'backend-scope.md', from: ['ART-10'] },
  'ART-21': { id: 'ART-21', name: '需求澄清视图', dir: '02-requirement', file: 'requirement-clarification.md', from: ['ART-20'] },
  'ART-26': { id: 'ART-26', name: '问题清单', dir: '02-requirement', file: 'open-questions.md', from: ['ART-00', 'ART-10', 'ART-20'] },
  'ART-31': { id: 'ART-31', name: '影响分析视图', dir: '03-impact', file: 'impact-analysis.md', from: ['ART-30'] },
  'ART-41': { id: 'ART-41', name: '技术设计视图', dir: '04-design', file: 'technical-design.md', from: ['ART-40'] },
  'ART-51': { id: 'ART-51', name: '评审报告视图', dir: '05-review', file: 'review-report.md', from: ['ART-50'] },
  'ART-53': { id: 'ART-53', name: '终止报告', dir: '05-review', file: 'termination-report.md', from: ['ART-00', 'ART-30', 'ART-40', 'ART-50'] },
}

export const ARTIFACT_STATUSES = ['草稿', '定稿', '已替代', '已过期']

// ── 枚举（§0.3）───────────────────────────────────────────────────────────────

export const CHANGE_TIERS = ['轻量', '标准', '严格']
export const RISKS = ['阻断', '高', '中', '低', '提示']
export const RISK_ORDER = Object.fromEntries(RISKS.map((r, i) => [r, i]))
export const RISK_FLOOR = '中'
export const IMPACT_TYPES = ['必改', '可能', '只读']
export const EVIDENCE_TYPES = ['图谱证明', '静态分析', '运行时证明', '配置证明', '契约声明', '历史提交', '启发式', '待运行时确认']
export const EVIDENCE_FOR_MANDATORY = ['图谱证明', '静态分析', '运行时证明', '配置证明']
export const EVIDENCE_HARD_TYPES = ['静态分析', '运行时证明']
export const EVIDENCE_GAP_FIELDS = ['what', 'why_static_insufficient', 'would_mislead', 'how_to_fill']
export const EVIDENCE_REQUIRED_FIELDS = {
  图谱证明: ['reference', 'graph_version', 'commit'],
  静态分析: ['reference'],
  运行时证明: ['reference', 'time_window'],
  配置证明: ['reference', 'config_key', 'source_env'],
  契约声明: ['reference', 'registry_id'],
  历史提交: ['reference'],
  启发式: ['inference_chain'],
  待运行时确认: [],
}
export const RULE_SOURCE_TYPES = ['显式', '规范', '现状', '推断', '未知', '人工']
export const RULE_CATEGORIES = ['功能', '数据', '接口', '权限', '租户', '计费', '非功能', '兼容']
export const DECISION_STATUS = ['已确认', '待确认', '已否决', '假设']
export const BEHAVIOR_CHANGE = ['是', '否', '未知']
export const CONFIDENCE = ['高', '中', '低']
export const PARSE_STATUS = ['已解析', '部分解析', '无法识别', '格式不支持']
export const SCOPES = ['后端', '共用', '前端', '本期不做', '未知']
export const CHECKLIST_RESULTS = ['通过', '失败', '不适用']
export const CONCLUSIONS = ['通过', '有条件通过', '不通过']
export const AC_LEVELS = ['单元', '集成', '契约']
export const ASSERTION_KINDS = ['异常', '返回值', '数据', '调用次数', '日志', 'HTTP状态']
export const AC_LEVELS_CONFIG = AC_LEVELS
export const ASSERTION_KINDS_CONFIG = ASSERTION_KINDS
export const FILE_CHANGE_KINDS = ['生产', '测试', '迁移', '配置']
export const FILE_OPERATIONS = ['新增', '修改', '删除']
export const DISPATCH_ROLES = ['A1', 'A2', 'A3', 'A4', 'A5']
export const DISPATCH_PURPOSES = ['产出', '修订', '整合']
export const DISPATCH_RESULTS = ['已产出', '空返回', '超时', '越界']
export const COUNTED_AGAINST = ['stage_budget', 'rework_budget']
export const TERMINATION_REASONS = ['返工超限', '门禁退回超限', '预算耗尽', '不可恢复缺陷']
export const APPROVAL_STATUS = ['未开始', '通过', '驳回']
export const REJECT_TARGETS = ['A1', 'A2', 'A3', 'A4']
export const EXTERNAL_ACTOR_KINDS = ['调度任务', '集成作业', '人工DBA', '低代码平台', '外部系统']
export const EXTERNAL_TARGET_TYPES = ['接口', '表', '主题', '中间平台']
export const EXTERNAL_DIRECTIONS = ['读', '写', '读写']
export const DATA_CONTRACT_SCOPES = ['内部', '外部']
export const KNOWLEDGE_SOURCES = ['业务图谱', '知识层', '代码入口映射', '契约登记', '项目技能', '不可用']
export const UNMODELED_KINDS = ['未登记写入方', '未登记消费方', '人工DBA', '野生脚本', '口头约定', '未建模业务']
export const UNMODELED_CHECK_KINDS = ['manual_dba', 'wild_script', 'unregistered_consumer', 'oral_agreement']
export const SENSITIVITY_DIMENSIONS = ['value_domain', 'precision', 'timing', 'historical_data', 'performance', 'idempotency']
export const SENSITIVITY_VERDICTS = ['敏感', '不敏感', '未知']
export const GAP_TYPES = ['附件缺失', '图片无法识别', '文本有歧义', '链接缺失', '外部引用不可达', '图片数量超限']
export const BIZ_IMPACT_KINDS = ['行为变更', '数据语义', '契约', '权限', '非功能']
export const ADR_STATUSES = ['提议', '已采纳', '已否决', '已替代']
export const AC_VERIFICATION_VERDICTS = ['通过', '偏弱', '错误']
export const A5_CONCLUSION_TO_GATE = ['通过', '有条件通过', '不通过']
export const REVIEW_ISSUE_LEVELS = ['阻断', '提示']
export const REVIEW_ISSUE_STATUSES = ['未关闭', '已关闭', '已接受']
export const CONDITION_STATUSES = ['未关闭', '已关闭']

// ── AC 契约默认值（配置根 acceptance 段的兜底，逐键回落）──────────────────────
export const ACCEPTANCE_DEFAULTS = {
  levels: AC_LEVELS,
  assertion_kinds: ASSERTION_KINDS,
  automatable_required_fields: ['test_hint'],
  id_pattern: 'AC-\\d{3}',
  min_assertions_per_ac: 1,
}

// ── C 规则总表（§4.2）────────────────────────────────────────────────────────
// C18 保留编号不复用（retired: true），共 29 个编号。

export const CHECKS = {
  C01: { name: '每条非已否决规则都被某个 acceptance_criteria[].rule_ids 覆盖', strength: 'A', timing: '门禁前', stages: ['A2'] },
  C02: { name: '不存在「推断 + confirmation_required=true + 已确认」；推断转已确认必须有 DEC 或人工来源', strength: 'A', timing: '门禁前', stages: ['A2'] },
  C03: { name: '每个必改触点的 rule_refs 或 acceptance_refs 至少一个指向存在的 A2 条目', strength: 'A', timing: '门禁前', stages: ['A3'] },
  C04: { name: '存在阻断/高 风险时 G2 已完成', strength: 'A', timing: '门禁后', stages: ['A3'] },
  C05: { name: '每个必改触点都出现在某个 designs[].impact_refs 且出现在某个 file_changes[].impact_refs', strength: 'A', timing: '门禁前', stages: ['A4'] },
  C06: { name: '每个 DESIGN 至少被一个 ADR 的 references[] 覆盖；migration.required=true 时必须存在 ADR', strength: 'A', timing: '门禁前', stages: ['A4'] },
  C07: { name: '存在契约类触点时 compatibility.required=true、strategy 非空、contracts[] 覆盖这些触点', strength: 'A', timing: '门禁前', stages: ['A4'] },
  C08: { name: 'A5 结论非不通过且无 status=未关闭 的级别=阻断问题', strength: 'A', timing: '门禁前', stages: ['A5'] },
  C09: { name: 'A2–A5 的 *_ref 与当前上游版本一致；*_text 类重渲染可豁免', strength: 'A', timing: '门禁前', stages: ['A2', 'A3', 'A4', 'A5'] },
  C10: { name: '关键人工修改后，对应门禁已重新确认，且 decided_at 晚于修改时间', strength: 'A', timing: '门禁后', stages: ['门禁'] },
  C11: { name: '每个 DESIGN 的 impact 引用有效且可回溯到规则；每个文件变更都挂 DESIGN 与 IMPACT', strength: 'A', timing: '门禁前', stages: ['A4'] },
  C12: { name: '所有产物与 ART-00 输入版本一致；环境基线有效（§3.3）', strength: 'A', timing: '门禁前', stages: ['全阶段'] },
  C13: { name: 'ART-10 每个内容块有 scope；前端/本期不做 在 excluded[] 给理由；图片独有信息已单独成块', strength: 'B', timing: '门禁前', stages: ['A1'] },
  C14: { name: 'ART-10 的 source/快照/资产可追溯；图片四态与识读字段齐全；非已解析有 missing_parts 与 gap', strength: 'A', timing: '门禁前', stages: ['A1'] },
  C15: { name: '适用当前阶段的检查项全部有结论；不适用 均有理由', strength: 'A', timing: '门禁前', stages: ['A1', 'A2', 'A3', 'A4', 'A5'] },
  C16: { name: '批次模式下触点重叠的 US 均已在 ART-00.batch 登记并以 depends_on 或 conflicts_with 处理', strength: 'A', timing: '门禁前', stages: ['A3'] },
  C17: { name: '覆盖矩阵由适配器复算：ref_id/design_id/section 一致；未覆盖/部分覆盖 行必须有 coverage_notes 说明', strength: 'A', timing: '门禁前', stages: ['A4'] },
  C18: { name: '保留编号，不定义规则', strength: '—', timing: '—', stages: [], retired: true },
  C19: { name: '引用文档 status=有效；applicable_modules 与本 US 模块交集非空', strength: 'A', timing: '门禁前', stages: ['A2', 'A4'] },
  C20: { name: '迁移与回滚成对；DDL 含不可逆操作时必须有人工签署的 risk_acceptance', strength: 'B', timing: '门禁前', stages: ['A4'] },
  C21: { name: '六维度敏感性裁决已逐点完成：必改触点六维度全为布尔；false 有 insensitive_reason；未知挂 evidence_gap', strength: 'A', timing: '门禁前', stages: ['A3'] },
  C22: { name: '外部 actor 已登记且与平台快照核对；契约声明必须 verified=true 与 snapshot_ref；覆盖不完整必须有 unmodeled', strength: 'A', timing: '门禁前', stages: ['A3'] },
  C23: { name: '数据契约已登记且口径唯一；外部字段口径变更须有 add_only 替代方案或 semantic_change_waiver', strength: 'A', timing: '门禁前', stages: ['A3'] },
  C24: { name: '未建模影响源已显式暴露：unmodeled[] 必须存在；每条四要素齐全；unmodeled_check 四类已检查', strength: 'A', timing: '门禁前', stages: ['A3'] },
  C25: { name: 'AC→测试落点闭合（TDD 门）：可自动化 AC 有测试落点；ac_id 存在；测试 seq 早于生产；部分/无有 note', strength: 'A', timing: '门禁前', stages: ['A4'] },
  C26: { name: 'AC 可测试性：字段齐全、assertion_kind 与 expected 完整；test_hint 或人工验证齐全；资金/权限/租户有负向 AC', strength: 'A', timing: '门禁前', stages: ['A2'] },
  C27: { name: '问题清单闭环：ART-26 全部问题都在 ART-00.answers[] 有非空答复并带 answered_at 与 source', strength: 'A', timing: '门禁前', stages: ['G1'] },
  C28: { name: '需求基线冻结一致：baseline_freeze 存在且 passed=true；版本一致；G1 通过且早于冻结', strength: 'A', timing: '门禁前', stages: ['B0', 'WF2 入口'] },
  C29: { name: '派发合规：角色白名单；整合仅 A3；阶段与总量预算；dispatches 非空；超预算有降级留痕', strength: 'A', timing: '门禁前', stages: ['全阶段'] },
}

export const STAGE_PRE_GATE = {
  A1: ['C13', 'C14'],
  A2: ['C01', 'C02', 'C19', 'C26'],
  G1: ['C27'],
  B0: ['C28', 'C12', 'C09'],
  A3: ['C03', 'C21', 'C22', 'C23', 'C24'],
  A4: ['C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C19', 'C20', 'C25'],
  A5: ['C08', 'C09', 'C12', 'C15'],
  G2: ['C12', 'C28', 'C29'],
  G3: ['C01', 'C02', 'C03', 'C05', 'C06', 'C07', 'C08', 'C09', 'C11', 'C12', 'C15', 'C17', 'C19', 'C20', 'C25', 'C26', 'C27', 'C28', 'C29'],
}

/** 每次迁移前全量重跑的子集（C12 环境基线、C29 派发合规）。 */
export const TRANSITION_SWEEP = ['C12', 'C29']

/** 门禁后执行的规则（§4.1）。 */
export const POST_GATE_CHECKS = ['C04', 'C10']

/** G3 前置 P04 要求通过的规则。 */
export const G3_REQUIRED_CHECKS = ['C01', 'C02', 'C03', 'C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C19', 'C20', 'C25', 'C26', 'C27', 'C28']

// ── 门禁阻断项 / 前置（§6.7 / §8.11 / §11.4）────────────────────────────────

export const G1_BLOCKERS = [
  'G1-B01 有 rules[] 无 source.type 或 source.reference',
  'G1-B02 有 rules[] 无对应 AC',
  'G1-B03 存在「推断 + confirmation_required=true + 已确认」',
  'G1-B04 存在未答复的问题、缺口、冲突或 scope=未知',
  'G1-B05 存在 decision_status=待确认 且未在问题清单答复中解决',
  'G1-B06 后端范围清单为空，或 scope=未知 未处置',
  'G1-B07 CONFLICT 未处理',
  'G1-B08 前端/excluded[] 无理由',
  'G1-B09 scope_errors[] 未关闭',
  'G1-B10 gaps[] 未逐条处理',
  'G1-B11 ART-26 中仍有未答复条目（C27）',
]
export const G1_BLOCKER_IDS = ['G1-B01', 'G1-B02', 'G1-B03', 'G1-B04', 'G1-B05', 'G1-B06', 'G1-B07', 'G1-B08', 'G1-B09', 'G1-B10', 'G1-B11']

export const G2_BLOCKERS = [
  'G2-B01 阻断 未经人工确认',
  'G2-B02 阻断/高 且 evidence_gap 非空，未补证也未记入 accepted_gaps',
  'G2-B03 必改 无有效证据',
  'G2-B04 高风险缺口未处理',
  'G2-B05 change_semantics 缺失：入口 B 的变更没有变/不变清单与六维度预判',
  'G2-B06 unmodeled[] 未暴露：存在观测到的未登记写入方或调用方，但 unmodeled[] 为空且 unmodeled_check 无对应留痕（C24）',
  'G2-B07 contract=外部 字段语义改变未处置（RSK-13 命中且无 add_only 替代方案或无 semantic_change_waiver）',
  'G2-B08 external_actors[] 中 verified=false 的 actor 挂了 必改 触点',
]
export const G2_BLOCKER_IDS = ['G2-B01', 'G2-B02', 'G2-B03', 'G2-B04', 'G2-B05', 'G2-B06', 'G2-B07', 'G2-B08']

export const G2_MUST_CONFIRM = [
  '影响面是否完整（对照 §8.3 十步逐项核对）',
  '风险分级是否合理（对照 RSK 命中，含 RSK-13~16）',
  '必改 是否都是真必改',
  '可能 是否已明确「不改」的理由',
  '证据缺口是否接受',
  '跨 US 冲突如何排期',
  'biz_impact[] 是否覆盖了所有受影响业务功能',
  '外部 actor 是否已逐条与平台快照核对，未建模影响源是否已逐类过检查清单',
]

export const G3_PREREQUISITES = [
  'G3-P01 A5 结论为 通过，或 有条件通过 且 conditions[] 全部 已关闭',
  'G3-P02 无 status=未关闭 的 级别=阻断 问题',
  'G3-P03 G1、G2 均为 通过',
  'G3-P04 C01/C02/C03/C05/C06/C07/C11/C15/C17/C19/C20/C25/C26/C27/C28 全通过',
  'G3-P05 rollback 四段（strategy/data_rollback/release_order/gray_strategy）均有内容',
  'G3-P06 无 已过期 产物',
  'G3-P07 批次模式下 ART-00.batch 冲突全部关闭',
  'G3-P08 compatibility.deviations[] 每项有 waiver_ref（架构角色签署）',
  'G3-P09 不可逆 DDL 有 risk_acceptance',
  'G3-P10 accepted_gaps[] 每项有 mitigation',
]
export const G3_PREREQ_IDS = ['G3-P01', 'G3-P02', 'G3-P03', 'G3-P04', 'G3-P05', 'G3-P06', 'G3-P07', 'G3-P08', 'G3-P09', 'G3-P10']

// ── 风险规则（§4.4）──────────────────────────────────────────────────────────

export const RSK_RULES = {
  'RSK-01': { level: '阻断', text: '触点命中租户上下文路径且该文件同时命中数据读写写路径' },
  'RSK-02': { level: '阻断', text: '删除数据表/字段/对外接口，或 DDL 含 DROP/TRUNCATE' },
  'RSK-03': { level: '阻断', text: '触点命中权限检查点且变更移除了校验注解/条件' },
  'RSK-04': { level: '阻断', text: '变更文件所属模块属于计费模块且触及金额/账务字段' },
  'RSK-05': { level: '高', text: '数据写路径变更（data_read_write_paths 中 write=true 的路径被修改）' },
  'RSK-06': { level: '高', text: '权限点新增/删除/改名' },
  'RSK-07': { level: '高', text: '契约类触点发生变化' },
  'RSK-08': { level: '高', text: '动态配置控制主流程分支' },
  'RSK-09': { level: '高', text: '命中特殊租户逻辑且变更影响该分支' },
  'RSK-10': { level: '中', text: '间接依赖 / Job / 缓存 / 只读表 / 异步链路' },
  'RSK-11': { level: '低', text: '边缘引用 / 仅日志监控' },
  'RSK-12': { level: '提示', text: '仅参考，不产生变更' },
  'RSK-13': { level: '阻断', text: '变更字段 contract=外部，且 sensitivity.precision/value_domain/historical_data 任一为真' },
  'RSK-14': { level: '高', text: '变更接口存在调度类消费方（external_actors[].kind=调度任务），且该消费方 idempotent=false' },
  'RSK-15': { level: '高', text: '变更字段存在 binlog 观测到但未登记的写入账号' },
  'RSK-16': { level: '高', text: '变更字段参与对账规则（data_contracts[].reconciliation=true），或该表存在对账作业' },
}

export function riskFromHits(hits) {
  const levels = (Array.isArray(hits) ? hits : []).map((h) => RSK_RULES[h]?.level).filter(Boolean)
  if (levels.length === 0) return RISK_FLOOR
  return levels.reduce((worst, level) => (RISK_ORDER[level] < RISK_ORDER[worst] ? level : worst), RISKS[0])
}

// ── A3 维度与横向分类（§8.3.1）──────────────────────────────────────────────

export const A3_DIMENSIONS = {
  D1: { id: 'D1', name: '业务影响', horizontal: [], required: ['entry_point_mapping', 'static_review', 'baseline_compare'] },
  D2: { id: 'D2', name: '代码影响', horizontal: [], required: ['blast_radius', 'static_review'] },
  D3: { id: 'D3', name: '数据与接口影响', horizontal: ['db', 'cache', 'mq', 'api'], required: ['static_review', 'horizontal_check', 'interface_table_edge'] },
  D4: { id: 'D4', name: '非功能及运行影响', horizontal: ['permission', 'tenant'], required: ['static_review', 'baseline_compare', 'horizontal_check', 'sensitivity_adjudication'] },
  D5: { id: 'D5', name: '外部依赖影响', horizontal: ['外部依赖'], required: ['external_actor_survey', 'unmodeled_exposure'] },
}
export const A3_DIMENSION_STATUS = ['已产出', '降级', '失败']
export const A3_HORIZONTAL_KINDS = ['db', 'cache', 'mq', 'api', 'permission', 'tenant', '外部依赖']
export const A3_CROSS_CHECK_TYPES = ['requirement_code_match', 'duplicate_impact', 'evidence_conflict', 'dimension_gap', 'business_graph_gap']
export const A3_ANALYSIS_MODES = ['五维度', '单实例']
export const A3_STEPS = ['change_semantics', 'dual_center_anchor', 'entry_point_mapping', 'blast_radius', 'static_review', 'runtime_evidence', 'horizontal_check', 'stitching', 'sensitivity_adjudication', 'baseline_compare', 'risk_and_conflict', 'external_actor_survey', 'unmodeled_exposure']

// ── 派发预算与上限（配置根的兜底，逐键回落）──────────────────────────────────
export const DISPATCH_BUDGET = {
  per_us: 20,
  per_stage: { A1: 1, A2: 1, A3: 6, A4: 1, A5: 1, B0: 0 },
}
export const LIMITS = {
  wf2_rework_round: 2,
  g1_rejection: 2,
  g2_rejection: 2,
  g3_rejection: 2,
  agent_null_retry: 1,
}
export const DEFAULT_BUDGETS = {
  a1_images_max: 10,
  a5_independent_queries_min: 10,
  a5_mandatory_caller_queries_min: 1,
  a5_contract_consumer_queries_min: 1,
  a5_tenant_queries_min: 1,
  a5_config_queries_min: 1,
  file_changes_max: 25,
  new_files_max: 3,
}

export const DEFAULT_CONFIG_PATH = 'awf/awf-config.yaml'

export const CHANGE_CLASSES = {
  原文变更: { rerun_from: 'A1', gates: ['G1', 'G2', 'G3'], semantic: true, rebaseline: true },
  范围变更: { rerun_from: 'A1', gates: ['G1', 'G2', 'G3'], semantic: true, rebaseline: true },
  规则变更: { rerun_from: 'A2', gates: ['G1', 'G2', 'G3'], semantic: true, rebaseline: true },
  AC变更: { rerun_from: 'A2', gates: ['G1', 'G2', 'G3'], semantic: true, rebaseline: true },
  决策变更: { rerun_from: 'A2', gates: ['G1', 'G2', 'G3'], semantic: true, rebaseline: true },
  需求措辞: { rerun_from: null, gates: [], semantic: false, rebaseline: false, render_only: true },
  触点变更: { rerun_from: 'A3', gates: ['G2', 'G3'], semantic: true, rebaseline: false },
  影响措辞: { rerun_from: null, gates: [], semantic: false, rebaseline: false, render_only: true },
  设计变更: { rerun_from: 'A4', gates: ['G3'], semantic: true, rebaseline: false },
  评审变更: { rerun_from: 'A5', gates: ['G3'], semantic: true, rebaseline: false },
  检查项版本: { rerun_from: '按适用阶段', gates: ['对应阶段'], semantic: true, rebaseline: true },
  代码基线命中: { rerun_from: 'A3', gates: ['G2', 'G3'], semantic: true, rebaseline: false },
  代码基线未命中: { rerun_from: null, gates: [], semantic: false, rebaseline: false },
}

export const TEXT_ONLY_FIELDS = ['description', 'notes', 'reason', 'title']

/** 默认缺失行为（paths 中每个项必须声明 missing）。 */
export const PATH_MISSING_BEHAVIORS = ['block-creating', 'block-stage', 'block-artifact', 'evidence-gap', 'fallback-skeleton']

/** 契约类触点的机械判定（C07/C25/RSKS 共用同一口径）。 */
export function isContractImpact(impact) {
  if (!impact || typeof impact !== 'object') return false
  if (impact.contract === true || impact.is_contract === true) return true
  if (impact.kind === '契约' || impact.category === '契约') return true
  const target = impact.target && typeof impact.target === 'object' ? impact.target : {}
  if (['契约', '接口', 'API', 'REST', 'MQ', 'Dubbo', 'api', 'mq'].includes(target.type) || ['接口', '契约'].includes(target.kind)) return true
  if (Array.isArray(impact.horizontal_kinds) && impact.horizontal_kinds.includes('api')) return true
  return false
}

export function checksForStage(stage) {
  const list = STAGE_PRE_GATE[stage] ?? []
  const out = [...list]
  for (const id of TRANSITION_SWEEP) if (!out.includes(id)) out.push(id)
  return out
}
