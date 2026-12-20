import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { createSuite, runCli } from './runner.mjs'
import { prepareUs, US, here } from './fixtures.mjs'
import { readManifest } from '../lib/state.mjs'
import { parse as parseYaml } from '../lib/yaml.mjs'
import { readFileSync } from 'node:fs'

const BRANCH = join(here, '..', 'lib', 'branch.mjs')
const VERIFY = join(here, '..', 'lib', 'verify.mjs')
const suite = createSuite('branch.test')

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function mk(name, opts) {
  const fx = prepareUs(name, opts)
  return { fx, cwd: fx.repoDir }
}

function branchArgs(fx, extra) {
  return [...fx.cliArgs, ...extra]
}

suite.test('轻量：当前分支当前工作树，允许 dirty=true，写回 ART-00 与环境基线', () => {
  const { fx, cwd } = mk('branch-light')
  writeFileSync(join(cwd, 'uncommitted.txt'), 'dirty\n', 'utf8')
  const r = runCli(BRANCH, branchArgs(fx, ['--tier', '轻量', '--action', 'prepare', '--apply']), { cwd })
  assert.equal(r.code, 0, r.stdout)
  assert.equal(r.json.tier, '轻量')
  assert.equal(r.json.dirty, true)
  assert.equal(r.json.worktree, cwd)
  assert.equal(r.json.base_commit, fx.commit)
  assert.equal(r.json.source_branch, 'master')
  assert.equal(r.json.baseline_branch, null)
  const m = readManifest(fx.manifestPath)
  assert.equal(m.code_baseline.tier, '轻量')
  assert.equal(m.code_baseline.dirty, true)
  assert.equal(m.environment_baseline.worktree.path, cwd)
})

suite.test('标准：基于 HEAD 创建 detached 只读分析工作树，源分支不变；--apply 后 C12 仍通过', () => {
  const { fx, cwd } = mk('branch-standard')
  const r = runCli(BRANCH, branchArgs(fx, ['--tier', '标准', '--action', 'prepare', '--apply']), { cwd })
  assert.equal(r.code, 0, r.stdout)
  assert.equal(r.json.tier, '标准')
  assert.equal(r.json.dirty, false)
  assert.equal(r.json.baseline_branch, null)
  assert.ok(r.json.worktree.endsWith(`awf/worktrees/${US}`))
  assert.equal(existsSync(r.json.worktree), true)
  assert.equal(git(['rev-parse', 'HEAD'], r.json.worktree), fx.commit)
  assert.equal(git(['rev-parse', '--abbrev-ref', 'HEAD'], r.json.worktree), 'HEAD', '标准模式工作树为 detached')
  assert.equal(git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd), 'master', '源分支不变')
  assert.equal(git(['worktree', 'list', '--porcelain'], cwd).includes(`worktree ${r.json.worktree}`), true)
  const m = readManifest(fx.manifestPath)
  assert.equal(m.code_baseline.worktree, r.json.worktree)
  assert.equal(m.environment_baseline.worktree.path, r.json.worktree)
  assert.equal(m.environment_baseline.worktree.head_commit, fx.commit)
  const v = runCli(VERIFY, [...fx.cliArgs, '--stage', 'A1'])
  assert.equal(v.code, 0, v.stdout)
  const second = runCli(BRANCH, branchArgs(fx, ['--tier', '标准', '--action', 'prepare']), { cwd })
  assert.equal(second.code, 1)
  assert.ok(second.json.error.includes('reuse'))
})

suite.test('严格：要求干净工作树，创建 awf/<us>/baseline 分支与分析工作树', () => {
  const { fx, cwd } = mk('branch-strict', { changeTier: '严格' })
  const r = runCli(BRANCH, branchArgs(fx, ['--tier', '严格', '--action', 'prepare', '--apply']), { cwd })
  assert.equal(r.code, 0, r.stdout)
  assert.equal(r.json.tier, '严格')
  assert.equal(r.json.baseline_branch, `awf/${US}/baseline`)
  assert.equal(r.json.worktree, join(cwd, 'awf/worktrees', US))
  assert.equal(git(['rev-parse', 'HEAD'], r.json.worktree), fx.commit)
  assert.equal(git(['rev-parse', '--abbrev-ref', 'HEAD'], r.json.worktree), `awf/${US}/baseline`)
  assert.equal(git(['show-ref', '--verify', '--quiet', `refs/heads/awf/${US}/baseline`], cwd), '')
  const v = runCli(VERIFY, [...fx.cliArgs, '--stage', 'A1'])
  assert.equal(v.code, 0, v.stdout)
  assert.equal(runCli(BRANCH, branchArgs(fx, ['--action', 'status']), { cwd }).json.valid, true)
})

suite.test('严格：工作树 dirty 拒绝（exit 1）且不创建分支/工作树、不改 manifest', () => {
  const { fx, cwd } = mk('branch-strict-dirty')
  writeFileSync(join(cwd, 'wip.java'), 'dirty\n', 'utf8')
  const before = readFileSync(fx.manifestPath, 'utf8')
  const r = runCli(BRANCH, branchArgs(fx, ['--tier', '严格', '--action', 'prepare']), { cwd })
  assert.equal(r.code, 1)
  assert.equal(r.json.ok, false)
  assert.ok(r.json.error.includes('严格'))
  assert.ok(Array.isArray(r.json.dirty_files) && r.json.dirty_files.length > 0)
  assert.equal(existsSync(join(cwd, 'awf/worktrees', US)), false)
  assert.equal(git(['branch', '--list', `awf/${US}/baseline`], cwd), '')
  assert.equal(readFileSync(fx.manifestPath, 'utf8'), before)
})

suite.test('status / reuse：HEAD 一致通过；工作树 HEAD 被移动后拒绝', () => {
  const { fx, cwd } = mk('branch-reuse')
  assert.equal(runCli(BRANCH, branchArgs(fx, ['--tier', '轻量', '--action', 'prepare', '--apply']), { cwd }).code, 0)
  const st = runCli(BRANCH, branchArgs(fx, ['--action', 'status']), { cwd })
  assert.equal(st.code, 0, st.stdout)
  assert.equal(st.json.valid, true)
  const re = runCli(BRANCH, branchArgs(fx, ['--action', 'reuse']), { cwd })
  assert.equal(re.code, 0, re.stdout)
  assert.equal(re.json.reused, true)
  // 在分析工作树里做一次本地提交 → HEAD 漂移
  writeFileSync(join(cwd, 'wip2.txt'), 'x\n', 'utf8')
  git(['add', '.'], cwd)
  git(['commit', '-q', '-m', 'drift'], cwd)
  const st2 = runCli(BRANCH, branchArgs(fx, ['--action', 'status']), { cwd })
  assert.equal(st2.code, 1)
  assert.equal(st2.json.valid, false)
  assert.ok(st2.json.failures.some((f) => f.includes('HEAD') || f.includes('未提交')))
  const re2 = runCli(BRANCH, branchArgs(fx, ['--action', 'reuse']), { cwd })
  assert.equal(re2.code, 1)
  assert.ok(re2.json.error.includes('不一致'))
})

suite.test('缺 --us / 非 git 目录 / 缺 ART-00 的错误退出码', () => {
  const { fx } = mk('branch-errors')
  assert.equal(runCli(BRANCH, ['--action', 'status']).code, 2)
  const r = runCli(BRANCH, [...fx.cliArgs, '--action', 'unknown'], { cwd: fx.repoDir })
  assert.equal(r.code, 1)
  assert.equal(r.json.ok, false)
  assert.ok(r.json.error.includes('未知 action'))
  const missing = runCli(BRANCH, ['--us', US, '--root', join(fx.rootDir, 'no-such-root'), '--tier', '轻量', '--action', 'prepare', '--apply'], { cwd: fx.repoDir })
  assert.equal(missing.code, 1)
})

const out = suite.summarize()
if (out.failed > 0) process.exit(1)
