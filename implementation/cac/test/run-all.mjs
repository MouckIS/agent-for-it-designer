#!/usr/bin/env node
/**
 * 跑全部自测。
 *
 *   node .cac/test/run-all.mjs
 *
 * 退出码：0 = 全通过；1 = 有失败。
 */

import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

const SUITES = [
  { name: 'adapter', file: 'adapter.test.mjs', what: 'C01–C20 正负例、状态迁移、门禁纪律' },
  { name: 'fetch', file: 'fetch.test.mjs', what: 'US 取数器：幂等、快照只读、不猜、保留判断' },
  { name: 'e2e', file: 'e2e.test.mjs', what: '读盘链路、规范化哈希、ART-43 机械写入' },
  { name: 'workflow', file: 'workflow.test.mjs', what: '编排约束静态断言（双 Workflow、交接与返工边界）' },
  { name: 'structure', file: 'structure.test.mjs', what: '资产齐全性、唯一事实源、职责边界' },
]

let totalPassed = 0
let totalFailed = 0
const failedSuites = []

for (const suite of SUITES) {
  process.stdout.write(`\n━━ ${suite.name} —— ${suite.what}\n`)
  try {
    const out = execFileSync('node', [join(here, suite.file)], { encoding: 'utf8' })
    process.stdout.write(out)
    const m = /(\d+) 通过 \/ (\d+) 失败/.exec(out)
    if (m) {
      totalPassed += Number(m[1])
      totalFailed += Number(m[2])
    }
  } catch (error) {
    const out = `${error.stdout ?? ''}${error.stderr ?? ''}`
    process.stdout.write(out)
    const m = /(\d+) 通过 \/ (\d+) 失败/.exec(out)
    if (m) {
      totalPassed += Number(m[1])
      totalFailed += Number(m[2])
    } else {
      totalFailed += 1
    }
    failedSuites.push(suite.name)
  }
}

process.stdout.write(`\n${'═'.repeat(60)}\n`)
process.stdout.write(`合计：${totalPassed} 通过 / ${totalFailed} 失败\n`)
if (failedSuites.length > 0) {
  process.stdout.write(`失败套件：${failedSuites.join(', ')}\n`)
  process.exit(1)
}
process.stdout.write('全部自测通过\n')
