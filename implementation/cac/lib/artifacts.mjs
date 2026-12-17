/**
 * 产物读写与规范化哈希。
 *
 * 双产物纪律：事实源（YAML）记 content_hash —— 本文件去掉 content_hash 字段后的规范化哈希；
 * 渲染件（Markdown）记 source_hash —— 必须等于事实源的 content_hash。
 * C18 只比较三个具名字段，不比较两个文件的字节哈希（合法产物也能通过）。
 *
 * 「规范化」在这里的定义：键按字典序排序、缩进 2 空格、行尾 LF、无注释。
 * 它是确定性的，因此同一份语义内容必然得到同一个哈希，人工重排 YAML 不会让 C18 误报。
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { parse as parseYaml, dump as dumpYaml } from './yaml.mjs'
import { TEXT_ONLY_FIELDS } from './constants.mjs'

/** YAML 事实源的公共头必须包含 artifact.{id,type,version,content_hash}。 */
export class ArtifactError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ArtifactError'
  }
}

/**
 * 稳定序列化：键排序、数组保序（数组顺序是语义的一部分）、字符串原样。
 * 用于算 content_hash 与做字段级 diff（「仅措辞」判定）。
 */
export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {}
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) continue
      out[key] = canonicalize(value[key])
    }
    return out
  }
  return value
}

/**
 * 事实源的 content_hash：**本文件**去掉 content_hash 字段后的规范化哈希。
 *
 * 覆盖范围是整个文档（artifact 公共头 + 全部正文），不是只有公共头 ——
 * 否则手工改正文（规则、触点、文件清单）不会被 C18 抓到，等于哈希形同虚设。
 * 渲染件的 source_hash 必须等于它。
 */
export function contentHashOf(doc) {
  if (!doc || typeof doc !== 'object') throw new ArtifactError('事实源必须是对象')
  const stripped = stripContentHash(doc)
  const text = dumpYaml(canonicalize(stripped))
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`
}

/** 深拷贝并删除 artifact.content_hash（顶层与 artifact 头里都找）。 */
function stripContentHash(doc) {
  const clone = structuredClone(doc)
  if (clone.artifact && typeof clone.artifact === 'object') delete clone.artifact.content_hash
  delete clone.content_hash
  return clone
}

/** 文件字节哈希，用于占位过期判定与门禁哈希链。 */
export function fileHash(buffer) {
  return `sha256:${createHash('sha256').update(buffer).digest('hex')}`
}

/** 读 YAML 产物。文件不存在返回 null（由调用方判缺失，而不是当作「无问题」）。 */
export function readYaml(path) {
  if (!existsSync(path)) return null
  const text = readFileSync(path, 'utf8')
  try {
    return parseYaml(text)
  } catch (error) {
    throw new ArtifactError(`${path} 不是可解析的 YAML：${error.message}`)
  }
}

/** 读 Markdown 渲染件，返回 { text, header }；header 取顶部 ```yaml 块或 --- 段的 artifact 对象。 */
export function readMarkdown(path) {
  if (!existsSync(path)) return null
  const text = readFileSync(path, 'utf8')
  return { text, header: extractArtifactHeader(text), hash: fileHash(readFileSync(path)) }
}

/**
 * 渲染件公共头可以是 ```yaml frontmatter 或 --- 包裹段；两种都认，取到第一个含 artifact 的块。
 * 找不到返回 null —— 由 C18 判 FAIL，不猜。
 */
export function extractArtifactHeader(text) {
  const fenced = /```ya?ml\s*\n([\s\S]*?)\n```/.exec(text)
  const dashed = /^---\s*\n([\s\S]*?)\n---\s*$/m.exec(text)
  for (const candidate of [fenced, dashed]) {
    if (!candidate) continue
    try {
      const parsed = parseYaml(candidate[1])
      if (parsed && typeof parsed === 'object' && parsed.artifact) return parsed.artifact
    } catch {
      // 头解析失败按「无头」处理，交 C18 判 FAIL
    }
  }
  return null
}

/** 目录下全部 .yaml 文件（ART-42 ADR 集用）。 */
export function listYamlFiles(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.yml'))
    .sort()
    .map((name) => join(dir, name))
}

/** 路径存在且非空（C14 的 assets[] 要求）。 */
export function existsNonEmpty(path) {
  try {
    const st = statSync(path)
    return st.isDirectory() ? readdirSync(path).length > 0 : st.size > 0
  } catch {
    return false
  }
}

/**
 * 字段级 diff，用于判定「仅措辞」。
 * 返回 { changedFields, textOnly, structural }。
 * textOnly 为真当且仅当三条标准全部满足：
 *   ① 结构化字段（id/类型/状态/引用/数值）无变化；
 *   ② 覆盖矩阵行数与 ref_id 不变；
 *   ③ diff 只涉及 description / notes / reason 三类自然语言字段。
 * 无法机械判定时 structural 为真，调用方必须转人工，不得由模型「感觉」。
 */
export function diffArtifacts(before, after) {
  const changed = []
  const walk = (a, b, path) => {
    const aObj = a && typeof a === 'object'
    const bObj = b && typeof b === 'object'
    if (aObj && bObj) {
      if (Array.isArray(a) !== Array.isArray(b)) {
        changed.push({ path, kind: 'type' })
        return
      }
      const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])
      for (const key of [...keys].sort()) walk(a?.[key], b?.[key], path ? `${path}.${key}` : key)
      return
    }
    if (a !== b) changed.push({ path, kind: 'value', before: a, after: b })
  }
  walk(canonicalize(before), canonicalize(after), '')

  const lastKey = (p) => p.split('.').pop()
  const onlyText = changed.every((c) => TEXT_ONLY_KEYS.has(lastKey(c.path)))
  return {
    changedFields: changed,
    textOnly: changed.length > 0 && onlyText,
    structural: changed.some((c) => !TEXT_ONLY_KEYS.has(lastKey(c.path))),
  }
}

const TEXT_ONLY_KEYS = new Set(TEXT_ONLY_FIELDS)

/** 引用字符串规范化：`A2-001:v2` → {bundle, version}；非法格式返回 null。 */
export function parseRef(ref) {
  if (typeof ref !== 'string') return null
  const m = /^([A-Za-z]+-\d+):v(\d+)$/.exec(ref.trim())
  return m ? { bundle: m[1], version: Number(m[2]) } : null
}

/** 产物文件里的版本引用可能写成 `A2-001:v2` 或 `A2-001`，两种都接受。 */
export function bundleOf(ref) {
  if (typeof ref !== 'string') return null
  const m = /^([A-Za-z]+-\d+)/.exec(ref.trim())
  return m ? m[1] : null
}


/**
 * 基线冻结用的文件规范化哈希（B0 与 C28 必须共用这一份，§7.4 纪律 2）。
 *
 * - YAML 事实源：去掉 content_hash 后按 canonical YAML 哈希（与 SRC-HASH 同口径）
 * - 其他文件（视图/快照）：按原始字节哈希（渲染器必须确定性，不含当前时间）
 * 文件不存在返回 null，由调用方判 FAIL。
 */
export function freezeHashOfPath(usRoot, inputPath) {
  if (typeof inputPath !== 'string' || inputPath.trim() === '') return null
  const clean = inputPath.split('#')[0]
  const abs = join(usRoot, clean)
  if (!existsSync(abs)) return null
  const buf = readFileSync(abs)
  if (clean.endsWith('.yaml') || clean.endsWith('.yml')) {
    try {
      const doc = parseYaml(buf.toString('utf8'))
      if (doc && typeof doc === 'object' && !Array.isArray(doc) && doc.artifact) return contentHashOf(doc)
    } catch {
      // 解析失败按字节哈希，是否合法由规则判
    }
  }
  return fileHash(buf)
}

/** 审批记录的规范化哈希（门禁哈希链与 ART-05.g1_approval_hash 共用）。 */
export function approvalHashOf(record) {
  return contentHashOf(record ?? {})
}

/** 规范文档集合哈希：按 path 排序后串联 (path + content_hash) 再哈希（§7.3 第 7 项）。 */
export function specSetHashOf(docs) {
  const items = (Array.isArray(docs) ? docs : [])
    .map((d) => ({ path: String(d?.path ?? ''), doc_id: String(d?.doc_id ?? ''), content_hash: String(d?.content_hash ?? '') }))
    .sort((a, b) => a.path.localeCompare(b.path) || a.doc_id.localeCompare(b.doc_id))
  const text = items.map((i) => `${i.path}\t${i.doc_id}\t${i.content_hash}`).join('\n')
  return fileHash(Buffer.from(text, 'utf8'))
}
