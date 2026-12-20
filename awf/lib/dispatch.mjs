#!/usr/bin/env node
/**
 * 派发预算检查与 ART-00.dispatches[] 记录（C29 的写入/检查入口）。
 *
 * 用法：
 *   node awf/lib/dispatch.mjs --us US-2026-001 --root docs/awf --config awf/awf-config.yaml \
 *        --check --stage A3 --role A3 --purpose 产出
 *   ... --record --stage A3 --role A3 --purpose 产出 --instance D1 --result 已产出 \
 *       --round 1 --run-id wf2-run-001 --input-ref A2-001:v1 --write-scope 03-impact/.work/D1.yaml
 *   ... --plan-a3 --requested 7
 *
 * 纪律：只允许 A1–A5 角色；purpose=整合 仅 A3；先查预算再派发；返工/重试也计入单 US 总量。
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { loadConfig, budgetsOf } from './config.mjs'
import { checkDispatchBudget, readManifest, recordDispatch, writeManifest } from './state.mjs'
import { DISPATCH_ROLES } from './constants.mjs'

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

const splitList = (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : [])

/**
 * A3 任务计划：正常 6 实例（D1 + D2 + D3 + D4 + D5 + 整合者）。
 * 请求超过 6 实例（例如测试构造 7 个）时按 §2.11.4 降级为 4 实例：
 *   D1、D2+D3 合并、D4+D5 合并、整合者；并在 degradations[] 留痕。
 */
export function planA3Instances(requested = 6) {
  const n = Number.isFinite(Number(requested)) ? Number(requested) : 6
  if (n > 6) {
    return {
      degraded: true,
      requested: n,
      budget: 6,
      instances: [
        { id: 'D1', merge: ['D1'], shard: '03-impact/.work/D1.yaml' },
        { id: 'D2D3', merge: ['D2', 'D3'], shard: '03-impact/.work/D2D3.yaml' },
        { id: 'D4D5', merge: ['D4', 'D5'], shard: '03-impact/.work/D4D5.yaml' },
        { id: 'integrator', merge: ['integrator'], shard: '03-impact/impact-package.yaml' },
      ],
      count: 4,
      degradation: {
        stage: 'A3',
        type: '实例合并',
        detail: 'A3 实例请求超过预算 6：降级为 4 实例（D2+D3 合并，D4+D5 合并）',
        merged: ['D2', 'D3', 'D4', 'D5'],
        before: n,
        after: 4,
      },
    }
  }
  return {
    degraded: false,
    requested: n,
    budget: 6,
    instances: [
      { id: 'D1', merge: ['D1'], shard: '03-impact/.work/D1.yaml' },
      { id: 'D2', merge: ['D2'], shard: '03-impact/.work/D2.yaml' },
      { id: 'D3', merge: ['D3'], shard: '03-impact/.work/D3.yaml' },
      { id: 'D4', merge: ['D4'], shard: '03-impact/.work/D4.yaml' },
      { id: 'D5', merge: ['D5'], shard: '03-impact/.work/D5.yaml' },
      { id: 'integrator', merge: ['integrator'], shard: '03-impact/impact-package.yaml' },
    ],
    count: 6,
    degradation: null,
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || process.argv.length <= 2) {
    process.stdout.write(
      [
        'AWF 派发预算与记录 CLI',
        '  --us <US-ID> --root <dir> --config <path>',
        '  --check | --record | --plan-a3',
        '  --stage A1..A5 --role A1..A5 --purpose 产出|修订|整合',
        '  --instance <label> --round <n> --run-id <id> --result <已产出|空返回|超时|越界>',
        '  --counted-against <stage_budget|rework_budget>',
        '  --input-ref a,b --write-scope x,y',
        '  --requested <n>   (仅 --plan-a3)',
        '',
      ].join('\n'),
    )
    process.exit(0)
  }
  if (args['plan-a3']) {
    const plan = planA3Instances(args.requested ?? 6)
    process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`)
    process.exit(0)
  }
  const usId = typeof args.us === 'string' ? args.us.trim() : ''
  if (!usId) {
    process.stderr.write('缺少 --us <US-ID>\n')
    process.exit(2)
  }
  const root = typeof args.root === 'string' ? args.root : 'docs/awf'
  let config = null
  try {
    config = loadConfig(typeof args.config === 'string' ? args.config : null).config
  } catch (error) {
    process.stderr.write(`配置根读取失败：${error.message}\n`)
    process.exit(2)
  }
  const manifestPath = join(root, usId, '00-workflow', 'workflow-manifest.yaml')
  if (!existsSync(manifestPath)) {
    process.stderr.write(`缺少 ART-00：${manifestPath}\n`)
    process.exit(2)
  }
  const manifest = readManifest(manifestPath)
  const budgets = budgetsOf(config)
  const spec = {
    stage: typeof args.stage === 'string' ? args.stage : '',
    role: typeof args.role === 'string' ? args.role : '',
    purpose: typeof args.purpose === 'string' ? args.purpose : '产出',
    count: typeof args.count === 'string' ? Number(args.count) : 1,
  }
  try {
    if (args.check || args['plan-a3'] === undefined && !args.record) {
      if (!DISPATCH_ROLES.includes(spec.role)) {
        const out = { allowed: false, reasons: [`role ${spec.role || '(空)'} 不在派发白名单 {A1,A2,A3,A4,A5}`] }
        process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
        process.exit(1)
      }
      const out = checkDispatchBudget(manifest, spec, { budgets })
      process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
      process.exit(out.allowed ? 0 : 1)
    }
    if (args.record) {
      if (!DISPATCH_ROLES.includes(spec.role)) {
        const denied = { allowed: false, reasons: [`role ${spec.role || '(空)'} 不在派发白名单 {A1,A2,A3,A4,A5}`] }
        process.stdout.write(`${JSON.stringify(denied, null, 2)}\n`)
        process.exit(1)
      }
      const item = recordDispatch(manifest, {
        stage: spec.stage || spec.role,
        role: spec.role,
        purpose: spec.purpose,
        instance_label: typeof args.instance === 'string' ? args.instance : 'main',
        round: args.round ? Number(args.round) : 1,
        input_refs: splitList(args['input-ref']),
        write_scope: splitList(args['write-scope']),
        result: typeof args.result === 'string' ? args.result : '已产出',
        counted_against: typeof args['counted-against'] === 'string' ? args['counted-against'] : undefined,
        run_id: typeof args['run-id'] === 'string' ? args['run-id'] : null,
      })
      writeManifest(manifestPath, manifest)
      const budget = checkDispatchBudget(manifest, { ...spec, count: 0 }, { budgets })
      process.stdout.write(`${JSON.stringify({ recorded: true, dispatch: item, budget }, null, 2)}\n`)
      process.exit(0)
    }
    process.stderr.write('需要 --check、--record 或 --plan-a3\n')
    process.exit(2)
  } catch (error) {
    process.stderr.write(`${error.name}: ${error.message}\n`)
    process.exit(2)
  }
}

import { fileURLToPath } from 'node:url'
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main()
