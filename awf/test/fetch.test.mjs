import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { createSuite, runCli } from './runner.mjs'
import { prepareUs, US, freshDir, initGitRepo, baseEnv, here } from './fixtures.mjs'
import { initialManifest } from '../lib/state.mjs'
import { writeArtifact } from './fixtures.mjs'
import { parse as parseYaml, dump as dumpYaml } from '../lib/yaml.mjs'

const FETCH = join(here, '..', 'lib', 'fetch.mjs')
const suite = createSuite('fetch.test')

function fetchSetup(name) {
  const fx = prepareUs(name, { skipWrite: ['ART-10', 'ART-20', 'ART-30', 'ART-40', 'ART-50'] })
  rmSync(join(fx.usRoot, '01-source'), { recursive: true, force: true })
  const reqDir = join(fx.rootDir, 'req')
  mkdirSync(join(reqDir, `${US}`), { recursive: true })
  const srcPath = join(reqDir, `${US}.md`)
  writeFileSync(srcPath, '# US 退款余额渠道\n\n退款金额不得超过余额。\n', 'utf8')
  writeFileSync(join(reqDir, US, 'refund-dialog.png'), 'PNG-1')
  writeFileSync(join(reqDir, US, 'flow.pdf'), 'PDF-1')
  return { fx, srcPath, reqDir }
}

function readArt10(fx) {
  return parseYaml(readFileSync(join(fx.usRoot, '01-source/source-package.yaml'), 'utf8'))
}

suite.test('本地取数：落盘快照/附件/ART-10 骨架，assets 按文件名排序并带 pending_agent_completion', () => {
  const { fx, srcPath } = fetchSetup('fetch-local')
  const r = runCli(FETCH, [...fx.cliArgs, '--source', srcPath])
  assert.equal(r.code, 0, r.stderr || r.stdout)
  assert.equal(r.json.ok, true)
  assert.equal(r.json.unchanged, false)
  assert.equal(r.json.version, 1)
  assert.equal(r.json.assets_total, 2)
  assert.ok(r.json.written.includes('01-source/raw.md'))
  assert.ok(r.json.written.includes('01-source/source-package.yaml'))
  assert.equal(readFileSync(join(fx.usRoot, '01-source/raw.md'), 'utf8'), '# US 退款余额渠道\n\n退款金额不得超过余额。\n')
  const doc = readArt10(fx)
  assert.equal(doc.artifact.id, 'ART-10')
  assert.equal(doc.artifact.version, 1)
  assert.ok(Array.isArray(doc.pending_agent_completion) && doc.pending_agent_completion.length > 0)
  assert.deepEqual(doc.assets.map((a) => a.original_name), ['flow.pdf', 'refund-dialog.png'])
  assert.deepEqual(doc.assets.map((a) => a.id), ['ASSET-001', 'ASSET-002'])
  assert.equal(doc.assets[0].type, '文档')
  assert.equal(doc.assets[1].type, '图片')
  assert.equal(doc.assets[1].path, '01-source/assets/refund-dialog.png')
  assert.equal(doc.source.provider, 'file')
  assert.equal(doc.blocks.length, 0)
})

suite.test('幂等：同内容再跑不写盘、不升版本、unchanged=true', () => {
  const { fx, srcPath } = fetchSetup('fetch-idem')
  const r1 = runCli(FETCH, [...fx.cliArgs, '--source', srcPath])
  assert.equal(r1.code, 0)
  const before = readFileSync(join(fx.usRoot, '01-source/source-package.yaml'), 'utf8')
  const r2 = runCli(FETCH, [...fx.cliArgs, '--source', srcPath])
  assert.equal(r2.code, 0)
  assert.equal(r2.json.unchanged, true)
  assert.equal(r2.json.version, 1)
  assert.deepEqual(r2.json.written, [])
  assert.equal(readFileSync(join(fx.usRoot, '01-source/source-package.yaml'), 'utf8'), before)
})

suite.test('快照只读：内容变化且无 --force 拒绝（exit 1），产物不变', () => {
  const { fx, srcPath } = fetchSetup('fetch-readonly')
  assert.equal(runCli(FETCH, [...fx.cliArgs, '--source', srcPath]).code, 0)
  const before = readFileSync(join(fx.usRoot, '01-source/source-package.yaml'), 'utf8')
  writeFileSync(srcPath, '# 改过的 US\n\n新增退款时限。\n', 'utf8')
  const r = runCli(FETCH, [...fx.cliArgs, '--source', srcPath])
  assert.equal(r.code, 1)
  assert.equal(r.json.ok, false)
  assert.ok(r.json.errors[0].includes('--force'))
  assert.equal(readFileSync(join(fx.usRoot, '01-source/source-package.yaml'), 'utf8'), before)
})

suite.test('--force 升版本 +1 并保留已有判断字段（blocks/assets/gaps/backend_scope）', () => {
  const { fx, srcPath } = fetchSetup('fetch-force')
  assert.equal(runCli(FETCH, [...fx.cliArgs, '--source', srcPath]).code, 0)
  // 模拟 A1 已补齐判断字段
  const doc = readArt10(fx)
  doc.assets[1].kind = '原型'
  doc.assets[1].parse_status = '已解析'
  doc.assets[1].text = '退款弹窗文字'
  doc.assets[1].confidence = '高'
  doc.assets[1].backend_signals = ['POST /api/refund/apply']
  doc.blocks = [{ id: 'BLK-001', title: '退款入口', scope: '后端' }]
  doc.excluded = [{ block_id: 'BLK-999', category: '前端', reason: '纯样式' }]
  doc.gaps = [{ id: 'GAP-001', block_id: 'BLK-001', type: '文本有歧义', impact: 'x', action: 'y' }]
  doc.backend_scope = { blocks: ['BLK-001'] }
  delete doc.pending_agent_completion
  writeFileSync(join(fx.usRoot, '01-source/source-package.yaml'), dumpYaml(doc), 'utf8')

  writeFileSync(srcPath, '# 新版本 US\n\n退款时限 7 天。\n', 'utf8')
  const r = runCli(FETCH, [...fx.cliArgs, '--source', srcPath, '--force'])
  assert.equal(r.code, 0, r.stderr || r.stdout)
  assert.equal(r.json.version, 2)
  assert.ok(r.json.preserved_judgment.length > 0)
  const after = readArt10(fx)
  assert.equal(after.artifact.version, 2)
  assert.equal(after.assets[1].kind, '原型')
  assert.equal(after.assets[1].parse_status, '已解析')
  assert.deepEqual(after.assets[1].backend_signals, ['POST /api/refund/apply'])
  assert.equal(after.blocks[0].id, 'BLK-001')
  assert.equal(after.excluded[0].block_id, 'BLK-999')
  assert.equal(after.gaps[0].id, 'GAP-001')
  assert.deepEqual(after.backend_scope, { blocks: ['BLK-001'] })
  assert.equal(after.pending_agent_completion, undefined, '补齐后重取不应重新加未完成标记')
})

suite.test('--dry-run 不写任何文件', () => {
  const { fx, srcPath } = fetchSetup('fetch-dry')
  const r = runCli(FETCH, [...fx.cliArgs, '--source', srcPath, '--dry-run'])
  assert.equal(r.code, 0)
  assert.equal(r.json.version, 1)
  assert.equal(existsSync(join(fx.usRoot, '01-source/source-package.yaml')), false)
})

suite.test('失败：缺 ART-00 / environment_baseline 缺失 / 无 source / 源不存在', () => {
  const { fx, srcPath } = fetchSetup('fetch-fail')
  const noManifest = join(fx.rootDir, 'empty-root')
  mkdirSync(join(noManifest, US, '00-workflow'), { recursive: true })
  const missing = runCli(FETCH, ['--us', US, '--root', noManifest, '--source', srcPath])
  assert.equal(missing.code, 2)
  const noSrc = runCli(FETCH, [...fx.cliArgs])
  assert.equal(noSrc.code, 2)
  const r = runCli(FETCH, [...fx.cliArgs, '--source', join(fx.rootDir, 'nope.md')])
  assert.equal(r.code, 1)
  assert.equal(r.json.ok, false)
  rmSync(join(fx.usRoot, '00-workflow'), { recursive: true, force: true })
  const missing2 = runCli(FETCH, [...fx.cliArgs, '--source', srcPath])
  assert.equal(missing2.code, 2)
})

suite.test('空取数源按失败处理，不产出空快照', () => {
  const { fx, reqDir } = fetchSetup('fetch-empty')
  const empty = join(reqDir, 'empty.md')
  writeFileSync(empty, '   \n', 'utf8')
  const r = runCli(FETCH, [...fx.cliArgs, '--source', empty])
  assert.equal(r.code, 1)
  assert.equal(existsSync(join(fx.usRoot, '01-source/source-package.yaml')), false)
})

const out = suite.summarize()
if (out.failed > 0) process.exit(1)
