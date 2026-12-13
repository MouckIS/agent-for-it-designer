#!/usr/bin/env node
/**
 * US 获取器：按 US 编号取回原文与附件，固化只读快照，产出 ART-10 的确定性骨架。
 *
 * 为什么这一步是代码而不是 Agent：
 *   「取回 + 落盘 + 算哈希 + 分配编号」没有任何判断成分 —— 它是 IO，不是推理。
 *   让模型做这件事的代价是：同一个 US 两次运行可能得到不同的 asset 编号、
 *   不同的 fetched_at 语义、甚至漏下载某个附件，而 C14 只能事后发现「文件不存在」。
 *   交给代码后，这一步变成幂等的：同样的输入必然得到同样的快照与同样的哈希。
 *
 * 代码**不做**这些（它们需要判断，留给 A1 子代理）：
 *   - 读图（多模态）、text/description 分离、backend_signals 提取
 *   - 内容块划分与前后端归属（scope）
 *   - 缺口登记
 * 本脚本产出的 ART-10 因此是**未完成态**：blocks[] 为空、assets[] 缺 parse_status，
 * C13/C14 会判 FAIL，直到 A1 补齐判断字段。这是设计意图 —— 半成品必须显性地是半成品。
 *
 * 用法：
 *   node .cac/lib/fetch.mjs --us US-2026-001
 *   node .cac/lib/fetch.mjs --us US-2026-001 --source examples/US-2026-001.md
 *   node .cac/lib/fetch.mjs --us US-2026-001 --source https://platform/us/1 --force
 *
 * 输出 FETCH_SCHEMA（JSON）。退出码：0 = 取回成功；1 = 取回失败；2 = 参数或配置错误。
 *
 * 纪律：
 *   - 快照只读：已存在且内容不同 → 拒绝覆盖，必须 --force 且版本 +1
 *   - 不猜：取不到就报错，不生成空快照冒充成功
 *   - 幂等：同一份内容重复运行不产生新版本
 */

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync, readdirSync } from 'node:fs'
import { extname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { contentHashOf, fileHash, readYaml } from './artifacts.mjs'
import { dump as dumpYaml } from './yaml.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))

/** 图片扩展名：只有这些会被 A1 用多模态读。 */
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg'])

/** 其余按文档处理：C14 不对它们做 parse_status 检查。 */
const DOC_EXT = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.zip'])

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

const HELP = `US 获取器（确定性）

  --us <US-ID>        必填，如 US-2026-001
  --root <dir>        产物根，默认 docs/awf
  --config <path>     配置根，默认 .cac/cac-config.yaml
  --source <svc>      覆盖配置里的取数源：本地文件路径或 http(s) URL
  --force             快照已存在且内容不同时强制覆盖（版本 +1）
  --dry-run           只取数并报告，不写任何文件
  --help              显示本帮助

取数源优先级：--source > 配置根 fetch.source > 错误
`

// ── 1. 取数源（provider）─────────────────────────────────────────────────────

/**
 * 本地文件源：一个 .md 文件就是 US 全文。
 * 附件按约定放在同名目录下（`US-2026-001.md` → `US-2026-001/`），该目录内的文件全部作为附件。
 */
function fetchFromFile(filePath, { usId }) {
  const abs = isAbsolute(filePath) ? filePath : resolve(process.cwd(), filePath)
  if (!existsSync(abs)) throw new FetchError(`取数源不存在：${abs}`)
  if (!statSync(abs).isFile()) throw new FetchError(`取数源不是文件：${abs}`)

  const body = readFileSync(abs, 'utf8')
  if (body.trim() === '') throw new FetchError(`取数源为空：${abs}（空快照不得当作取回成功）`)

  const attachments = []
  // 附件目录：与 US 文件同名的目录（去掉扩展名）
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

/**
 * HTTP 源：约定端点返回 JSON
 *   { body: "<markdown>", attachments: [{name, url}], external_refs: [{url, title}] }
 * 附件按 url 逐个下载；任何一个下载失败都是取回失败（不静默跳过）。
 */
async function fetchFromHttp(url, { timeoutMs }) {
  const withTimeout = async (u) => {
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
    res = await withTimeout(url)
  } catch (error) {
    throw new FetchError(`取数源不可达：${url}（${error.message}）`)
  }
  if (!res.ok) throw new FetchError(`取数源返回 ${res.status}：${url}`)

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
      r = await withTimeout(assetUrl)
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

// ── 2. 确定性映射：文件名 → 资产条目 ─────────────────────────────────────────

/** 文件名安全化：去路径分隔符与控制字符，保留可读原名。 */
function safeName(name) {
  return String(name)
    .replace(/[/\\]/g, '_')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 180)
}

/** 扩展名 → 资产类型。只有 image 会进多模态识读。 */
function typeOf(name) {
  const ext = extname(name).toLowerCase()
  if (IMAGE_EXT.has(ext)) return 'image'
  if (DOC_EXT.has(ext)) return 'document'
  return 'other'
}

/**
 * 分配资产 ID 与落盘文件名。
 * 顺序按原文件名排序 —— 只要输入集合相同，编号必然相同（幂等，可复算）。
 * 重名时追加 -2 / -3，不覆盖已有文件。
 */
function planAssets(attachments, existingNames) {
  const taken = new Set(existingNames)
  const sorted = [...attachments].sort((a, b) => a.name.localeCompare(b.name))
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

// ── 3. 骨架生成 ─────────────────────────────────────────────────────────────

/**
 * ART-10 的确定性部分。
 *
 * 只写「不需要判断就能得出」的字段：
 *   source{}（url / 时间 / 快照哈希）   —— 事实
 *   assets[]（id / path / type / size / sha256） —— 事实
 *   blocks[] / excluded[] / gaps[] 留空 —— 判断由 A1 做
 *   assets[].parse_status / text / description 不写 —— 判不出来就别编
 */
function buildSkeleton({ usId, fetched, assets, baselineId, version, snapshotRel, fetchedAt }) {
  const doc = {
    artifact: {
      id: 'ART-10',
      bundle_id: 'A1-001',
      type: 'source-package',
      version,
    },
    baseline_id: baselineId,
    source: {
      source_url: fetched.sourceUrl,
      fetched_at: fetchedAt,
      content_hash: `sha256:${fileHash(Buffer.from(fetched.body, 'utf8')).replace('sha256:', '')}`,
      snapshot: snapshotRel,
      provider: fetched.provider,
    },
    blocks: [],
    excluded: [],
    assets: assets.map((a) => ({
      id: a.id,
      path: a.path,
      type: a.type,
      original_name: a.original_name,
      size: a.size,
      sha256: a.sha256,
    })),
    external_refs: fetched.externalRefs,
    gaps: [],
    /** 显式标记：本文件尚未被 A1 完成。A1 补齐判断字段后必须删除本字段。 */
    pending_agent_completion: [
      'blocks[] 内容块与 scope 归属',
      'excluded[] 剔除理由',
      'assets[].parse_status / text / description / confidence（仅 image）',
      'assets[].backend_signals / related_blocks',
      'gaps[] 缺口登记',
    ],
  }
  doc.artifact.content_hash = contentHashOf(doc)
  return doc
}

/** 保留 A1 已写的判断字段（重跑时不让脚本抹掉人工/代理成果）。 */
function mergePriorJudgment(skeleton, prior) {
  if (!prior) return { doc: skeleton, preserved: [] }
  const preserved = []
  const priorAssets = new Map((Array.isArray(prior.assets) ? prior.assets : []).map((a) => [a.id, a]))

  // 资产集合变了就不复用逐个资产的判断（编号可能已改指），但块与缺口仍保留
  for (const asset of skeleton.assets) {
    const before = priorAssets.get(asset.id)
    if (!before) continue
    for (const field of ['kind', 'parse_status', 'text', 'description', 'confidence', 'missing_parts', 'gap_ids', 'backend_signals', 'related_blocks']) {
      if (before[field] !== undefined) {
        asset[field] = before[field]
        preserved.push(`${asset.id}.${field}`)
      }
    }
  }
  for (const field of ['blocks', 'excluded', 'gaps']) {
    if (Array.isArray(prior[field]) && prior[field].length > 0) {
      skeleton[field] = prior[field]
      preserved.push(field)
    }
  }
  // 判断字段都补回来了，就不再是待完成态
  if (skeleton.blocks.length > 0 && skeleton.assets.every((a) => a.type !== 'image' || a.parse_status)) {
    delete skeleton.pending_agent_completion
  }
  skeleton.artifact.content_hash = contentHashOf(skeleton)
  return { doc: skeleton, preserved }
}

// ── 4. 主流程 ───────────────────────────────────────────────────────────────

async function main() {
  const argv = process.argv.slice(2)
  const args = parseArgs(argv)

  if (args.help || argv.length === 0) {
    process.stdout.write(HELP)
    process.exit(0)
  }

  const usId = typeof args.us === 'string' ? args.us.trim() : ''
  if (!usId) {
    process.stderr.write('缺少 --us <US-ID>\n')
    process.exit(2)
  }
  if (!/^[A-Za-z0-9._-]+$/.test(usId)) {
    process.stderr.write(`US 编号含非法字符：${usId}\n`)
    process.exit(2)
  }

  const root = typeof args.root === 'string' ? args.root : 'docs/awf'
  const configPath = typeof args.config === 'string' ? args.config : join(HERE, '..', 'cac-config.yaml')
  const usRoot = join(root, usId)

  // 配置根：取数源与超时都登记在那里，不在本脚本写死
  let config = null
  try {
    config = existsSync(configPath) ? readYaml(configPath) : null
  } catch (error) {
    process.stderr.write(`配置根不可解析：${configPath}（${error.message}）\n`)
    process.exit(2)
  }
  const fetchCfg = (config && typeof config === 'object' && config.fetch) || {}
  const timeoutMs = Number.isInteger(fetchCfg.timeout_ms) ? fetchCfg.timeout_ms : 30000

  const sourceArg = typeof args.source === 'string' ? args.source : null
  const configured = typeof fetchCfg.source === 'string' ? fetchCfg.source.replace(/\{us_id\}/g, usId) : null
  const source = sourceArg ?? configured
  if (!source) {
    process.stderr.write(
      `没有可用的取数源。给出 --source，或在 ${configPath} 的 fetch.source 登记（支持 {us_id} 占位）。\n`,
    )
    process.exit(2)
  }

  // 基线：ART-01 必须已由人登记，否则骨架没有 baseline_id
  const baselinePath = join(usRoot, '00-workflow', 'analysis-baseline.yaml')
  const baseline = existsSync(baselinePath) ? readYaml(baselinePath) : null
  const baselineId = baseline && typeof baseline.baseline_id === 'string' ? baseline.baseline_id : null
  if (!baselineId) {
    process.stderr.write(
      `缺基线 ${baselinePath}（或其 baseline_id）：请先运行 cac-start 登记人工基线。A0 不猜基线。\n`,
    )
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
    // ── 取数 ──
    const fetched = /^https?:\/\//i.test(source)
      ? await fetchFromHttp(source, { timeoutMs })
      : fetchFromFile(source, { usId })

    const bodyHash = fileHash(Buffer.from(fetched.body, 'utf8'))
    result.provider = fetched.provider
    result.source_url = fetched.sourceUrl
    result.content_hash = bodyHash
    result.assets_total = fetched.attachments.length

    // ── 快照只读检查：已存在且内容不同 → 必须 --force ──
    let priorVersion = 0
    if (existsSync(art10Path)) {
      const prior = readYaml(art10Path)
      if (prior && prior.artifact && Number.isInteger(prior.artifact.version)) priorVersion = prior.artifact.version
    }
    const existingSnapshot = existsSync(snapshotPath) ? readFileSync(snapshotPath) : null
    const existingHash = existingSnapshot ? fileHash(existingSnapshot) : null
    if (existingHash && existingHash === bodyHash && priorVersion > 0 && !force) {
      // 内容没变：不产生新版本，也不算失败
      result.ok = true
      result.unchanged = true
      result.version = priorVersion
      result.assets = (readYaml(art10Path)?.assets ?? []).map((a) => ({
        id: a.id, path: a.path, original_name: a.original_name, type: a.type, size: a.size,
      }))
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
      process.exit(0)
    }
    if (existingSnapshot && existingHash !== bodyHash && !force) {
      throw new FetchError(
        `快照已存在且内容不同（现有 ${existingHash}，新 ${bodyHash}）：快照只读，` +
          '若要重新获取必须显式加 --force，它会生成新版本而不是原地覆盖',
      )
    }

    const existingNames = existsSync(assetDir) ? readdirSync(assetDir) : []
    const assets = planAssets(fetched.attachments, existingNames)
    const version = priorVersion + 1

    result.assets = assets.map((a) => ({
      id: a.id, path: a.path, original_name: a.original_name, type: a.type, size: a.size, sha256: a.sha256,
    }))
    result.version = version

    if (dryRun) {
      result.ok = true
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
      process.exit(0)
    }

    // ── 落盘：快照 ──
    mkdirSync(join(usRoot, '01-source'), { recursive: true })
    writeFileSync(snapshotPath, fetched.body, 'utf8')
    result.written.push(snapshotRel)

    // ── 落盘：附件 ──
    if (assets.length > 0) {
      mkdirSync(assetDir, { recursive: true })
      for (const a of assets) {
        writeFileSync(join(usRoot, a.path), a.bytes)
        result.written.push(a.path)
      }
    }

    // ── 落盘：ART-10 骨架（保留 A1 已有判断）──
    const priors = existsSync(art10Path) ? readYaml(art10Path) : null
    const skeleton = buildSkeleton({
      usId,
      fetched,
      assets,
      baselineId,
      version,
      snapshotRel,
      fetchedAt: result.fetched_at,
    })
    const { doc, preserved } = mergePriorJudgment(skeleton, priors)
    result.preserved_judgment = preserved
    writeFileSync(art10Path, dumpYaml(doc), 'utf8')
    result.written.push('01-source/source-package.yaml')

    result.ok = true
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    process.exit(0)
  } catch (error) {
    result.errors.push(error.message)
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    process.exit(1)
  }
}

main()
