#!/usr/bin/env node
/**
 * 增量重跑分类（§13.6 / §13.7）：基于字段级 diff 与配置根 change_classes 机械判定变化类别。
 * 不做业务语义猜测；无法机械分类时要求先读 git diff 与字段摘要后交人确认。
 *
 * 用法：
 *   node awf/lib/changes.mjs --us US-2026-001 --artifact ART-20 --before old.yaml --after new.yaml [--config ...]
 * 输出 JSON：{change_type, rerun_from, gates, semantic, rebaseline, render_only, changed_fields}
 */

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from './config.mjs'
import { readYaml, diffArtifacts } from './artifacts.mjs'
import { CHANGE_CLASSES } from './constants.mjs'

const pad = (v) => v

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

/**
 * 判定变化类别。ART-10/20/30/40/50 的字段级差异都按机械规则映射。
 * @returns {{change_type: string|null, rerun_from: string|null, gates: string[], semantic: boolean, rebaseline: boolean, render_only: boolean, changed_fields: any[]}}
 */
export function classifyArtifactChange(before, after, artifactId, config = null) {
  const diff = diffArtifacts(before, after)
  const fields = diff.changedFields
  const classes = config?.change_classes && typeof config.change_classes === 'object' ? config.change_classes : CHANGE_CLASSES
  const top = (f) => String(f).split('.')[0]
  const tops = new Set(fields.map((f) => top(f.path)))
  let changeType = null

  if (fields.length === 0) {
    return { change_type: null, rerun_from: null, gates: [], semantic: false, rebaseline: false, render_only: false, changed_fields: [] }
  }

  if (artifactId === 'ART-10') {
    if (diff.textOnly) changeType = '需求措辞'
    else if (tops.has('blocks') || tops.has('excluded')) changeType = '范围变更'
    else changeType = '原文变更'
  } else if (artifactId === 'ART-20') {
    if (diff.textOnly) changeType = '需求措辞'
    else if (tops.has('acceptance_criteria')) changeType = 'AC变更'
    else if (tops.has('rules')) changeType = '规则变更'
    else if (tops.has('decisions')) changeType = '决策变更'
    else if (tops.has('open_questions') || tops.has('conflicts') || tops.has('scope_errors')) changeType = '规则变更'
    else if (tops.has('baseline_behavior')) changeType = '规则变更'
    else changeType = '规则变更'
  } else if (artifactId === 'ART-30') {
    changeType = diff.textOnly ? '影响措辞' : '触点变更'
  } else if (artifactId === 'ART-40') {
    changeType = '设计变更'
  } else if (artifactId === 'ART-50') {
    changeType = '评审变更'
  } else {
    changeType = '规则变更'
  }

  const cls = classes[changeType] ?? CHANGE_CLASSES[changeType] ?? { rerun_from: null, gates: [], semantic: true, rebaseline: false }
  return {
    change_type: changeType,
    rerun_from: cls.rerun_from ?? null,
    gates: Array.isArray(cls.gates) ? cls.gates : [],
    semantic: cls.semantic !== false,
    rebaseline: cls.rebaseline === true,
    render_only: cls.render_only === true,
    changed_fields: fields.map((f) => ({ path: f.path, kind: f.kind })),
  }
}

/** 代码基线变化是否命中已分析触点（§13.6 代码基线命中 vs 未命中）。 */
export function classifyCodeBaselineChange({ changedFiles = [], impacts = [] } = {}) {
  const files = new Set((Array.isArray(impacts) ? impacts : []).map((i) => i?.target?.file).filter(Boolean))
  const hit = (Array.isArray(changedFiles) ? changedFiles : []).some((f) => files.has(f))
  const type = hit ? '代码基线命中' : '代码基线未命中'
  const cls = CHANGE_CLASSES[type]
  return { change_type: type, hit, rerun_from: cls.rerun_from, gates: cls.gates, semantic: cls.semantic, rebaseline: cls.rebaseline }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || process.argv.length <= 2) {
    process.stdout.write('用法：node awf/lib/changes.mjs --artifact ART-20 --before <file> --after <file> [--config <path>]\n')
    process.exit(0)
  }
  const artifact = typeof args.artifact === 'string' ? args.artifact : ''
  const beforePath = typeof args.before === 'string' ? args.before : ''
  const afterPath = typeof args.after === 'string' ? args.after : ''
  if (!artifact || !beforePath || !afterPath) {
    process.stderr.write('需要 --artifact、--before、--after\n')
    process.exit(2)
  }
  try {
    const config = loadConfig(typeof args.config === 'string' ? args.config : null).config
    const before = readYaml(resolve(process.cwd(), beforePath))
    const after = readYaml(resolve(process.cwd(), afterPath))
    if (!before || !after) {
      process.stderr.write('before/after 文件不存在或为空\n')
      process.exit(2)
    }
    const out = classifyArtifactChange(before, after, artifact, config)
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
    process.exit(0)
  } catch (error) {
    process.stderr.write(`${error.name ?? 'Error'}: ${error.message}\n`)
    process.exit(2)
  }
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) main()
