import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { createSuite, runCli } from './runner.mjs'
import { freshDir, here } from './fixtures.mjs'
import { invokeExt } from '../lib/ext.mjs'
import { dump as dumpYaml } from '../lib/yaml.mjs'

const EXT = join(here, '..', 'lib', 'ext.mjs')
const suite = createSuite('ext.test')

suite.test('--list 列出 5 个外部平台能力，均标记占位', () => {
  const r = runCli(EXT, ['--list'])
  assert.equal(r.code, 0, r.stderr)
  assert.equal(r.json.ok, true)
  assert.deepEqual(r.json.platforms.map((p) => p.name), ['kg', 'runtime', 'registry', 'observe', 'platform'])
  assert.ok(r.json.platforms.every((p) => p.status === '占位'))
  assert.ok(r.json.platforms.every((p) => typeof p.fallback === 'string' && p.fallback.length > 0))
})

suite.test('占位调用：返回统一结构 {ok:false, available:false, error, fallback}，退出码 1', () => {
  for (const [cap, action] of [['kg', 'query'], ['runtime', 'query'], ['registry', 'snapshot'], ['observe', '--since'], ['platform', 'list']]) {
    const r = runCli(EXT, [cap, action, '--us', 'US-2026-001', '--input', '{"subject":"RefundService"}'])
    assert.equal(r.code, 1, `${cap} 应 exit 1`)
    assert.equal(r.json.ok, false)
    assert.equal(r.json.available, false)
    assert.equal(r.json.capability, cap === 'observe' ? 'observe' : cap)
    assert.equal(typeof r.json.error, 'string')
    assert.ok(r.json.error.includes('占位'))
    assert.ok(r.json.fallback)
    assert.equal(r.json.input.subject, 'RefundService')
  }
})

suite.test('别名映射与 invokeExt 返回结构', () => {
  const r = invokeExt({ capability: 'contract_registry', action: 'snapshot', usId: 'US-1', input: { a: 1 } })
  assert.equal(r.exitCode, 1)
  assert.equal(r.output.capability, 'registry')
  assert.equal(r.output.us_id, 'US-1')
  assert.equal(r.output.ok, false)
  assert.equal(r.output.result, null)
  assert.equal(runCli(EXT, ['knowledge-graph', 'query']).json.capability, 'kg')
  assert.equal(runCli(EXT, ['scheduler', 'list']).json.capability, 'platform')
})

suite.test('参数错误：缺能力 / 非法 --input JSON → 退出码 2', () => {
  assert.equal(runCli(EXT, []).code, 0, '无参数打印帮助')
  assert.equal(runCli(EXT, ['--us', 'US-1']).code, 2)
  assert.equal(runCli(EXT, ['kg', 'query', '--input', '{bad']).code, 2)
})

suite.test('未登记能力：退出码 1 且说明未登记', () => {
  const r = runCli(EXT, ['unknown-platform', 'x'])
  assert.equal(r.code, 1)
  assert.equal(r.json.ok, false)
  assert.ok(r.json.error.includes('未登记'))
})

suite.test('配置了 command 时调用外部命令并解析 JSON；失败保留 fallback', () => {
  const dir = freshDir('ext-configured')
  const cfgPath = join(dir, 'cfg.yaml')
  writeFileSync(cfgPath, dumpYaml({
    kind: 'awf-config',
    version: 3,
    external_platforms: {
      kg: { capability: '图谱', command: `printf '{"nodes":1}'`, timeout_ms: 5000, fallback: '降级静态检索' },
      runtime: { capability: '运行时', command: 'nonexistent-awf-command', timeout_ms: 5000, fallback: '待运行时确认' },
    },
  }), 'utf8')
  const ok = runCli(EXT, ['kg', 'query', '--config', cfgPath, '--input', '{"subject":"A"}'])
  assert.equal(ok.code, 0)
  assert.equal(ok.json.ok, true)
  assert.equal(ok.json.available, true)
  assert.deepEqual(ok.json.result, { nodes: 1 })
  const bad = runCli(EXT, ['runtime', 'query', '--config', cfgPath])
  assert.equal(bad.code, 1)
  assert.equal(bad.json.ok, false)
  assert.equal(bad.json.fallback, '待运行时确认')
})

const out = suite.summarize()
if (out.failed > 0) process.exit(1)
