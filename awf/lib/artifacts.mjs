/**
 * 产物读写、规范化哈希与字段级 diff。
 *
 * 事实源是 YAML；Markdown 是按需渲染视图，不是版本化产物，不参与判定。
 * 版本纪律：新版本 = 旧版本 + 1；旧版本历史保留在 Git。
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { parse as parseYaml, dump as dumpYaml } from './yaml.mjs'
import { TEXT_ONLY_FIELDS } from './constants.mjs'

export class ArtifactError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ArtifactError'
  }
}

/** 稳定序列化：键排序、数组保序。 */
export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) continue
      out[key] = canonicalize(value[key])
    }
    return out
  }
  return value
}

/** 文件字节哈希（sha256:...）。 */
export function fileHash(buffer) {
  return `sha256:${createHash('sha256').update(buffer).digest('hex')}`
}

/** 规范化内容哈希：去掉 artifact.content_hash 与顶层 content_hash 后的 canonical YAML。 */
export function contentHashOf(doc) {
  if (!doc || typeof doc !== 'object') throw new ArtifactError('事实源必须是对象')
  const clone = structuredClone(doc)
  if (clone.artifact && typeof clone.artifact === 'object') delete clone.artifact.content_hash
  delete clone.content_hash
  return `sha256:${createHash('sha256').update(dumpYaml(canonicalize(clone)), 'utf8').digest('hex')}`
}

export function readYaml(path) {
  if (!existsSync(path)) return null
  const text = readFileSync(path, 'utf8')
  try {
    return parseYaml(text)
  } catch (error) {
    throw new ArtifactError(`${path} 不是可解析的 YAML：${error.message}`)
  }
}

export function writeYamlFile(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, dumpYaml(value), 'utf8')
}

export function listYamlFiles(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.yml'))
    .sort()
    .map((name) => join(dir, name))
}

export function existsNonEmpty(path) {
  try {
    const st = statSync(path)
    return st.isDirectory() ? readdirSync(path).length > 0 : st.size > 0
  } catch {
    return false
  }
}

/** 字段级 diff，用于判定「仅措辞」。 */
export function diffArtifacts(before, after) {
  const changed = []
  const walk = (a, b, path) => {
    const aObj = a && typeof a === 'object'
    const bObj = b && typeof b === 'object'
    if (aObj && bObj) {
      if (Array.isArray(a) !== Array.isArray(b)) {
        changed.push({ path, kind: 'type', before: a, after: b })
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
  const onlyText = changed.every((c) => TEXT_ONLY_FIELDS.includes(lastKey(c.path)))
  return {
    changedFields: changed,
    textOnly: changed.length > 0 && onlyText,
    structural: changed.some((c) => !TEXT_ONLY_FIELDS.includes(lastKey(c.path))),
  }
}

/** 引用字符串规范化：`A2-001:v2` → {bundle, version}。 */
export function parseRef(ref) {
  if (typeof ref !== 'string') return null
  const m = /^([A-Za-z]+-\d+):v(\d+)$/.exec(ref.trim())
  return m ? { bundle: m[1], version: Number(m[2]) } : null
}

export function prefixToArtifactId(prefix) {
  return { A1: 'ART-10', A2: 'ART-20', A3: 'ART-30', A4: 'ART-40', A5: 'ART-50' }[prefix] ?? null
}
