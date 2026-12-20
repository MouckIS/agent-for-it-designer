import { execFileSync } from 'node:child_process'

export function createSuite(name) {
  let passed = 0
  let failed = 0
  const failures = []
  const asyncTests = []
  return {
    test(title, fn) {
      try {
        const out = fn()
        if (out && typeof out.then === 'function') throw new Error('test() 只接受同步函数；异步测试请用 testAsync')
        passed += 1
        process.stdout.write(`  ✓ ${title}\n`)
      } catch (error) {
        failed += 1
        failures.push({ title, error })
        process.stdout.write(`  ✗ ${title}\n    ${String(error.message ?? error).split('\n').slice(0, 8).join('\n    ')}\n`)
      }
    },
    testAsync(title, fn) {
      asyncTests.push({ title, fn })
    },
    async runAsync() {
      for (const { title, fn } of asyncTests) {
        try {
          await fn()
          passed += 1
          process.stdout.write(`  ✓ ${title}\n`)
        } catch (error) {
          failed += 1
          failures.push({ title, error })
          process.stdout.write(`  ✗ ${title}\n    ${String(error.message ?? error).split('\n').slice(0, 8).join('\n    ')}\n`)
        }
      }
    },
    summarize() {
      process.stdout.write(`\n${name}: ${passed} passed, ${failed} failed\n`)
      return { passed, failed, failures }
    },
  }
}

export function runCli(script, args = [], options = {}) {
  try {
    const out = execFileSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
      cwd: options.cwd,
      env: { ...process.env, ...(options.env ?? {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { code: 0, stdout: out, stderr: '', json: safeJson(out) }
  } catch (error) {
    const stdout = error.stdout?.toString?.() ?? ''
    return { code: error.status ?? 1, stdout, stderr: error.stderr?.toString?.() ?? '', json: safeJson(stdout) }
  }
}

function safeJson(text) {
  try { return JSON.parse(text) } catch { return null }
}

export function clone(value) {
  return structuredClone(value)
}
