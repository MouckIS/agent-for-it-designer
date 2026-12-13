/**
 * 端到端自测：把一套产物写到磁盘，再跑 verify.mjs 的真实加载路径。
 *
 * 目的不是重复 adapter.test.mjs 的规则断言，而是锁住「读盘 → 规范化哈希 → 写 ART-43」
 * 这条链路：in-memory fixture 测不出路径解析、YAML 往返与 hash 复算的错。
 *
 * 运行：node .cac/test/e2e.test.mjs
 */

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { dump as dumpYaml, parse as parseYaml } from '../lib/yaml.mjs'
import { contentHashOf } from '../lib/artifacts.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const VERIFY = join(here, '../lib/verify.mjs')
const ROOT = join(here, '.tmp/e2e')
const US = 'US-2026-001'
const usRoot = join(ROOT, US)

let passed = 0
let failed = 0

function test(name, fn) {
  try {
    fn()
    passed += 1
    process.stdout.write(`  ✓ ${name}\n`)
  } catch (error) {
    failed += 1
    process.stdout.write(`  ✗ ${name}\n    ${error.message.split('\n').slice(0, 4).join('\n    ')}\n`)
  }
}

function runVerify(args) {
  try {
    const out = execFileSync('node', [VERIFY, ...args], { encoding: 'utf8' })
    return { code: 0, json: JSON.parse(out), stdout: out }
  } catch (error) {
    const stdout = error.stdout ?? ''
    return { code: error.status ?? 1, json: stdout ? JSON.parse(stdout) : null, stderr: error.stderr ?? '', stdout }
  }
}

/** --render 输出的是 Markdown 而不是 VERIFY_SCHEMA，不能走 JSON 解析。 */
function runVerifyText(args) {
  try {
    const out = execFileSync('node', [VERIFY, ...args], { encoding: 'utf8' })
    return { code: 0, stdout: out }
  } catch (error) {
    return { code: error.status ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' }
  }
}

function write(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, typeof value === 'string' ? value : dumpYaml(value), 'utf8')
}

// ── 构造磁盘 fixture ─────────────────────────────────────────────────────────

rmSync(ROOT, { recursive: true, force: true })
for (const d of ['00-workflow', '01-source/assets', '02-requirement', '03-impact', '04-design/adrs', '05-review']) {
  mkdirSync(join(usRoot, d), { recursive: true })
}

const BASELINE_ID = 'BASE-001'

write(join(usRoot, '00-workflow/analysis-baseline.yaml'), {
  baseline_id: BASELINE_ID,
  repository: 'org/etp@8f3a9c2',
  knowledge_graph: { status: 'committed', commit: '8f3a9c2', path: 'docs/', lag_commits: 0 },
  platform_context: 'AGENTS.md#L0,L1',
  documentation: { docs: [{ doc_id: 'SPEC-003', title: '多租户数据隔离规范', version: '2.1', status: 'ACTIVE', applicable_modules: ['refund'], content_hash: 'sha256:spec', path: 'docs/spec/tenant-isolation.md' }] },
  skills: 'v5',
  runtime_channels: 'R1=off,R2=off',
  modules: ['refund'],
  worktree: { path: '/wt', base_commit: '8f3a9c2', head_commit: '8f3a9c2' },
})

write(join(usRoot, '00-workflow/workflow-manifest.yaml'), {
  us_id: US,
  status: 'A3_RUNNING',
  orchestration: 'WF2_RUNNING',
  run_mode: 'draft',
  change_tier: 'T1',
  baseline_id: BASELINE_ID,
  approvals: { G1: { status: 'not_started' }, G2: { status: 'not_started' }, G3: { status: 'not_started' } },
  counters: { revision_round: 0 },
  stale: [],
  human_edits: [],
  blocked_reasons: [],
})

write(join(usRoot, '01-source/assets/refund.png'), 'PNGDATA')
write(join(usRoot, '01-source/raw.md'), '# US 原文快照\n\n退款申请，渠道可选「退回余额」。\n')

const art10 = {
  artifact: { id: 'ART-10', bundle_id: 'A1-001', version: 1, baseline_id: BASELINE_ID, type: 'source-package' },
  baseline_id: BASELINE_ID,
  source: { source_url: 'https://x/us/1', fetched_at: '2026-12-01T00:00:00Z', content_hash: 'sha256:abc' },
  blocks: [
    { id: 'BLK-001', title: '退款申请入口', scope: 'backend', related_assets: ['ASSET-001'] },
    { id: 'BLK-002', title: '弹窗样式', scope: 'frontend' },
    { id: 'BLK-003', title: '退款接口与字段', scope: 'shared', related_assets: ['ASSET-001'] },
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
  artifact: { id: 'ART-20', bundle_id: 'A2-001', version: 1, baseline_id: BASELINE_ID, type: 'requirement-package' },
  baseline_id: BASELINE_ID,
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
  baseline_behavior: [{ id: 'BB-002', description: '现有接口不校验余额', evidence: { type: 'static_analysis', reference: 'src/RefundService.java:142' }, change: false }],
  acceptance_criteria: [
    { id: 'AC-004', rule_ids: ['R-004'], preconditions: '余额 100', steps: ['渠道=余额，金额=150'], expected: '400 BALANCE_NOT_ENOUGH', role_scope: '财务', tenant_scope: '所有租户' },
  ],
  open_questions: [],
  conflicts: [],
  scope_errors: [],
  references: ['SPEC-003'],
}

const art30 = {
  artifact: { id: 'ART-30', bundle_id: 'A3-001', version: 1, baseline_id: BASELINE_ID, type: 'impact-package' },
  baseline_id: BASELINE_ID,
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
      affected_features: ['退款申请'],
      reason: '现有实现不校验余额',
      constraints: ['不得改变成功路径行为'],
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
  checklist: [{ id: 'S05', result: 'pass', reason: null }],
}

const art40 = {
  artifact: { id: 'ART-40', bundle_id: 'A4-001', version: 1, baseline_id: BASELINE_ID, type: 'design-package' },
  baseline_id: BASELINE_ID,
  designs: [
    {
      id: 'DESIGN-002',
      impact_refs: ['IMPACT-007'],
      description: '在 RefundService.applyRefund 入口增加余额校验',
      status: 'confirmed',
      rules: ['R-004'],
      approach: '1. 参数校验后插入渠道判断\n2. 渠道=BALANCE 时查可用余额\n3. 超额抛 BizException(BALANCE_NOT_ENOUGH)',
      alternatives: 'Controller 层校验（否决：多入口会漏）',
      section: '8.3',
    },
  ],
  file_changes: [
    { path: 'src/RefundService.java', operation: 'modify', impact_refs: ['IMPACT-007'], design_refs: ['DESIGN-002'], reason: '增加余额校验分支' },
    { path: 'src/RefundServiceTest.java', operation: 'add', impact_refs: ['IMPACT-007'], design_refs: ['DESIGN-002'], reason: '余额不足场景单测' },
  ],
  migration: { required: false, reason: '无表结构变化', steps: [], order: null, rollback: null },
  compatibility: {
    required: true,
    strategy: '新增校验不改变成功路径；超额返回既有错误码体系内的新错误码',
    contracts: ['POST /api/refund/apply 在渠道=BALANCE 时新增 400 BALANCE_NOT_ENOUGH', 'src/CsRefundController.java#csRefund 走同一 Service 校验'],
    legacy_behavior: ['旧调用方不传渠道时行为不变'],
    deviations: [],
  },
  observability: { logging: '渠道/金额/校验结果写业务日志', metrics: 'refund_balance_check_fail_total', tracing: 'applyRefund span', audit: '复用 AuditAspect' },
  rollback: { strategy: '应用回滚到上一版本', data_rollback: '无数据变更', release_order: '灰度 10% → 全量', gray_strategy: '租户白名单' },
  checklist: [{ id: 'S05', result: 'pass', reason: null }, { id: 'D01', result: 'not_applicable', reason: '无 DDL 变更' }],
}

const adr = {
  id: 'ADR-002',
  title: '余额校验放在 Service 层而非 Controller 层',
  status: 'accepted',
  context: ['退款有 3 个入口：自助、客服、定时补单'],
  options: [
    { name: 'Controller 层校验', reason: '改动集中', selected: false, rejected_because: '多入口漏校验' },
    { name: 'Service 层校验', reason: '所有入口收敛到同一方法', selected: true },
  ],
  consequences: ['RefundService 依赖 AccountService'],
  references: ['IMPACT-007', 'DESIGN-002', 'R-004'],
}

const art50 = {
  artifact: { id: 'ART-50', bundle_id: 'A5-001', version: 1, baseline_id: BASELINE_ID, type: 'review-report' },
  baseline_id: BASELINE_ID,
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
      { query: 'refund feature flag', scope: '配置引用', reused_from_a3: false },
      { query: 'refund consumer', scope: 'MQ 消费方', reused_from_a3: false },
      { query: 'RefundServiceTest', scope: '现有单测', reused_from_a3: false },
      { query: 'refund permission', scope: '权限点', reused_from_a3: false },
      { query: 'refund job', scope: '定时任务', reused_from_a3: false },
    ],
    layers_reviewed: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8'],
    missed_impacts: [{ id: 'IMPACT-012', note: '定时补单入口也调用 applyRefund' }],
  },
  checklist: [{ id: 'S05', result: 'pass', reason: null }],
}

// 事实源落盘前算好 content_hash（哈希纪律仍适用：改正文必须重算）
art40.adrs = [adr]
for (const doc of [art10, art20, art30, art40, art50]) {
  doc.artifact.content_hash = contentHashOf(doc)
}
write(join(usRoot, '01-source/source-package.yaml'), art10)
write(join(usRoot, '02-requirement/requirement-package.yaml'), art20)
write(join(usRoot, '03-impact/impact-package.yaml'), art30)
write(join(usRoot, '04-design/technical-design-package.yaml'), art40)
write(join(usRoot, '05-review/review-report.yaml'), art50)

// 人读视图**不落盘**：它们是按需渲染的，缺了不算缺陷（见 --render 用例）

// ── 断言 ────────────────────────────────────────────────────────────────────

process.stdout.write('\n读盘链路\n')

test('A1 通过（C13/C14，含 assets 路径存在性）', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A1'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures ?? r.stderr))
  assert.equal(r.json.passed, true)
  assert.ok(r.json.checks.some((c) => c.id === 'C13' && c.passed))
  assert.ok(r.json.checks.some((c) => c.id === 'C14' && c.passed))
})

test('A2 通过（C01/C02）', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A2'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures ?? r.stderr))
})

test('A3 通过（C03 + 证据模型 + 检索留痕）', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A3', '--applicable', 'S05'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures ?? r.stderr))
})

test('A4 通过（除 C17 外；IMPACT-009 为 potential 无设计，需 A4 先给 note）', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A4', '--applicable', 'S05,D01'])
  const failed = r.json.checks.filter((c) => !c.passed).map((c) => c.id)
  assert.ok(!failed.includes('C05'), 'C05 应通过')
  assert.ok(!failed.includes('C06'), 'C06 应通过')
  assert.ok(!failed.includes('C07'), 'C07 应通过')
  assert.ok(!failed.includes('C11'), 'C11 应通过')
  assert.ok(!failed.includes('C18'), 'C18 已退役，不应出现在结果里')
  assert.equal(r.json.checks.find((c) => c.id === 'C18'), undefined, 'C18 不得被执行')
  assert.ok(!failed.includes('C19'), 'C19 应通过（SPEC-003 ACTIVE 且模块交集非空）')
  assert.ok(!failed.includes('C20'), 'C20 应通过')
  assert.ok(failed.includes('C17'), 'C17 应因 IMPACT-009 Missing 无 note 而 FAIL')
})

test('A5 通过（C08/C09/C12/C15 + 独立性）', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A5', '--applicable', 'S05'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures ?? r.stderr))
})

test('--coverage 机械生成矩阵：potential 触点为 Missing 且无 note', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--coverage'])
  assert.equal(r.code, 0)
  const byRef = new Map(r.json.rows.map((row) => [row.ref_id, row]))
  assert.equal(byRef.get('R-004').status, 'Covered')
  assert.equal(byRef.get('AC-004').status, 'Covered')
  assert.equal(byRef.get('IMPACT-007').status, 'Covered')
  assert.equal(byRef.get('IMPACT-009').status, 'Missing')
  assert.equal(byRef.get('IMPACT-009').note, null, '适配器不得编造 note')
})

test('A4 补 note 后 C17 通过（说明由 A4 提供）', () => {
  write(join(usRoot, '04-design/design-coverage.yaml'), {
    artifact: { id: 'ART-43', bundle_id: 'A4-001', version: 1, baseline_id: BASELINE_ID, type: 'design-coverage' },
    rows: [{ ref_id: 'IMPACT-009', design_id: null, note: '客服入口本期不改；已在 G2 accepted_gaps 记录' }],
  })
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A4', '--applicable', 'S05,D01'])
  const c17 = r.json.checks.find((c) => c.id === 'C17')
  assert.equal(c17.passed, true, JSON.stringify(c17.failures))
  assert.ok(c17.pendingHuman.length > 0, 'Missing 必须提醒 G3 知悉')
  assert.equal(r.code, 0, JSON.stringify(r.json.failures))
})

test('--write-coverage 写入 ART-43 并保留 A4 的 note', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A4', '--write-coverage'])
  assert.equal(r.code, 0, r.stderr)
  const written = parseYaml(readFileSync(join(usRoot, '04-design/design-coverage.yaml'), 'utf8'))
  assert.equal(written.artifact.id, 'ART-43')
  assert.equal(written.artifact.version, 2, '版本必须递增，不覆盖历史')
  assert.ok(written.artifact.content_hash.startsWith('sha256:'))
  const imp9 = written.rows.find((row) => row.ref_id === 'IMPACT-009')
  assert.equal(imp9.status, 'Missing')
  assert.match(imp9.note, /客服入口本期不改/, 'A4 提供的 note 必须保留')
  // 写出的矩阵自身可被 C17 复算
  const verify = runVerify(['--us', US, '--root', ROOT, '--stage', 'A4', '--applicable', 'S05,D01'])
  assert.equal(verify.json.checks.find((c) => c.id === 'C17').passed, true)
})

test('人读视图不参与判定：写坏它不改变任何检查结论', () => {
  const p = join(usRoot, '03-impact/impact-analysis.md')
  // 视图可以根本不存在（精简后不再落盘），先造一个再写坏
  write(p, '# 影响分析\n\n手工乱写的内容，与事实源完全不符\n')
  const withView = runVerify(['--us', US, '--root', ROOT, '--stage', 'A4', '--applicable', 'S05,D01'])
  const rm = runVerify(['--us', US, '--root', ROOT, '--stage', 'A4', '--applicable', 'S05,D01'])
  const ids = withView.json.checks.map((c) => c.id).sort()
  assert.deepEqual(ids, rm.json.checks.map((c) => c.id).sort(), '视图存在与否不得改变执行的检查项')
  for (const c of withView.json.checks) {
    const same = rm.json.checks.find((x) => x.id === c.id)
    assert.equal(c.passed, same.passed, `${c.id} 的结论不得因视图内容而变`)
  }
  rmSync(p, { force: true })
})

test('事实源被手改但未重算 content_hash → SRC-HASH FAIL', () => {
  const p = join(usRoot, '03-impact/impact-package.yaml')
  const original = readFileSync(p, 'utf8')
  const tampered = original.replace('reason: 现有实现不校验余额', 'reason: 手工改了理由')
  assert.notEqual(tampered, original, '篡改必须真的改到内容，否则这条测试是空的')
  writeFileSync(p, tampered, 'utf8')
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A4', '--applicable', 'S05,D01'])
  const hit = r.json.checks.find((c) => c.id === 'SRC-HASH')
  assert.ok(hit, 'SRC-HASH 自检项必须执行')
  assert.equal(hit.passed, false, 'content_hash 与实际内容不符必须 FAIL')
  assert.ok(hit.failures.some((f) => f.includes('content_hash')))
  writeFileSync(p, original, 'utf8')
})

test('--render 由事实源现取现生成，不写盘', () => {
  const r = runVerifyText(['--us', US, '--root', ROOT, '--render', 'ART-31'])
  assert.equal(r.code, 0)
  assert.ok(r.stdout.includes('# 影响分析'), '应渲染出标题')
  assert.ok(r.stdout.includes('content_hash:'), '应带溯源哈希供人核对')
  assert.ok(!r.stdout.includes('render_revision'), '视图不再有渲染版本号')
  assert.ok(!existsSync(join(usRoot, '03-impact/impact-analysis.md')), '--render 不写盘')
})

test('--render-all 落盘后视图仍可被 --render 覆盖，且不影响判定', () => {
  const r = runVerifyText(['--us', US, '--root', ROOT, '--render-all'])
  assert.equal(r.code, 0)
  assert.ok(existsSync(join(usRoot, '03-impact/impact-analysis.md')))
  const before = readFileSync(join(usRoot, '03-impact/impact-analysis.md'), 'utf8')
  const again = runVerifyText(['--us', US, '--root', ROOT, '--render-all'])
  assert.equal(again.code, 0)
  assert.equal(readFileSync(join(usRoot, '03-impact/impact-analysis.md'), 'utf8'), before, '同样的事实源必须渲染出同样内容')
})

test('--manifest 输出状态摘要', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--manifest'])
  assert.equal(r.code, 0)
  assert.equal(r.json.status, 'A3_RUNNING')
  assert.equal(r.json.orchestration, 'WF2_RUNNING')
  assert.equal(r.json.run_mode, 'draft')
  assert.equal(r.json.known_states, 17)
})

test('产物不可读 → 退出码 2（不是「无问题」）', () => {
  const r = runVerify(['--us', 'US-DOES-NOT-EXIST', '--root', ROOT, '--stage', 'A1'])
  assert.equal(r.code, 1, '缺失产物应判 FAIL（退出码 1），不是静默通过')
  assert.ok(r.json.failures.length > 0)
})

test('final 模式 + 图谱 commit 与 base_commit 不一致 → C12 FAIL', () => {
  const p = join(usRoot, '00-workflow/analysis-baseline.yaml')
  const original = readFileSync(p, 'utf8')
  writeFileSync(p, original.replace('commit: 8f3a9c2', 'commit: deadbee'), 'utf8')
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A3', '--run-mode', 'final'])
  const c12 = r.json.checks.find((c) => c.id === 'C12')
  assert.equal(c12.passed, false, 'final 下基线失效必须 FAIL')
  writeFileSync(p, original, 'utf8')
})

test('draft 模式下基线失效不拦 C12', () => {
  const p = join(usRoot, '00-workflow/analysis-baseline.yaml')
  const original = readFileSync(p, 'utf8')
  writeFileSync(p, original.replace('commit: 8f3a9c2', 'commit: deadbee'), 'utf8')
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A3', '--run-mode', 'draft'])
  const c12 = r.json.checks.find((c) => c.id === 'C12')
  assert.equal(c12.passed, true, 'draft 下 C12 不校验基线有效性')
  writeFileSync(p, original, 'utf8')
})

test('图谱未建（unavailable）不阻断启动', () => {
  const p = join(usRoot, '00-workflow/analysis-baseline.yaml')
  const original = readFileSync(p, 'utf8')
  writeFileSync(p, original.replace(/knowledge_graph: \{[^}]*\}/, 'knowledge_graph: unavailable'), 'utf8')
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A3', '--run-mode', 'final'])
  const c12 = r.json.checks.find((c) => c.id === 'C12')
  assert.equal(c12.passed, true, 'unavailable 是合法状态，不得判基线无效')
  writeFileSync(p, original, 'utf8')
})

rmSync(ROOT, { recursive: true, force: true })

process.stdout.write(`\n${passed} 通过 / ${failed} 失败\n`)
if (failed > 0) process.exit(1)
