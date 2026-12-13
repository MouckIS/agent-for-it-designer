/**
 * US 取数器（fetch.mjs）自测。
 *
 * 它测的是「确定性」这件事本身：同一份输入必须得到同样的快照、同样的哈希、
 * 同样的 ASSET 编号。这些性质用 Agent 实现时无法保证，所以必须由测试锁住。
 *
 * 另外锁住三条纪律：
 *   ① 快照只读：内容变了不加 --force 必须拒绝
 *   ② 不猜：取不到就失败，不用空快照顶替
 *   ③ 保留判断：重跑不得抹掉 A1 已写的识读卡与内容块
 *
 * 运行：node .cac/test/fetch.test.mjs
 */

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parse as parseYaml } from '../lib/yaml.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const FETCH = join(here, '../lib/fetch.mjs')
const TMP = join(here, '.tmp/fetch')
const SRC = join(TMP, '_src')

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

function run(args) {
  try {
    const out = execFileSync('node', [FETCH, ...args], { encoding: 'utf8' })
    return { code: 0, json: JSON.parse(out) }
  } catch (error) {
    const stdout = error.stdout ?? ''
    let json = null
    try {
      json = stdout ? JSON.parse(stdout) : null
    } catch {
      json = null
    }
    return { code: error.status ?? 1, json, stderr: error.stderr ?? '' }
  }
}

/** 建一个干净的 US 产物目录（含最小基线，fetch 要求 baseline_id）。 */
function freshUs(usId) {
  const usRoot = join(TMP, usId)
  rmSync(usRoot, { recursive: true, force: true })
  mkdirSync(join(usRoot, '00-workflow'), { recursive: true })
  writeFileSync(join(usRoot, '00-workflow/analysis-baseline.yaml'), 'baseline_id: BASE-001\n', 'utf8')
  return usRoot
}

/** 建一个带附件的取数源：`<name>.md` 与同名目录。 */
function makeSource(name, { body = '# US\n\n正文内容\n', extras = {} } = {}) {
  const md = join(SRC, `${name}.md`)
  mkdirSync(dirname(md), { recursive: true })
  writeFileSync(md, body, 'utf8')
  const assetDir = join(SRC, name)
  rmSync(assetDir, { recursive: true, force: true })
  if (Object.keys(extras).length > 0) {
    mkdirSync(assetDir, { recursive: true })
    for (const [file, content] of Object.entries(extras)) {
      writeFileSync(join(assetDir, file), content, 'utf8')
    }
  }
  return md
}

rmSync(TMP, { recursive: true, force: true })
mkdirSync(SRC, { recursive: true })

process.stdout.write('\n取数与固化\n')

// ── 1. 基本取数 ─────────────────────────────────────────────────────────────

test('能从本地文件取回正文并写快照', () => {
  const usRoot = freshUs('US-A')
  const md = makeSource('US-A')
  const r = run(['--us', 'US-A', '--root', TMP, '--source', md])
  assert.equal(r.code, 0, JSON.stringify(r.json?.errors))
  assert.equal(r.json.ok, true)
  assert.equal(r.json.provider, 'file')
  assert.equal(r.json.assets_total, 0)
  assert.ok(existsSync(join(usRoot, '01-source/raw.md')))
  assert.equal(readFileSync(join(usRoot, '01-source/raw.md'), 'utf8'), '# US\n\n正文内容\n')
})

test('产出的 ART-10 骨架含 source{} 与已算好的哈希', () => {
  const usRoot = freshUs('US-B')
  const md = makeSource('US-B')
  run(['--us', 'US-B', '--root', TMP, '--source', md])
  const doc = parseYaml(readFileSync(join(usRoot, '01-source/source-package.yaml'), 'utf8'))
  assert.equal(doc.artifact.id, 'ART-10')
  assert.equal(doc.baseline_id, 'BASE-001')
  assert.match(doc.source.content_hash, /^sha256:[0-9a-f]{64}$/)
  assert.ok(doc.source.fetched_at, '必须登记 fetched_at')
  assert.ok(doc.source.source_url, '必须登记 source_url')
  assert.deepEqual(doc.blocks, [], '判断字段留空，等 A1 补')
  assert.deepEqual(doc.assets, [])
})

test('骨架显式标记未完成（pending_agent_completion）', () => {
  const usRoot = freshUs('US-C')
  run(['--us', 'US-C', '--root', TMP, '--source', makeSource('US-C')])
  const doc = parseYaml(readFileSync(join(usRoot, '01-source/source-package.yaml'), 'utf8'))
  assert.ok(Array.isArray(doc.pending_agent_completion) && doc.pending_agent_completion.length > 0,
    '半成品必须是显性的半成品，否则会被误读为「已完成但内容为空」')
})

// ── 2. 附件 ─────────────────────────────────────────────────────────────────

test('附件目录内的文件全部取回，并按类型分类', () => {
  const usRoot = freshUs('US-D')
  const md = makeSource('US-D', { extras: { '弹窗.png': 'PNG', '附件表.xlsx': 'XLS', '设计.pdf': 'PDF' } })
  const r = run(['--us', 'US-D', '--root', TMP, '--source', md])
  assert.equal(r.json.assets_total, 3)
  const types = Object.fromEntries(r.json.assets.map((a) => [a.original_name, a.type]))
  assert.equal(types['弹窗.png'], 'image')
  assert.equal(types['附件表.xlsx'], 'document')
  assert.equal(types['设计.pdf'], 'document')
  for (const a of r.json.assets) {
    assert.ok(existsSync(join(usRoot, a.path)), `${a.path} 应已落盘`)
  }
})

test('ASSET 编号可复算：同样输入得到同样编号', () => {
  const md = makeSource('US-E', { extras: { 'b.png': 'B', 'a.png': 'A', 'c.png': 'C' } })
  const first = (freshUs('US-E1'), run(['--us', 'US-E1', '--root', TMP, '--source', md]))
  const second = (freshUs('US-E2'), run(['--us', 'US-E2', '--root', TMP, '--source', md]))
  const map = (r) => Object.fromEntries(r.json.assets.map((a) => [a.original_name, a.id]))
  assert.deepEqual(map(first), map(second), '同样输入必须得到同样的 ASSET 编号')
  // 按文件名排序，与目录遍历顺序无关
  assert.equal(map(first)['a.png'], 'ASSET-001')
})

test('附件哈希登记，可用于事后核对原件', () => {
  const usRoot = freshUs('US-F')
  run(['--us', 'US-F', '--root', TMP, '--source', makeSource('US-F', { extras: { 'x.png': 'XYZ' } })])
  const doc = parseYaml(readFileSync(join(usRoot, '01-source/source-package.yaml'), 'utf8'))
  assert.match(doc.assets[0].sha256, /^sha256:[0-9a-f]{64}$/)
  assert.ok(doc.assets[0].size > 0)
})

// ── 3. 幂等与只读 ───────────────────────────────────────────────────────────

test('内容未变时重跑幂等：不产生新版本、不重写', () => {
  freshUs('US-G')
  const md = makeSource('US-G')
  const first = run(['--us', 'US-G', '--root', TMP, '--source', md])
  const again = run(['--us', 'US-G', '--root', TMP, '--source', md])
  assert.equal(again.code, 0)
  assert.equal(again.json.unchanged, true)
  assert.equal(again.json.version, first.json.version)
  assert.deepEqual(again.json.written, [], '内容没变就不该再写盘')
})

test('快照只读：内容变了且没有 --force → 拒绝', () => {
  const usRoot = freshUs('US-H')
  const md = makeSource('US-H', { body: '第一版\n' })
  run(['--us', 'US-H', '--root', TMP, '--source', md])
  const before = readFileSync(join(usRoot, '01-source/raw.md'), 'utf8')

  makeSource('US-H', { body: '第二版\n' })
  const r = run(['--us', 'US-H', '--root', TMP, '--source', md])
  assert.equal(r.code, 1)
  assert.equal(r.json.ok, false)
  assert.ok(r.json.errors.some((e) => e.includes('快照只读')))
  assert.equal(readFileSync(join(usRoot, '01-source/raw.md'), 'utf8'), before, '被拒时快照不得被改写')
})

test('--force 显式重取：生成新版本而不是原地覆盖', () => {
  freshUs('US-I')
  const md = makeSource('US-I', { body: '第一版\n' })
  const v1 = run(['--us', 'US-I', '--root', TMP, '--source', md])
  makeSource('US-I', { body: '第二版\n' })
  const v2 = run(['--us', 'US-I', '--root', TMP, '--source', md, '--force'])
  assert.equal(v2.code, 0)
  assert.equal(v2.json.version, v1.json.version + 1)
})

// ── 4. 不猜 ─────────────────────────────────────────────────────────────────

test('取数源不存在 → 失败，不生成空快照', () => {
  const usRoot = freshUs('US-J')
  const r = run(['--us', 'US-J', '--root', TMP, '--source', join(SRC, '不存在.md')])
  assert.equal(r.code, 1)
  assert.equal(r.json.ok, false)
  assert.ok(!existsSync(join(usRoot, '01-source/raw.md')), '失败时不得留下空快照')
})

test('取数源为空 → 失败（空内容不算取回成功）', () => {
  freshUs('US-K')
  const md = makeSource('US-K', { body: '   \n\n  ' })
  const r = run(['--us', 'US-K', '--root', TMP, '--source', md])
  assert.equal(r.code, 1)
  assert.ok(r.json.errors.some((e) => e.includes('为空')))
})

test('缺基线 → 退出码 2（参数/配置错误，不是取数失败）', () => {
  const usRoot = join(TMP, 'US-L')
  rmSync(usRoot, { recursive: true, force: true })
  mkdirSync(usRoot, { recursive: true })
  const r = run(['--us', 'US-L', '--root', TMP, '--source', makeSource('US-L')])
  assert.equal(r.code, 2)
  assert.match(r.stderr, /缺基线|baseline_id/)
})

test('没有取数源且配置未登记 → 退出码 2 并说清怎么补', () => {
  freshUs('US-M')
  const r = run(['--us', 'US-M', '--root', TMP, '--config', join(TMP, '不存在.yaml')])
  assert.equal(r.code, 2)
  assert.match(r.stderr, /没有可用的取数源/)
})

// ── 5. 保留 A1 的判断 ───────────────────────────────────────────────────────

test('重跑保留 A1 已写的识读卡与内容块', () => {
  const usRoot = freshUs('US-N')
  const md = makeSource('US-N', { body: '第一版\n', extras: { 'p.png': 'PNG' } })
  run(['--us', 'US-N', '--root', TMP, '--source', md])

  const art10 = join(usRoot, '01-source/source-package.yaml')
  let text = readFileSync(art10, 'utf8')
  // 模拟 A1 补完
  text = text
    .replace('blocks: []', 'blocks:\n  - id: BLK-001\n    title: 入口\n    scope: backend\n')
    .replace(/(\n {4}original_name: p\.png)/, '$1\n    kind: prototype\n    parse_status: parsed\n    text: 图上文字\n    description: 描述\n    confidence: high')
    .replace(/\n *pending_agent_completion:[\s\S]*$/, '\n')
  writeFileSync(art10, text, 'utf8')

  makeSource('US-N', { body: '第二版\n', extras: { 'p.png': 'PNG' } })
  const r = run(['--us', 'US-N', '--root', TMP, '--source', md, '--force'])
  assert.equal(r.code, 0)
  assert.ok(r.json.preserved_judgment.length > 0, '重跑必须保留判断字段')

  const doc = parseYaml(readFileSync(art10, 'utf8'))
  assert.equal(doc.blocks.length, 1, '内容块必须保留')
  assert.equal(doc.blocks[0].scope, 'backend')
  assert.equal(doc.assets[0].parse_status, 'parsed', '识读卡必须保留')
  assert.equal(doc.assets[0].text, '图上文字')
  assert.equal(doc.pending_agent_completion, undefined, '判断补完后不该再有未完成标记')
})

test('判断没补完时，重跑仍保留未完成标记', () => {
  const usRoot = freshUs('US-O')
  const md = makeSource('US-O', { extras: { 'p.png': 'PNG' } })
  run(['--us', 'US-O', '--root', TMP, '--source', md])
  makeSource('US-O', { body: '第二版\n', extras: { 'p.png': 'PNG' } })
  run(['--us', 'US-O', '--root', TMP, '--source', md, '--force'])
  const doc = parseYaml(readFileSync(join(usRoot, '01-source/source-package.yaml'), 'utf8'))
  assert.ok(Array.isArray(doc.pending_agent_completion), '图片还没识读，必须仍标记未完成')
})

// ── 6. --dry-run ────────────────────────────────────────────────────────────

test('--dry-run 只报告不写盘', () => {
  const usRoot = freshUs('US-P')
  const r = run(['--us', 'US-P', '--root', TMP, '--source', makeSource('US-P'), '--dry-run'])
  assert.equal(r.code, 0)
  assert.equal(r.json.ok, true)
  assert.deepEqual(r.json.written, [])
  assert.ok(!existsSync(join(usRoot, '01-source/raw.md')), 'dry-run 不得写快照')
})

rmSync(TMP, { recursive: true, force: true })

process.stdout.write(`\n${passed} 通过 / ${failed} 失败\n`)
if (failed > 0) process.exit(1)
