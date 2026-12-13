/**
 * 确定性校验适配器自测。
 *
 * 覆盖三类：正例通过、负例必须 FAIL（门禁有效、证据有效）、结构一致性
 * （状态集/架构映射/路由键集合，比对集合而不是只测一次顺利执行）。
 *
 * 运行：node .cac/test/adapter.test.mjs
 */

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  CHECKS,
  POST_GATE,
  STAGE_PRE_GATE,
  ORCHESTRATIONS,
  STATES,
  STATE_TO_ORCHESTRATION,
  ARTIFACTS,
  RENDERS,
  LOAD_BY_STAGE,
  BUNDLE_PREFIX,
  RSK_RULES,
  checksForStage,
} from '../lib/constants.mjs'
import {
  buildCoverage,
  checkC01,
  checkC02,
  checkC03,
  checkC05,
  checkC06,
  checkC07,
  checkC08,
  checkC11,
  checkC13,
  checkC14,
  checkC17,
  checkC20,
  checkA3Evidence,
  checkA3Dimensions,
  checkA5Independence,
  checkA3Retrieval,
  CHECK_IMPL,
  loadUs,
  riskFromHits,
  verifyStage,
} from '../lib/checks.mjs'
import { g1Blockers, g2Blockers, g3Prerequisites, checkC04, checkC10 } from '../lib/gates.mjs'
import { addHumanEdit, initialManifest, recordGate, transition } from '../lib/state.mjs'
import { contentHashOf, diffArtifacts } from '../lib/artifacts.mjs'
import { dump as dumpYaml, parse as parseYaml } from '../lib/yaml.mjs'

let passed = 0
let failed = 0
const failures = []

function test(name, fn) {
  try {
    fn()
    passed += 1
    process.stdout.write(`  ✓ ${name}\n`)
  } catch (error) {
    failed += 1
    failures.push({ name, error })
    process.stdout.write(`  ✗ ${name}\n    ${error.message.split('\n')[0]}\n`)
  }
}

/** 构造一份最小自洽的产物集。 */
function goodArtifacts() {
  const baselineId = 'BASE-001'
  const header = (id, bundle, version) => ({
    id,
    bundle_id: bundle,
    version,
    baseline_id: baselineId,
    type: 'test',
    content_hash: 'sha256:PLACEHOLDER',
  })

  const art10Header = header('ART-10', 'A1-001', 1)
  const art20Header = header('ART-20', 'A2-001', 1)
  const art30Header = header('ART-30', 'A3-001', 1)
  const art40Header = header('ART-40', 'A4-001', 1)
  const art50Header = header('ART-50', 'A5-001', 1)

  const art10 = {
    artifact: art10Header,
    baseline_id: baselineId,
    source: { source_url: 'https://example.internal/us/1', fetched_at: '2026-12-01T00:00:00Z', content_hash: 'sha256:abc' },
    blocks: [
      { id: 'BLK-001', title: '退款申请入口', scope: 'backend', reason: null, related_assets: ['ASSET-001'] },
      { id: 'BLK-002', title: '弹窗样式', scope: 'frontend', reason: null },
      { id: 'BLK-003', title: '退款接口与字段', scope: 'shared', reason: null, related_assets: ['ASSET-001'] },
    ],
    excluded: [{ block_id: 'BLK-002', category: 'frontend', reason: '纯视觉交互；接口与字段已单独成 BLK-003' }],
    assets: [
      {
        id: 'ASSET-001',
        path: 'assets/refund.png',
        type: 'image',
        kind: 'prototype',
        parse_status: 'parsed',
        text: '退款金额 [输入框]\n退款渠道 [下拉：原路退回 / 退回余额]',
        description: '退款申请弹窗，含金额与渠道两个输入项',
        backend_signals: ['POST /api/refund/apply', 'refundChannel=ORIGINAL|BALANCE'],
        related_blocks: ['BLK-003'],
        confidence: 'high',
        missing_parts: [],
      },
    ],
    gaps: [],
  }

  const art20 = {
    artifact: art20Header,
    baseline_id: baselineId,
    rules: [
      {
        id: 'R-004',
        description: '退款渠道为退回余额时，退款金额不得超过账户可用余额',
        source: { type: 'explicit', reference: 'ASSET-001 text / BLK-003' },
        confidence: 'high',
        behavior_change: 'YES',
        confirmation_required: false,
        decision_status: 'confirmed',
        category: 'billing',
        risk: 'HIGH',
        source_block: 'BLK-003',
      },
    ],
    baseline_behavior: [
      { id: 'BB-002', description: '现有退款接口不做余额校验', evidence: { type: 'static_analysis', reference: 'src/RefundService.java:142' }, change: false },
    ],
    acceptance_criteria: [
      {
        id: 'AC-004',
        rule_ids: ['R-004'],
        preconditions: '账户可用余额 100 元',
        steps: ['发起退款，渠道=退回余额，金额=150'],
        expected: '接口返回 400，错误码 BALANCE_NOT_ENOUGH，账户余额不变',
        role_scope: '财务',
        tenant_scope: '所有租户',
      },
    ],
    open_questions: [],
    conflicts: [],
    scope_errors: [],
  }

  const art30 = {
    artifact: art30Header,
    baseline_id: baselineId,
    impacts: [
      {
        id: 'IMPACT-007',
        rule_refs: ['R-004'],
        acceptance_refs: ['AC-004'],
        dimensions: ['D2', 'D3'],
        horizontal_kinds: ['db'],
        target: { module: 'refund', file: 'src/RefundService.java', symbol: 'applyRefund', line: 142 },
        impact_type: 'mandatory',
        evidence: [
          { type: 'static_analysis', reference: 'file:src/RefundService.java:142', confidence: 'high' },
          { type: 'static_analysis', reference: 'file:src/CsRefundController.java:31', confidence: 'high' },
        ],
        affected_features: ['退款申请', '余额校验'],
        reason: '现有实现不校验余额，需求要求校验',
        constraints: ['退款流程已在生产运行 3 年，不得改变成功路径的行为'],
        risk: 'HIGH',
        risk_rule_hits: ['RSK-05'],
        status: 'confirmed',
        evidence_gap: null,
      },
      {
        id: 'IMPACT-009',
        rule_refs: ['R-004'],
        acceptance_refs: [],
        dimensions: ['D2', 'D3'],
        horizontal_kinds: ['api'],
        target: { module: 'refund', file: 'src/CsRefundController.java', symbol: 'csRefund', line: 31 },
        impact_type: 'potential',
        evidence: [{ type: 'static_analysis', reference: 'file:src/CsRefundController.java:31', confidence: 'medium' }],
        reason: '客服入口也走同一方法',
        risk: 'MEDIUM',
        risk_rule_hits: ['RSK-10'],
        status: 'confirmed',
        evidence_gap: null,
      },
    ],
    retrieval: {
      analysis_mode: 'dimensions',
      mode: 'semantic',
      static_reviewed: true,
      degraded: [],
      stats: {
        entry_point_mapping: true,
        blast_radius: true,
        static_review: true,
        horizontal_check: true,
        baseline_compare: true,
        risk_and_conflict: true,
        // 必须是 impacts[].horizontal_kinds 的投影：db=1（IMPACT-007）、api=1（IMPACT-009）
        horizontal: { db: 1, cache: 0, mq: 0, api: 1, permission: 0, tenant: 0 },
      },
      dimensions: {
        D1: {
          status: 'produced',
          steps: { entry_point_mapping: true, static_review: true, baseline_compare: true },
          horizontal: {},
          // 本仓库知识图谱尚未实现（AGENTS.md 第 4 章），只能走代码入口映射
          knowledge_source: 'code_entry_mapping',
          business_chain_confidence: 'medium',
        },
        D2: { status: 'produced', steps: { blast_radius: true, static_review: true }, horizontal: {} },
        D3: { status: 'produced', steps: { static_review: true, horizontal_check: true }, horizontal: { db: 1, cache: 0, mq: 0, api: 1 } },
        D4: { status: 'produced', steps: { static_review: true, baseline_compare: true, horizontal_check: true }, horizontal: { permission: 0, tenant: 0 } },
      },
    },
    cross_checks: [
      { type: 'requirement_code_match', finding: 'R-004 的余额校验缺口在 applyRefund:142 有静态证据，需求与代码证据一致' },
      { type: 'business_graph_gap', finding: '业务知识图谱未建：上下游业务链路与历史行为结论降级为 potential' },
    ],
    conflicts: [],
    evidence_gaps: [],
    checklist: [],
  }

  const art40 = {
    artifact: art40Header,
    baseline_id: baselineId,
    designs: [
      {
        id: 'DESIGN-002',
        impact_refs: ['IMPACT-007'],
        description: '在 RefundService.applyRefund 入口增加余额校验',
        status: 'confirmed',
        rules: ['R-004'],
        approach: '1. 参数校验后插入渠道判断\n2. 渠道=BALANCE 时调用 AccountService.getAvailableBalance\n3. 超额抛 BizException(BALANCE_NOT_ENOUGH)',
        alternatives: '在 Controller 层校验（否决：多入口会漏）',
        section: '8.3',
      },
    ],
    file_changes: [
      { path: 'src/RefundService.java', operation: 'modify', impact_refs: ['IMPACT-007'], design_refs: ['DESIGN-002'], reason: '增加余额校验分支' },
      { path: 'src/RefundServiceTest.java', operation: 'add', impact_refs: ['IMPACT-007'], design_refs: ['DESIGN-002'], reason: '补充余额不足场景的单测' },
    ],
    migration: { required: false, reason: '无表结构变化', steps: [], order: null, rollback: null },
    compatibility: {
      required: true,
      strategy: '新增校验不改变成功路径；超额返回既有错误码体系内的新错误码',
      contracts: [
        'POST /api/refund/apply 在渠道=BALANCE 时新增 400 BALANCE_NOT_ENOUGH',
        'src/CsRefundController.java#csRefund 走同一 Service 校验，响应码不变',
      ],
      legacy_behavior: ['旧调用方不传渠道时行为不变'],
      deviations: [],
    },
    observability: {
      logging: '退款渠道、金额、校验结果写入业务日志',
      metrics: 'refund_balance_check_fail_total',
      tracing: 'applyRefund 增加 span',
      audit: '复用既有 AuditAspect',
    },
    rollback: {
      strategy: '应用回滚到上一版本',
      data_rollback: '无数据变更，无需数据回滚',
      release_order: '灰度 10% → 全量',
      gray_strategy: '按租户白名单，先 2 个内部租户',
    },
    checklist: [],
    adrs: [],
  }

  const adrs = [
    {
      id: 'ADR-002',
      title: '余额校验放在 Service 层而非 Controller 层',
      status: 'accepted',
      context: ['退款有 3 个入口：自助、客服、定时补单'],
      options: [
        { name: 'Controller 层校验', reason: '改动集中', selected: false, rejected_because: '多入口漏校验' },
        { name: 'Service 层校验', reason: '所有入口收敛到同一方法', selected: true },
      ],
      consequences: ['RefundService 增加对 AccountService 的依赖'],
      references: ['IMPACT-007', 'DESIGN-002', 'R-004'],
    },
  ]

  art40.adrs = adrs

  const art50 = {
    artifact: art50Header,
    baseline_id: baselineId,
    conclusion: 'PASS',
    round: 1,
    issues: [],
    conditions: [],
    independent_verification: {
      queries: [
        { query: 'applyRefund', scope: 'RefundService 调用方', reused_from_a3: false },
        { query: 'csRefund', scope: '客服入口 IMPACT-009', reused_from_a3: false },
        { query: 'refundChannel', scope: '字段引用', reused_from_a3: false },
        { query: 'BALANCE', scope: '枚举使用点', reused_from_a3: false },
        { query: 'AccountService', scope: '余额查询实现', reused_from_a3: false },
        { query: 'tenant context refund', scope: '租户路径', reused_from_a3: false },
        { query: 'refund config flag', scope: '配置引用', reused_from_a3: false },
        { query: 'refund MQ consumer', scope: '消息消费方', reused_from_a3: false },
        { query: 'RefundServiceTest', scope: '现有单测', reused_from_a3: false },
        { query: 'refund permission', scope: '权限点', reused_from_a3: false },
        { query: 'refund job', scope: '定时任务', reused_from_a3: false },
      ],
      layers_reviewed: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8'],
      missed_impacts: [{ id: 'IMPACT-012', note: '定时补单入口也调用 applyRefund' }],
    },
    checklist: [],
  }

  // 渲染件：source_hash 必须等于事实源 content_hash（C18）
  for (const [doc, id] of [[art10, 'ART-10'], [art20, 'ART-20'], [art30, 'ART-30'], [art40, 'ART-40'], [art50, 'ART-50']]) {
    doc.artifact.content_hash = contentHashOf(doc)
  }
  const md = (srcHeader, body) => ({
    text: `---\nartifact:\n  id: ${srcHeader.id}\n  bundle_id: ${srcHeader.bundle_id}\n  version: ${srcHeader.version}\n  source_hash: ${srcHeader.content_hash}\n  render_revision: 1\n---\n\n${body}`,
    header: {
      id: srcHeader.id,
      bundle_id: srcHeader.bundle_id,
      version: srcHeader.version,
      source_hash: srcHeader.content_hash,
      render_revision: 1,
    },
  })

  return {
    'ART-01': { baseline_id: baselineId, repository: 'org/etp@8f3a9c2', knowledge_graph: { status: 'committed', commit: '8f3a9c2', path: 'docs/', lag_commits: 0 }, platform_context: 'AGENTS.md#L0,L1', documentation: { docs: [] }, skills: 'cac-awf@1.0.0', runtime_channels: 'R1=off', modules: ['refund'] },
    'ART-10': art10,
    'ART-20': art20,
    'ART-30': art30,
    'ART-40': art40,
    'ART-50': art50,
    paths: {},
    usRoot: '/tmp/x',
  }
}

const clone = (v) => JSON.parse(JSON.stringify(v))

// ── 1. 结构一致性（比对集合）──────────────────────────────────────────────────

process.stdout.write('\n结构一致性\n')

test('17 状态齐全且顺序固定', () => {
  assert.equal(STATES.length, 17)
  assert.equal(new Set(STATES).size, 17)
  assert.equal(STATES[0], 'CREATED')
  assert.equal(STATES[16], 'BLOCKED')
})

test('每个状态都有架构状态映射', () => {
  for (const s of STATES) {
    assert.ok(STATE_TO_ORCHESTRATION[s], `${s} 缺架构状态映射`)
    assert.ok(ORCHESTRATIONS.includes(STATE_TO_ORCHESTRATION[s]), `${s} 映射到非法架构状态`)
  }
  assert.equal(Object.keys(STATE_TO_ORCHESTRATION).length, 17)
})

test('WF1 覆盖 A1/A2/WAITING_G1，WF2 覆盖 A3–A5（实现映射）', () => {
  assert.equal(STATE_TO_ORCHESTRATION.BASELINE_CONFIRMED, 'WF1_RUNNING')
  assert.equal(STATE_TO_ORCHESTRATION.A1_RUNNING, 'WF1_RUNNING')
  assert.equal(STATE_TO_ORCHESTRATION.A2_RUNNING, 'WF1_RUNNING')
  assert.equal(STATE_TO_ORCHESTRATION.WAITING_G1, 'WF1_WAITING_HUMAN')
  assert.equal(STATE_TO_ORCHESTRATION.A3_RUNNING, 'WF2_RUNNING')
  assert.equal(STATE_TO_ORCHESTRATION.WAITING_G2, 'WF2_WAITING_HUMAN')
  assert.equal(STATE_TO_ORCHESTRATION.COMPLETED_AUTO, 'DELIVERY_READY')
})

test('C01–C20 齐全且编号接续', () => {
  const ids = Object.keys(CHECKS)
  assert.equal(ids.length, 20)
  for (let i = 1; i <= 20; i += 1) {
    assert.ok(ids.includes(`C${String(i).padStart(2, '0')}`), `缺 C${String(i).padStart(2, '0')}`)
  }
})

test('C04/C10 是 post_gate，其余是 pre_gate', () => {
  assert.equal(CHECKS.C04.timing, 'post_gate')
  assert.equal(CHECKS.C10.timing, 'post_gate')
  for (const [id, spec] of Object.entries(CHECKS)) {
    if (id === 'C04' || id === 'C10') continue
    assert.equal(spec.timing, 'pre_gate', `${id} 应为 pre_gate`)
  }
})

test('阶段 pre_gate 集合与 constants 的 STAGE_PRE_GATE 表逐项一致', () => {
  assert.deepEqual(STAGE_PRE_GATE.A1, ['C13', 'C14'])
  assert.deepEqual(STAGE_PRE_GATE.A2, ['C01', 'C02'])
  assert.deepEqual(STAGE_PRE_GATE.A3, ['C03'])
  assert.deepEqual(STAGE_PRE_GATE.A4, ['C05', 'C06', 'C07', 'C11', 'C15', 'C17', 'C19', 'C20'])
  assert.deepEqual(STAGE_PRE_GATE.A5, ['C08', 'C09', 'C12', 'C15'])
  assert.deepEqual(POST_GATE, ['C04', 'C10'])
})

test('checksForStage = pre_gate + 迁移前 sweep', () => {
  assert.deepEqual(checksForStage('A1'), ['C12', 'C13', 'C14'])
  assert.deepEqual(checksForStage('A2'), ['C01', 'C02', 'C12'])
  assert.deepEqual(checksForStage('A3'), ['C03', 'C12'])
  assert.deepEqual(checksForStage('A4'), ['C05', 'C06', 'C07', 'C11', 'C12', 'C15', 'C17', 'C19', 'C20'])
  assert.deepEqual(checksForStage('A5'), ['C08', 'C09', 'C12', 'C15'])
  assert.deepEqual(checksForStage('A3', 'post_gate'), ['C04', 'C10'])
})

test('RSK 规则等级与 constants 的 RSK_RULES 表一致', () => {
  assert.equal(RSK_RULES['RSK-01'].level, 'BLOCKER')
  assert.equal(RSK_RULES['RSK-05'].level, 'HIGH')
  assert.equal(RSK_RULES['RSK-10'].level, 'MEDIUM')
  assert.equal(RSK_RULES['RSK-12'].level, 'INFO')
  assert.equal(Object.keys(RSK_RULES).length, 12)
})

test('risk 由 hits 算出，无命中不得低于 MEDIUM', () => {
  assert.equal(riskFromHits(['RSK-01', 'RSK-10']), 'BLOCKER')
  assert.equal(riskFromHits(['RSK-05', 'RSK-11']), 'HIGH')
  assert.equal(riskFromHits([]), 'MEDIUM')
  assert.equal(riskFromHits(['RSK-12']), 'INFO')
})

test('产物总表：10 个版本化事实源，无第二写者', () => {
  for (const id of ['ART-00', 'ART-01', 'ART-04', 'ART-10', 'ART-20', 'ART-30', 'ART-40', 'ART-43', 'ART-50']) {
    assert.ok(ARTIFACTS[id], `缺 ${id}`)
  }
  assert.equal(Object.keys(ARTIFACTS).length, 9, '版本化产物应为 9 个')
  // 已精简：清单/报告/证据/文件清单/决策/ADR 目录/修订指令都并入上游事实源
  for (const id of ['ART-02', 'ART-03', 'ART-11', 'ART-21', 'ART-22', 'ART-31', 'ART-32', 'ART-41', 'ART-42', 'ART-44', 'ART-51', 'ART-52']) {
    assert.equal(ARTIFACTS[id], undefined, `${id} 应已并入上游，不再是版本化产物`)
  }
  assert.equal(ARTIFACTS['ART-43'].producer, 'adapter')
  assert.deepEqual(BUNDLE_PREFIX, { A1: 'A1', A2: 'A2', A3: 'A3', A4: 'A4', A5: 'A5' })
})

test('人读视图登记齐全，且每个都指向存在的事实源', () => {
  for (const [vid, spec] of Object.entries(RENDERS)) {
    assert.ok(ARTIFACTS[spec.from], `${vid} 的 from=${spec.from} 不是版本化产物`)
    assert.ok(!ARTIFACTS[vid], `${vid} 不该同时是版本化产物：视图与事实源不能同号`)
  }
  assert.equal(Object.keys(RENDERS).length, 5, '五个阶段各一份人读视图')
})

test('LOAD_BY_STAGE 覆盖每个阶段的规则依赖（解析函数体，不靠人工记）', () => {
  // 从 checks.mjs 源码里抽「每个 check 函数读了哪些产物」，再与该阶段的加载清单比对。
  // 这样以后新增一条规则读到未加载的产物，会被立刻抓出来 —— 而不是悄悄变成 undefined
  // 然后被当成「字段缺失」误报。
  const src = readFileSync(new URL('../lib/checks.mjs', import.meta.url), 'utf8')
  const deps = new Map()
  for (const m of src.matchAll(/export function (check[A-Za-z0-9]+)\(art[\s\S]*?\n\}/g)) {
    const body = m[0]
    // 「按阶段选产物」模式（{ A3: art['ART-30'], A4: art['ART-40'], ... }[stage]）
    // 只读当阶段那一个，不能算成全量依赖，否则会要求每个阶段都加载全部产物。
    const stageKeyed = /\{\s*A3:\s*art\['ART-\d\d'\][\s\S]*?\}\[stage\]/.test(body)
    let ids = [...new Set([...body.matchAll(/art\['(ART-\d\d)'\]/g)].map((x) => x[1]))]
    if (stageKeyed) {
      const map = new Map()
      for (const k of body.matchAll(/(A[1-5]):\s*art\['(ART-\d\d)'\]/g)) map.set(k[1], k[2])
      if (map.size > 0) {
        // 记录成「每个阶段只依赖自己那份」
        deps.set(`${m[1]}@stage`, map)
        continue
      }
    }
    if (ids.length > 0) deps.set(m[1], ids)
  }
  const fnOf = (checkId) => `check${checkId}`

  for (const [stage, checkIds] of Object.entries(STAGE_PRE_GATE)) {
    const loaded = new Set(LOAD_BY_STAGE[stage])
    for (const cid of checkIds) {
      const keyed = deps.get(`${fnOf(cid)}@stage`)
      if (keyed) {
        // 只要求当阶段那一份被加载
        const only = keyed.get(stage)
        if (only) assert.ok(loaded.has(only), `${stage} 的 ${cid} 读取 ${only}，但未加载`)
        continue
      }
      const need = deps.get(fnOf(cid)) ?? []
      for (const id of need) {
        assert.ok(loaded.has(id), `${stage} 的 ${cid} 读取 ${id}，但 LOAD_BY_STAGE.${stage} 没有加载它`)
      }
    }
  }
  // 自检项（STAGE_SELF_CHECKS）同属退出条件，也要覆盖
  const SELF = { A2: ['checkBaselineBehaviorSeparated'], A3: ['checkA3Evidence', 'checkA3Retrieval', 'checkA3Dimensions', 'checkA3Conflicts'], A4: ['checkA4Scope'], A5: ['checkA5Independence'] }
  for (const [stage, fns] of Object.entries(SELF)) {
    const loaded = new Set(LOAD_BY_STAGE[stage])
    for (const fn of fns) {
      for (const id of deps.get(fn) ?? []) {
        assert.ok(loaded.has(id), `${stage} 的自检 ${fn} 读取 ${id}，但未加载`)
      }
    }
  }
})

test('LOAD_BY_STAGE 覆盖每个阶段的规则依赖，且不引用未登记产物', () => {
  for (const [stage, ids] of Object.entries(LOAD_BY_STAGE)) {
    for (const id of ids) assert.ok(ARTIFACTS[id], `${stage} 加载了未登记的 ${id}`)
  }
  // A4 的 ADR/文件清单/证据都在 ART-40/ART-30 内，不需要额外产物
  assert.ok(LOAD_BY_STAGE.A4.includes('ART-40'))
  assert.ok(LOAD_BY_STAGE.A5.includes('ART-50'))
  // 每个阶段最多 9 个文件（原先无条件 19 个）
  for (const [stage, ids] of Object.entries(LOAD_BY_STAGE)) {
    assert.ok(ids.length <= 9, `${stage} 加载 ${ids.length} 个文件，超过上限`)
  }
})

// ── 2. 正例 ─────────────────────────────────────────────────────────────────

process.stdout.write('\n正例通过\n')

const good = goodArtifacts()

test('C01 正例通过', () => assert.equal(checkC01(good).passed, true))
test('C02 正例通过', () => assert.equal(checkC02(good).passed, true))
test('C03 正例通过', () => assert.equal(checkC03(good).passed, true))
test('C05 正例通过', () => assert.equal(checkC05(good).passed, true))
test('C06 正例通过', () => assert.equal(checkC06(good).passed, true))
test('C07 正例通过（无契约类触点时空集通过）', () => {
  const r = checkC07(good)
  assert.equal(r.passed, true)
})
test('C08 正例通过', () => assert.equal(checkC08(good).passed, true))
test('C11 正例通过', () => assert.equal(checkC11(good).passed, true))
test('C13 正例通过', () => assert.equal(checkC13(good).passed, true))
test('C14 正例通过', () => assert.equal(checkC14(good).passed, true))
test('C20 正例通过（migration.required=false 有理由）', () => assert.equal(checkC20(good).passed, true))
test('A3 证据模型正例通过', () => assert.equal(checkA3Evidence(good).passed, true))
test('A3 检索留痕正例通过', () => assert.equal(checkA3Retrieval(good).passed, true))
test('A5 独立性正例通过', () => assert.equal(checkA5Independence(good).passed, true))

test('覆盖矩阵机械生成：R/AC/IMPACT 都有落点', () => {
  const cov = buildCoverage(good)
  const byRef = new Map(cov.rows.map((r) => [r.ref_id, r]))
  assert.equal(byRef.get('R-004').status, 'Covered')
  assert.equal(byRef.get('AC-004').status, 'Covered')
  assert.equal(byRef.get('IMPACT-007').status, 'Covered')
  // potential 触点无设计 → Missing，必须有 note
  const imp9 = byRef.get('IMPACT-009')
  assert.equal(imp9.status, 'Missing')
  const c17 = checkC17(good, cov)
  assert.equal(c17.passed, false, 'Missing 无 note 应判 FAIL')
  assert.ok(c17.failures.some((f) => f.includes('IMPACT-009')))
})

test('C17：补上 A4 提供的 note 后通过（说明由 A4 给，不由适配器编造）', () => {
  const art = clone(good)
  art['ART-43'] = { rows: [{ ref_id: 'IMPACT-009', design_id: null, note: '该触点属客服入口，本期不改；已在 G2 accepted_gaps 记录' }] }
  const cov = buildCoverage(art)
  const c17 = checkC17(art, cov)
  assert.equal(c17.passed, true, c17.failures.join('；'))
  assert.ok(c17.pendingHuman.length > 0, 'Missing 必须进 pendingHuman 交 G3 知悉')
})

// ── 3. 负例 ──────────────────────────────────────────────────────────────────

process.stdout.write('\n负例必须拦下\n')

test('负例：规则无 AC → C01 FAIL（G1 必须拦下）', () => {
  const art = clone(good)
  art['ART-20'].acceptance_criteria = []
  const r = checkC01(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('R-004')))
  const blockers = g1Blockers(art)
  assert.equal(blockers.find((b) => b.id === 'G1-B02').hit, true)
})

test('负例：推断被当成已确认需求 → C02 FAIL', () => {
  const art = clone(good)
  art['ART-20'].rules[0].source = { type: 'inferred', reference: '猜测' }
  art['ART-20'].rules[0].confirmation_required = true
  art['ART-20'].rules[0].decision_status = 'confirmed'
  const r = checkC02(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('inferred')))
})

test('负例：代码现状写成需求（existing + behavior_change=YES）→ C02 FAIL', () => {
  const art = clone(good)
  art['ART-20'].rules[0].source.type = 'existing'
  art['ART-20'].rules[0].behavior_change = 'YES'
  const r = checkC02(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('behavior_change 必须为 NO')))
})

test('负例：behavior_change 写布尔值 → C02 FAIL', () => {
  const art = clone(good)
  art['ART-20'].rules[0].behavior_change = true
  assert.equal(checkC02(art).passed, false)
})

test('负例：mandatory 触点无需求依据 → C03 FAIL', () => {
  const art = clone(good)
  art['ART-30'].impacts[0].rule_refs = ['R-999']
  art['ART-30'].impacts[0].acceptance_refs = []
  const r = checkC03(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('IMPACT-007')))
})

test('负例：mandatory 只有 needs_runtime_confirm → 证据 FAIL', () => {
  const art = clone(good)
  art['ART-30'].impacts[0].evidence = [{ type: 'needs_runtime_confirm', reference: 'runtime:pending' }]
  art['ART-30'].impacts[0].evidence_gap = {
    what: '退款失败是否回滚库存',
    why_static_insufficient: '扣减在 MQ 消费端',
    would_mislead: '设计成幂等重试会少扣库存',
    how_to_fill: '查预发日志',
  }
  const r = checkA3Evidence(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('needs_runtime_confirm 不能单独支撑 mandatory')))
})

test('负例：风险等级自评（与 RSK 命中不符）→ FAIL', () => {
  const art = clone(good)
  art['ART-30'].impacts[0].risk = 'LOW'
  const r = checkA3Evidence(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('算出的 HIGH 不一致')))
})

test('负例：risk_rule_hits 写中文标签 → FAIL', () => {
  const art = clone(good)
  art['ART-30'].impacts[0].risk_rule_hits = ['数据写路径变更']
  const r = checkA3Evidence(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('只允许写 RSK-NN')))
})

test('负例：evidence_gap 四要素缺一 → FAIL', () => {
  const art = clone(good)
  art['ART-30'].impacts[1].evidence_gap = { what: 'x', why_static_insufficient: 'y', would_mislead: 'z' }
  const r = checkA3Evidence(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('how_to_fill')))
})

test('负例：假 file:line（证据为空）→ 证据 FAIL', () => {
  const art = clone(good)
  art['ART-30'].impacts[0].evidence = [{ type: 'static_analysis', confidence: 'high' }]
  const r = checkA3Evidence(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('缺必填字段 reference')))
})

test('负例：跳过静态复核 → A3 检索 FAIL', () => {
  const art = clone(good)
  art['ART-30'].retrieval.static_reviewed = false
  const r = checkA3Retrieval(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('静态代码复核')))
})

test('负例：横向六类漏查 → A3 检索 FAIL', () => {
  const art = clone(good)
  delete art['ART-30'].retrieval.stats.horizontal.tenant
  const r = checkA3Retrieval(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('horizontal.tenant')))
})

// ── A3 维度拆分留痕（并行后最关键的一道闸）─────────────────────────────────

test('A3 维度留痕正例通过', () => {
  const r = checkA3Dimensions(good)
  assert.equal(r.passed, true, r.failures.join('；'))
})

test('负例：顶层 static_reviewed=true 掩盖 D3 未做静态复核（OR 洗白）', () => {
  const art = clone(good)
  art['ART-30'].retrieval.dimensions.D3.steps.static_review = false
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('D3') && f.includes('static_review')), r.failures.join('；'))
})

test('负例：维度报 failed（整类影响未分析）', () => {
  const art = clone(good)
  art['ART-30'].retrieval.dimensions.D4.status = 'failed'
  art['ART-30'].retrieval.dimensions.D4.evidence_gap = {
    what: '权限与租户隔离触点未识别',
    why_static_insufficient: '租户上下文由框架注入，静态无法确定拦截点',
    would_mislead: '设计若漏掉租户校验会串租户',
    how_to_fill: '查预发租户上下文注入点或由架构确认',
  }
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('status=failed')), r.failures.join('；'))
})

test('负例：维度整体缺失（D4 不在场）', () => {
  const art = clone(good)
  delete art['ART-30'].retrieval.dimensions.D4
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('D4') && f.includes('缺失')), r.failures.join('；'))
})

test('负例：横向计数造假（顶层与维度都写 3，触点实际 1）', () => {
  const art = clone(good)
  art['ART-30'].retrieval.stats.horizontal.db = 3
  art['ART-30'].retrieval.dimensions.D3.horizontal.db = 3
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('horizontal.db') && f.includes('重算')), r.failures.join('；'))
})

test('负例：横向归属串位（D2 写了 D3 独占的 db）', () => {
  const art = clone(good)
  art['ART-30'].retrieval.dimensions.D2.horizontal = { db: 1 }
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('非本维度归属')), r.failures.join('；'))
})

test('负例：横向类触点未由归属维度报出', () => {
  const art = clone(good)
  art['ART-30'].impacts[0].dimensions = ['D2'] // db 归 D3
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('归属维度 D3')), r.failures.join('；'))
})

test('负例：触点缺 horizontal_kinds（横向计数无法复算）', () => {
  const art = clone(good)
  delete art['ART-30'].impacts[0].horizontal_kinds
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('horizontal_kinds')), r.failures.join('；'))
})

test('负例：归并后触点 ID 撞号', () => {
  const art = clone(good)
  art['ART-30'].impacts[1].id = 'IMPACT-007'
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('出现 2 次')), r.failures.join('；'))
})

test('负例：无业务图谱却给高置信业务链路结论', () => {
  const art = clone(good)
  art['ART-30'].retrieval.dimensions.D1.business_chain_confidence = 'high'
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('business_chain_confidence=high')), r.failures.join('；'))
})

test('负例：无业务图谱却未登记 business_graph_gap', () => {
  const art = clone(good)
  art['ART-30'].cross_checks = art['ART-30'].cross_checks.filter((c) => c.type !== 'business_graph_gap')
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('business_graph_gap')), r.failures.join('；'))
})

test('负例：整合者未做需求与代码证据交叉校验', () => {
  const art = clone(good)
  art['ART-30'].cross_checks = art['ART-30'].cross_checks.filter((c) => c.type !== 'requirement_code_match')
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('requirement_code_match')), r.failures.join('；'))
})

test('负例：交叉校验只登记类型不写结论', () => {
  const art = clone(good)
  art['ART-30'].cross_checks.push({ type: 'duplicate_impact' })
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('缺 finding')), r.failures.join('；'))
})

test('负例：降级维度未写降级原因', () => {
  const art = clone(good)
  art['ART-30'].retrieval.dimensions.D2.status = 'degraded'
  art['ART-30'].retrieval.dimensions.D2.evidence_gap = {
    what: '图谱不可用',
    why_static_insufficient: 'L2 图谱超时',
    would_misleave: 'x',
    how_to_fill: '重试',
  }
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('degraded_reason')), r.failures.join('；'))
})

test('负例：自造未登记的维度', () => {
  const art = clone(good)
  art['ART-30'].retrieval.dimensions.D5 = { status: 'produced', steps: {}, horizontal: {} }
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('未登记的维度')), r.failures.join('；'))
})

test('负例：analysis_mode 缺失（单实例还是四维度必须显式声明）', () => {
  const art = clone(good)
  delete art['ART-30'].retrieval.analysis_mode
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('analysis_mode')), r.failures.join('；'))
})

test('single 模式：必须写理由，且不做维度要求', () => {
  const art = clone(good)
  art['ART-30'].retrieval.analysis_mode = 'single'
  art['ART-30'].retrieval.single_mode_reason = 'T0 单文件变更，四维度成本高于收益'
  delete art['ART-30'].retrieval.dimensions
  for (const i of art['ART-30'].impacts) delete i.dimensions
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, true, r.failures.join('；'))
  assert.equal(r.pendingHuman.length, 1, '单实例模式必须提醒 G2 确认盲区')
})

test('负例：single 模式缺理由', () => {
  const art = clone(good)
  art['ART-30'].retrieval.analysis_mode = 'single'
  delete art['ART-30'].retrieval.dimensions
  for (const i of art['ART-30'].impacts) delete i.dimensions
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('single_mode_reason')), r.failures.join('；'))
})

test('负例：顶层 evidence_gaps[] 四要素缺一', () => {
  const art = clone(good)
  art['ART-30'].evidence_gaps = [{ gap_id: 'GAP-001', impact_id: 'IMPACT-007', what: 'a', why_static_insufficient: 'b', would_mislead: 'c' }]
  const r = checkA3Dimensions(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('how_to_fill')), r.failures.join('；'))
})

test('负例：mandatory 触点无设计落点 → C05 FAIL', () => {
  const art = clone(good)
  art['ART-40'].designs[0].impact_refs = []
  art['ART-40'].file_changes = []
  const r = checkC05(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('designs[].impact_refs')))
  assert.ok(r.failures.some((f) => f.includes('file_changes[].impact_refs')))
})

test('负例：DESIGN 无 ADR 覆盖 → C06 FAIL', () => {
  const art = clone(good)
  art['ART-40'].adrs = []
  assert.equal(checkC06(art).passed, false)
})

test('负例：ADR 只有一个选项 → C06 FAIL（不是决策记录）', () => {
  const art = clone(good)
  art['ART-40'].adrs[0].options = [{ name: '唯一方案', selected: true }]
  const r = checkC06(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('options 只有 1 个')))
})

test('负例：被否决选项缺 rejected_because → C06 FAIL', () => {
  const art = clone(good)
  delete art['ART-40'].adrs[0].options[0].rejected_because
  const r = checkC06(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('rejected_because')))
})

test('负例：契约类触点无兼容策略 → C07 FAIL', () => {
  const art = clone(good)
  art['ART-30'].impacts.push({
    id: 'IMPACT-020',
    rule_refs: ['R-004'],
    impact_type: 'potential',
    target: { module: 'refund', file: 'src/RefundController.java', symbol: 'apply' },
    evidence: [{ type: 'static_analysis', reference: 'file:src/RefundController.java:20' }],
    risk: 'MEDIUM',
    risk_rule_hits: ['RSK-10'],
  })
  art['ART-40'].compatibility.required = false
  art['ART-40'].compatibility.strategy = null
  art['ART-40'].compatibility.contracts = []
  const r = checkC07(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('compatibility.required')), r.failures.join('；'))
  assert.ok(r.failures.some((f) => f.includes('strategy')), r.failures.join('；'))
  assert.ok(r.failures.some((f) => f.includes('IMPACT-020')), r.failures.join('；'))
})

test('C07 正例：有 Controller 触点且 contracts[] 覆盖 → 通过', () => {
  const r = checkC07(good)
  assert.equal(r.passed, true, r.failures.join('；'))
  assert.ok(r.evidence.contractImpacts.includes('IMPACT-009'), 'CsRefundController 应被识别为契约类触点')
})

test('负例：文件变更没挂 DESIGN/IMPACT → C11 FAIL', () => {
  const art = clone(good)
  art['ART-40'].file_changes[0].design_refs = []
  art['ART-40'].file_changes[0].impact_refs = []
  const r = checkC11(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('缺 design_refs')))
})

test('负例：迁移无回滚 → C20 FAIL', () => {
  const art = clone(good)
  art['ART-40'].migration = { required: true, reason: '加字段', steps: ['ALTER TABLE t ADD COLUMN c INT'], order: '先 DDL', rollback: null }
  const r = checkC20(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('migration.rollback')))
})

test('负例：不可逆 DDL 无人工签署 → C20 FAIL', () => {
  const art = clone(good)
  art['ART-40'].migration = {
    required: true,
    reason: '删旧字段',
    steps: ['ALTER TABLE refund_record DROP COLUMN legacy_channel'],
    order: '先 DDL',
    rollback: '从备份恢复',
  }
  art['ART-40'].rollback.data_rollback = '从备份恢复'
  const r = checkC20(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('risk_acceptance')))
})

test('负例：图片整图判前端丢掉后端信号 → C13 FAIL（C13 的核心）', () => {
  const art = clone(good)
  art['ART-10'].blocks = [
    { id: 'BLK-001', title: '退款弹窗', scope: 'frontend', reason: null },
  ]
  art['ART-10'].excluded = [{ block_id: 'BLK-001', category: 'frontend', reason: '整图是前端原型' }]
  art['ART-10'].assets[0].related_blocks = ['BLK-001']
  const r = checkC13(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('backend_signals')))
})

test('负例：frontend 块无 excluded 理由 → C13 FAIL', () => {
  const art = clone(good)
  art['ART-10'].excluded = []
  const r = checkC13(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('excluded[]')))
})

test('负例：图片 partial 无 missing_parts → C14 FAIL', () => {
  const art = clone(good)
  art['ART-10'].assets[0].parse_status = 'partial'
  art['ART-10'].assets[0].missing_parts = []
  const r = checkC14(art, {})
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('missing_parts')))
})

test('负例：text 与 description 合并 → C14 FAIL', () => {
  const art = clone(good)
  art['ART-10'].assets[0].description = null
  const r = checkC14(art, {})
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('description')))
})

test('C18 已退役：编号保留但不在任何阶段的执行集合里', () => {
  assert.ok(CHECKS.C18, 'C18 编号保留，不得复用或改义')
  assert.equal(CHECKS.C18.retired, true)
  assert.equal(CHECK_IMPL.C18, undefined, 'C18 不应再有实现')
  for (const ids of Object.values(STAGE_PRE_GATE)) {
    assert.ok(!ids.includes('C18'), 'C18 不得出现在任何阶段的 pre_gate 集合')
  }
  assert.ok(!checksForStage('A4').includes('C18'))
})

test('负例：A5 FAIL 结论 → C08 FAIL', () => {
  const art = clone(good)
  art['ART-50'].conclusion = 'FAIL'
  const r = checkC08(art)
  assert.equal(r.passed, false)
})

test('负例：CONDITIONAL_PASS 条件未关 → C08 FAIL（不得进 G3）', () => {
  const art = clone(good)
  art['ART-50'].conclusion = 'CONDITIONAL_PASS'
  art['ART-50'].conditions = [{ id: 'COND-001', description: '补充客服入口影响点', status: 'open', close_condition: '补 IMPACT-012', owner: '张工' }]
  const r = checkC08(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('条件未关闭')))
})

test('负例：条件关闭三步不全 → C08 FAIL', () => {
  const art = clone(good)
  art['ART-50'].conclusion = 'CONDITIONAL_PASS'
  art['ART-50'].conditions = [{ id: 'COND-001', description: 'x', status: 'closed', closed_at: '2026-12-01', closed_by: null, closed_note: null }]
  const r = checkC08(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('closed_by')))
})

test('负例：A5 独立检索不足 10 次 → FAIL', () => {
  const art = clone(good)
  art['ART-50'].independent_verification.queries = art['ART-50'].independent_verification.queries.slice(0, 5)
  const r = checkA5Independence(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('低于硬性下限')))
})

test('负例：A5 复用 A3 检索结果 → FAIL', () => {
  const art = clone(good)
  art['ART-50'].independent_verification.queries[0].reused_from_a3 = true
  const r = checkA5Independence(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('不得复用 A3')))
})

test('负例：mandatory 触点无独立调用方检索 → FAIL', () => {
  const art = clone(good)
  art['ART-50'].independent_verification.queries = art['ART-50'].independent_verification.queries.filter((q) => !/applyRefund|IMPACT-007|RefundService/.test(`${q.query} ${q.scope}`))
  const r = checkA5Independence(art)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('IMPACT-007')))
})

// ── 4. 门禁与状态 ───────────────────────────────────────────────────────────

process.stdout.write('\n门禁与状态\n')

test('G1 阻断项：正例全部未命中', () => {
  const items = g1Blockers(good)
  const hit = items.filter((i) => i.hit)
  assert.equal(hit.length, 0, hit.map((h) => h.id).join(', '))
})

test('G1 阻断项：blocking OQ 未关 → G1-B04 命中', () => {
  const art = clone(good)
  art['ART-20'].open_questions = [{ id: 'OQ-002', question: '退款失败是否回滚库存？', blocking: true, status: 'open' }]
  assert.equal(g1Blockers(art).find((b) => b.id === 'G1-B04').hit, true)
})

test('G2 阻断项：mandatory 无有效证据 → G2-B03 命中', () => {
  const art = clone(good)
  art['ART-30'].impacts[0].evidence = [{ type: 'heuristic', inference_chain: '看起来像' }]
  assert.equal(g2Blockers(art, {}).find((b) => b.id === 'G2-B03').hit, true)
})

test('G2 阻断项：HIGH 带 evidence_gap 未接受 → G2-B02 命中', () => {
  const art = clone(good)
  art['ART-30'].impacts[0].evidence_gap = {
    what: 'x', why_static_insufficient: 'y', would_mislead: 'z', how_to_fill: 'w',
  }
  assert.equal(g2Blockers(art, {}).find((b) => b.id === 'G2-B02').hit, true)
  // 记入 accepted_gaps 后不再命中
  assert.equal(g2Blockers(art, { approvals: { G2: { accepted_gaps: ['IMPACT-007'] } } }).find((b) => b.id === 'G2-B02').hit, false)
})

test('BLOCKER 必须能进 G2（不得死锁）', () => {
  const art = clone(good)
  art['ART-30'].impacts[0].risk = 'BLOCKER'
  art['ART-30'].impacts[0].risk_rule_hits = ['RSK-01', 'RSK-05']
  // G2 阻断项里只有「未经人工确认」命中，而不是把 BLOCKER 当作不可进入门禁的理由
  const items = g2Blockers(art, {})
  assert.equal(items.find((b) => b.id === 'G2-B01').hit, true)
  // C04 是 post_gate：BLOCKER 存在但 G2 未完成 → FAIL（提醒而不是拦住进 G2）
  const c04 = checkC04(art, {}, { runMode: 'final' })
  assert.equal(c04.passed, false)
  assert.equal(c04.timing, 'post_gate')
  // draft 模式不拦
  assert.equal(checkC04(art, {}, { runMode: 'draft' }).passed, true)
})

test('门禁拒绝空审批人 / Agent 代批（P6）', () => {
  const m = initialManifest({ usId: 'US-1', runMode: 'final', changeTier: 'T1', baselineId: 'BASE-001' })
  assert.throws(() => recordGate(m, { gate: 'G1', decision: 'APPROVED', approver: '' }), /真实姓名/)
  assert.throws(() => recordGate(m, { gate: 'G1', decision: 'APPROVED', approver: 'A0' }), /不得是 Agent/)
  assert.throws(() => recordGate(m, { gate: 'G1', decision: 'APPROVED', approver: '架构师' }), /真实姓名/)
})

test('门禁拒绝阻断项未清零的 APPROVED', () => {
  const m = initialManifest({ usId: 'US-1', runMode: 'final', changeTier: 'T1', baselineId: 'BASE-001' })
  assert.throws(
    () => recordGate(m, { gate: 'G1', decision: 'APPROVED', approver: '张工', blockingItems: [{ id: 'G1-B04', resolved: false }] }),
    /阻断项未清零/,
  )
})

test('PARTIALLY_APPROVED 必须列待定清单，且不改变状态机路径', () => {
  const m = initialManifest({ usId: 'US-1', runMode: 'final', changeTier: 'T1', baselineId: 'BASE-001' })
  transition(m, { to: 'WAITING_G1', reason: 'A2 完成', operator: 'A0' })
  assert.throws(() => recordGate(m, { gate: 'G1', decision: 'PARTIALLY_APPROVED', approver: '张工' }), /待定清单/)
  const rec = recordGate(m, {
    gate: 'G1',
    decision: 'PARTIALLY_APPROVED',
    approver: '张工',
    pendingItems: [{ item: 'R-010 口径待产品确认', owner: '李工', due: '2026-12-20' }],
  })
  assert.equal(rec.status, 'PARTIALLY_APPROVED')
  assert.equal(m.status, 'WAITING_G1', 'PARTIALLY_APPROVED 不得改变状态机路径')
})

test('REJECTED 必须给 rejected_to', () => {
  const m = initialManifest({ usId: 'US-1', runMode: 'final', changeTier: 'T1', baselineId: 'BASE-001' })
  assert.throws(() => recordGate(m, { gate: 'G1', decision: 'REJECTED', approver: '张工' }), /rejected_to/)
  const rec = recordGate(m, { gate: 'G1', decision: 'REJECTED', approver: '张工', rejectedTo: 'A2' })
  assert.equal(rec.rejected_to, 'A2')
})

test('accepted_gaps 缺 mitigation 无效', () => {
  const m = initialManifest({ usId: 'US-1', runMode: 'final', changeTier: 'T1', baselineId: 'BASE-001' })
  assert.throws(() => recordGate(m, { gate: 'G2', decision: 'APPROVED', approver: '张工', acceptedGaps: [{ impact_id: 'IMPACT-011' }] }), /mitigation/)
})

test('门禁哈希链：prev_approval_hash 记录上一条', () => {
  const m = initialManifest({ usId: 'US-1', runMode: 'final', changeTier: 'T1', baselineId: 'BASE-001' })
  const first = recordGate(m, { gate: 'G1', decision: 'REJECTED', approver: '张工', rejectedTo: 'A2' })
  assert.equal(first.prev_approval_hash, null)
  const second = recordGate(m, { gate: 'G1', decision: 'APPROVED', approver: '张工' })
  assert.ok(second.prev_approval_hash?.startsWith('sha256:'))
})

test('C10：人工修改后未重验门禁 → FAIL（M8 必须为 0）', () => {
  const m = initialManifest({ usId: 'US-1', runMode: 'final', changeTier: 'T1', baselineId: 'BASE-001' })
  recordGate(m, { gate: 'G2', decision: 'APPROVED', approver: '张工' })
  // 模拟修改发生在审批之后
  m.approvals.G2.decided_at = '2026-12-01T00:00:00Z'
  m.human_edits.push({ file: '03-impact/impact-package.yaml', type: 'a3_impacts', at: '2026-12-05T00:00:00Z', field_summary: '新增 IMPACT-012', recheck_gate: 'G2' })
  const r = checkC10(m)
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('人工改动未复核')))
})

test('C10：重验后 decided_at 晚于修改时间 → PASS', () => {
  const m = initialManifest({ usId: 'US-1', runMode: 'final', changeTier: 'T1', baselineId: 'BASE-001' })
  m.approvals.G2 = { status: 'APPROVED', approver: '张工', decided_at: '2026-12-06T00:00:00Z', decisions: [], accepted_gaps: [] }
  m.human_edits.push({ file: '03-impact/impact-package.yaml', type: 'a3_impacts', at: '2026-12-05T00:00:00Z', field_summary: '新增 IMPACT-012', recheck_gate: 'G2' })
  assert.equal(checkC10(m).passed, true)
})

test('状态迁移写 transitions[] 且同步 orchestration', () => {
  const m = initialManifest({ usId: 'US-1', runMode: 'final', changeTier: 'T1', baselineId: 'BASE-001' })
  transition(m, { to: 'BASELINE_CONFIRMED', reason: '基线已登记', operator: 'A0' })
  assert.equal(m.orchestration, 'WF1_RUNNING')
  transition(m, { to: 'A1_RUNNING', reason: 'WF1 已启动', operator: 'WF1' })
  transition(m, { to: 'WAITING_G1', reason: 'C01/C02 通过', operator: 'WF1' })
  assert.equal(m.orchestration, 'WF1_WAITING_HUMAN')
  assert.equal(m.transitions.length, 3)
  assert.equal(m.transitions[0].from, 'CREATED')
})

test('状态迁移守卫：未 APPROVED 不得越过门禁', () => {
  const m = initialManifest({ usId: 'US-1', runMode: 'final', changeTier: 'T1', baselineId: 'BASE-001' })
  m.status = 'WAITING_G1'
  assert.throws(() => transition(m, { to: 'A3_RUNNING', reason: '想跳过 G1', requireApproval: 'G1' }), /未 APPROVED/)
})

// ── 5. 「仅措辞」判定 ────────────────────────────────────────────────────────

process.stdout.write('\n仅措辞判定\n')

test('只改 description → textOnly', () => {
  const before = { rules: [{ id: 'R-004', description: '旧描述', decision_status: 'confirmed' }] }
  const after = { rules: [{ id: 'R-004', description: '新描述', decision_status: 'confirmed' }] }
  const d = diffArtifacts(before, after)
  assert.equal(d.textOnly, true)
  assert.equal(d.structural, false)
})

test('改 decision_status → 结构变更', () => {
  const before = { rules: [{ id: 'R-004', description: 'x', decision_status: 'pending' }] }
  const after = { rules: [{ id: 'R-004', description: 'x', decision_status: 'confirmed' }] }
  const d = diffArtifacts(before, after)
  assert.equal(d.textOnly, false)
  assert.equal(d.structural, true)
})

test('改引用 → 结构变更', () => {
  const before = { ac: { id: 'AC-004', rule_ids: ['R-004'] } }
  const after = { ac: { id: 'AC-004', rule_ids: ['R-004', 'R-005'] } }
  assert.equal(diffArtifacts(before, after).structural, true)
})

// ── 6. 端到端 verifyStage ───────────────────────────────────────────────────

process.stdout.write('\n端到端\n')

test('verifyStage 返回 VERIFY_SCHEMA 形状且不提状态迁移', () => {
  const r = verifyStage('A3', { art: good, paths: {}, usRoot: '/tmp' }, { baseline: good['ART-01'], usModules: ['refund'] })
  assert.equal(typeof r.passed, 'boolean')
  assert.ok(Array.isArray(r.checks))
  assert.equal(r.stateAfterSuggested, null, '适配器不得提状态迁移')
  assert.ok(r.checks.every((c) => 'id' in c && 'passed' in c && 'vacuous' in c))
})

test('verifyStage A4 产出覆盖矩阵', () => {
  const r = verifyStage('A4', { art: good, paths: {}, usRoot: '/tmp' }, { baseline: good['ART-01'], usModules: ['refund'] })
  assert.ok(r.coverage && Array.isArray(r.coverage.rows))
})

test('空集通过标记 vacuous（避免「没检查」被读成「检查通过」）', () => {
  const art = clone(good)
  art['ART-30'].impacts = []
  const r = checkC03(art)
  assert.equal(r.passed, true)
  assert.equal(r.vacuous, true)
})

test('YAML 往返稳定：dump → parse → dump 一致（哈希可复算）', () => {
  const text = dumpYaml(good['ART-30'])
  const round = parseYaml(text)
  assert.equal(dumpYaml(round), text)
  assert.equal(contentHashOf(round), contentHashOf(good['ART-30']))
})

// ── 汇总 ────────────────────────────────────────────────────────────────────

process.stdout.write(`\n${passed} 通过 / ${failed} 失败\n`)
if (failed > 0) {
  process.stdout.write('\n失败详情：\n')
  for (const f of failures) process.stdout.write(`\n[${f.name}]\n${f.error.stack}\n`)
  process.exit(1)
}
