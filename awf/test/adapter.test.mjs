import assert from 'node:assert/strict'
import { join } from 'node:path'

import { createSuite, runCli, clone } from './runner.mjs'
import { prepareUs, US, here } from './fixtures.mjs'
import {
  STATES,
  TERMINAL_STATES,
  CHECKS,
  CHECKS as ALL_CHECKS,
  G1_BLOCKER_IDS,
  G2_BLOCKER_IDS,
  G3_PREREQ_IDS,
  DISPATCH_BUDGET,
  LIMITS,
} from '../lib/constants.mjs'
import {
  loadUs,
  runCheck,
  checkC01,
  checkC02,
  checkC13,
  checkC14,
  checkC19,
  checkC20,
  checkC21,
  checkC22,
  checkC23,
  checkC24,
  checkC25,
  checkC26,
  checkC27,
  checkC28,
  checkC29,
  checkC10,
  checkC16,
  checkC17,
  computeCoverage,
  verifyStage,
} from '../lib/checks.mjs'
import { evaluateGate, g1Blockers, g2Blockers, g3Prerequisites } from '../lib/gates.mjs'
import {
  initialManifest,
  transition,
  recordGate,
  recordAnswers,
  recordDispatch,
  recordDegradation,
  triggerRework,
  applyTermination,
  recordBaselineFreeze,
  checkDispatchBudget,
  readManifest,
} from '../lib/state.mjs'
import { collectQuestions, renderArt26, renderArt53, renderGenericView } from '../lib/questions.mjs'
import { parse as parseYaml } from '../lib/yaml.mjs'
import { readFileSync, writeFileSync } from 'node:fs'

const VERIFY = join(here, '..', 'lib', 'verify.mjs')
const DISPATCH = join(here, '..', 'lib', 'dispatch.mjs')
const STATE_CLI = join(here, '..', 'lib', 'state-cli.mjs')
const suite = createSuite('adapter.test')

const loadFx = (opts = {}) => {
  const fx = prepareUs(`adapter-${Math.random().toString(36).slice(2, 8)}`, opts)
  const loaded = loadUs(fx.usRoot)
  return { fx, loaded }
}

const ctxWith = (fx, extra = {}) => ({ usRoot: fx.usRoot, config: null, ...extra })

suite.test('常量：18 个中文状态、终态 2 个、C01–C29（C18 保留）、预算与上限', () => {
  assert.equal(STATES.length, 18)
  assert.deepEqual(TERMINAL_STATES, ['已完成', '已终止'])
  assert.equal(Object.keys(CHECKS).length, 29)
  assert.equal(CHECKS.C18.retired, true)
  for (let i = 1; i <= 29; i += 1) assert.ok(CHECKS[`C${String(i).padStart(2, '0')}`])
  assert.equal(G1_BLOCKER_IDS.length, 11)
  assert.equal(G2_BLOCKER_IDS.length, 8)
  assert.equal(G3_PREREQ_IDS.length, 10)
  assert.equal(DISPATCH_BUDGET.per_us, 20)
  assert.equal(DISPATCH_BUDGET.per_stage.A3, 6)
  assert.equal(DISPATCH_BUDGET.per_stage.A1, 1)
  assert.equal(LIMITS.wf2_rework_round, 2)
})

suite.test('verify --list-checks 输出 29 个编号且含 C18 保留', () => {
  const r = runCli(VERIFY, ['--list-checks'])
  assert.equal(r.code, 0)
  assert.equal(r.json.length, 29)
  assert.equal(r.json[17].id, 'C18')
  assert.equal(r.json[17].retired, true)
  assert.equal(r.json[24].id, 'C25')
})

suite.test('最小完整 US 通过 A1/A2/A3/A4/A5 机械校验', () => {
  const fx = prepareUs('adapter-happy')
  for (const stage of ['A1', 'A2', 'A3', 'A4', 'A5']) {
    const r = runCli(VERIFY, [...fx.cliArgs, '--stage', stage])
    assert.equal(r.code, 0, `${stage} 应通过：${JSON.stringify(r.json?.failures)}`)
    assert.equal(r.json.passed, true)
    assert.equal(r.json.stateAfterSuggested, null)
  }
})

suite.test('verify 退出码 2：缺 --us / 未知 stage / manifest 缺失', () => {
  assert.equal(runCli(VERIFY, ['--stage', 'A1']).code, 2)
  const fx = prepareUs('adapter-badstage')
  assert.equal(runCli(VERIFY, [...fx.cliArgs, '--stage', 'A9']).code, 2)
  assert.equal(runCli(VERIFY, ['--us', 'US-NOPE', '--root', fx.root, '--stage', 'A1']).code, 2)
})

// ── C 规则正负例 ──────────────────────────────────────────────────────────────

suite.test('C13：无 scope 的块 / 前端无 excluded 理由 / 图内后端信号未单独成块 → FAIL', () => {
  const { fx, loaded } = loadFx()
  const ok = checkC13(loaded.art)
  assert.equal(ok.passed, true)
  const a = clone(loaded.art)
  a['ART-10'].blocks[0].scope = '未知'
  assert.equal(checkC13(a).passed, false)
  const b = clone(loaded.art)
  b['ART-10'].blocks[1].scope = '前端'
  assert.equal(checkC13(b).passed, false)
  const c = clone(loaded.art)
  c['ART-10'].blocks[1].scope = '前端'
  c['ART-10'].blocks[1].related_assets = ['ASSET-001']
  c['ART-10'].assets[0].backend_signals = ['POST /api/refund/apply']
  c['ART-10'].excluded.push({ block_id: 'BLK-002', reason: 'x' })
  assert.equal(checkC13(c).passed, false, '图内信号成块被移走后必须失败')
  assert.ok(fx)
})

suite.test('C14：快照缺失 / 图片 parse_status 非法 / 非已解析无 GAP → FAIL', () => {
  const { fx, loaded } = loadFx()
  assert.equal(checkC14(loaded.art, { usRoot: fx.usRoot }).passed, true)
  const a = clone(loaded.art)
  a['ART-10'].assets[0].parse_status = '不知道'
  assert.equal(checkC14(a, { usRoot: fx.usRoot }).passed, false)
  const b = clone(loaded.art)
  b['ART-10'].assets[0].parse_status = '部分解析'
  b['ART-10'].assets[0].missing_parts = []
  assert.equal(checkC14(b, { usRoot: fx.usRoot }).passed, false)
  const c = clone(loaded.art)
  c['ART-10'].assets[0].parse_status = '部分解析'
  c['ART-10'].assets[0].missing_parts = ['底部按钮被截断']
  c['ART-10'].gaps = [{ id: 'GAP-001', block_id: 'BLK-002', type: '图片无法识别', impact: 'x', action: 'y' }]
  assert.equal(checkC14(c, { usRoot: fx.usRoot }).passed, true)
  const d = clone(loaded.art)
  delete d['ART-10'].source.source_url
  assert.equal(checkC14(d, { usRoot: fx.usRoot }).passed, false)
  const e = clone(loaded.art)
  e['ART-10'].assets[0].path = '01-source/assets/not-exist.png'
  assert.equal(checkC14(e, { usRoot: fx.usRoot }).passed, false)
})

suite.test('C14：A1 图片超限（12 张 > 10）必须逐张登记 GAP(type=图片数量超限)', () => {
  const { fx, loaded } = loadFx()
  const base = loaded.art['ART-10'].assets[0]
  const assets = Array.from({ length: 12 }, (_, i) => ({
    ...base,
    id: `ASSET-${String(i + 1).padStart(3, '0')}`,
    original_name: `img-${i + 1}.png`,
  }))
  const a = clone(loaded.art)
  a['ART-10'].assets = assets
  a['ART-10'].gaps = []
  const r = checkC14(a, { usRoot: fx.usRoot })
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('超过 A1 单实例识读上限')))
  // 超限的 2 张登记为未识读 + GAP
  for (let i = 10; i < 12; i += 1) {
    assets[i].parse_status = '无法识别'
    assets[i].missing_parts = ['超出单实例 10 张识读上限']
  }
  a['ART-10'].gaps = [
    { id: 'GAP-001', asset_id: 'ASSET-011', block_id: 'BLK-002', type: '图片数量超限', impact: '可能遗漏字段', action: '由 G1 分配额外批次或人工补录' },
    { id: 'GAP-002', asset_id: 'ASSET-012', block_id: 'BLK-002', type: '图片数量超限', impact: '可能遗漏字段', action: '由 G1 分配额外批次或人工补录' },
  ]
  const r2 = checkC14(a, { usRoot: fx.usRoot })
  assert.equal(r2.passed, true, JSON.stringify(r2.failures))
  a['ART-10'].gaps = a['ART-10'].gaps.slice(0, 1)
  assert.equal(checkC14(a, { usRoot: fx.usRoot }).passed, false, '少登记一张超限 GAP 仍失败')
})

suite.test('C12：假 file:line 静态证据（文件不存在）→ FAIL，标记不可复核', () => {
  const { fx, loaded } = loadFx()
  const a = clone(loaded.art)
  a['ART-30'].impacts[0].evidence = [{ type: '静态分析', reference: 'src/main/java/com/xxx/GhostService.java:99' }]
  const r = runCheck('C12', a, { usRoot: fx.usRoot })
  assert.equal(r.passed, false)
  assert.ok(r.failures.some((f) => f.includes('无法复核到文件')), JSON.stringify(r.failures))
  const b = clone(loaded.art)
  b['ART-30'].impacts[0].evidence = [{ type: '静态分析', reference: 'file:src/main/java/com/xxx/RefundService.java:142' }]
  assert.equal(runCheck('C12', b, { usRoot: fx.usRoot }).passed, true, '真实文件且 file: 前缀可复核')
})

suite.test('C01/C02：规则无 AC / 推断被当已确认 / 现状改行为 → FAIL', () => {
  const { loaded } = loadFx()
  assert.equal(checkC01(loaded.art).passed, true)
  const a = clone(loaded.art)
  a['ART-20'].acceptance_criteria = []
  assert.equal(checkC01(a).passed, false)
  assert.equal(checkC02(loaded.art).passed, true)
  const b = clone(loaded.art)
  b['ART-20'].rules[0].source.type = '推断'
  b['ART-20'].rules[0].confirmation_required = true
  b['ART-20'].rules[0].decision_status = '已确认'
  assert.equal(checkC02(b).passed, false)
  b['ART-20'].decisions = [{ id: 'DEC-001', status: '已确认', question: '余额是否校验', options: [] }]
  b['ART-20'].rules[0].decision_refs = ['DEC-001']
  assert.equal(checkC02(b).passed, true, '有已确认 DEC 的推断可转已确认')
  const c = clone(loaded.art)
  c['ART-20'].rules[0].source.type = '现状'
  c['ART-20'].rules[0].behavior_change = '是'
  assert.equal(checkC02(c).passed, false)
  const d = clone(loaded.art)
  d['ART-20'].rules[0].confidence = '低'
  assert.equal(checkC02(d).passed, false, '低置信规则不得为 已确认')
})

suite.test('C03/C11：必改无需求依据 / 文件变更缺 design_refs / 设计引用无效 → FAIL', () => {
  const { loaded } = loadFx()
  const a = clone(loaded.art)
  a['ART-30'].impacts[0].rule_refs = []
  a['ART-30'].impacts[0].acceptance_refs = ['AC-999']
  assert.equal(runCheck('C03', a).passed, false)
  const b = clone(loaded.art)
  delete b['ART-40'].file_changes[0].design_refs
  assert.equal(runCheck('C11', b).passed, false)
  const c = clone(loaded.art)
  c['ART-40'].designs[0].impact_refs = ['IMPACT-999']
  assert.equal(runCheck('C11', c).passed, false)
})

suite.test('C04：存在 高 风险但 G2 未通过 → FAIL；G2 通过 → PASS', () => {
  const { loaded } = loadFx()
  assert.equal(runCheck('C04', loaded.art).passed, false)
  const a = clone(loaded.art)
  a['ART-00'].approvals.G2 = { status: '通过', decided_at: '2026-12-17T12:00:00Z' }
  assert.equal(runCheck('C04', a).passed, true)
})

suite.test('C05/C06/C07：必改无落点 / ADR 未覆盖 / 契约无兼容策略 → FAIL', () => {
  const { loaded } = loadFx()
  const a = clone(loaded.art)
  a['ART-40'].designs[0].impact_refs = []
  assert.equal(runCheck('C05', a).passed, false)
  const b = clone(loaded.art)
  b['ART-40'].adrs[0].references = ['DESIGN-999']
  assert.equal(runCheck('C06', b).passed, false)
  const c = clone(loaded.art)
  c['ART-40'].compatibility.required = false
  assert.equal(runCheck('C07', c).passed, false)
  const d = clone(loaded.art)
  d['ART-40'].compatibility.contracts = ['别的接口']
  assert.equal(runCheck('C07', d).passed, false)
})

suite.test('C08：结论 不通过 或存在未关闭阻断问题 → FAIL；通过 → PASS', () => {
  const { loaded } = loadFx()
  assert.equal(runCheck('C08', loaded.art).passed, true)
  const a = clone(loaded.art)
  a['ART-50'].conclusion = '不通过'
  assert.equal(runCheck('C08', a).passed, false)
  const b = clone(loaded.art)
  b['ART-50'].issues = [{ id: 'REVIEW-001', 级别: '阻断', status: '未关闭', return_to: 'A3' }]
  assert.equal(runCheck('C08', b).passed, false)
})

suite.test('C09：*_ref 版本串味 → FAIL；当前版本匹配 → PASS', () => {
  const { loaded } = loadFx()
  const a = clone(loaded.art)
  a['ART-30'].input_refs = ['A2-001:v2']
  assert.equal(runCheck('C09', a).passed, false)
  a['ART-30'].input_refs = ['A2-001:v1', 'A1-001:v1']
  assert.equal(runCheck('C09', a).passed, true)
  const b = clone(loaded.art)
  b['ART-40'].note_text = 'A2-001:v99'
  assert.equal(runCheck('C09', b).passed, true, '*_text 类重渲染可豁免')
})

suite.test('C10：人工修改后门禁未重新确认或 decided_at 不晚于修改 → FAIL', () => {
  const { loaded } = loadFx()
  const a = clone(loaded.art)
  a['ART-00'].human_edits = [{ at: '2026-12-17T12:00:00Z', type: '规则变更', path: 'requirement-package.yaml' }]
  assert.equal(checkC10(a).passed, false)
  a['ART-00'].approvals.G1 = { status: '通过', decided_at: '2026-12-17T13:00:00Z' }
  a['ART-00'].approvals.G2 = { status: '通过', decided_at: '2026-12-17T13:10:00Z' }
  a['ART-00'].approvals.G3 = { status: '通过', decided_at: '2026-12-17T13:20:00Z' }
  assert.equal(checkC10(a).passed, true)
  a['ART-00'].human_edits = [{ at: '2026-12-17T15:00:00Z', type: '需求措辞' }]
  assert.equal(checkC10(a).passed, true, '仅措辞不需要重验门禁')
})

suite.test('C12：工作树 head 不一致 / 图谱过期 / 规范 status 非有效 → FAIL', () => {
  const fx = prepareUs('adapter-c12')
  const loaded = loadUs(fx.usRoot)
  assert.equal(runCheck('C12', loaded.art, { usRoot: fx.usRoot }).passed, true)
  const a = clone(loaded.art)
  a['ART-00'].environment_baseline.worktree.head_commit = 'deadbeef'
  assert.equal(runCheck('C12', a, { usRoot: fx.usRoot }).passed, false)
  const b = clone(loaded.art)
  b['ART-00'].environment_baseline.knowledge_graph = { commit: 'a'.repeat(40), lag_commits: 5, lag_policy: { max_lag_commits: 1 } }
  assert.equal(runCheck('C12', b, { usRoot: fx.usRoot }).passed, false)
  const c = clone(loaded.art)
  c['ART-00'].environment_baseline.documentation.docs[0].status = '已废弃'
  assert.equal(runCheck('C12', c, { usRoot: fx.usRoot }).passed, false)
  const d = clone(loaded.art)
  d['ART-00'].environment_baseline.worktree.path = join(fx.rootDir, 'nope')
  assert.equal(runCheck('C12', d, { usRoot: fx.usRoot }).passed, false)
})

suite.test('C15：适用检查项缺结论 / 不适用无理由 → FAIL；齐全 → PASS', () => {
  const { loaded } = loadFx()
  const a = clone(loaded.art)
  const r1 = runCheck('C15', a, { stage: 'A4', applicableChecks: ['CHK-MISSING'] })
  assert.equal(r1.passed, false)
  const b = clone(loaded.art)
  b['ART-40'].checklist.push({ id: 'CHK-X', result: '不适用', reason: null })
  assert.equal(runCheck('C15', b, { stage: 'A4' }).passed, false)
  const c = clone(loaded.art)
  c['ART-40'].checklist.push({ id: 'CHK-X', result: '不适用', reason: '本阶段无该类变更' })
  assert.equal(runCheck('C15', c, { stage: 'A4', applicableChecks: ['CHK-X'] }).passed, true)
})

suite.test('C16：批次触点重叠未登记 depends_on/conflicts_with → FAIL；登记冲突 → PASS', () => {
  const { loaded } = loadFx()
  assert.equal(checkC16(loaded.art).passed, true)
  const a = clone(loaded.art)
  a['ART-00'].batch = { claims: [{ us_id: 'US-2026-004', files: ['src/main/java/com/xxx/RefundService.java'] }] }
  assert.equal(checkC16(a).passed, false)
  a['ART-00'].batch.conflicts_with = ['US-2026-004']
  assert.equal(checkC16(a).passed, true)
})

suite.test('C17：覆盖矩阵机械复算；未覆盖无 coverage_notes → FAIL', () => {
  const { loaded } = loadFx()
  const cov = computeCoverage(loaded.art)
  assert.equal(cov.rows.length, 3)
  assert.ok(cov.rows.every((r) => r.status === '已覆盖'))
  assert.equal(checkC17(loaded.art).passed, true)
  const a = clone(loaded.art)
  a['ART-40'].designs[0].rules = []
  a['ART-40'].designs[0].ac_refs = []
  a['ART-30'].impacts[0].rule_refs = []
  a['ART-30'].impacts[0].acceptance_refs = []
  const r = checkC17(a)
  assert.equal(r.passed, false)
  a['ART-40'].coverage_notes = [{ ref_id: 'R-004', note: '本期不做，G1 已确认' }, { ref_id: 'AC-004', note: '本期不做，G1 已确认' }]
  const r2 = checkC17(a)
  assert.equal(r2.passed, true, '所有未覆盖行有 note 后通过')
})

suite.test('C19：引用未登记规范 / 非有效规范 / 模块无交集 → FAIL', () => {
  const { loaded } = loadFx()
  const a = clone(loaded.art)
  a['ART-20'].rules[0].source = { type: '规范', reference: 'SPEC-999 第 3 节' }
  assert.equal(checkC19(a).passed, false)
  const b = clone(loaded.art)
  b['ART-20'].rules[0].source = { type: '规范', reference: 'SPEC-001 第 3 节' }
  assert.equal(checkC19(b).passed, true)
  b['ART-00'].environment_baseline.documentation.docs[0].applicable_modules = ['billing']
  assert.equal(checkC19(b).passed, false)
  b['ART-00'].environment_baseline.documentation.docs[0].applicable_modules = ['refund']
  b['ART-00'].environment_baseline.documentation.docs[0].status = '草稿'
  assert.equal(checkC19(b).passed, false)
})

suite.test('C20：迁移 required=true 缺回滚 / 不可逆 DDL 无 risk_acceptance → FAIL', () => {
  const { loaded } = loadFx()
  assert.equal(checkC20(loaded.art).passed, true)
  const a = clone(loaded.art)
  a['ART-40'].migration = { required: true, reason: '加字段', steps: ['ALTER TABLE refund_record ADD COLUMN channel varchar(32)'], rollback: null }
  assert.equal(checkC20(a).passed, false)
  const b = clone(loaded.art)
  b['ART-40'].migration = {
    required: true, reason: '加字段', steps: ['ALTER TABLE refund_record ADD COLUMN channel varchar(32)'], rollback: '删除字段',
    risk_acceptance: { accepted: true, decided_at: '2026-12-17T12:00:00Z' },
  }
  b['ART-40'].rollback.data_rollback = '删除 channel 字段'
  assert.equal(checkC20(b).passed, true)
  const c = clone(b)
  c['ART-40'].migration.steps = ['DROP TABLE refund_record']
  c['ART-40'].migration.risk_acceptance = null
  assert.equal(checkC20(c).passed, false, 'DROP 必须人工 risk_acceptance')
})

suite.test('C21：必改触点敏感性六维度缺失 / false 无理由 → FAIL', () => {
  const { loaded } = loadFx()
  assert.equal(checkC21(loaded.art).passed, true)
  const a = clone(loaded.art)
  delete a['ART-30'].impacts[0].sensitivity.timing
  assert.equal(checkC21(a).passed, false)
  const b = clone(loaded.art)
  delete b['ART-30'].impacts[0].sensitivity.insensitive_reason.timing
  assert.equal(checkC21(b).passed, false)
  const c = clone(loaded.art)
  c['ART-30'].impacts[0].sensitivity = null
  assert.equal(checkC21(c).passed, false)
})

suite.test('C22：外部 actor 契约声明 verified=false / 覆盖不完整无 unmodeled → FAIL', () => {
  const { loaded } = loadFx()
  assert.equal(checkC22(loaded.art).passed, true)
  const actor = {
    id: 'EXT-001', kind: '调度任务', reference: 'bill-reconcile-job', platform: '调度平台',
    target: { type: '表', ref: 'refund_record' }, direction: '读', freq: '每日', evidence_type: '契约声明',
    verified: false, notify_channel: '平台任务变更群',
  }
  const a = clone(loaded.art)
  a['ART-30'].external_actors = [actor]
  assert.equal(checkC22(a).passed, false)
  a['ART-30'].external_actors = [{ ...actor, verified: true, snapshot_ref: 'SNAP-001' }]
  const noSnap = checkC22(a)
  assert.equal(noSnap.failures.length, 0)
  assert.equal(noSnap.passed, false, 'verified=true 但无平台快照数据 → pendingHuman，不默认通过')
  assert.equal(noSnap.pendingHuman.length, 1)
  a['ART-30'].platform_snapshots = [{ id: 'SNAP-001', tasks: [{ reference: 'bill-reconcile-job', freq: '每日' }] }]
  assert.equal(checkC22(a).passed, true)
  const b = clone(loaded.art)
  b['ART-30'].external_coverage.complete = false
  assert.equal(checkC22(b).passed, false)
  b['ART-30'].unmodeled = [{ id: 'UM-001', kind: '未登记消费方', what: '报表读取', why_unavailable: '无台账', impact_if_wrong: '口径不一致' }]
  assert.equal(checkC22(b).passed, true)
})

suite.test('C23：同一字段两套语义 / 外部字段变语义无 add_only 或豁免 → FAIL', () => {
  const { loaded } = loadFx()
  assert.equal(checkC23(loaded.art).passed, true)
  const a = clone(loaded.art)
  a['ART-30'].data_contracts.push({ ...a['ART-30'].data_contracts[0], id: 'DC-002', semantic: '另一套口径' })
  assert.equal(checkC23(a).passed, false)
  const b = clone(loaded.art)
  b['ART-30'].data_contracts[0].change_policy = null
  assert.equal(checkC23(b).passed, false)
  const c = clone(loaded.art)
  c['ART-30'].data_contracts[0].change_policy = null
  c['ART-30'].data_contracts[0].semantic_change_waiver = 'G1 已确认语义变更'
  assert.equal(checkC23(c).passed, true)
})

suite.test('C24：unmodeled[] 缺失 / 检查项未 checked / hit=true 但 unmodeled 为空 → FAIL', () => {
  const { loaded } = loadFx()
  assert.equal(checkC24(loaded.art).passed, true)
  const a = clone(loaded.art)
  delete a['ART-30'].unmodeled
  assert.equal(checkC24(a).passed, false)
  const b = clone(loaded.art)
  b['ART-30'].unmodeled_check.manual_dba.checked = false
  assert.equal(checkC24(b).passed, false)
  const c = clone(loaded.art)
  c['ART-30'].unmodeled_check.wild_script.hit = true
  assert.equal(checkC24(c).passed, false)
  c['ART-30'].unmodeled = [{ id: 'UM-001', kind: '野生脚本', what: '财务脚本直写 refund_record', why_unavailable: '无台账', impact_if_wrong: '绕过校验' }]
  assert.equal(checkC24(c).passed, true)
})

suite.test('C25：测试 seq 晚于生产 / 部分覆盖无 note / 缺测试落点 → FAIL', () => {
  const { loaded } = loadFx()
  assert.equal(checkC25(loaded.art).passed, true)
  const a = clone(loaded.art)
  const testFc = a['ART-40'].file_changes.find((f) => f.kind === '测试')
  const prodFc = a['ART-40'].file_changes.find((f) => f.kind === '生产')
  testFc.seq = 2
  prodFc.seq = 1
  assert.equal(checkC25(a).passed, false, 'TDD 顺序：测试 seq 必须小于生产')
  const b = clone(loaded.art)
  b['ART-40'].file_changes = b['ART-40'].file_changes.filter((f) => f.kind !== '测试')
  assert.equal(checkC25(b).passed, false)
  const c = clone(loaded.art)
  c['ART-40'].ac_test_mapping[0].coverage = '部分'
  c['ART-40'].ac_test_mapping[0].note = null
  assert.equal(checkC25(c).passed, false)
})

suite.test('C26：AC 缺 assertion_kind / automatable 无 test_hint / 计费规则无负向 AC → FAIL', () => {
  const { loaded } = loadFx()
  assert.equal(checkC26(loaded.art).passed, true)
  const a = clone(loaded.art)
  delete a['ART-20'].acceptance_criteria[0].then[0].assertion_kind
  assert.equal(checkC26(a).passed, false)
  const b = clone(loaded.art)
  delete b['ART-20'].acceptance_criteria[0].test_hint
  assert.equal(checkC26(b).passed, false)
  const c = clone(loaded.art)
  c['ART-20'].acceptance_criteria[0].then = [{ assertion_kind: '返回值', target: 'result', expected: 'success' }]
  assert.equal(checkC26(c).passed, false, '计费规则必须有负向 AC')
  const d = clone(loaded.art)
  d['ART-20'].acceptance_criteria[0].uncertainty = { note: '不确定' }
  assert.equal(checkC26(d).passed, false, 'uncertainty 必须关联 OQ')
})

suite.test('C27：问题清单未全部答复 → FAIL；回答后 → PASS', () => {
  const { loaded } = loadFx()
  assert.equal(checkC27(loaded.art).passed, true)
  const a = clone(loaded.art)
  a['ART-10'].gaps = [{ id: 'GAP-001', block_id: 'BLK-001', type: '文本有歧义', impact: '退款时限不明确', action: '请产品确认', renders_to: 'Q-001' }]
  a['ART-20'].open_questions = [{ id: 'OQ-001', question: '是否所有租户生效？', suggested_options: ['所有租户', '仅特殊租户'], consequence_if_unanswered: 'AC 范围不清', status: '待答复', renders_to: 'Q-002' }]
  const r = checkC27(a)
  assert.equal(r.passed, false)
  assert.equal(r.failures.length, 2)
  a['ART-00'].answers = [
    { q_id: 'Q-001', answer: '退款时限为 7 天', answered_at: '2026-12-17T10:00:00Z', source: 'G1 纪要' },
    { q_id: 'Q-002', answer: '所有租户', answered_at: '2026-12-17T10:00:00Z', source: 'G1 纪要' },
  ]
  assert.equal(checkC27(a).passed, true)
  a['ART-00'].answers[0].answer = '延期'
  assert.equal(checkC27(a).passed, false, '延期表达不是有效答复')
  a['ART-00'].answers[0].answer = '退款时限为 7 天'
  delete a['ART-00'].answers[0].source
  assert.equal(checkC27(a).passed, false, '答复缺 source 无效')
})

suite.test('C28：基线冻结缺失 / passed!=true / 输入版本不一致 / 冻结早于 G1 → FAIL', () => {
  const fx = prepareUs('adapter-c28', {
    approvals: { G1: { status: '通过', decided_at: '2026-12-17T10:00:00Z', notes: 'ok', decisions: [], accepted_gaps: [], rejected_to: null } },
  })
  const { art } = loadUs(fx.usRoot)
  assert.equal(checkC28(art, { usRoot: fx.usRoot }).passed, false)
  const bf = {
    baseline_id: 'BASE-US-2026-001-01',
    us_id: US,
    passed: true,
    frozen_at: '2026-12-17T10:20:00Z',
    change_tier: '标准',
    g1_approval: { status: '通过', decided_at: '2026-12-17T10:00:00Z' },
    inputs: [
      { artifact: 'ART-00.environment_baseline', path: '00-workflow/workflow-manifest.yaml#environment_baseline', version: 1 },
      { artifact: 'ART-10', path: '01-source/source-package.yaml', version: 1 },
      { artifact: 'ART-20', path: '02-requirement/requirement-package.yaml', version: 1 },
      { artifact: 'ART-20.acceptance_criteria', path: '02-requirement/requirement-package.yaml#acceptance_criteria', version: 1 },
      { artifact: 'ART-00.approvals.G1', path: '00-workflow/workflow-manifest.yaml#approvals.G1', version: 1 },
    ],
    spec_set: { docs: [{ id: 'SPEC-001', version: '1.0' }] },
    supersedes: null,
    superseded_by: null,
    checks: [{ id: 'C12', passed: true }],
    launch_manifest: { workflow: 'wf2-design', baseline_id: 'BASE-US-2026-001-01', required_inputs: ['A1-001:v1', 'A2-001:v1'], forbidden_reads: ['04-design/*', '05-review/*'] },
  }
  const a = clone(art)
  a['ART-00'].baseline_freeze = bf
  assert.equal(checkC28(a, { usRoot: fx.usRoot }).passed, true)
  const b = clone(a)
  b['ART-00'].baseline_freeze.frozen_at = '2026-12-17T09:00:00Z'
  assert.equal(checkC28(b, { usRoot: fx.usRoot }).passed, false, '冻结早于 G1 通过')
  const c = clone(a)
  c['ART-20'].artifact.version = 2
  assert.equal(checkC28(c, { usRoot: fx.usRoot }).passed, false, '版本不一致')
  const d = clone(a)
  d['ART-00'].baseline_freeze.passed = false
  assert.equal(checkC28(d, { usRoot: fx.usRoot }).passed, false)
})

suite.test('C29：空集通过标记 vacuous；非法角色 / 超预算无降级 / 总量超 20 → FAIL', () => {
  const { loaded } = loadFx()
  const empty = checkC29(loaded.art)
  assert.equal(empty.passed, true)
  assert.equal(empty.vacuous, true)

  const dispatch = (over = {}) => ({
    id: 'DSP-001', at: '2026-12-17T10:00:00Z', run_id: 'r1', stage: 'A1', role: 'A1', purpose: '产出',
    instance_label: 'main', round: 1, input_refs: [], write_scope: [], result: '已产出', counted_against: 'stage_budget', ...over,
  })
  const a = clone(loaded.art)
  a['ART-00'].dispatches = [dispatch({ role: 'B0', stage: 'B0' })]
  const r1 = checkC29(a)
  assert.equal(r1.passed, false)

  const b = clone(loaded.art)
  b['ART-00'].dispatches = Array.from({ length: 7 }, (_, i) => dispatch({ id: `DSP-00${i + 1}`, stage: 'A3', role: 'A3', instance_label: `D${i}` }))
  assert.equal(checkC29(b).passed, false, 'A3 7 个实例超预算无降级')
  recordDegradation(b['ART-00'], { stage: 'A3', type: '实例合并', detail: '降级为 4 实例' })
  assert.equal(checkC29(b).passed, true, '有降级留痕后 C29 不再失败')

  const c = clone(loaded.art)
  c['ART-00'].dispatches = Array.from({ length: 21 }, (_, i) => dispatch({ id: `DSP-${i}`, stage: 'A4', role: 'A4', counted_against: 'rework_budget' }))
  assert.equal(checkC29(c).passed, false, '单 US 总数超 20')
})

// ── 门禁 ────────────────────────────────────────────────────────────────────

suite.test('G1 门禁：干净夹具无阻断；存在未答复 gap 时 B04/B10/B11 命中', () => {
  const { loaded } = loadFx()
  const blockers = g1Blockers(loaded.art)
  assert.equal(blockers.length, 11)
  assert.ok(blockers.every((b) => !b.hit), JSON.stringify(blockers.filter((b) => b.hit)))
  const a = clone(loaded.art)
  a['ART-10'].gaps = [{ id: 'GAP-001', block_id: 'BLK-001', type: '文本有歧义', impact: 'x', action: 'y', renders_to: 'Q-001' }]
  const res = evaluateGate('G1', a, a['ART-00'])
  assert.equal(res.passed, false)
  const hits = res.blockers.filter((b) => b.hit).map((b) => b.id)
  assert.ok(hits.includes('G1-B04'))
  assert.ok(hits.includes('G1-B10'))
  assert.ok(hits.includes('G1-B11'))
})

suite.test('G2 门禁：干净夹具通过；未处置阻断/必改无证据/高风险缺口未接受 → FAIL', () => {
  const { loaded } = loadFx()
  assert.equal(g2Blockers(loaded.art, loaded.art['ART-00']).every((b) => !b.hit), true)
  const a = clone(loaded.art)
  a['ART-30'].impacts[0].risk = '阻断'
  const r = g2Blockers(a, a['ART-00'])
  assert.equal(r.find((b) => b.id === 'G2-B01').hit, true)
  const proposed = { status: '通过', decisions: [{ 'IMPACT-007': '已接受，上线前预发验证' }], accepted_gaps: [] }
  const r2 = g2Blockers(a, a['ART-00'], { proposedApproval: proposed })
  assert.equal(r2.find((b) => b.id === 'G2-B01').hit, false)
  const b = clone(loaded.art)
  b['ART-30'].impacts[0].evidence = [{ type: '待运行时确认', reference: 'runtime:unknown' }]
  assert.equal(g2Blockers(b, b['ART-00']).find((x) => x.id === 'G2-B03').hit, true)
  const c = clone(loaded.art)
  c['ART-30'].impacts[0].evidence_gap = { what: 'x', why_static_insufficient: 'y', would_mislead: 'z', how_to_fill: 'w' }
  assert.equal(g2Blockers(c, c['ART-00']).find((x) => x.id === 'G2-B02').hit, true)
  const r3 = g2Blockers(c, c['ART-00'], { proposedApproval: { status: '通过', decisions: [], accepted_gaps: ['IMPACT-007'] } })
  assert.equal(r3.find((x) => x.id === 'G2-B02').hit, false)
  const d = clone(loaded.art)
  d['ART-30'].change_semantics.unchanged = []
  assert.equal(g2Blockers(d, d['ART-00']).find((x) => x.id === 'G2-B05').hit, true)
})

suite.test('G3 十条前置：通过/有条件通过/开放阻断/缺 waiver → 逐条判定', () => {
  const fx = prepareUs('adapter-g3', {
    approvals: {
      G1: { status: '通过', decided_at: '2026-12-17T10:00:00Z', notes: 'ok', decisions: [], accepted_gaps: [], rejected_to: null },
      G2: { status: '通过', decided_at: '2026-12-17T12:00:00Z', notes: 'ok', decisions: [], accepted_gaps: [], rejected_to: null },
    },
  })
  const { art } = loadUs(fx.usRoot)
  // 先通过 B0 冻结，才能满足 P04 的 C28
  art['ART-00'].baseline_freeze = {
    baseline_id: 'BASE-US-2026-001-01', us_id: US, passed: true, frozen_at: '2026-12-17T10:20:00Z',
    g1_approval: { status: '通过', decided_at: '2026-12-17T10:00:00Z' },
    inputs: [
      { artifact: 'ART-00.environment_baseline', path: 'x#environment_baseline', version: 1 },
      { artifact: 'ART-10', path: 'x', version: 1 },
      { artifact: 'ART-20', path: 'x', version: 1 },
      { artifact: 'ART-20.acceptance_criteria', path: 'x#acceptance_criteria', version: 1 },
      { artifact: 'ART-00.approvals.G1', path: 'x#approvals.G1', version: 1 },
    ],
    spec_set: { docs: [{ id: 'SPEC-001', version: '1.0' }] },
    launch_manifest: { workflow: 'wf2-design', baseline_id: 'BASE-US-2026-001-01', required_inputs: ['A1-001:v1', 'A2-001:v1'], forbidden_reads: [] },
  }
  const ctx = { usRoot: fx.usRoot, config: null }
  let items = g3Prerequisites(art, art['ART-00'], { ctx })
  assert.equal(items.length, 10)
  assert.ok(items.every((i) => !i.hit), JSON.stringify(items.filter((i) => i.hit)))

  const a = clone(art)
  a['ART-50'].conclusion = '有条件通过'
  a['ART-50'].conditions = [{ id: 'COND-001', description: '补充说明', status: '未关闭' }]
  assert.equal(g3Prerequisites(a, a['ART-00'], { ctx }).find((i) => i.id === 'G3-P01').hit, true)
  a['ART-50'].conditions[0].status = '已关闭'
  a['ART-50'].conditions[0].closed_at = '2026-12-17T14:00:00Z'
  a['ART-50'].conditions[0].closed_note = '已补充'
  assert.equal(g3Prerequisites(a, a['ART-00'], { ctx }).find((i) => i.id === 'G3-P01').hit, false)

  const b = clone(art)
  b['ART-40'].compatibility.deviations = [{ component: '统一返回体', reason: 'x', adr_ref: 'ADR-001' }]
  assert.equal(g3Prerequisites(b, b['ART-00'], { ctx }).find((i) => i.id === 'G3-P08').hit, true)
  b['ART-40'].compatibility.deviations[0].waiver_ref = 'WAIVER-001'
  assert.equal(g3Prerequisites(b, b['ART-00'], { ctx }).find((i) => i.id === 'G3-P08').hit, false)

  const c = clone(art)
  c['ART-30'].artifact.status = '已过期'
  assert.equal(g3Prerequisites(c, c['ART-00'], { ctx }).find((i) => i.id === 'G3-P06').hit, true)

  const d = clone(art)
  d['ART-00'].approvals.G2.accepted_gaps = ['IMPACT-007']
  assert.equal(g3Prerequisites(d, d['ART-00'], { ctx }).find((i) => i.id === 'G3-P10').hit, true, 'accepted_gaps 无 mitigation')
  d['ART-00'].approvals.G2.decisions = [{ 'IMPACT-007': '接受缺口，上线前预发验证' }]
  assert.equal(g3Prerequisites(d, d['ART-00'], { ctx }).find((i) => i.id === 'G3-P10').hit, false)
})

// ── 状态机 / 计数 / 终止 / 派发 ───────────────────────────────────────────────

suite.test('状态机：18 状态可迁移；非法迁移记 failed_transition；终态无出边', () => {
  const m = initialManifest({ usId: US, at: '2026-12-17T09:00:00Z' })
  assert.equal(m.status, '已创建')
  transition(m, { to: '基线已确认', reason: 'preflight 通过', at: '2026-12-17T09:01:00Z' })
  assert.equal(m.status, '基线已确认')
  let err = null
  try { transition(m, { to: '已完成', reason: 'skip' }) } catch (e) { err = e }
  assert.ok(err)
  assert.equal(m.status, '基线已确认')
  assert.equal(m.failed_transitions.length, 1)
  transition(m, { to: '需求获取中' })
  transition(m, { to: '需求结构化中' })
  transition(m, { to: '等待需求确认' })
  transition(m, { to: '基线已冻结' })
  transition(m, { to: '影响分析中' })
  transition(m, { to: '影响分析中', reason: '补证自环' })
  transition(m, { to: '等待影响确认' })
  transition(m, { to: '技术设计中' })
  transition(m, { to: '独立评审中' })
  transition(m, { to: '设计返工' })
  transition(m, { to: '重建基线' })
  transition(m, { to: '基线已冻结' })
  transition(m, { to: '影响分析中' })
  transition(m, { to: '等待影响确认' })
  transition(m, { to: '技术设计中' })
  transition(m, { to: '独立评审中' })
  transition(m, { to: '条件关闭中' })
  transition(m, { to: '独立评审中' })
  transition(m, { to: '等待交付确认' })
  transition(m, { to: '已完成' })
  err = null
  try { transition(m, { to: '阻塞' }) } catch (e) { err = e }
  assert.ok(err, '已完成 是终态无出边')
})

suite.test('recordGate：拒绝缺 decided_at / 有阻断项写通过 / 不记姓名；驳回计数达上限终止', () => {
  const m = initialManifest({ usId: US, at: '2026-12-17T09:00:00Z' })
  assert.throws(() => recordGate(m, { gate: 'G1', decision: '通过' }), /decided_at/)
  assert.throws(
    () => recordGate(m, { gate: 'G1', decision: '通过', decided_at: '2026-12-17T10:00:00Z', blockers: [{ id: 'G1-B01', hit: true }] }),
    /未清零的阻断项/,
  )
  const res = recordGate(m, {
    gate: 'G1', decision: '通过', decided_at: '2026-12-17T10:10:00Z',
    notes: '已确认', decisions: [{ 'OQ-001': '确认' }], accepted_gaps: ['IMPACT-011'],
  })
  assert.equal(res.terminated, false)
  assert.equal(m.approvals.G1.status, '通过')
  assert.equal(m.approvals.G1.decided_at, '2026-12-17T10:10:00Z')
  assert.ok(!/(approver|approver_name|signature)/.test(JSON.stringify(m.approvals.G1)), '不记录个人姓名类字段')
  assert.throws(() => recordGate(m, { gate: 'G2', decision: '驳回', decided_at: '2026-12-17T11:00:00Z', notes: '不行', rejected_to: 'A9' }), /rejected_to/)
  const r1 = recordGate(m, { gate: 'G2', decision: '驳回', decided_at: '2026-12-17T11:10:00Z', notes: '缺影响', rejected_to: 'A3' })
  assert.equal(r1.terminated, false)
  assert.equal(m.counters.g2_rejection_count, 1)
  assert.equal(m.counters.wf2_rework_round, 1)
  const r2 = recordGate(m, { gate: 'G2', decision: '驳回', decided_at: '2026-12-17T11:20:00Z', notes: '仍缺', rejected_to: 'A3' })
  assert.equal(r2.terminated, true)
  assert.equal(m.status, '已终止')
  assert.equal(m.termination.reason, '门禁退回超限')
})

suite.test('recordAnswers：校验四字段并 upsert；缺字段抛错', () => {
  const m = initialManifest({ usId: US })
  assert.throws(() => recordAnswers(m, [{ q_id: 'Q-001', answer: 'x' }]), /answered_at/)
  recordAnswers(m, [{ q_id: 'Q-001', answer: 'A', answered_at: '2026-12-17T10:00:00Z', source: 'G1' }])
  recordAnswers(m, [{ q_id: 'Q-001', answer: 'B', answered_at: '2026-12-17T10:05:00Z', source: 'G1' }])
  assert.equal(m.answers.length, 1)
  assert.equal(m.answers[0].answer, 'B')
})

suite.test('triggerRework：0→1→2 后再次触发进入 已终止（返工超限）', () => {
  const m = initialManifest({ usId: US })
  const r1 = triggerRework(m)
  assert.equal(r1.terminated, false)
  assert.equal(r1.round, 1)
  const r2 = triggerRework(m)
  assert.equal(r2.terminated, false)
  assert.equal(r2.round, 2)
  const r3 = triggerRework(m)
  assert.equal(r3.terminated, true)
  assert.equal(m.status, '已终止')
  assert.equal(m.termination.reason, '返工超限')
})

suite.test('recordDispatch：白名单、整合仅 A3、预算检查、降级留痕', () => {
  const m = initialManifest({ usId: US })
  assert.throws(() => recordDispatch(m, { stage: 'A1', role: 'B0', purpose: '产出' }), /白名单/)
  assert.throws(() => recordDispatch(m, { stage: 'A4', role: 'A4', purpose: '整合' }), /仅 A3/)
  recordDispatch(m, { stage: 'A1', role: 'A1', purpose: '产出', instance_label: 'main', result: '已产出' })
  assert.equal(m.dispatches.length, 1)
  assert.equal(m.dispatches[0].id, 'DSP-001')
  const c1 = checkDispatchBudget(m, { stage: 'A1', role: 'A1', purpose: '产出' })
  assert.equal(c1.allowed, false, 'A1 首轮预算 1 已用')
  const c2 = checkDispatchBudget(m, { stage: 'A1', role: 'A1', purpose: '修订' }, { budgets: { dispatch: { per_us: 20, per_stage: { A1: 1, A2: 1, A3: 6, A4: 1, A5: 1 } } } })
  assert.equal(c2.allowed, true, '修订计 rework_budget')
  const deg = recordDegradation(m, { stage: 'A3', type: '实例合并', detail: '降级为 4 实例', before: 7, after: 4 })
  assert.equal(deg.id, 'DEG-001')
})

suite.test('dispatch --plan-a3：请求 7 实例降级为 4 并返回降级记录', () => {
  const r = runCli(DISPATCH, ['--plan-a3', '--requested', '7'])
  assert.equal(r.code, 0)
  assert.equal(r.json.degraded, true)
  assert.equal(r.json.count, 4)
  assert.equal(r.json.degradation.stage, 'A3')
  assert.deepEqual(r.json.instances.map((i) => i.id), ['D1', 'D2D3', 'D4D5', 'integrator'])
  const r2 = runCli(DISPATCH, ['--plan-a3', '--requested', '6'])
  assert.equal(r2.json.degraded, false)
  assert.equal(r2.json.count, 6)
})

suite.test('ART-26 投影：6 类问题源全部渲染，Q-NNN 稳定，答复状态可见', () => {
  const { loaded } = loadFx()
  const a = clone(loaded.art)
  a['ART-10'].gaps = [{ id: 'GAP-001', block_id: 'BLK-001', type: '文本有歧义', impact: '退款时限不明确', action: '请产品确认', renders_to: 'Q-001' }]
  a['ART-10'].blocks.push({ id: 'BLK-004', title: '报表导出按钮', location: '正文 §5', scope: '未知', reason: null, renders_to: 'Q-002' })
  a['ART-20'].open_questions = [{ id: 'OQ-001', question: '是否所有租户生效？', suggested_options: ['所有租户', '仅特殊租户'], consequence_if_unanswered: '范围不清', status: '待答复', renders_to: 'Q-003' }]
  a['ART-20'].conflicts = [{ id: 'CONFLICT-001', subject: '退款时限冲突', text_a: '正文 7 天', text_b: '图为 15 天', status: '未解决', renders_to: 'Q-004' }]
  a['ART-20'].rules.push({ id: 'R-005', description: '系统应友好地处理退款', source: { type: '推断', reference: '正文' }, confidence: '低', behavior_change: '未知', confirmation_required: true, decision_status: '待确认', category: '功能', risk: '中' })
  a['ART-20'].decisions.push({ id: 'DEC-001', question: '余额校验是否适用于历史订单？', options: [{ name: '适用' }, { name: '不适用' }], status: '待确认', renders_to: 'Q-006' })
  a['ART-00'].answers = [
    { q_id: 'Q-001', answer: '7 天', answered_at: '2026-12-17T11:00:00Z', source: 'G1' },
    { q_id: 'Q-002', answer: '归前端', answered_at: '2026-12-17T11:00:00Z', source: 'G1' },
    { q_id: 'Q-003', answer: '所有租户', answered_at: '2026-12-17T11:00:00Z', source: 'G1' },
    { q_id: 'Q-004', answer: '以正文 7 天为准', answered_at: '2026-12-17T11:00:00Z', source: 'G1' },
    { q_id: 'Q-005', answer: '确认该低置信规则', answered_at: '2026-12-17T11:00:00Z', source: 'G1' },
    { q_id: 'Q-006', answer: '不适用', answered_at: '2026-12-17T11:00:00Z', source: 'G1' },
  ]
  const qs = collectQuestions(a)
  assert.equal(qs.length, 6)
  assert.deepEqual(qs.map((q) => q.q_id), ['Q-001', 'Q-002', 'Q-003', 'Q-004', 'Q-005', 'Q-006'])
  assert.ok(qs.every((q) => q.answered))
  const md = renderArt26(US, a)
  assert.ok(md.includes('# US-2026-001 待确认问题（6 条'))
  assert.ok(md.includes('GAP-001'))
  assert.ok(md.includes('BLK-004'))
  assert.ok(md.includes('OQ-001'))
  assert.ok(md.includes('CONFLICT-001'))
  assert.ok(md.includes('R-005'))
  assert.ok(md.includes('DEC-001'))
  assert.ok(md.includes('7 天'))
  assert.equal(checkC27(a).passed, true)
  a['ART-00'].answers[0].answer = '待定'
  assert.equal(checkC27(a).passed, false)
})

suite.test('ART-53 终止报告：四节齐全、投影未决问题/返工轨迹/建议/可用部分', () => {
  const { loaded } = loadFx()
  const a = clone(loaded.art)
  a['ART-00'].status = '已终止'
  a['ART-00'].termination = { reason: '返工超限', at: '2026-12-17T15:40:00Z', detail: 'wf2_rework_round=2 且再次触发返工' }
  a['ART-00'].transitions = [{ at: '2026-12-17T14:30:00Z', from: '独立评审中', to: '设计返工', reason: 'A5 不通过', conclusion: '不通过', revised: 'IMPACT-012' }]
  a['ART-50'].conclusion = '不通过'
  a['ART-50'].issues = [{ id: 'REVIEW-003', 级别: '阻断', status: '未关闭', description: '客服入口退款未识别', recommendation: '补充 IMPACT-012', return_to: 'A3' }]
  a['ART-50'].revision_instructions = [{ id: 'REV-001', return_to: 'A3', instruction: '补充客服入口触点与设计' }]
  const md = renderArt53(US, a)
  for (const h of ['## 一、未决问题', '## 二、返工轨迹', '## 三、如果继续，建议怎么做', '## 四、已确认可用的部分']) {
    assert.ok(md.includes(h), `缺少小节 ${h}`)
  }
  assert.ok(md.includes('REVIEW-003'))
  assert.ok(md.includes('REV-001'))
  assert.ok(md.includes('已终止是终态，不可恢复'))
})

suite.test('未建模影响源可见：unmodeled 非空时 ART-31 首屏与 G2 评估 signals 明示 N 个', () => {
  const { loaded } = loadFx()
  const a = clone(loaded.art)
  a['ART-30'].unmodeled = [{ id: 'UM-001', kind: '未登记写入方', what: '财务脚本直写 refund_record', why_unavailable: '无台账', impact_if_wrong: '绕过余额校验' }]
  const md = renderGenericView('ART-31', 'ART-30', a['ART-30'])
  assert.ok(md.includes('未建模/未确认的影响源：1 个'))
  const gate = evaluateGate('G2', a, a['ART-00'])
  assert.equal(gate.signals.unmodeled_count, 1)
  assert.equal(gate.signals.unmodeled_line, '未建模/未确认的影响源：1 个')
  assert.equal(gate.signals.unmodeled[0].id, 'UM-001')
  const empty = renderGenericView('ART-31', 'ART-30', loaded.art['ART-30'])
  assert.equal(empty.includes('未建模/未确认的影响源'), false, '空数组不渲染提示行')
})

suite.test('state-cli CLI：init → transition → answer → gate 预览/记录；非法门禁点击拒绝', () => {
  const fx = prepareUs('adapter-statecli')
  const r = runCli(STATE_CLI, ['--us', US, '--root', fx.root, '--action', 'gate-preview', '--gate', 'G1'])
  assert.equal(r.code, 0, r.stderr || r.stdout)
  assert.equal(r.json.passed, true)
  const r2 = runCli(STATE_CLI, [
    '--us', US, '--root', fx.root, '--action', 'transition', '--to', '已完成', '--reason', 'skip',
  ])
  assert.equal(r2.code, 1)
  assert.equal(r2.json.ok, false)
  const r3 = runCli(STATE_CLI, [
    '--us', US, '--root', fx.root, '--action', 'answer', '--q-id', 'Q-001',
    '--answer', '7 天', '--answered-at', '2026-12-17T10:00:00Z', '--source', 'G1 纪要',
  ])
  assert.equal(r3.code, 0, r3.stderr || r3.stdout)
})

const result = suite.summarize()
if (result.failed > 0) process.exit(1)
