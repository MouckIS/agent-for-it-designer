#!/usr/bin/env node
/**
 * Preflight（§2.9 PREFLIGHT_SCHEMA）：检查开始 A1 前的环境基线、工作树、知识层。
 * 缺失即停止，不猜测补齐。
 *
 * 用法：node awf/lib/preflight.mjs --us US-2026-001 [--root docs/awf] [--config awf/awf-config.yaml]
 * 退出码：0 ready；1 未就绪；2 输入/配置错误。
 */

import { existsSync, statSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from './config.mjs'
import { loadUs } from './checks.mjs'
import { checkBaselineValidity } from './baseline-validate.mjs'
import { asObject, isNonEmptyString } from './util.mjs'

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

const REQUIRED_SECTIONS = [
  'paths', 'fetch', 'branch', 'external_platforms', 'defaults', 'change_tier', 'budgets',
  'evidence', 'limits', 'termination', 'gate_sla', 'change_classes', 'artifact_header',
  'spec_doc_required_fields', 'biz_impact', 'contract_registry', 'acceptance', 'project_skills', 'baseline',
]

export function runPreflight({ usId, root = 'docs/awf', configPath = null } = {}) {
  const checks = []
  const failures = []
  const add = (id, passed, detail = '') => {
    checks.push({ id, passed, detail })
    if (!passed) failures.push(`${id}: ${detail}`)
  }
  let config = null
  let configOk = false
  try {
    config = loadConfig(configPath).config
    configOk = true
    const missing = REQUIRED_SECTIONS.filter((s) => config[s] === undefined)
    add('CONFIG', missing.length === 0, missing.length ? `配置根缺段：${missing.join(', ')}` : '配置根可解析且必备段齐全')
  } catch (error) {
    add('CONFIG', false, error.message)
  }

  const usRoot = join(root, usId)
  const loaded = loadUs(usRoot)
  const manifest = asObject(loaded.art['ART-00'])
  const state = manifest.status ?? '未创建'
  add('ART-00', Boolean(loaded.art['ART-00']), loaded.art['ART-00'] ? `状态 ${state}` : `${usRoot}/00-workflow/workflow-manifest.yaml 不存在`)

  const env = asObject(manifest.environment_baseline)
  add('ENV-BASELINE', Object.keys(env).length > 0, Object.keys(env).length ? 'environment_baseline 已登记' : 'environment_baseline 未登记')

  let validity = { valid: false, failures: ['ART-00 缺失'] }
  if (loaded.art['ART-00']) {
    validity = checkBaselineValidity(loaded.art, {
      specDocRequiredFields: config?.spec_doc_required_fields,
      changeTier: manifest.change_tier,
    })
  }
  add('BASELINE-VALID', validity.valid, validity.valid ? '工作树/图谱/资料/证据基线有效' : validity.failures.join('；'))

  const layers = asObject(env.knowledge_layers)
  const l0 = asObject(layers.l0)
  const l1 = asObject(layers.l1)
  const layerOk = (layer) => {
    if (!isNonEmptyString(layer?.path)) return '未登记 path'
    const p = layer.path.split('#')[0]
    const abs = isAbsolute(p) ? p : resolve(process.cwd(), p)
    if (!existsSync(abs)) return `文件不存在：${p}`
    try {
      if (!statSync(abs).isFile() || statSync(abs).size === 0) return `文件为空：${p}`
    } catch { return `不可读：${p}` }
    return null
  }
  const l0Err = layerOk(l0)
  const l1Err = layerOk(l1)
  add('KNOWLEDGE-L0', !l0Err, l0Err ?? 'L0 平台架构知识已登记')
  add('KNOWLEDGE-L1', !l1Err, l1Err ?? 'L1 子产品边界知识已登记')

  const rt = asObject(env.runtime_channels)
  add('RUNTIME', Object.keys(rt).length > 0, Object.keys(rt).length ? '运行时通道已登记' : 'runtime_channels 未登记（不得即席探测）')

  const ready = checks.every((c) => c.passed)
  return {
    ready,
    us_id: usId,
    state,
    checks,
    failures,
    change_tier: manifest.change_tier ?? null,
    worktree: asObject(manifest.code_baseline).worktree ?? asObject(env.worktree).path ?? null,
    modules: env.modules ?? [],
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || process.argv.length <= 2) {
    process.stdout.write('用法：node awf/lib/preflight.mjs --us <US-ID> [--root docs/awf] [--config awf/awf-config.yaml]\n')
    process.exit(0)
  }
  const usId = typeof args.us === 'string' ? args.us.trim() : ''
  if (!usId) {
    process.stderr.write('缺少 --us <US-ID>\n')
    process.exit(2)
  }
  try {
    const out = runPreflight({ usId, root: typeof args.root === 'string' ? args.root : 'docs/awf', configPath: typeof args.config === 'string' ? args.config : null })
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
    process.exit(out.ready ? 0 : 1)
  } catch (error) {
    process.stderr.write(`${error.name ?? 'Error'}: ${error.message}\n`)
    process.exit(2)
  }
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) main()
