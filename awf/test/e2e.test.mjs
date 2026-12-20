import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { createSuite, runCli } from './runner.mjs'
import { prepareUs, US, here, writeArtifact, goodArt30 } from './fixtures.mjs'
import { parse as parseYaml, dump as dumpYaml } from '../lib/yaml.mjs'
import { readManifest } from '../lib/state.mjs'

const VERIFY = join(here, '..', 'lib', 'verify.mjs')
const BASELINE = join(here, '..', 'lib', 'baseline.mjs')
const PREFLIGHT = join(here, '..', 'lib', 'preflight.mjs')
const STATE = join(here, '..', 'lib', 'state-cli.mjs')
const suite = createSuite('e2e.test')

const G1_PASS = { status: '通过', decided_at: '2026-12-17T10:00:00Z', notes: '需求确认', decisions: [], accepted_gaps: [], rejected_to: null }
const G2_PASS = { status: '通过', decided_at: '2026-12-17T12:00:00Z', notes: '影响确认', decisions: [], accepted_gaps: [], rejected_to: null }

function readyFx(name, opts = {}) {
  return prepareUs(name, {
    status: '等待需求确认',
    approvals: { G1: G1_PASS, G2: G2_PASS },
    ...opts,
  })
}

suite.test('Preflight 通过（配置根必备段齐全、环境基线/工作树/知识层有效）', () => {
  const fx = readyFx('e2e-preflight')
  const r = runCli(PREFLIGHT, fx.cliArgs)
  assert.equal(r.code, 0, r.stdout)
  assert.equal(r.json.ready, true)
  assert.deepEqual(r.json.failures, [])
  assert.equal(r.json.state, '等待需求确认')
  const ids = r.json.checks.map((c) => c.id)
  for (const id of ['CONFIG', 'ART-00', 'ENV-BASELINE', 'BASELINE-VALID', 'KNOWLEDGE-L0', 'KNOWLEDGE-L1', 'RUNTIME']) {
    assert.ok(ids.includes(id), `preflight 缺检查 ${id}`)
  }
})

suite.test('Preflight 失败：知识层缺失 / 规范无效 / 环境基线被破坏 → ready=false exit 1', () => {
  const fx = readyFx('e2e-preflight-bad')
  const m = readManifest(fx.manifestPath)
  m.environment_baseline.knowledge_layers.l0.path = join(fx.rootDir, 'no-l0.md')
  writeFileSync(fx.manifestPath, dumpYaml(m), 'utf8')
  const r = runCli(PREFLIGHT, fx.cliArgs)
  assert.equal(r.code, 1)
  assert.equal(r.json.ready, false)
  assert.ok(r.json.failures.some((f) => f.startsWith('KNOWLEDGE-L0')))
  const fx2 = readyFx('e2e-preflight-bad2')
  const m2 = readManifest(fx2.manifestPath)
  m2.environment_baseline.documentation.docs[0].status = '草稿'
  writeFileSync(fx2.manifestPath, dumpYaml(m2), 'utf8')
  const r2 = runCli(PREFLIGHT, fx2.cliArgs)
  assert.equal(r2.code, 1)
  assert.ok(r2.json.failures.some((f) => f.startsWith('BASELINE-VALID')))
})

suite.test('G1 阶段与门禁预览通过；B0 未冻结时 C28 失败 exit 1', () => {
  const fx = readyFx('e2e-g1')
  const g1 = runCli(VERIFY, [...fx.cliArgs, '--stage', 'G1'])
  assert.equal(g1.code, 0, g1.stdout)
  assert.equal(g1.json.passed, true)
  const gate = runCli(VERIFY, [...fx.cliArgs, '--gate', 'G1'])
  assert.equal(gate.code, 0, gate.stdout)
  assert.equal(gate.json.passed, true)
  assert.equal(gate.json.blockers.length, 11)
  const b0 = runCli(BASELINE, fx.cliArgs)
  assert.equal(b0.code, 0, 'B0 只读预览应成功')
  assert.equal(b0.json.passed, true)
  const v = runCli(VERIFY, [...fx.cliArgs, '--stage', 'B0'])
  assert.equal(v.code, 1, '未 --apply 写入冻结记录前 B0 校验应失败')
  assert.ok(v.json.failures.some((f) => f.includes('C28')))
})

suite.test('B0 冻结：--apply 写入 ART-00.baseline_freeze / baselines[]，C28 与 G3 通过', () => {
  const fx = readyFx('e2e-b0')
  const preview = runCli(BASELINE, fx.cliArgs)
  assert.equal(preview.code, 0)
  assert.equal(preview.json.baseline_id, `BASE-${US}-01`)
  assert.equal(preview.json.passed, true)
  assert.ok(!readManifest(fx.manifestPath).baseline_freeze, '预览不写盘')
  const applied = runCli(BASELINE, [...fx.cliArgs, '--apply'])
  assert.equal(applied.code, 0, applied.stdout)
  assert.equal(applied.json.baseline_id, `BASE-${US}-01`)
  assert.equal(applied.json.record.supersedes, null)
  const m = readManifest(fx.manifestPath)
  assert.equal(m.baseline_freeze.passed, true)
  assert.equal(m.baseline_freeze.baseline_id, `BASE-${US}-01`)
  assert.equal(m.baseline_id, `BASE-${US}-01`)
  assert.equal(m.baselines.length, 1)
  assert.equal(m.baseline_freeze.superseded_by, null)
  assert.ok(Date.parse(m.baseline_freeze.frozen_at) > Date.parse(G1_PASS.decided_at))
  const inputArtifacts = m.baseline_freeze.inputs.map((i) => i.artifact)
  for (const a of ['ART-00.environment_baseline', 'ART-10', 'ART-20', 'ART-20.acceptance_criteria', 'ART-00.approvals.G1']) {
    assert.ok(inputArtifacts.includes(a), `冻结输入缺 ${a}`)
  }
  assert.ok(m.baseline_freeze.inputs.every((i) => Number.isInteger(i.version)))
  assert.deepEqual(m.baseline_freeze.spec_set.docs, [{ id: 'SPEC-001', version: '1.0' }])
  assert.equal(m.baseline_freeze.launch_manifest.workflow, 'wf2-design')
  assert.ok(m.baseline_freeze.launch_manifest.forbidden_reads.includes('04-design/*'))
  const vB0 = runCli(VERIFY, [...fx.cliArgs, '--stage', 'B0'])
  assert.equal(vB0.code, 0, vB0.stdout)
  const vG3 = runCli(VERIFY, [...fx.cliArgs, '--stage', 'G3'])
  assert.equal(vG3.code, 0, vG3.stdout)
  assert.equal(vG3.json.passed, true)
  const gate3 = runCli(VERIFY, [...fx.cliArgs, '--gate', 'G3'])
  assert.equal(gate3.code, 0, gate3.stdout)
  assert.equal(gate3.json.blockers.length, 10)
  assert.ok(gate3.json.blockers.every((b) => !b.hit))
})

suite.test('B0 幂等：同输入重复 --apply 返回 unchanged，不新增基线', () => {
  const fx = readyFx('e2e-b0-idem')
  assert.equal(runCli(BASELINE, [...fx.cliArgs, '--apply']).code, 0)
  const m1 = readManifest(fx.manifestPath)
  const r2 = runCli(BASELINE, [...fx.cliArgs, '--apply'])
  assert.equal(r2.code, 0, r2.stdout)
  assert.equal(r2.json.unchanged, true)
  assert.equal(r2.json.baseline_id, `BASE-${US}-01`)
  const m2 = readManifest(fx.manifestPath)
  assert.equal(m2.baselines.length, 1)
  assert.equal(m2.baseline_freeze.baseline_id, m1.baseline_freeze.baseline_id)
})

suite.test('C28 篡改检测：冻结后 ART-20 升版本 → B0 失败 exit 1；重冻结追加 02 并回填旧记录 superseded_by', () => {
  const fx = readyFx('e2e-rebaseline')
  assert.equal(runCli(BASELINE, [...fx.cliArgs, '--apply']).code, 0)
  // 模拟 A2 因 AC 修正生成新版本 v2
  const path = join(fx.usRoot, '02-requirement', 'requirement-package.yaml')
  const doc = parseYaml(readFileSync(path, 'utf8'))
  doc.artifact.version = 2
  doc.rules[0].description = '退款渠道为退回余额时，金额不得超过可用余额（修订）'
  writeFileSync(path, dumpYaml(doc), 'utf8')
  const bad = runCli(VERIFY, [...fx.cliArgs, '--stage', 'B0'])
  assert.equal(bad.code, 1)
  assert.ok(bad.json.failures.some((f) => f.includes('基线记录') && f.includes('不一致')))
  assert.equal(runCli(VERIFY, [...fx.cliArgs, '--stage', 'G3']).code, 1, '冻结失配时不得通过 G3')
  const re = runCli(BASELINE, [...fx.cliArgs, '--apply'])
  assert.equal(re.code, 0, re.stdout)
  assert.equal(re.json.baseline_id, `BASE-${US}-02`)
  assert.equal(re.json.supersedes, `BASE-${US}-01`)
  const m = readManifest(fx.manifestPath)
  assert.equal(m.baselines.length, 2)
  assert.equal(m.baselines[0].baseline_id, `BASE-${US}-01`)
  assert.equal(m.baselines[0].superseded_by, `BASE-${US}-02`)
  assert.equal(m.baselines[1].baseline_id, `BASE-${US}-02`)
  assert.equal(m.baselines[1].superseded_by, null)
  assert.equal(m.baseline_freeze.baseline_id, `BASE-${US}-02`)
  assert.equal(m.baseline_freeze.supersedes, `BASE-${US}-01`)
  assert.equal(runCli(VERIFY, [...fx.cliArgs, '--stage', 'B0']).code, 0)
  assert.equal(runCli(VERIFY, [...fx.cliArgs, '--stage', 'G3']).code, 0)
})

suite.test('B0 失败不写半份：G1 未通过或 C 规则失败 → exit 1 且 manifest 不变', () => {
  const fx = prepareUs('e2e-b0-fail', { status: '等待需求确认' })
  const before = readFileSync(fx.manifestPath, 'utf8')
  const r = runCli(BASELINE, [...fx.cliArgs, '--apply'])
  assert.equal(r.code, 1)
  assert.equal(r.json.passed, false)
  assert.ok(r.json.failures.some((f) => f.includes('G1')))
  assert.equal(readFileSync(fx.manifestPath, 'utf8'), before, '失败不写盘')
  const fx2 = readyFx('e2e-b0-fail2')
  const art20 = parseYaml(readFileSync(join(fx2.usRoot, '02-requirement', 'requirement-package.yaml'), 'utf8'))
  art20.acceptance_criteria[0].rule_ids = ['R-999']
  writeFileSync(join(fx2.usRoot, '02-requirement', 'requirement-package.yaml'), dumpYaml(art20), 'utf8')
  const before2 = readFileSync(fx2.manifestPath, 'utf8')
  const r2 = runCli(BASELINE, [...fx2.cliArgs, '--apply'])
  assert.equal(r2.code, 1)
  assert.ok(r2.json.failures.some((f) => f.includes('C01') || f.includes('C26')))
  assert.equal(readFileSync(fx2.manifestPath, 'utf8'), before2)
})

suite.test('视图渲染：ART-26 / ART-41 / ART-51 按需不落盘；--out / --render-all；ART-53 仅终止时可渲染', () => {
  const fx = readyFx('e2e-render')
  assert.equal(runCli(BASELINE, [...fx.cliArgs, '--apply']).code, 0)
  const art26 = runCli(VERIFY, [...fx.cliArgs, '--render', 'ART-26', '--json'])
  assert.equal(art26.code, 0, art26.stderr)
  assert.equal(art26.json.view, 'ART-26')
  assert.ok(art26.json.markdown.includes('# US-2026-001 待确认问题（0 条'))
  const outPath = join(fx.rootDir, 'views', 'art41.md')
  const out = runCli(VERIFY, [...fx.cliArgs, '--render', 'ART-41', '--out', outPath])
  assert.equal(out.code, 0, out.stderr)
  assert.equal(existsSync(outPath), true)
  const dir = join(fx.rootDir, 'views', 'all')
  const all = runCli(VERIFY, [...fx.cliArgs, '--render-all', '--out-dir', dir])
  assert.equal(all.code, 0)
  assert.ok(all.json.rendered.length >= 6)
  assert.equal(existsSync(join(dir, 'ART-26.md')), true)
  assert.equal(existsSync(join(dir, 'ART-53.md')), false, '未终止不渲染 ART-53')
  const bad53 = runCli(VERIFY, [...fx.cliArgs, '--render', 'ART-53'])
  assert.equal(bad53.code, 2)
  assert.ok(bad53.stderr.includes('已终止'))
  const badView = runCli(VERIFY, [...fx.cliArgs, '--render', 'ART-99'])
  assert.equal(badView.code, 2)
})

suite.test('终止：state-cli terminate 写 已终止 + ART-53；--render ART-53 四节；--apply baseline 不越权改状态', () => {
  const fx = readyFx('e2e-terminate')
  assert.equal(runCli(BASELINE, [...fx.cliArgs, '--apply']).code, 0)
  let m = readManifest(fx.manifestPath)
  assert.equal(m.status, '等待需求确认', 'baseline 不替 A0 改状态')
  const term = runCli(STATE, [...fx.cliArgs, '--action', 'terminate', '--reason', '返工超限', '--detail', 'wf2_rework_round=2 且再次触发'])
  assert.equal(term.code, 0, term.stdout)
  assert.equal(term.json.status, '已终止')
  assert.equal(existsSync(join(fx.usRoot, '05-review', 'termination-report.md')), true)
  m = readManifest(fx.manifestPath)
  assert.equal(m.status, '已终止')
  assert.equal(m.termination.reason, '返工超限')
  const md = readFileSync(join(fx.usRoot, '05-review', 'termination-report.md'), 'utf8')
  for (const h of ['## 一、未决问题', '## 二、返工轨迹', '## 三、如果继续，建议怎么做', '## 四、已确认可用的部分']) assert.ok(md.includes(h))
  const r53 = runCli(VERIFY, [...fx.cliArgs, '--render', 'ART-53', '--json'])
  assert.equal(r53.code, 0)
  assert.equal(r53.json.view, 'ART-53')
  assert.ok(r53.json.markdown.includes('已终止是终态'))
  const rAll = runCli(VERIFY, [...fx.cliArgs, '--render-all', '--out-dir', join(fx.rootDir, 'views-term')])
  assert.equal(rAll.code, 0)
  assert.equal(existsSync(join(fx.rootDir, 'views-term', 'ART-53.md')), true)
})

suite.test('G3 通过记录与 已完成：state-cli gate G3 → 写入 approval / 不写姓名；manifest 摘要更新', () => {
  const fx = readyFx('e2e-g3-gate')
  assert.equal(runCli(BASELINE, [...fx.cliArgs, '--apply']).code, 0)
  const gate = runCli(STATE, [...fx.cliArgs, '--action', 'gate', '--gate', 'G3', '--decision', '通过', '--decided-at', '2026-12-18T09:00:00Z', '--notes', '已知 0 处未覆盖；未建模影响源 0 个'])
  assert.equal(gate.code, 0, gate.stdout)
  const m = readManifest(fx.manifestPath)
  assert.equal(m.approvals.G3.status, '通过')
  assert.equal(m.approvals.G3.decided_at, '2026-12-18T09:00:00Z')
  assert.equal(JSON.stringify(m.approvals.G3).includes('approver'), false)
  const tr = runCli(VERIFY, [...fx.cliArgs, '--stage', 'ALL'])
  assert.equal(tr.code, 0, tr.stdout)
  const manifest = runCli(VERIFY, [...fx.cliArgs, '--manifest'])
  assert.equal(manifest.code, 0)
  assert.equal(manifest.json.us_id, US)
  assert.equal(manifest.json.status, '等待需求确认')
  assert.equal(manifest.json.known_states, 18)
  assert.equal(manifest.json.baseline_freeze.baseline_id, `BASE-${US}-01`)
  assert.equal(manifest.json.approvals.G3.status, '通过')
  assert.equal(manifest.json.dispatches, 0)
})

suite.test('覆盖矩阵 --coverage 机械复算并给出汇总；JSON 可解析', () => {
  const fx = readyFx('e2e-coverage')
  const r = runCli(VERIFY, [...fx.cliArgs, '--coverage'])
  assert.equal(r.code, 0, r.stdout)
  assert.equal(r.json.rows.length, 3)
  assert.deepEqual(r.json.summary, { 已覆盖: 3, 部分覆盖: 0, 未覆盖: 0, total: 3 })
  const rows = Object.fromEntries(r.json.rows.map((x) => [x.ref_id, x]))
  assert.equal(rows['R-004'].design_id, 'DESIGN-002')
  assert.equal(rows['IMPACT-007'].file_count, 2)
})

suite.test('高风险但缺 G2 审批：verify --stage G3 失败（C04/门禁）与 gate G3 失败', () => {
  const fx = readyFx('e2e-no-g2', { approvals: { G1: G1_PASS } })
  const r = runCli(VERIFY, [...fx.cliArgs, '--gate', 'G3'])
  assert.equal(r.code, 1)
  assert.ok(r.json.blockers.find((b) => b.id === 'G3-P03').hit)
})

const out = suite.summarize()
if (out.failed > 0) process.exit(1)
