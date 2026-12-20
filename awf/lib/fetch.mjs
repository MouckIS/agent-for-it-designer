#!/usr/bin/env node
/**
 * 确定性取数器（A1 第一步，不是 Agent，§3.9）。
 *
 * 把「按 US 编号取回正文与附件」从模型手里拿走：同样的输入必然得到同样的快照与
 * 同样的资产编号。A1 子代理只读它落盘的产物，补判断字段（blocks/scope/识读卡/gaps）。
 *
 * 产出：
 *   01-source/raw.md              US 原文逐字快照（只读）
 *   01-source/assets/             附件原件（只读）
 *   01-source/source-package.yaml ART-10 骨架（source/assets/external_refs 已填；
 *                                 blocks/excluded/gaps 与图片识读字段留空，标记 pending_agent_completion）
 *
 * 用法：
 *   node awf/lib/fetch.mjs --us US-2026-001 --source docs/requirements/US-2026-001.md
 *   node awf/lib/fetch.mjs --us US-2026-001 --source https://platform.internal/api/us/US-2026-001
 *   node awf/lib/fetch.mjs --us US-2026-001 --source ... --dry-run
 *   node awf/lib/fetch.mjs --us US-2026-001 --source ... --force
 *
 * 退出码：0 成功（含内容未变）；1 取数失败；2 参数或基线缺失。
 * 纪律：幂等；快照只读（内容已变且无 --force 拒绝）；不猜（取不到整体失败）；保留判断。
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { extname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { dump as dumpYaml } from './yaml.mjs'
import { fileHash, readYaml } from './artifacts.mjs'
import { loadConfig } from './config.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.ico'])
const DOC_EXT = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.zip', '.rtf'])

export class FetchError extends Error {
  constructor(message) {
    super(message)
    this.name = 'FetchError'
  }
}

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) out[key] = true
    else {
      out[key] = next
      i += 1
    }
  }
  return out
}

const HELP = `US 取数器（确定性，§3.9）

  --us <US-ID>        必填
  --root <dir>        产物根，默认 docs/awf
  --config <path>     配置根，默认 awf/awf-config.yaml
  --source <src>      覆盖配置里的取数源：本地文件路径或 http(s) URL（支持 {us_id} 占位）
  --force             快照内容已变时强制生成新版本（版本 +1，不原地覆盖）
  --dry-run           只取数并报告，不写任何文件
  --help              显示帮助

退出码：0 成功（含内容未变）；1 取数失败；2 参数或基线缺失。
`

function safeName(name) {
  return String(name)
    .replace(/[/\\]/g, '_')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 180) || 'unnamed'
}

function typeOf(name) {
  const ext = extname(name).toLowerCase()
  if (IMAGE_EXT.has(ext)) return '图片'
  if (DOC_EXT.has(ext)) return '文档'
  return '其他'
}

function fetchFromFile(filePath) {
  const abs = isAbsolute(filePath) ? filePath : resolve(process.cwd(), filePath)
  if (!existsSync(abs)) throw new FetchError(`取数源不存在：${abs}`)
  if (!statSync(abs).isFile()) throw new FetchError(`取数源不是文件：${abs}`)
  const body = readFileSync(abs, 'utf8')
  if (body.trim() === '') throw new FetchError(`取数源为空：${abs}（空快照不得当作取回成功）`)
  const attachments = []
  const assetDir = abs.replace(/\.md$/i, '')
  if (existsSync(assetDir) && statSync(assetDir).isDirectory()) {
    for (const name of readdirSync(assetDir).sort()) {
      const p = join(assetDir, name)
      if (!statSync(p).isFile()) continue
      attachments.push({ name, bytes: readFileSync(p) })
    }
  }
  return {
    sourceUrl: `file://${abs}`,
    body,
    attachments,
    externalRefs: [],
    provider: 'file',
  }
}

async function fetchFromHttp(url, timeoutMs) {
  const fetchWithTimeout = async (u) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await fetch(u, { signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }
  let res
  try {
    res = await fetchWithTimeout(url)
  } catch (error) {
    throw new FetchError(`取数源不可达：${url}（${error.message}）`)
  }
  if (!res.ok) throw new FetchError(`取数源返回 HTTP ${res.status}：${url}`)
  let payload
  try {
    payload = await res.json()
  } catch {
    throw new FetchError(`取数源返回的不是 JSON：${url}`)
  }
  const body = typeof payload.body === 'string' ? payload.body : ''
  if (body.trim() === '') throw new FetchError(`取数源 body 为空：${url}（空快照不得当作取回成功）`)
  const attachments = []
  for (const item of Array.isArray(payload.attachments) ? payload.attachments : []) {
    const name = typeof item?.name === 'string' ? item.name : null
    const assetUrl = typeof item?.url === 'string' ? item.url : null
    if (!name || !assetUrl) throw new FetchError(`附件条目缺 name 或 url：${JSON.stringify(item)}`)
    let r
    try {
      r = await fetchWithTimeout(assetUrl)
    } catch (error) {
      throw new FetchError(`附件下载失败 ${name}：${error.message}`)
    }
    if (!r.ok) throw new FetchError(`附件下载失败 ${name}：HTTP ${r.status}`)
    attachments.push({ name, bytes: Buffer.from(await r.arrayBuffer()) })
  }
  return {
    sourceUrl: url,
    body,
    attachments,
    externalRefs: Array.isArray(payload.external_refs) ? payload.external_refs : [],
    provider: 'http',
  }
}

function planAssets(attachments, existingNames) {
  const taken = new Set(existingNames)
  const sorted = [...attachments].sort((a, b) => String(a.name).localeCompare(String(b.name)))
  return sorted.map((item, i) => {
    const original = safeName(item.name)
    let disk = original
    let n = 2
    while (taken.has(disk)) {
      const dot = original.lastIndexOf('.')
      disk = dot > 0 ? `${original.slice(0, dot)}-${n}${original.slice(dot)}` : `${original}-${n}`
      n += 1
    }
    taken.add(disk)
    return {
      id: `ASSET-${String(i + 1).padStart(3, '0')}`,
      original_name: original,
      disk_name: disk,
      path: `01-source/assets/${disk}`,
      type: typeOf(disk),
      size: item.bytes.length,
      sha256: fileHash(item.bytes),
      bytes: item.bytes,
    }
  })
}

function buildSkeleton({ fetched, assets, version, snapshotRel, fetchedAt }) {
  return {
    artifact: {
      id: 'ART-10',
      type: 'source-package',
      status: '草稿',
      version,
      bundle_id: `A1-${String(version).padStart(3, '0')}`,
    },
    source: {
      source_url: fetched.sourceUrl,
      fetched_at: fetchedAt,
      content_hash: fileHash(Buffer.from(fetched.body, 'utf8')),
      snapshot: snapshotRel,
      provider: fetched.provider,
    },
    assets: assets.map((a) => ({
      id: a.id,
      path: a.path,
      type: a.type,
      original_name: a.original_name,
      size: a.size,
      sha256: a.sha256,
    })),
    external_refs: fetched.externalRefs,
    blocks: [],
    excluded: [],
    gaps: [],
    // 显式标记：本阶段未完成。A1 补齐判断字段后必须删除该字段。
    pending_agent_completion: [
      'assets[].kind / parse_status / text / description / confidence / missing_parts（仅 图片）',
      'assets[].backend_signals / related_blocks',
      'blocks[] 内容块与 scope 归属',
      'excluded[] 剔除理由',
      'gaps[] 缺口登记',
    ],
  }
}

function mergePriorJudgment(skeleton, prior) {
  if (!prior || typeof prior !== 'object') return { doc: skeleton, preserved: [] }
  const preserved = []
  const priorAssets = new Map((Array.isArray(prior.assets) ? prior.assets : []).map((a) => [a?.id, a]))
  for (const asset of skeleton.assets) {
    const before = priorAssets.get(asset.id)
    if (!before) continue
    for (const field of ['kind', 'parse_status', 'text', 'description', 'confidence', 'missing_parts', 'gap_refs', 'backend_signals', 'related_blocks']) {
      if (before[field] !== undefined) {
        asset[field] = before[field]
        preserved.push(`${asset.id}.${field}`)
      }
    }
  }
  for (const field of ['blocks', 'excluded', 'gaps', 'backend_scope']) {
    if (prior[field] !== undefined && (Array.isArray(prior[field]) ? prior[field].length > 0 : prior[field] !== null)) {
      skeleton[field] = prior[field]
      preserved.push(field)
    }
  }
  const priorComplete = !prior.pending_agent_completion
  const imagesParsed = skeleton.assets.every((a) => a.type !== '图片' || Boolean(a.parse_status))
  if (priorComplete && skeleton.blocks.length > 0 && imagesParsed) {
    delete skeleton.pending_agent_completion
  }
  return { doc: skeleton, preserved }
}

async function main() {
  const argv = process.argv.slice(2)
  const args = parseArgs(argv)
  if (args.help || argv.length === 0) {
    process.stdout.write(HELP)
    process.exit(0)
  }
  const usId = typeof args.us === 'string' ? args.us.trim() : ''
  if (!usId || !/^[A-Za-z0-9._-]+$/.test(usId)) {
    process.stderr.write('缺少 --us 或 US 编号含非法字符\n')
    process.exit(2)
  }
  const root = typeof args.root === 'string' ? args.root : 'docs/awf'
  const usRoot = join(root, usId)
  const configPath = typeof args.config === 'string' ? args.config : null

  let config
  try {
    config = loadConfig(configPath).config
  } catch (error) {
    process.stderr.write(`配置根读取失败：${error.message}\n`)
    process.exit(2)
  }
  const fetchCfg = config.fetch ?? {}
  const timeoutMs = Number.isInteger(fetchCfg.timeout_ms) ? fetchCfg.timeout_ms : 30000
  const sourceArg = typeof args.source === 'string' ? args.source : null
  const configured = typeof fetchCfg.source === 'string' ? fetchCfg.source.replace(/\{us_id\}/g, usId) : null
  const source = sourceArg ?? configured
  if (!source) {
    process.stderr.write(`没有可用的取数源：给出 --source，或在配置根 fetch.source 登记（支持 {us_id}）\n`)
    process.exit(2)
  }

  // 基线缺失 = 参数或基线缺失，退出码 2
  const manifestPath = join(usRoot, '00-workflow', 'workflow-manifest.yaml')
  const manifest = existsSync(manifestPath) ? readYaml(manifestPath) : null
  if (!manifest) {
    process.stderr.write(`缺少 ART-00：${manifestPath}（请先通过 A0 操作技能 awf-start 登记环境基线）\n`)
    process.exit(2)
  }
  const env = manifest.environment_baseline
  if (!env || typeof env !== 'object' || Object.keys(env).length === 0) {
    process.stderr.write('ART-00.environment_baseline 缺失：请先登记人工基线（参数或基线缺失）\n')
    process.exit(2)
  }

  const dryRun = args['dry-run'] === true
  const force = args.force === true
  const snapshotRel = '01-source/raw.md'
  const snapshotPath = join(usRoot, snapshotRel)
  const assetDir = join(usRoot, '01-source', 'assets')
  const art10Path = join(usRoot, '01-source', 'source-package.yaml')
  const result = {
    ok: false,
    us_id: usId,
    provider: null,
    source_url: null,
    fetched_at: new Date().toISOString(),
    content_hash: null,
    snapshot: snapshotRel,
    assets_total: null,
    assets: [],
    version: null,
    written: [],
    unchanged: false,
    preserved_judgment: [],
    errors: [],
  }

  try {
    const fetched = /^https?:\/\//i.test(source)
      ? await fetchFromHttp(source, timeoutMs)
      : fetchFromFile(source)
    const bodyHash = fileHash(Buffer.from(fetched.body, 'utf8'))
    result.provider = fetched.provider
    result.source_url = fetched.sourceUrl
    result.content_hash = bodyHash
    result.assets_total = fetched.attachments.length

    let priorVersion = 0
    const priorDoc = existsSync(art10Path) ? readYaml(art10Path) : null
    if (priorDoc?.artifact && Number.isInteger(priorDoc.artifact.version)) priorVersion = priorDoc.artifact.version
    const existingSnapshot = existsSync(snapshotPath) ? readFileSync(snapshotPath) : null
    const existingHash = existingSnapshot ? fileHash(existingSnapshot) : null

    // 幂等：内容未变不写盘、不升版本
    if (existingHash && existingHash === bodyHash && priorVersion > 0 && !force) {
      result.ok = true
      result.unchanged = true
      result.version = priorVersion
      result.assets = (priorDoc?.assets ?? []).map((a) => ({
        id: a.id, path: a.path, type: a.type, original_name: a.original_name, size: a.size,
      }))
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
      process.exit(0)
    }
    // 快照只读：内容已变且无 --force → 拒绝
    if (existingSnapshot && existingHash !== bodyHash && !force) {
      throw new FetchError(
        `快照已存在且内容不同（现有 ${existingHash}，新 ${bodyHash}）：快照只读，` +
          '要重新获取必须显式加 --force（生成新版本，不原地覆盖）',
      )
    }

    const existingNames = existsSync(assetDir) ? readdirSync(assetDir) : []
    const assets = planAssets(fetched.attachments, existingNames)
    const version = priorVersion + 1
    result.assets = assets.map((a) => ({
      id: a.id, path: a.path, type: a.type, original_name: a.original_name, size: a.size, sha256: a.sha256,
    }))
    result.version = version

    if (dryRun) {
      result.ok = true
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
      process.exit(0)
    }

    mkdirSync(join(usRoot, '01-source'), { recursive: true })
    writeFileSync(snapshotPath, fetched.body, 'utf8')
    result.written.push(snapshotRel)
    if (assets.length > 0) {
      mkdirSync(assetDir, { recursive: true })
      for (const a of assets) {
        writeFileSync(join(usRoot, a.path), a.bytes)
        result.written.push(a.path)
      }
    }
    const skeleton = buildSkeleton({ fetched, assets, version, snapshotRel, fetchedAt: result.fetched_at })
    const { doc, preserved } = mergePriorJudgment(skeleton, priorDoc)
    result.preserved_judgment = preserved
    writeFileSync(art10Path, dumpYaml(doc), 'utf8')
    result.written.push('01-source/source-package.yaml')
    result.ok = true
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    process.exit(0)
  } catch (error) {
    result.errors.push(error.message ?? String(error))
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    process.exit(1)
  }
}

if (fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    process.stderr.write(`${error.name}: ${error.message}\n`)
    process.exit(2)
  })
}
