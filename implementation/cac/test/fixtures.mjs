/** V6 测试夹具：一份最小自洽的 ART-10/20/25/30/40/50 产物集。 */

export const BASELINE_ID = 'BASE-US-2026-001-01'

/** 构造一份 V6 最小自洽产物集（覆盖 A1–A5 + ART-25）。 */
export function goodArtifacts() {
  const header = (id, bundle, version = 1, type = 'test') => ({
    id, bundle_id: bundle, version, baseline_id: BASELINE_ID, type, content_hash: 'sha256:PLACEHOLDER',
  })

  const art10 = {
    artifact: header('ART-10', 'A1-001', 1, 'source-package'),
    baseline_id: BASELINE_ID,
    source: { source_url: 'https://example.internal/us/1', fetched_at: '2026-12-01T00:00:00Z', content_hash: 'sha256:abc' },
    blocks: [
      { id: 'BLK-001', title: '退款申请入口', scope: 'backend', reason: null, related_assets: ['ASSET-001'] },
      { id: 'BLK-002', title: '弹窗样式', scope: 'frontend', reason: null },
      { id: 'BLK-003', title: '退款接口与字段', scope: 'shared', reason: null, related_assets: ['ASSET-001'] },
    ],
    excluded: [{ block_id: 'BLK-002', category: 'frontend', reason: '纯视觉交互；接口与字段已单独成 BLK-003' }],
    assets: [
      {
        id: 'ASSET-001', path: 'assets/refund.png', type: 'image', kind: 'prototype', parse_status: 'parsed',
        text: '退款金额 [输入框]\n退款渠道 [下拉：原路退回 / 退回余额]',
        description: '退款申请弹窗，含金额与渠道两个输入项',
        backend_signals: ['POST /api/refund/apply', 'refundChannel=ORIGINAL|BALANCE'],
        related_blocks: ['BLK-003'], confidence: 'high', missing_parts: [],
      },
    ],
    gaps: [],
  }

  const art20 = {
    artifact: header('ART-20', 'A2-002', 1, 'requirement-package'),
    baseline_id: BASELINE_ID,
    rules: [
      {
        id: 'R-001',
        description: '退款渠道为退回余额时，退款金额不得超过账户可用余额',
        source: { type: 'explicit', reference: 'ASSET-001 text / BLK-003' },
        confidence: 'high', behavior_change: 'YES', confirmation_required: false,
        decision_status: 'confirmed', category: 'billing', risk: 'HIGH', source_block: 'BLK-003',
      },
    ],
    baseline_behavior: [
      { id: 'BB-001', description: '现有退款接口不做余额校验', evidence: { type: 'static_analysis', reference: 'src/RefundService.java:142' }, change: false },
    ],
    decisions: [], deferred: [], open_questions: [], conflicts: [], scope_errors: [],
  }

  const art25 = {
    artifact: header('ART-25', 'A2-002', 1, 'acceptance-criteria'),
    baseline_id: BASELINE_ID,
    acceptance_criteria: [
      {
        id: 'AC-001',
        rule_ids: ['R-001'],
        title: '余额不足时拒绝退回余额',
        level: 'integration',
        preconditions: ['账户可用余额 100 元'],
        steps: ['发起退款，渠道=退回余额，金额=150'],
        then: [
          { assertion_kind: 'http_status', target: 'response.status', expected: 400, compare: 'eq' },
          { assertion_kind: 'data', target: 'account.balance', expected: 100, compare: 'eq' },
        ],
        role_scope: '财务', tenant_scope: '所有租户',
        automatable: true,
        test_hint: { class: 'RefundServiceBalanceTest', method: 'rejectsWhenBalanceInsufficient', framework: 'JUnit 5' },
        non_automatable_reason: null, manual_verification: null, uncertainty: null,
      },
    ],
  }

  const art30 = {
    artifact: header('ART-30', 'A3-001', 1, 'impact-package'),
    baseline_id: BASELINE_ID,
    change_semantics: {
      entry: 'B',
      before: '退款渠道按原路退回处理',
      after: '新增退回余额渠道并按余额校验',
      unchanged: ['原路退回流程保持不变'],
      entity: 'refund_record.refund_channel',
      dimension_prejudge: { value_domain: true, precision: true, timing: false, historical_data: false, performance: true, idempotency: false },
      source_refs: ['G1-ANSWER-001'],
    },
    retrieval: {
      analysis_mode: 'dimensions',
      static_reviewed: true,
      stats: {
        change_semantics: true, dual_center_anchor: true, entry_point_mapping: true, blast_radius: true,
        static_review: true, horizontal_check: true, interface_table_edge: true, stitching: true,
        sensitivity_adjudication: true, external_actor_survey: true, unmodeled_exposure: true,
        baseline_compare: true, risk_and_conflict: true,
        horizontal: { db: 0, cache: 0, mq: 0, api: 1, permission: 0, tenant: 0, external: 0 },
      },
      dimensions: {
        D1: { status: 'produced', steps: { entry_point_mapping: true, static_review: true, baseline_compare: true }, horizontal: {}, knowledge_source: 'business_graph', business_chain_confidence: 'high' },
        D2: { status: 'produced', steps: { blast_radius: true, static_review: true }, horizontal: {} },
        D3: { status: 'produced', steps: { static_review: true, horizontal_check: true, interface_table_edge: true }, horizontal: { db: 0, cache: 0, mq: 0, api: 1 } },
        D4: { status: 'produced', steps: { static_review: true, baseline_compare: true, horizontal_check: true, sensitivity_adjudication: true }, horizontal: { permission: 0, tenant: 0 } },
        D5: { status: 'produced', steps: { external_actor_survey: true, unmodeled_exposure: true }, horizontal: { external: 0 } },
      },
    },
    cross_checks: [{ type: 'requirement_code_match', finding: '每条 mandatory 触点均有 R-001/AC-001 依据' }],
    impacts: [
      {
        id: 'IMPACT-001',
        rule_refs: ['R-001'],
        acceptance_refs: ['AC-001'],
        impact_type: 'mandatory',
        kind: 'controller',
        target: { module: 'refund', file: 'src/RefundController.java', symbol: 'RefundController.apply', line: 20 },
        evidence: [
          { type: 'static_analysis', reference: 'file:src/RefundController.java:20' },
          { type: 'configuration_proven', reference: 'file:src/config/refund.yaml:3' },
        ],
        risk: 'HIGH',
        risk_rule_hits: ['RSK-05', 'RSK-07'],
        horizontal_kinds: ['api'],
        dimensions: ['D3'],
        owner: '张工',
        business: { biz_function_refs: ['BIZ-0001'] },
        sensitivity: {
          value_domain: true, precision: true, timing: false, historical_data: false, performance: true, idempotency: false,
          insensitive_reason: { timing: '同步请求内完成，不涉及时间窗口', historical_data: '只影响新申请，不回溯历史记录', idempotency: '接口本身幂等键由既有机制保证' },
          verdict: 'sensitive', reason: '金额与渠道影响账务',
        },
        data_contract_refs: ['DC-001'],
      },
    ],
    data_contracts: [
      { id: 'DC-001', table: 'refund_record', field: 'refund_channel', semantic: '退款渠道枚举 ORIGINAL|BALANCE', contract: 'internal', writers: ['RefundService'], readers: ['RefundQueryService'], reconciliation: false, change_policy: 'add_only' },
    ],
    interface_table_edges: [{ interface: 'POST /api/refund/apply', table: 'refund_record', evidence: { type: 'static_analysis', reference: 'file:src/RefundController.java:20' } }],
    biz_functions: [{ id: 'BIZ-0001', name: '退款申请', entry_refs: ['EP-001'] }],
    entry_points: [{ id: 'EP-001', kind: 'rest', path: 'POST /api/refund/apply', evidence: { type: 'static_analysis', reference: 'file:src/RefundController.java:20' } }],
    biz_impact: [{ biz_function_id: 'BIZ-0001', impacts: ['IMPACT-001'], acceptance_note: '请退款业务负责人确认退回余额渠道的校验口径' }],
    external_actors: [],
    external_coverage: { complete: true },
    unmodeled: [],
    unmodeled_check: {
      manual_dba: { checked: true, hit: false }, wild_script: { checked: true, hit: false },
      unregistered_consumer: { checked: true, hit: false }, oral_agreement: { checked: true, hit: false },
    },
    owner_rollup: [{ owner: '张工', impacts: ['IMPACT-001'], summary: '退款渠道路由与校验' }],
    evidence_gaps: [],
    conflicts: [],
    degradations: [],
  }

  const art40 = {
    artifact: header('ART-40', 'A4-001', 1, 'technical-design-package'),
    baseline_id: BASELINE_ID,
    designs: [
      {
        id: 'DESIGN-001', title: '退回余额渠道校验', impact_refs: ['IMPACT-001'], ac_refs: ['AC-001'],
        approach: '在 RefundService 中按 refundChannel 分支，BALANCE 时校验余额并返回 400', section: '3.1',
      },
    ],
    adrs: [
      {
        id: 'ADR-001', title: '余额校验放在 Service 层', context: 'Controller 不做业务校验',
        decision: '新增 RefundService.assertBalanceEnough', options: [
          { name: 'Service 层校验', selected: true, rejected_because: null, consequence: '符合分层' },
          { name: 'Controller 层校验', selected: false, rejected_because: '业务逻辑不进 Controller', consequence: '违反分层约定' },
        ], consequences: ['便于复用与测试'], references: ['DESIGN-001'],
      },
    ],
    file_changes: [
      { seq: 1, path: 'src/test/java/RefundServiceBalanceTest.java', operation: 'add', kind: 'test', design_refs: ['DESIGN-001'], impact_refs: ['IMPACT-001'], ac_refs: ['AC-001'], reason: '先写失败测试（TDD）' },
      { seq: 2, path: 'src/main/java/RefundService.java', operation: 'modify', kind: 'production', design_refs: ['DESIGN-001'], impact_refs: ['IMPACT-001'], reason: '实现余额校验' },
    ],
    ac_test_mapping: [
      {
        ac_id: 'AC-001', design_ref: 'DESIGN-001',
        test_files: [{ path: 'src/test/java/RefundServiceBalanceTest.java', method: 'rejectsWhenBalanceInsufficient', framework: 'JUnit 5', seq: 1 }],
        coverage: 'full', note: null, stub_requirements: ['AccountService'], fixtures: ['账户余额 100 元'],
      },
    ],
    migration: { required: false, reason: '不涉及表结构变更' },
    compatibility: { required: true, strategy: '接口字段只增不改，旧渠道行为不变', contracts: ['POST /api/refund/apply（RefundController.apply / src/RefundController.java）—— 新增 refundChannel=BALANCE'], deviations: [] },
    observability: { logging: '记录渠道与余额校验结果', metrics: 'refund_balance_reject_total', tracing: '沿用 traceId', audit: '退款申请审计日志' },
    rollback: { strategy: '回滚应用版本', data_rollback: '无数据结构变更，无需数据回滚', release_order: '先发布应用，再开放渠道开关', gray_strategy: '按租户灰度开启 BALANCE 渠道' },
    checklist: [],
  }

  const art50 = {
    artifact: header('ART-50', 'A5-001', 1, 'review-report'),
    baseline_id: BASELINE_ID,
    conclusion: 'PASS',
    issues: [],
    conditions: [],
    revision_instructions: [],
    ac_verification: [
      { ac_id: 'AC-001', verdict: 'pass', assertion_check: 'then[0] 为 http_status 400 + data 余额不变，可写成断言', test_mapping_check: 'RefundServiceBalanceTest.rejectsWhenBalanceInsufficient 与 test_hint 一致', issue: null },
    ],
    independent_verification: {
      queries: [
        { query: 'RefundController.apply 调用方', scope: 'src/main/java', reused_from_a3: false },
        { query: '退款 租户隔离 tenant 路径', scope: 'src/main/java', reused_from_a3: false },
        { query: 'refund feature flag config 开关', scope: 'src/main/resources', reused_from_a3: false },
        { query: 'IMPACT-001 调用链复核', scope: 'src/main/java', reused_from_a3: false },
        { query: 'RefundController.java 实现', scope: 'src/main/java', reused_from_a3: false },
        { query: 'AccountService 余额读取', scope: 'src/main/java', reused_from_a3: false },
        { query: 'refund_channel 数据读写', scope: 'src/main/java', reused_from_a3: false },
        { query: 'RefundService 幂等与并发', scope: 'src/main/java', reused_from_a3: false },
        { query: '退款接口 MQ 消费方', scope: 'src/main/java', reused_from_a3: false },
        { query: 'refund 历史数据兼容', scope: 'src/main/resources', reused_from_a3: false },
      ],
      layers_reviewed: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8'],
      missed_impacts: ['IMPACT-009'],
      project_skill_missing: ['project-tenant'],
    },
    checklist: [],
  }

  return {
    'ART-00': { artifact: { id: 'ART-00', type: 'workflow-manifest', version: 1 }, us_id: 'US-2026-001', status: 'WAITING_G1', approvals: {}, answers: [], dispatches: [], degradations: [], counters: {} },
    'ART-10': art10,
    'ART-20': art20,
    'ART-25': art25,
    'ART-30': art30,
    'ART-40': art40,
    'ART-50': art50,
  }
}

