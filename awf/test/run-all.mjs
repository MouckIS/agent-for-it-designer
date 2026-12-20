#!/usr/bin/env node
/**
 * AWF 自测总入口：按顺序运行全部测试套件，清理临时目录，汇总退出码。
 *
 * 运行：node awf/test/run-all.mjs
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const TMP = join(HERE, '.tmp')

const SUITES = [
  'structure.test.mjs',
  'adapter.test.mjs',
  'fetch.test.mjs',
  'branch.test.mjs',
  'ext.test.mjs',
  'changes.test.mjs',
  'e2e.test.mjs',
  'workflow.test.mjs',
]

function cleanTmp() {
  if (existsSync(TMP)) rmSync(TMP, { recursive: true, force: true })
}

cleanTmp()
const failed = []
for (const suite of SUITES) {
  process.stdout.write(`\n━━━ ${suite} ━━━\n`)
  const r = spawnSync(process.execPath, [join(HERE, suite)], { stdio: 'inherit', cwd: join(HERE, '..', '..') })
  if (r.status !== 0) failed.push({ suite, code: r.status ?? 1 })
}
cleanTmp()

process.stdout.write(`\n━━━ 汇总 ━━━\n`)
if (failed.length === 0) {
  process.stdout.write(`全部 ${SUITES.length} 个套件通过\n`)
  process.exit(0)
}
for (const f of failed) process.stdout.write(`FAIL ${f.suite} (exit ${f.code})\n`)
process.exit(1)
