#!/usr/bin/env node
/**
 * 外部平台 CLI 占位入口（§3.11）。
 *
 * 入口：node awf/lib/ext.mjs <能力> <动作> [--us <id>] [--input <json>]
 *
 * 能力（由配置根 external_platforms 登记）：
 *   kg        知识图谱/数据血缘     kg query --subject <节点>
 *   runtime   运行时证据            runtime query --target <文件:行/表:字段>
 *   registry  契约登记中心          registry snapshot --us <id>
 *   observe   外部 actor 观测       observe --since <日期>
 *   platform  调度/集成平台         platform list --type <任务/作业>
 *
 * 当前所有外部平台均为占位（command: null）。占位实现返回「能力不可用」的结构化失败原因，
 * 调用方按 §3.1 的降级策略继续，不得默认通过，也不得用模型猜测替代平台事实。
 * 成功返回 JSON：{ok:true, available:true, capability, action, result}
 * 不可用返回 JSON：{ok:false, available:false, capability, action, error, fallback}（退出码 1）
 */

import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadConfig } from './config.mjs'

const ALIASES = {
  kg: 'kg',
  knowledge_graph: 'kg',
  'knowledge-graph': 'kg',
  runtime: 'runtime',
  registry: 'registry',
  contract_registry: 'registry',
  observe: 'observe',
  platform: 'platform',
  scheduler: 'platform',
  integration: 'platform',
}

function parseArgs(argv) {
  const opts = {}
  const positional = []
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (!token.startsWith('--')) {
      positional.push(token)
      continue
    }
    const key = token.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) opts[key] = true
    else {
      opts[key] = next
      i += 1
    }
  }
  return { opts, positional }
}

const HELP = `外部平台 CLI 占位（§3.11）

  node awf/lib/ext.mjs <kg|runtime|registry|observe|platform> <动作> [--us <US-ID>] [--input '<json>'] [--config <path>]
  node awf/lib/ext.mjs --list
`

export function invokeExt({ capability, action, usId = null, input = {}, configPath = null } = {}) {
  const { config } = loadConfig(configPath)
  const platforms = config.external_platforms && typeof config.external_platforms === 'object' ? config.external_platforms : {}
  const canonical = ALIASES[capability] ?? capability
  const entry = platforms[canonical] ?? platforms[capability]
  const base = {
    ok: false,
    available: false,
    capability: canonical,
    action: action ?? null,
    us_id: usId,
    input,
    result: null,
    error: null,
    fallback: null,
    at: new Date().toISOString(),
  }
  if (!entry || typeof entry !== 'object') {
    return { exitCode: 1, output: { ...base, error: `未登记的外部平台能力：${capability}（配置根 external_platforms）` } }
  }
  const fallback = entry.fallback ?? null
  if (!entry.command || entry.status === '占位' || entry.placeholder === true) {
    return {
      exitCode: 1,
      output: {
        ...base,
        fallback,
        error: `能力不可用：外部平台「${canonical}」当前为 CLI 占位，尚未实现（${entry.capability ?? entry.name ?? canonical}）`,
      },
    }
  }
  try {
    const payload = JSON.stringify({ capability: canonical, action, us_id: usId, input })
    const raw = execFileSync('bash', ['-lc', String(entry.command)], {
      encoding: 'utf8',
      input: payload,
      timeout: Number.isFinite(Number(entry.timeout_ms)) ? Number(entry.timeout_ms) : 30000,
      env: { ...process.env, AWF_CAPABILITY: canonical, AWF_ACTION: action ?? '', AWF_US: usId ?? '', AWF_INPUT: JSON.stringify(input) },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let parsed = null
    try { parsed = JSON.parse(raw) } catch { parsed = { text: raw } }
    return { exitCode: 0, output: { ...base, ok: true, available: true, result: parsed } }
  } catch (error) {
    return {
      exitCode: 1,
      output: {
        ...base,
        fallback,
        error: `外部平台「${canonical}」调用失败：${error.stderr?.toString?.().trim() || error.message}`,
      },
    }
  }
}

function main() {
  const argv = process.argv.slice(2)
  const { opts, positional } = parseArgs(argv)
  if (opts.help || argv.length === 0) {
    process.stdout.write(HELP)
    process.exit(0)
  }
  const configPath = typeof opts.config === 'string' ? opts.config : null
  if (opts.list) {
    try {
      const { config } = loadConfig(configPath)
      const out = Object.entries(config.external_platforms ?? {}).map(([name, v]) => ({
        name,
        capability: v?.capability ?? name,
        status: v?.command ? 'configured' : '占位',
        fallback: v?.fallback ?? null,
      }))
      process.stdout.write(`${JSON.stringify({ ok: true, platforms: out }, null, 2)}\n`)
      process.exit(0)
    } catch (error) {
      process.stderr.write(`${error.name}: ${error.message}\n`)
      process.exit(2)
    }
  }
  const [capability, action] = positional
  if (!capability) {
    process.stderr.write('缺少 <能力>：kg | runtime | registry | observe | platform\n')
    process.exit(2)
  }
  let input = {}
  if (typeof opts.input === 'string') {
    try {
      input = JSON.parse(opts.input)
    } catch (error) {
      process.stderr.write(`--input 不是合法 JSON：${error.message}\n`)
      process.exit(2)
    }
  }
  let run
  try {
    run = invokeExt({ capability, action, usId: typeof opts.us === 'string' ? opts.us : null, input, configPath })
  } catch (error) {
    process.stderr.write(`${error.name}: ${error.message}\n`)
    process.exit(2)
  }
  process.stdout.write(`${JSON.stringify(run.output, null, 2)}\n`)
  process.exit(run.exitCode)
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? '')) main()
