import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { createSuite, runCli, clone } from './runner.mjs'
import { goodArt10, goodArt20, goodArt30, goodArt40, goodArt50, freshDir, here } from './fixtures.mjs'
import { classifyArtifactChange, classifyCodeBaselineChange } from '../lib/changes.mjs'
import { dump as dumpYaml } from '../lib/yaml.mjs'

const CLI = join(here, '..', 'lib', 'changes.mjs')
const suite = createSuite('changes.test')

suite.test('无变化 → change_type=null，不重跑不重置', () => {
  const a = goodArt20()
  const r = classifyArtifactChange(a, clone(a), 'ART-20')
  assert.equal(r.change_type, null)
  assert.equal(r.semantic, false)
  assert.deepEqual(r.gates, [])
})

suite.test('需求仅措辞（description 变化）→ 需求措辞：不重跑、不重置、render_only', () => {
  const a = goodArt20()
  const b = clone(a)
  b.rules[0].description = '退款渠道为退回余额时，退款金额不得高于账户可用余额。'
  const r = classifyArtifactChange(a, b, 'ART-20')
  assert.equal(r.change_type, '需求措辞')
  assert.equal(r.rerun_from, null)
  assert.deepEqual(r.gates, [])
  assert.equal(r.semantic, false)
  assert.equal(r.rebaseline, false)
  assert.equal(r.render_only, true)
  assert.deepEqual(r.changed_fields.map((f) => f.path), ['rules.0.description'])
  const a10 = goodArt10()
  const b10 = clone(a10)
  b10.blocks[0].title = '退款申请入口（修订标题）'
  const r10 = classifyArtifactChange(a10, b10, 'ART-10')
  assert.equal(r10.change_type, '需求措辞')
  assert.equal(r10.render_only, true)
})

suite.test('AC 变更（断言/边界变化）→ AC变更：A2 重跑、重置 G1/G2/G3、必须重过 B0', () => {
  const a = goodArt20()
  const b = clone(a)
  b.acceptance_criteria[0].then[0].expected = 'REFUND_AMOUNT_EXCEEDED'
  const r = classifyArtifactChange(a, b, 'ART-20')
  assert.equal(r.change_type, 'AC变更')
  assert.equal(r.rerun_from, 'A2')
  assert.deepEqual(r.gates, ['G1', 'G2', 'G3'])
  assert.equal(r.semantic, true)
  assert.equal(r.rebaseline, true)
  assert.equal(r.render_only, false)
})

suite.test('规则变更 / 决策变更 / 范围变更', () => {
  const a = goodArt20()
  const b = clone(a)
  b.rules[0].category = '功能'
  assert.equal(classifyArtifactChange(a, b, 'ART-20').change_type, '规则变更')
  assert.equal(classifyArtifactChange(a, b, 'ART-20').rerun_from, 'A2')

  const c = clone(a)
  c.decisions = [{ id: 'DEC-001', status: '已确认' }]
  const dc = classifyArtifactChange(a, c, 'ART-20')
  assert.equal(dc.change_type, '决策变更')
  assert.equal(dc.rebaseline, true)

  const a10 = goodArt10()
  const b10 = clone(a10)
  b10.blocks[0].scope = '前端'
  const sc = classifyArtifactChange(a10, b10, 'ART-10')
  assert.equal(sc.change_type, '范围变更')
  assert.equal(sc.rerun_from, 'A1')
  assert.deepEqual(sc.gates, ['G1', 'G2', 'G3'])
  assert.equal(sc.rebaseline, true)
})

suite.test('影响仅措辞 vs 触点/证据变更：影响措辞只渲染；触点变更从 A3 重跑并重置 G2/G3', () => {
  const a = goodArt30()
  const b = clone(a)
  b.impacts[0].reason = '在退款入口增加余额渠道校验分支（更清楚的说明）'
  const r = classifyArtifactChange(a, b, 'ART-30')
  assert.equal(r.change_type, '影响措辞')
  assert.equal(r.render_only, true)
  assert.deepEqual(r.gates, [])
  assert.equal(r.rebaseline, false)

  const c = clone(a)
  c.impacts[0].target.line = 143
  const r2 = classifyArtifactChange(a, c, 'ART-30')
  assert.equal(r2.change_type, '触点变更')
  assert.equal(r2.rerun_from, 'A3')
  assert.deepEqual(r2.gates, ['G2', 'G3'])
  assert.equal(r2.rebaseline, false)
  assert.equal(r2.semantic, true)
})

suite.test('设计变更 / 评审变更 → 只重置 G3，不重过 B0', () => {
  const a40 = goodArt40()
  const b40 = clone(a40)
  b40.file_changes[1].reason = '补充校验'
  const r40 = classifyArtifactChange(a40, b40, 'ART-40')
  assert.equal(r40.change_type, '设计变更')
  assert.equal(r40.rerun_from, 'A4')
  assert.deepEqual(r40.gates, ['G3'])
  assert.equal(r40.rebaseline, false)
  assert.equal(r40.semantic, true)

  const a50 = goodArt50()
  const b50 = clone(a50)
  b50.conclusion = '有条件通过'
  const r50 = classifyArtifactChange(a50, b50, 'ART-50')
  assert.equal(r50.change_type, '评审变更')
  assert.equal(r50.rerun_from, 'A5')
  assert.deepEqual(r50.gates, ['G3'])
  assert.equal(r50.semantic, true)
})

suite.test('代码基线变化：命中触点 → A3→A5 重置 G2/G3；未命中 → 不重跑', () => {
  const impacts = goodArt30().impacts
  const hit = classifyCodeBaselineChange({ changedFiles: ['src/main/java/com/xxx/RefundService.java'], impacts })
  assert.equal(hit.change_type, '代码基线命中')
  assert.equal(hit.hit, true)
  assert.equal(hit.rerun_from, 'A3')
  assert.deepEqual(hit.gates, ['G2', 'G3'])
  assert.equal(hit.rebaseline, false)
  const miss = classifyCodeBaselineChange({ changedFiles: ['src/main/java/com/xxx/OtherService.java'], impacts })
  assert.equal(miss.change_type, '代码基线未命中')
  assert.equal(miss.hit, false)
  assert.equal(miss.rerun_from, null)
  assert.deepEqual(miss.gates, [])
  assert.equal(miss.semantic, false)
})

suite.test('CLI：before/after 文件输出分类；缺参数/文件不存在 exit 2；自定义配置覆盖 change_classes', () => {
  const dir = freshDir('changes-cli')
  const beforePath = join(dir, 'before.yaml')
  const afterPath = join(dir, 'after.yaml')
  const a = goodArt20()
  const b = clone(a)
  b.acceptance_criteria[0].then[0].expected = 'X'
  writeFileSync(beforePath, dumpYaml(a), 'utf8')
  writeFileSync(afterPath, dumpYaml(b), 'utf8')
  const r = runCli(CLI, ['--us', 'US-2026-001', '--artifact', 'ART-20', '--before', beforePath, '--after', afterPath])
  assert.equal(r.code, 0, r.stderr)
  assert.equal(r.json.change_type, 'AC变更')
  assert.equal(r.json.rebaseline, true)
  assert.equal(runCli(CLI, ['--artifact', 'ART-20']).code, 2)
  assert.equal(runCli(CLI, ['--artifact', 'ART-20', '--before', join(dir, 'nope.yaml'), '--after', afterPath]).code, 2)

  const cfgPath = join(dir, 'cfg.yaml')
  writeFileSync(cfgPath, dumpYaml({
    kind: 'awf-config',
    version: 3,
    change_classes: {
      审核变更: { rerun_from: 'A5', gates: ['G3'], semantic: true, rebaseline: false },
      AC变更: { rerun_from: 'A2', gates: ['G1', 'G2', 'G3'], semantic: true, rebaseline: true },
    },
  }), 'utf8')
  const r2 = runCli(CLI, ['--artifact', 'ART-50', '--before', beforePath, '--after', afterPath, '--config', cfgPath])
  assert.equal(r2.code, 0)
  assert.equal(r2.json.change_type, '评审变更')
  assert.equal(r2.json.rerun_from, 'A5', '配置根 change_classes 覆盖生效')
})

const out = suite.summarize()
if (out.failed > 0) process.exit(1)
