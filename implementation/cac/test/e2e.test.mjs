/**
 * 端到端读盘链路自测（AWF V6）。
 *
 * 覆盖：verify.mjs 各阶段 CLI、B0 baseline.mjs 冻结、C28 篡改检测、
 * ART-26/ART-53 视图渲染、ART-43 机械写入、--manifest、--list-checks。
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
import { initialManifest, recordGate, writeYaml } from '../lib/state.mjs'
import { BASELINE_ID, goodArtifacts } from './fixtures.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const CAC = join(here, '..')
const VERIFY = join(CAC, 'lib/verify.mjs')
const BASELINE = join(CAC, 'lib/baseline.mjs')
const DISPATCH = join(CAC, 'lib/dispatch.mjs')
const CONFIG = join(CAC, 'cac-config.yaml')
const TMP = join(here, '.tmp/e2e')
const US = 'US-2026-001'
const ROOT = join(TMP, 'docs/awf')
const US_ROOT = join(ROOT, US)

let passed = 0
let failed = 0
function test(name, fn) {
  try {
    fn()
    passed += 1
    process.stdout.write(`  ✓ ${name}\n`)
  } catch (error) {
    failed += 1
    process.stdout.write(`  ✗ ${name}\n    ${error.message.split('\n').slice(0, 5).join('\n    ')}\n`)
  }
}

function runCli(script, args) {
  try {
    const out = execFileSync('node', [script, ...args], { encoding: 'utf8' })
    return { code: 0, stdout: out, json: safeJson(out) }
  } catch (error) {
    const stdout = error.stdout ?? ''
    return { code: error.status ?? 1, stdout, stderr: error.stderr ?? '', json: safeJson(stdout) }
  }
}
function safeJson(s) {
  try { return JSON.parse(s) } catch { return null }
}
const runVerify = (args) => runCli(VERIFY, args)

function writeArtifact(id, doc) {
  const spec = {
    'ART-00': ['00-workflow', 'workflow-manifest.yaml'],
    'ART-01': ['00-workflow', 'analysis-baseline.yaml'],
    'ART-05': ['00-workflow', 'baseline-freeze.yaml'],
    'ART-10': ['01-source', 'source-package.yaml'],
    'ART-20': ['02-requirement', 'requirement-package.yaml'],
    'ART-25': ['02-requirement', 'acceptance-criteria.yaml'],
    'ART-30': ['03-impact', 'impact-package.yaml'],
    'ART-40': ['04-design', 'technical-design-package.yaml'],
    'ART-43': ['04-design', 'design-coverage.yaml'],
    'ART-50': ['05-review', 'review-report.yaml'],
  }[id]
  const dir = join(US_ROOT, spec[0])
  mkdirSync(dir, { recursive: true })
  const path = join(dir, spec[1])
  if (id !== 'ART-00' && id !== 'ART-01' && id !== 'ART-05' && doc && doc.artifact) {
    doc.artifact.content_hash = contentHashOf(doc)
  }
  writeFileSync(path, dumpYaml(doc), 'utf8')
  return path
}

function setupUs() {
  rmSync(US_ROOT, { recursive: true, force: true })
  mkdirSync(join(US_ROOT, '01-source/assets'), { recursive: true })
  writeFileSync(join(US_ROOT, '01-source/raw.md'), '# US\n\n退款需求正文\n', 'utf8')
  writeFileSync(join(US_ROOT, '01-source/assets/refund.png'), 'PNG', 'utf8')

  const baseline = {
    artifact: { id: 'ART-01', type: 'analysis-baseline', version: 1 },
    baseline_id: BASELINE_ID,
    us_id: US,
    change_tier: 'T1',
    provided_by: '张工',
    repository: 'org/etp@8f3a9c2',
    knowledge_graph: { commit: '8f3a9c2', lag_commits: 0 },
    platform_context: { doc: 'AGENTS.md', l0_hash: 'sha256:l0', l1_hash: 'sha256:l1' },
    documentation: { docs: [{ doc_id: 'SPEC-001', title: '规范', version: '1.0', status: 'ACTIVE', effective_from: '2026-01-01', applicable_modules: ['refund'], content_hash: 'sha256:spec', path: 'docs/spec/spec-001.md' }] },
    skills: { version: '1.0.0', hash: 'sha256:skills' },
    runtime_channels: { R1: 'on', R2: 'off', R3: 'off', R4: 'off' },
    worktree: { path: '/abs/wt/US-2026-001', base_commit: '8f3a9c2', head_commit: '8f3a9c2' },
    modules: ['refund'],
    superseded_commits: [],
  }
  baseline.artifact.content_hash = contentHashOf(baseline)
  writeArtifact('ART-01', baseline)

  const art = goodArtifacts()
  writeArtifact('ART-10', art['ART-10'])
  writeArtifact('ART-20', art['ART-20'])
  writeArtifact('ART-25', art['ART-25'])
  writeArtifact('ART-30', art['ART-30'])
  writeArtifact('ART-40', art['ART-40'])
  writeArtifact('ART-50', art['ART-50'])

  const manifest = initialManifest({ usId: US, changeTier: 'T1', baselineId: BASELINE_ID })
  manifest.answers = []
  recordGate(manifest, { gate: 'G1', decision: 'APPROVED', approver: '张工', blockingItems: [], decisions: [] })
  manifest.status = 'WAITING_G1'
  writeYaml(join(US_ROOT, '00-workflow/workflow-manifest.yaml'), manifest)
  return { art, baseline, manifest }
}

rmSync(TMP, { recursive: true, force: true })
mkdirSync(ROOT, { recursive: true })
const setup = setupUs()

process.stdout.write('\n阶段校验（CLI）\n')

test('--list-checks 输出 28 条（C18 不列出），含 C21–C29', () => {
  const r = runVerify(['--list-checks'])
  assert.equal(r.code, 0)
  assert.equal(r.json.length, 28)
  assert.ok(!r.json.some((x) => x.id === 'C18'))
  assert.ok(r.json.some((x) => x.id === 'C29'))
})

test('A1 校验通过：C12/C13/C14/C29', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A1'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures))
  assert.equal(r.json.passed, true)
  assert.deepEqual(r.json.checks.map((c) => c.id).sort(), ['C12', 'C13', 'C14', 'C29'])
})

test('A2 校验通过：C01/C02/C19/C26 + sweep', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A2'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures))
  assert.ok(r.json.checks.some((c) => c.id === 'C26' && c.passed))
})

test('G1 前置 C27 校验通过（无未答阻断项）', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'G1'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures))
  assert.ok(r.json.checks.some((c) => c.id === 'C27' && c.passed))
})

test('A3 校验通过：C03/C21/C22/C23/C24 + 自检', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A3'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures))
  assert.ok(r.json.checks.some((c) => c.id === 'C24' && c.passed))
})

process.stdout.write('\n视图渲染（ART-26）\n')

test('render ART-26：机械生成问题文档并标注阻断/非阻断', () => {
  const doc20 = parseYaml(readFileSync(join(US_ROOT, '02-requirement/requirement-package.yaml'), 'utf8'))
  doc20.open_questions = [{ id: 'OQ-001', question: '退回余额渠道是否可提现？', blocking: true, status: 'open', owner: '李工', consequence_if_unanswered: '规则无法判定', suggested_options: ['可提现', '不可提现'] }]
  writeArtifact('ART-20', doc20)
  const r = runVerify(['--us', US, '--root', ROOT, '--render', 'ART-26'])
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, /阻断项/)
  assert.match(r.stdout, /退回余额渠道是否可提现/)
  assert.match(r.stdout, /Q-\d{3}/)
  assert.equal(existsSync(join(US_ROOT, '02-requirement/open-questions.md')), false, '--render 只输出 stdout，不写盘')
  // 复原（这是冻结前的问题；把 OQ 回复掉以便 G1/B0 通过）
  doc20.open_questions[0].status = 'resolved'
  doc20.open_questions[0].resolution = '不可提现'
  writeArtifact('ART-20', doc20)
})

test('--render-all 写入 ART-26 等视图，不写 ART-53', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--render-all'])
  assert.equal(r.code, 0, r.stderr)
  assert.ok(existsSync(join(US_ROOT, '02-requirement/open-questions.md')))
  assert.ok(existsSync(join(US_ROOT, '01-source/backend-scope.md')))
  assert.ok(!existsSync(join(US_ROOT, '05-review/termination-report.md')))
})

process.stdout.write('\nB0 需求基线冻结（baseline.mjs）\n')

test('未通过 G1 时 B0 拒绝（不写 ART-05）', () => {
  const manifestPath = join(US_ROOT, '00-workflow/workflow-manifest.yaml')
  const original = readFileSync(manifestPath, 'utf8')
  const m = parseYaml(original)
  m.approvals.G1.status = 'not_started'
  writeYaml(manifestPath, m)
  rmSync(join(US_ROOT, '00-workflow/baseline-freeze.yaml'), { force: true })
  const r = runCli(BASELINE, ['--us', US, '--root', ROOT, '--config', CONFIG])
  assert.equal(r.code, 1)
  assert.equal(r.json.passed, false)
  assert.ok(r.json.failures.some((f) => f.includes('G1')))
  assert.equal(existsSync(join(US_ROOT, '00-workflow/baseline-freeze.yaml')), false)
  writeFileSync(manifestPath, original, 'utf8')
})

test('B0 成功：分配 baseline_id、七项冻结输入、哈希、launch_manifest', () => {
  const r = runCli(BASELINE, ['--us', US, '--root', ROOT, '--config', CONFIG])
  assert.equal(r.code, 0, JSON.stringify(r.json ?? r.stderr))
  assert.equal(r.json.passed, true)
  assert.equal(r.json.baseline_id, BASELINE_ID)
  const art05 = parseYaml(readFileSync(join(US_ROOT, '00-workflow/baseline-freeze.yaml'), 'utf8'))
  assert.equal(art05.artifact.id, 'ART-05')
  assert.equal(art05.passed, true)
  assert.equal(art05.inputs.length, 7)
  for (const input of art05.inputs) assert.match(input.content_hash, /^sha256:[0-9a-f]{64}$/)
  assert.ok(art05.launch_manifest.required_inputs.length >= 1)
  assert.deepEqual(art05.launch_manifest.forbidden_reads, ['05-review/*', '04-design/*'])
  assert.equal(art05.spec_set.docs[0], 'SPEC-001')
  assert.equal(art05.g1_approval_hash, parseYaml(readFileSync(join(US_ROOT, '00-workflow/workflow-manifest.yaml'), 'utf8')).approvals.G1.prev_approval_hash)
})

test('B0 幂等：同一份输入重跑不产生新 baseline_id', () => {
  const r = runCli(BASELINE, ['--us', US, '--root', ROOT, '--config', CONFIG])
  assert.equal(r.code, 0, JSON.stringify(r.json ?? r.stderr))
  assert.equal(r.json.unchanged, true)
  assert.equal(r.json.baseline_id, BASELINE_ID)
})

test('B0 后重渲染 ART-26 不破坏冻结哈希（C28 仍通过）', () => {
  const rr = runVerify(['--us', US, '--root', ROOT, '--render-all'])
  assert.equal(rr.code, 0, rr.stderr)
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'B0'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures))
})

test('WF2 入口校验 B0 阶段通过：C28 + C12 + C09', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'B0'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures))
  assert.ok(r.json.checks.some((c) => c.id === 'C28' && c.passed))
})

test('篡改已冻结的 ART-25 一个字节 → C28 FAIL（B0 阶段退出码 1）', () => {
  const p = join(US_ROOT, '02-requirement/acceptance-criteria.yaml')
  const original = readFileSync(p, 'utf8')
  writeFileSync(p, original.replace('余额不足时拒绝退回余额', '余额不足时拒绝退回余额！'), 'utf8')
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'B0'])
  assert.equal(r.code, 1)
  const c28 = r.json.checks.find((c) => c.id === 'C28')
  assert.equal(c28.passed, false)
  assert.ok(c28.failures.some((f) => f.includes('哈希不符')))
  writeFileSync(p, original, 'utf8')
})

test('重冻结生成新 baseline_id 并记 supersedes', () => {
  const p = join(US_ROOT, '02-requirement/acceptance-criteria.yaml')
  const doc = parseYaml(readFileSync(p, 'utf8'))
  doc.acceptance_criteria[0].title = '余额不足时拒绝并保持余额不变'
  writeArtifact('ART-25', doc)
  const r = runCli(BASELINE, ['--us', US, '--root', ROOT, '--config', CONFIG])
  assert.equal(r.code, 0, JSON.stringify(r.json ?? r.stderr))
  assert.equal(r.json.baseline_id, 'BASE-US-2026-001-02')
  const art05 = parseYaml(readFileSync(join(US_ROOT, '00-workflow/baseline-freeze.yaml'), 'utf8'))
  assert.equal(art05.supersedes, BASELINE_ID)
  assert.equal(art05.artifact.version, 2)
  const doc20 = parseYaml(readFileSync(join(US_ROOT, '02-requirement/requirement-package.yaml'), 'utf8'))
  assert.equal(doc20.artifact.baseline_id, 'BASE-US-2026-001-02')
  // 重冻结后下游产物需按新基线重生成（这里模拟重跑结果：baseline_id 全部对齐新值）
  for (const id of ['ART-10', 'ART-30', 'ART-40', 'ART-50']) {
    const path = { 'ART-10': '01-source/source-package.yaml', 'ART-30': '03-impact/impact-package.yaml', 'ART-40': '04-design/technical-design-package.yaml', 'ART-50': '05-review/review-report.yaml' }[id]
    const d = parseYaml(readFileSync(join(US_ROOT, path), 'utf8'))
    d.baseline_id = 'BASE-US-2026-001-02'
    if (d.artifact) d.artifact.baseline_id = 'BASE-US-2026-001-02'
    writeArtifact(id, d)
  }
})

process.stdout.write('\nA4 / ART-43 / A5\n')

test('A4 校验通过并机械写入 ART-43（含 AC 行）', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A4'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures))
  const w = runVerify(['--us', US, '--root', ROOT, '--stage', 'A4', '--write-coverage'])
  assert.equal(w.code, 0, w.stderr)
  assert.equal(w.json.rows >= 2, true)
  const art43 = parseYaml(readFileSync(join(US_ROOT, '04-design/design-coverage.yaml'), 'utf8'))
  assert.ok(art43.rows.some((row) => row.ref_id === 'AC-001'))
  assert.match(art43.artifact.content_hash, /^sha256:[0-9a-f]{64}$/)
  const r2 = runVerify(['--us', US, '--root', ROOT, '--stage', 'A4'])
  assert.equal(r2.code, 0, JSON.stringify(r2.json?.failures))
})

test('A5 校验通过：C08/C09/C12/C15 + 独立性 + ac_verification', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--stage', 'A5'])
  assert.equal(r.code, 0, JSON.stringify(r.json?.failures))
  assert.ok(r.json.checks.some((c) => c.id === 'A5-INDEP' && c.passed))
  assert.ok(r.json.checks.some((c) => c.id === 'A5-AC' && c.passed))
})

test('--manifest 摘要：无 run_mode/orchestration，含 answers/dispatches/degradations', () => {
  const r = runVerify(['--us', US, '--root', ROOT, '--manifest'])
  assert.equal(r.code, 0, r.stderr)
  assert.equal(r.json.run_mode, undefined)
  assert.equal(r.json.orchestration, undefined)
  assert.equal(r.json.answers, 0)
  assert.equal(r.json.dispatches, 0)
  assert.equal(r.json.degradations, 0)
  assert.equal(r.json.status, 'WAITING_G1')
})

process.stdout.write('\nTERMINATED 与 ART-53\n')

test('ART-53 仅在 TERMINATED（或已写 termination）时渲染', () => {
  const before = runVerify(['--us', US, '--root', ROOT, '--render', 'ART-53'])
  assert.equal(before.code, 2)
  const manifestPath = join(US_ROOT, '00-workflow/workflow-manifest.yaml')
  const m = parseYaml(readFileSync(manifestPath, 'utf8'))
  m.status = 'TERMINATED'
  m.termination = { reason: 'rework_limit_exceeded', detail: '三轮未收敛', terminated_at: '2026-12-18T00:00:00Z', report: 'ART-53', preserve_partial: true }
  m.review_rounds = [
    { round: 1, reason: 'A5 FAIL', return_to: 'A4', changes: '调整校验层', conclusion: 'FAIL' },
    { round: 2, reason: 'A5 FAIL', return_to: 'A4', changes: '补充幂等设计', conclusion: 'FAIL' },
    { round: 3, reason: 'A5 FAIL', return_to: 'A4', changes: '修正边界条件', conclusion: 'FAIL' },
  ]
  writeYaml(manifestPath, m)
  const r = runVerify(['--us', US, '--root', ROOT, '--render', 'ART-53'])
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, /未决问题/)
  assert.match(r.stdout, /三轮返工轨迹/)
  assert.match(r.stdout, /如果继续/)
  assert.match(r.stdout, /已确认可用/)
  assert.match(r.stdout, /rework_limit_exceeded/)
})

process.stdout.write('\ndispatch CLI 与 C29\n')

test('dispatch --check / --record：先查预算再派发，写 ART-00.dispatches[]', () => {
  const manifestPath = join(US_ROOT, '00-workflow/workflow-manifest.yaml')
  const m = parseYaml(readFileSync(manifestPath, 'utf8'))
  m.status = 'A3_RUNNING'; m.termination = null; m.dispatches = []
  writeYaml(manifestPath, m)
  const check = runCli(DISPATCH, ['--us', US, '--root', ROOT, '--check', '--stage', 'A3', '--role', 'A3', '--purpose', 'produce'])
  assert.equal(check.code, 0)
  assert.equal(check.json.allowed, true)
  const bad = runCli(DISPATCH, ['--us', US, '--root', ROOT, '--check', '--stage', 'A3', '--role', 'validator', '--purpose', 'produce'])
  assert.equal(bad.code, 1)
  assert.equal(bad.json.allowed, false)
  const rec = runCli(DISPATCH, ['--us', US, '--root', ROOT, '--record', '--stage', 'A3', '--role', 'A3', '--purpose', 'produce', '--instance', 'D1'])
  assert.equal(rec.code, 0, rec.stderr)
  assert.equal(rec.json.dispatch.id, 'DSP-001')
  const c29 = runVerify(['--us', US, '--root', ROOT, '--stage', 'A3'])
  assert.equal(c29.json.checks.find((c) => c.id === 'C29').passed, true)
})

rmSync(TMP, { recursive: true, force: true })

process.stdout.write(`\n${passed} 通过 / ${failed} 失败\n`)
if (failed > 0) process.exit(1)
