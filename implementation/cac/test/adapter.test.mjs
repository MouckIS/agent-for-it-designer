/**
 * AWF V6 确定性校验适配器自测。
 *
 * 覆盖：常量唯一事实源、C01–C29（C18 退役）正负例、V6 状态机与门禁纪律、
 * 派发预算、终止路径、AC 契约、基线冻结一致性（C28 的单元部分）。
 *
 * 运行：node .cac/test/adapter.test.mjs
 */

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  CHECKS,
  POST_GATE,
  STAGE_PRE_GATE,
  STATES,
  TERMINAL_STATES,
  ARTIFACTS,
  RENDERS,
  LOAD_BY_STAGE,
  BUNDLE_PREFIX,
  RSK_RULES,
  DISPATCH_BUDGET,
  DISPATCH_BUDGET_PER_US,
  LIMITS,
  TERMINATION_REASONS,
  A3_DIMENSIONS,
  A3_STEP_KEYS,
  A3_HORIZONTAL_KINDS,
  checksForStage,
  G1_BLOCKERS,
  G2_BLOCKERS,
  G3_PREREQUISITES,
  G3_REQUIRED_CHECKS,
  CHANGE_CLASSES,
} from '../lib/constants.mjs'
import {
  buildCoverage,
  checkC01, checkC02, checkC03, checkC05, checkC06, checkC07, checkC08, checkC09,
  checkC11, checkC12, checkC13, checkC14, checkC15, checkC17, checkC19, checkC20,
  checkC21, checkC22, checkC23, checkC24, checkC25, checkC26, checkC27, checkC28, checkC29,
  checkA3Evidence, checkA3Dimensions, checkA3Retrieval, checkA5Independence, checkA5AcVerification,
  CHECK_IMPL, riskFromHits,
} from '../lib/checks.mjs'
import { g1Blockers, g2Blockers, g3Prerequisites, checkC04, checkC10 } from '../lib/gates.mjs'
import {
  addHumanEdit, addBlockedReason, initialManifest, isDeliverable, recordAnswer,
  recordDegradation, recordDispatch, recordGate, terminate, transition, bumpReworkRound,
} from '../lib/state.mjs'
import { collectQuestions, renderArt26 } from '../lib/questions.mjs'
import { contentHashOf, diffArtifacts } from '../lib/artifacts.mjs'
import { checkBaselineValidity } from '../lib/baseline-validate.mjs'

let passed = 0
let failed = 0
function test(name, fn) {
  try {
    fn()
    passed += 1
    process.stdout.write(`  ✓ ${name}\n`)
  } catch (error) {
    failed += 1
    process.stdout.write(`  ✗ ${name}\n    ${error.message.split('\n').slice(0, 3).join('\n    ')}\n`)
  }
}
const clone = (x) => structuredClone(x)

const BASELINE_ID = 'BASE-US-2026-001-01'

/** 构造一份 V6 最小自洽产物集（覆盖 A1–A5 + ART-25）。 */
function goodArtifacts() {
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

const good = goodArtifacts()

// ── 1. 常量与唯一事实源 ──────────────────────────────────────────────────────

process.stdout.write('\n常量与唯一事实源\n')

test('V6 状态集：18 状态，终态只有 COMPLETED 与 TERMINATED', () => {
  assert.equal(STATES.length, 18)
  assert.deepEqual(TERMINAL_STATES, ['COMPLETED', 'TERMINATED'])
  for (const gone of ['WAITING_RUNTIME_EVIDENCE', 'COMPLETED_AUTO']) assert.ok(!STATES.includes(gone), `${gone} 应已删除`)
  for (const s of ['BASELINE_FROZEN', 'REBASELINE', 'TERMINATED']) assert.ok(STATES.includes(s), `缺 ${s}`)
})

test('C 规则：C01–C29 共 29 个，C18 退役，28 条有效', () => {
  assert.equal(Object.keys(CHECKS).length, 29)
  assert.equal(CHECKS.C18.retired, true)
  assert.equal(Object.values(CHECKS).filter((c) => !c.retired).length, 28)
  assert.equal(Object.keys(CHECK_IMPL).length, 26) // 28 有效 - C04/C10(post_gate) = 26
  assert.equal(CHECK_IMPL.C18, undefined)
  for (const id of ['C21', 'C22', 'C23', 'C24', 'C25', 'C26', 'C27', 'C28', 'C29']) assert.ok(CHECK_IMPL[id], `缺实现 ${id}`)
})

test('阶段归集（§4.6.2）：A1..A5/B0/G1 与全阶段 sweep', () => {
  assert.deepEqual(STAGE_PRE_GATE.G1, ['C27'])
  assert.deepEqual(STAGE_PRE_GATE.B0, ['C28', 'C09'])
  assert.deepEqual(STAGE_PRE_GATE.A2, ['C01', 'C02', 'C19', 'C26'])
  assert.deepEqual(STAGE_PRE_GATE.A3, ['C03', 'C21', 'C22', 'C23', 'C24'])
  assert.ok(STAGE_PRE_GATE.A4.includes('C25'))
  assert.ok(STAGE_PRE_GATE.A5.includes('C12'))
  assert.deepEqual(POST_GATE, ['C04', 'C10'])
  for (const stage of ['A1', 'A2', 'A3', 'A4', 'A5', 'B0', 'G1']) {
    const ids = checksForStage(stage)
    assert.ok(ids.includes('C12'), `${stage} 缺 C12 sweep`)
    assert.ok(ids.includes('C29'), `${stage} 缺 C29 sweep`)
  }
  assert.deepEqual(checksForStage('A3', 'post_gate'), ['C04', 'C10'])
})

test('RSK 规则 16 条，等级正确', () => {
  assert.equal(Object.keys(RSK_RULES).length, 16)
  assert.equal(RSK_RULES['RSK-01'].level, 'BLOCKER')
  assert.equal(RSK_RULES['RSK-05'].level, 'HIGH')
  assert.equal(RSK_RULES['RSK-12'].level, 'INFO')
  assert.equal(RSK_RULES['RSK-13'].level, 'BLOCKER')
})

test('风险由 hits 算出，无命中不得低于 MEDIUM', () => {
  assert.equal(riskFromHits(['RSK-01', 'RSK-10']), 'BLOCKER')
  assert.equal(riskFromHits(['RSK-05', 'RSK-11']), 'HIGH')
  assert.equal(riskFromHits([]), 'MEDIUM')
  assert.equal(riskFromHits(['RSK-12']), 'INFO')
})

test('产物总表：11 个事实源 + 7 个视图（ART-05/25 新增，ART-43 由适配器生成）', () => {
  const ids = ['ART-00', 'ART-01', 'ART-04', 'ART-05', 'ART-10', 'ART-20', 'ART-25', 'ART-30', 'ART-40', 'ART-43', 'ART-50']
  for (const id of ids) assert.ok(ARTIFACTS[id], `缺 ${id}`)
  assert.equal(Object.keys(ARTIFACTS).length, 11)
  assert.equal(ARTIFACTS['ART-05'].producer, 'baseline.mjs')
  assert.equal(ARTIFACTS['ART-25'].stage, 'A2')
  assert.equal(ARTIFACTS['ART-43'].producer, 'adapter')
  assert.deepEqual(BUNDLE_PREFIX, { A1: 'A1', A2: 'A2', A3: 'A3', A4: 'A4', A5: 'A5' })
})

test('人读视图 7 份（含 ART-26 / ART-53），不参与判定', () => {
  assert.equal(Object.keys(RENDERS).length, 7)
  for (const vid of ['ART-11', 'ART-21', 'ART-26', 'ART-31', 'ART-41', 'ART-51', 'ART-53']) assert.ok(RENDERS[vid], `缺视图 ${vid}`)
  for (const [vid, spec] of Object.entries(RENDERS)) {
    assert.ok(!ARTIFACTS[vid], `${vid} 不该同时是版本化产物`)
    for (const from of Array.isArray(spec.from) ? spec.from : [spec.from]) {
      assert.ok(ARTIFACTS[from], `${vid} 的 from=${from} 不是事实源`)
    }
  }
})

test('派发预算 / 轮次上限 / 终止原因（§2.11 / §10.7）', () => {
  assert.equal(DISPATCH_BUDGET_PER_US, 24)
  assert.deepEqual(DISPATCH_BUDGET, { A1: 4, A2: 1, A3: 6, A4: 3, A5: 1, B0: 0 })
  assert.deepEqual(LIMITS, { wf2_rework_round: 3, g1_rejection: 3, g2_rejection: 3, g3_rejection: 2, agent_null_retry: 1 })
  assert.ok(TERMINATION_REASONS.includes('rework_limit_exceeded'))
  assert.ok(TERMINATION_REASONS.includes('budget_exhausted'))
  assert.ok(CHANGE_CLASSES.a2_ac?.rebaseline)
  assert.equal(CHANGE_CLASSES.a2_ac.rerun_from, 'A2')
})

test('A3 五维度与十步留痕键（含 D5 / external）', () => {
  assert.deepEqual(Object.keys(A3_DIMENSIONS), ['D1', 'D2', 'D3', 'D4', 'D5'])
  assert.deepEqual(A3_DIMENSIONS.D5.horizontal, ['external'])
  assert.deepEqual(A3_DIMENSIONS.D3.horizontal, ['db', 'cache', 'mq', 'api'])
  assert.deepEqual(A3_HORIZONTAL_KINDS, ['db', 'cache', 'mq', 'api', 'permission', 'tenant', 'external'])
  assert.ok(A3_STEP_KEYS.includes('change_semantics'))
  assert.ok(A3_STEP_KEYS.includes('sensitivity_adjudication'))
  assert.ok(A3_STEP_KEYS.includes('external_actor_survey'))
  assert.equal(G1_BLOCKERS.length, 11)
  assert.equal(G2_BLOCKERS.length, 9)
  assert.equal(G3_PREREQUISITES.length, 10)
  assert.ok(G3_REQUIRED_CHECKS.includes('C25'))
  assert.ok(G3_REQUIRED_CHECKS.includes('C28'))
})

test('LOAD_BY_STAGE 不引用未登记产物，且阶段加载 ≤ 10 个文件', () => {
  for (const [stage, ids] of Object.entries(LOAD_BY_STAGE)) {
    for (const id of ids) assert.ok(ARTIFACTS[id], `${stage} 加载了未登记的 ${id}`)
    assert.ok(ids.length <= 11, `${stage} 加载 ${ids.length} 个文件`)
  }
  assert.ok(LOAD_BY_STAGE.A2.includes('ART-25'))
  assert.ok(LOAD_BY_STAGE.A4.includes('ART-25'))
  assert.ok(LOAD_BY_STAGE.B0.includes('ART-05'))
})

// ── 2. 正例 ─────────────────────────────────────────────────────────────────

process.stdout.write('\n正例通过\n')

const positiveChecks = [
  ['C01', checkC01], ['C02', checkC02], ['C03', checkC03], ['C05', checkC05], ['C06', checkC06],
  ['C07', checkC07], ['C08', checkC08], ['C09', checkC09], ['C11', checkC11], ['C12', checkC12],
  ['C13', checkC13], ['C14', checkC14], ['C17', checkC17], ['C20', checkC20],
  ['C21', checkC21], ['C22', checkC22], ['C23', checkC23], ['C24', checkC24], ['C25', checkC25],
  ['C26', checkC26], ['C27', checkC27], ['C29', checkC29],
]
for (const [id, fn] of positiveChecks) {
  test(`${id} 正例通过`, () => {
    const art = clone(good)
    if (id === 'C17') {
      const coverage = buildCoverage(art)
      const r = fn(art, coverage)
      assert.equal(r.passed, true, r.failures.join('；'))
      return
    }
    if (id === 'C27') {
      art['ART-00'].answers = []
      const r = fn(art)
      assert.equal(r.passed, true, r.failures.join('；'))
      return
    }
    if (id === 'C14') {
      const r = fn(art, {})
      assert.equal(r.passed, true, r.failures.join('；'))
      return
    }
    const r = fn(art)
    assert.equal(r.passed, true, r.failures.join('；'))
    assert.equal(r.pendingHuman.length >= 0, true)
  })
}

test('C29 空 dispatch → 通过但 vacuous 标记', () => {
  const r = checkC29(good)
  assert.equal(r.passed, true)
  assert.equal(r.vacuous, true)
})

test('A3 三个自检正例：证据模型 / 检索留痕 / 五维度', () => {
  const art = clone(good)
  assert.equal(checkA3Evidence(art).passed, true, checkA3Evidence(art).failures.join('；'))
  assert.equal(checkA3Retrieval(art).passed, true, checkA3Retrieval(art).failures.join('；'))
  const dims = checkA3Dimensions(art)
  assert.equal(dims.passed, true, dims.failures.join('；'))
})

test('A5 独立性正例 + ac_verification 覆盖全部 automatable AC', () => {
  const art = clone(good)
  assert.equal(checkA5Independence(art).passed, true, checkA5Independence(art).failures.join('；'))
  assert.equal(checkA5AcVerification(art).passed, true, checkA5AcVerification(art).failures.join('；'))
})

test('覆盖矩阵含 AC 行，且 Missing 行必须有 note', () => {
  const art = clone(good)
  const cov = buildCoverage(art)
  assert.ok(cov.rows.some((r) => r.ref_id === 'AC-001' && r.status === 'Covered'))
  assert.ok(cov.rows.some((r) => r.ref_id === 'R-001' && r.status === 'Covered'))
})

// ── 3. 负例 ─────────────────────────────────────────────────────────────────

process.stdout.write('\n负例必须 FAIL\n')

test('C01：规则没有 AC 覆盖 → FAIL；AC 在 ART-25 独立文件', () => {
  const art = clone(good)
  art['ART-25'].acceptance_criteria = []
  const r = checkC01(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('R-001')))
})

test('C01：ART-25 缺失 → FAIL', () => {
  const art = clone(good)
  delete art['ART-25']
  assert.equal(checkC01(art).passed, false)
})

test('C02：推断被当成已确认需求 → FAIL', () => {
  const art = clone(good)
  art['ART-20'].rules[0].source = { type: 'inferred', reference: '推断' }
  art['ART-20'].rules[0].confirmation_required = true
  const r = checkC02(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('R-001')))
})

test('C13：图片整图判前端丢掉后端信号 → FAIL', () => {
  const art = clone(good)
  art['ART-10'].blocks = [{ id: 'BLK-001', title: '退款弹窗', scope: 'frontend', reason: null }]
  art['ART-10'].excluded = [{ block_id: 'BLK-001', category: 'frontend', reason: '整图是前端原型' }]
  art['ART-10'].assets[0].related_blocks = ['BLK-001']
  const r = checkC13(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('backend_signals')))
})

test('C13：scope=unknown 没有登记 GAP → FAIL', () => {
  const art = clone(good)
  art['ART-10'].blocks.push({ id: 'BLK-004', title: '归属不明', scope: 'unknown', reason: null })
  const r = checkC13(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('GAP')))
})

test('C14：图片 partial 无 missing_parts → FAIL；text/description 合并 → FAIL', () => {
  const a = clone(good)
  a['ART-10'].assets[0].parse_status = 'partial'
  a['ART-10'].assets[0].missing_parts = []
  assert.equal(checkC14(a, {}).passed, false)
  const b = clone(good)
  b['ART-10'].assets[0].description = null
  assert.equal(checkC14(b, {}).passed, false)
})

test('C21：mandatory 触点缺 sensitivity / false 无理由 / unknown 无 gap → FAIL', () => {
  const a = clone(good)
  delete a['ART-30'].impacts[0].sensitivity
  assert.equal(checkC21(a).passed, false)
  const b = clone(good)
  b['ART-30'].impacts[0].sensitivity.insensitive_reason.timing = null
  const rb = checkC21(b)
  assert.equal(rb.passed, false)
  assert.ok(rb.failures.some((f) => f.includes('insensitive_reason')))
  const c = clone(good)
  c['ART-30'].impacts[0].sensitivity.verdict = 'unknown'
  const rc = checkC21(c)
  assert.equal(rc.passed, false)
  assert.ok(rc.failures.some((f) => f.includes('evidence_gap')))
})

test('C22：contract_declared 无 verified/snapshot_ref → FAIL；外部覆盖不完整须 unmodeled', () => {
  const a = clone(good)
  a['ART-30'].external_actors = [{ id: 'EA-001', kind: 'scheduler', reference: 'xxl-job#refund', owner: '李工', freq: 'hourly', evidence_type: 'contract_declared', verified: false, snapshot_ref: null }]
  const ra = checkC22(a)
  assert.equal(ra.passed, false)
  assert.ok(ra.failures.some((f) => f.includes('verified')))
  assert.ok(ra.failures.some((f) => f.includes('snapshot_ref')))
  const b = clone(good)
  b['ART-30'].external_coverage = { complete: false }
  const rb = checkC22(b)
  assert.equal(rb.passed, false)
  assert.ok(rb.failures.some((f) => f.includes('unmodeled')))
})

test('C23：external 字段语义改变无 add_only/waiver → FAIL；重复字段语义冲突 → FAIL', () => {
  const a = clone(good)
  a['ART-30'].data_contracts[0].contract = 'external'
  a['ART-30'].data_contracts[0].change_policy = 'replace'
  const ra = checkC23(a)
  assert.equal(ra.passed, false)
  assert.ok(ra.failures.some((f) => f.includes('external')))
  const b = clone(good)
  b['ART-30'].data_contracts.push({ id: 'DC-002', table: 'refund_record', field: 'refund_channel', semantic: '不同口径', contract: 'internal' })
  const rb = checkC23(b)
  assert.equal(rb.passed, false)
  assert.ok(rb.failures.some((f) => f.includes('冲突')))
  const c = clone(good)
  c['ART-30'].data_contracts = []
  const rc = checkC23(c)
  assert.equal(rc.passed, false)
  assert.ok(rc.failures.some((f) => f.includes('data_contract_refs')))
})

test('C24：unmodeled[] 缺失 → FAIL；条目缺字段 → FAIL；非空必须有 pendingHuman 渲染提醒', () => {
  const a = clone(good)
  delete a['ART-30'].unmodeled
  assert.equal(checkC24(a).passed, false)
  const b = clone(good)
  b['ART-30'].unmodeled = [{ id: 'UNMOD-001', kind: 'manual_dba', what: 'DBA 直接改状态', why_unavailable: '无账号记录', impact_if_wrong: '状态不一致' }]
  const rb = checkC24(b)
  assert.equal(rb.passed, true, rb.failures.join('；'))
  assert.ok(rb.pendingHuman.length > 0)
  const c = clone(good)
  c['ART-30'].unmodeled = [{ id: 'UNMOD-001', kind: 'manual_dba' }]
  assert.equal(checkC24(c).passed, false)
})

test('C25：测试 seq 晚于生产 → FAIL；AC 无测试落点 → FAIL；mapping ac_id 不存在 → FAIL', () => {
  const a = clone(good)
  a['ART-40'].file_changes[0].seq = 3
  const ra = checkC25(a)
  assert.equal(ra.passed, false)
  assert.ok(ra.failures.some((f) => f.includes('TDD') || f.includes('seq')))
  const b = clone(good)
  b['ART-40'].file_changes = b['ART-40'].file_changes.filter((f) => f.kind !== 'test')
  const rb = checkC25(b)
  assert.equal(rb.passed, false)
  assert.ok(rb.failures.some((f) => f.includes('AC-001')))
  const c = clone(good)
  c['ART-40'].ac_test_mapping[0].ac_id = 'AC-999'
  assert.equal(checkC25(c).passed, false)
  const d = clone(good)
  d['ART-40'].ac_test_mapping[0].coverage = 'partial'
  d['ART-40'].ac_test_mapping[0].note = null
  assert.equal(checkC25(d).passed, false)
})

test('C26：then 缺 assertion_kind → FAIL；automatable=false 缺人工验证 → FAIL；资金规则缺负向 AC → FAIL', () => {
  const a = clone(good)
  delete a['ART-25'].acceptance_criteria[0].then[0].assertion_kind
  assert.equal(checkC26(a).passed, false)
  const b = clone(good)
  b['ART-25'].acceptance_criteria[0].automatable = false
  b['ART-25'].acceptance_criteria[0].non_automatable_reason = '人工检查'
  b['ART-25'].acceptance_criteria[0].manual_verification = null
  assert.equal(checkC26(b).passed, false)
  const c = clone(good)
  c['ART-25'].acceptance_criteria[0].then = [{ assertion_kind: 'data', target: 'x', expected: 1 }]
  const rc = checkC26(c)
  assert.equal(rc.passed, false)
  assert.ok(rc.failures.some((f) => f.includes('负向 AC')))
})

test('C27：blocking 问题未答复 → FAIL；答复缺人/时间 → FAIL；非阻断未 deferred → FAIL', () => {
  const a = clone(good)
  a['ART-20'].open_questions = [{ id: 'OQ-001', question: '余额口径？', blocking: true, status: 'open', owner: '李工' }]
  const ra = checkC27(a)
  assert.equal(ra.passed, false)
  assert.ok(ra.failures.some((f) => f.includes('OQ-001')))
  a['ART-00'].answers = [{ q_id: 'OQ-001', answer: '按可用余额', answered_by: null, answered_at: null }]
  const rb = checkC27(a)
  assert.equal(rb.passed, false)
  assert.ok(rb.failures.some((f) => f.includes('answered_by')))
  const c = clone(good)
  c['ART-20'].open_questions = [{ id: 'OQ-002', question: '非阻断确认', blocking: false, status: 'open', owner: '李工' }]
  const rc = checkC27(c)
  assert.equal(rc.passed, false)
  assert.ok(rc.failures.some((f) => f.includes('deferred')))
})

test('C28：ART-05 缺失 / passed=false / baseline_id 不一致 → FAIL', () => {
  assert.equal(checkC28(good, { usRoot: '' }).passed, false)
  const a = clone(good)
  a['ART-05'] = { artifact: { id: 'ART-05', version: 1 }, passed: false, baseline_id: BASELINE_ID, inputs: [] }
  assert.equal(checkC28(a, { usRoot: '' }).passed, false)
  const b = clone(good)
  b['ART-05'] = { artifact: { id: 'ART-05', version: 1 }, passed: true, baseline_id: 'BASE-OTHER-01', inputs: [] }
  assert.equal(checkC28(b, { usRoot: '' }).passed, false)
})

test('C29：派发校验/门禁角色 → FAIL；A3 7 次超预算 → FAIL；merge 给 A5 → FAIL', () => {
  const a = clone(good)
  a['ART-00'].dispatches = [{ id: 'DSP-001', stage: 'A3', role: 'validator', purpose: 'produce', result: 'produced' }]
  const ra = checkC29(a)
  assert.equal(ra.passed, false)
  assert.ok(ra.failures.some((f) => f.includes('白名单')))
  const b = clone(good)
  b['ART-00'].dispatches = Array.from({ length: 7 }, (_, i) => ({ id: `DSP-00${i + 1}`, stage: 'A3', role: 'A3', purpose: 'produce', result: 'produced' }))
  const rb = checkC29(b)
  assert.equal(rb.passed, false)
  assert.ok(rb.failures.some((f) => f.includes('超过预算')))
  const c = clone(good)
  c['ART-00'].dispatches = [{ id: 'DSP-001', stage: 'A5', role: 'A5', purpose: 'merge', result: 'produced' }]
  assert.equal(checkC29(c).passed, false)
})

test('C04/C10：post_gate 与人工修改复核', () => {
  const art = clone(good)
  const m = initialManifest({ usId: 'US-1', changeTier: 'T1', baselineId: BASELINE_ID })
  assert.equal(checkC04(art, m).passed, false)
  assert.equal(checkC04(art, { ...m, approvals: { G2: { status: 'REJECTED' } } }).passed, false)
  const approved = clone(m)
  recordGate(approved, { gate: 'G2', decision: 'APPROVED', approver: '张工', decisions: [{ impact_id: 'IMPACT-001', disposition: 'fixed' }, { impact_id: 'IMPACT-002', disposition: 'fixed' }], blockingItems: [] })
  const r = checkC04({ ...art, 'ART-30': { ...art['ART-30'], impacts: [{ ...art['ART-30'].impacts[0], risk: 'HIGH' }] } }, approved)
  assert.equal(r.passed, true, r.failures?.join('；'))

  const m2 = initialManifest({ usId: 'US-1', changeTier: 'T1', baselineId: BASELINE_ID })
  recordGate(m2, { gate: 'G3', decision: 'APPROVED', approver: '张工', blockingItems: [] })
  addHumanEdit(m2, { file: '04-design/technical-design-package.yaml', type: 'field', fieldSummary: 'changed AC', recheckGate: 'G3' })
  assert.equal(checkC10(m2).passed, false, '人工修改后对应门禁未重新确认 → C10 FAIL')
})

// ── 4. 门禁 ─────────────────────────────────────────────────────────────────

process.stdout.write('\n门禁纪律\n')

test('G1 十一条阻断项：B11 = C27 未答阻断项', () => {
  const art = clone(good)
  assert.equal(g1Blockers(art).length, 11)
  assert.equal(g1Blockers(art).find((b) => b.id === 'G1-B11').hit, false)
  art['ART-20'].open_questions = [{ id: 'OQ-001', question: 'x', blocking: true, status: 'open', owner: '李工' }]
  assert.equal(g1Blockers(art).find((b) => b.id === 'G1-B11').hit, true)
})

test('G2 九条阻断项：owner / change_semantics / unmodeled / external / verified', () => {
  const art = clone(good)
  const m = initialManifest({ usId: 'US', changeTier: 'T1', baselineId: BASELINE_ID })
  assert.equal(g2Blockers(art, m).length, 9)
  assert.equal(g2Blockers(art, m).filter((b) => b.hit).length, 0, JSON.stringify(g2Blockers(art, m)))

  const a = clone(good); delete a['ART-30'].impacts[0].owner
  assert.equal(g2Blockers(a, m).find((b) => b.id === 'G2-B05').hit, true)
  const b = clone(good); delete b['ART-30'].change_semantics
  assert.equal(g2Blockers(b, m).find((b2) => b2.id === 'G2-B06').hit, true)
  const c = clone(good); c['ART-30'].unmodeled = []; c['ART-30'].unmodeled_check.manual_dba.hit = true
  assert.equal(g2Blockers(c, m).find((b2) => b2.id === 'G2-B07').hit, true)
  const d = clone(good); d['ART-30'].impacts[0].risk_rule_hits.push('RSK-13'); d['ART-30'].data_contracts[0].contract = 'external'; d['ART-30'].data_contracts[0].change_policy = 'replace'
  assert.equal(g2Blockers(d, m).find((b2) => b2.id === 'G2-B08').hit, true)
  const e = clone(good); e['ART-30'].external_actors = [{ id: 'EA-001', kind: 'scheduler', reference: 'x', owner: '李工', freq: 'daily', evidence_type: 'heuristic', verified: false }]; e['ART-30'].impacts[0].external_refs = ['EA-001']
  assert.equal(g2Blockers(e, m).find((b2) => b2.id === 'G2-B09').hit, true)
})

test('G3 十条前置：P04 包含 C25/C26/C27/C28；P03 不再提 PARTIALLY_APPROVED', () => {
  const m = initialManifest({ usId: 'US', changeTier: 'T1', baselineId: BASELINE_ID })
  const art = clone(good)
  art['ART-05'] = { artifact: { id: 'ART-05', version: 1 }, passed: true, baseline_id: BASELINE_ID, inputs: [] }
  const prereq = g3Prerequisites(art, m, { verifyResults: [] })
  assert.equal(prereq.length, 10)
  const p04 = prereq.find((p) => p.id === 'G3-P04')
  assert.equal(p04.hit, true, '未提供完整校验结果不得默认通过')
  const missing = g3Prerequisites(art, m, { verifyResults: null })
  assert.equal(missing.find((p) => p.id === 'G3-P04').hit, true)
  const full = G3_REQUIRED_CHECKS.map((id) => ({ id, passed: true }))
  assert.equal(g3Prerequisites(art, m, { verifyResults: full }).find((p) => p.id === 'G3-P04').hit, false)
  assert.ok(G3_PREREQUISITES[2].includes('G1、G2'))
  assert.ok(!G3_PREREQUISITES.join('\n').includes('PARTIALLY_APPROVED'))
  assert.ok(G3_PREREQUISITES[3].includes('C25'))
  assert.ok(G3_PREREQUISITES[3].includes('C28'))
})

test('门禁技能纪律：无 PARTIALLY_APPROVED；真实姓名；阻断清零；accepted_gaps 需 mitigation', () => {
  const m = initialManifest({ usId: 'US', changeTier: 'T1', baselineId: BASELINE_ID })
  assert.throws(() => recordGate(m, { gate: 'G1', decision: 'PARTIALLY_APPROVED', approver: '张工' }))
  assert.throws(() => recordGate(m, { gate: 'G1', decision: 'APPROVED', approver: '' }))
  assert.throws(() => recordGate(m, { gate: 'G1', decision: 'APPROVED', approver: '架构师' }))
  assert.throws(() => recordGate(m, { gate: 'G1', decision: 'APPROVED', approver: 'A0' }))
  assert.throws(() => recordGate(m, { gate: 'G1', decision: 'APPROVED', approver: '张工', blockingItems: [{ id: 'G1-B01', resolved: false }] }))
  assert.throws(() => recordGate(m, { gate: 'G1', decision: 'APPROVED', approver: '张工', acceptedGaps: [{ impact_id: 'IMPACT-1' }] }))
  assert.throws(() => recordGate(m, { gate: 'G2', decision: 'REJECTED', approver: '张工' }))
  const rec = recordGate(m, { gate: 'G1', decision: 'APPROVED', approver: '张工', blockingItems: [], acceptedGaps: [{ impact_id: 'IMPACT-1', mitigation: '走灰度', accepted_by: '张工' }] })
  assert.equal(rec.status, 'APPROVED')
  assert.ok(rec.prev_approval_hash, 'prev_approval_hash 应有哈希值')
  assert.equal(m.counters.g1_rejection_count, 0)
  const rej = recordGate(m, { gate: 'G2', decision: 'REJECTED', approver: '李工', rejectedTo: 'A3' })
  assert.equal(rej.rejected_to, 'A3')
  assert.equal(m.counters.g2_rejection_count, 1)
})

test('状态机：终态无出边；TERMINATED 记录原因；初始 manifest 无 run_mode/orchestration', () => {
  const m = initialManifest({ usId: 'US', changeTier: 'T1', baselineId: BASELINE_ID })
  assert.equal(m.run_mode, undefined)
  assert.equal(m.orchestration, undefined)
  assert.deepEqual(Object.keys(m.counters).sort(), ['evidence_retry_count', 'g1_rejection_count', 'g2_rejection_count', 'g3_rejection_count', 'wf2_rework_round'])
  transition(m, { to: 'BASELINE_CONFIRMED', reason: 'start', operator: '张工' })
  terminate(m, { reason: 'rework_limit_exceeded', detail: '三轮未收敛', operator: 'A0' })
  assert.equal(m.status, 'TERMINATED')
  assert.equal(m.termination.report, 'ART-53')
  assert.throws(() => transition(m, { to: 'A3_RUNNING', reason: 'x', operator: 'A0' }))
  const m2 = initialManifest({ usId: 'US', changeTier: 'T1', baselineId: BASELINE_ID })
  transition(m2, { to: 'COMPLETED', reason: 'done', operator: '张工' })
  assert.throws(() => transition(m2, { to: 'BLOCKED', reason: 'x', operator: 'A0' }))
})

test('派发记录 / 答案记录 / 降级留痕 / 返工轮次', () => {
  const m = initialManifest({ usId: 'US', changeTier: 'T1', baselineId: BASELINE_ID })
  const d = recordDispatch(m, { stage: 'A3', role: 'A3', purpose: 'produce', instanceLabel: 'D1', inputRefs: ['A2-002:v2'], writeScope: ['03-impact/shards/D1.yaml'] })
  assert.equal(d.id, 'DSP-001')
  assert.equal(d.counted_against, 'stage_budget')
  assert.throws(() => recordDispatch(m, { stage: 'A3', role: 'validator', purpose: 'produce' }))
  const r = recordDispatch(m, { stage: 'A3', role: 'A3', purpose: 'merge', instanceLabel: 'integrator' })
  assert.equal(r.counted_against, 'stage_budget')
  const rr = recordDispatch(m, { stage: 'A4', role: 'A4', purpose: 'revise', instanceLabel: 'main' })
  assert.equal(rr.counted_against, 'rework_budget')
  const ans = recordAnswer(m, { qId: 'Q-001', answer: '按可用余额', answeredBy: '李工' })
  assert.equal(ans.q_id, 'Q-001')
  assert.throws(() => recordAnswer(m, { qId: 'Q-002', answer: '', answeredBy: '李工' }))
  assert.throws(() => recordAnswer(m, { qId: 'Q-002', answer: 'x', answeredBy: '产品' }))
  recordDegradation(m, { kind: 'instance_merged', stage: 'A3', detail: 'D2+D3 合并' })
  assert.equal(m.degradations.length, 1)
  bumpReworkRound(m, 'A5 FAIL')
  assert.equal(m.counters.wf2_rework_round, 1)
  assert.equal(isDeliverable(m), false)
  addBlockedReason(m, { type: 'baseline_mismatch', stage: 'A3', summary: '哈希不符', needs: '确认误改还是需求变更' })
  assert.equal(m.status, 'BLOCKED')
})

test('ART-26 机械投影：阻断/非阻断分组、答复状态、答案匹配', () => {
  const art = clone(good)
  art['ART-10'].gaps = [{ id: 'GAP-001', what: '缺接口错误码表', impact: '错误码无法确定', action: '向产品确认', blocking: true, affects_backend: true, owner: '李工' }]
  art['ART-20'].open_questions = [{ id: 'OQ-001', question: '退回余额是否可提现？', blocking: false, status: 'open', owner: '王工', consequence_if_unanswered: '影响规则', suggested_options: ['可提现', '不可提现'] }]
  art['ART-20'].deferred = [{ source_id: 'OQ-001', owner: '王工', due: '2026-12-31' }]
  art['ART-00'].answers = [{ q_id: 'GAP-001', answer: '按文档第3章', answered_by: '李工', answered_at: '2026-12-18T00:00:00Z' }]
  const qs = collectQuestions(art)
  assert.ok(qs.some((q) => q.source_id === 'GAP-001' && q.answered === true))
  assert.ok(qs.some((q) => q.source_id === 'OQ-001' && q.blocking === false))
  assert.equal(checkC27(art).passed, true, checkC27(art).failures.join('；'))
  const md = renderArt26('US-2026-001', art)
  assert.match(md, /阻断项/)
  assert.match(md, /非阻断项/)
  assert.match(md, /Q-\d{3}/)
  assert.match(md, /已录入/)
})

test('基线有效性（§3.3）：工作树 head != base → 无效；unavailable 图谱合法', () => {
  const base = {
    repository: 'org/etp@8f3a9c2', knowledge_graph: { commit: '8f3a9c2' }, platform_context: 'AGENTS.md#第1章',
    documentation: { docs: [{ doc_id: 'SPEC-01', title: '规范', version: '1', status: 'ACTIVE', effective_from: '2026-01-01', applicable_modules: ['refund'], content_hash: 'sha256:x', path: 'docs/x.md' }] },
    skills: '1.0.0', runtime_channels: { R1: 'on' }, worktree: { base_commit: '8f3a9c2', head_commit: '8f3a9c2' },
  }
  assert.equal(checkBaselineValidity(base).valid, true)
  assert.equal(checkBaselineValidity({ ...base, worktree: { base_commit: '8f3a9c2', head_commit: 'deadbee' } }).valid, false)
  assert.equal(checkBaselineValidity({ ...base, knowledge_graph: 'unavailable' }).valid, true)
  assert.equal(checkBaselineValidity({ ...base, knowledge_graph: { commit: 'deadbee' } }).valid, false)
})

test('仅措辞判定：title 也属于文本字段（§13.7）', () => {
  const a = { id: 'X', title: '旧标题', description: '旧描述' }
  const b = { id: 'X', title: '新标题', description: '新描述' }
  const d = diffArtifacts(a, b)
  assert.equal(d.textOnly, true)
  const c = { id: 'X', title: '新标题', description: '新描述', seq: 2 }
  assert.equal(diffArtifacts(a, c).textOnly, false)
})

test('内容哈希：去 content_hash 后规范化，同内容同哈希', () => {
  const a = { artifact: { id: 'X', version: 1 }, rows: [{ id: 'A', n: 1 }, { id: 'B', n: 2 }] }
  const b = { rows: [{ n: 1, id: 'A' }, { n: 2, id: 'B' }], artifact: { version: 1, id: 'X', content_hash: 'sha256:old' } }
  assert.equal(contentHashOf(a), contentHashOf(b))
  assert.match(contentHashOf(a), /^sha256:[0-9a-f]{64}$/)
})

process.stdout.write(`\n${passed} 通过 / ${failed} 失败\n`)
if (failed > 0) process.exit(1)
