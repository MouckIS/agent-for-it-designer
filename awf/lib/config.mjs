/**
 * 配置根读取：路径与默认值的唯一事实源是 awf/awf-config.yaml。
 * 缺文件不是降级，是缺陷；缺键时逐键回落到内建默认值，不整体回落。
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parse as parseYaml } from './yaml.mjs'
import { DEFAULT_BUDGETS, DISPATCH_BUDGET, LIMITS } from './constants.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

export const DEFAULT_CONFIG_PATH = join(HERE, '..', 'awf-config.yaml')

export class ConfigError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ConfigError'
  }
}

export function loadConfig(configPath = null) {
  const path = configPath ? resolve(process.cwd(), configPath) : DEFAULT_CONFIG_PATH
  if (!existsSync(path)) throw new ConfigError(`配置根不存在：${path}`)
  let doc
  try {
    doc = parseYaml(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new ConfigError(`配置根不可解析：${path}（${error.message}）`)
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new ConfigError(`配置根不是对象：${path}`)
  if (doc.kind && doc.kind !== 'awf-config') throw new ConfigError(`配置根 kind 必须是 awf-config（当前 ${doc.kind}）`)
  return { config: doc, path }
}

export function getIn(obj, path, fallback = undefined) {
  let cur = obj
  for (const key of String(path).split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return fallback
    cur = cur[key]
    if (cur === undefined) return fallback
  }
  return cur
}

export function budgetsOf(config) {
  const d = config?.budgets ?? {}
  const dispatch = d.dispatch ?? {}
  return {
    ...DEFAULT_BUDGETS,
    ...d,
    a1_images_max: d.a1_images_max ?? DEFAULT_BUDGETS.a1_images_max,
    dispatch: {
      per_us: dispatch.per_us ?? DISPATCH_BUDGET.per_us,
      per_stage: { ...DISPATCH_BUDGET.per_stage, ...(dispatch.per_stage ?? {}) },
    },
  }
}

export function limitsOf(config) {
  const l = config?.limits ?? {}
  return {
    wf2_rework_round: l.wf2_rework_round ?? LIMITS.wf2_rework_round,
    g1_rejection: l.g1_rejection ?? LIMITS.g1_rejection,
    g2_rejection: l.g2_rejection ?? LIMITS.g2_rejection,
    g3_rejection: l.g3_rejection ?? LIMITS.g3_rejection,
    agent_null_retry: l.agent_null_retry ?? LIMITS.agent_null_retry,
  }
}

export function acceptanceOf(config) {
  const a = config?.acceptance ?? {}
  return {
    levels: a.levels ?? ['单元', '集成', '契约'],
    assertion_kinds: a.assertion_kinds ?? ['异常', '返回值', '数据', '调用次数', '日志', 'HTTP状态'],
    automatable_required_fields: a.automatable_required_fields ?? ['test_hint'],
    id_pattern: a.id_pattern ?? 'AC-\\d{3}',
    min_assertions_per_ac: a.min_assertions_per_ac ?? 1,
  }
}
