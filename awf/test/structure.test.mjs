import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { createSuite } from './runner.mjs'
import { here } from './fixtures.mjs'
import { loadConfig, budgetsOf, limitsOf, acceptanceOf } from '../lib/config.mjs'
import { parse as parseYaml } from '../lib/yaml.mjs'
import { STATES, CHECKS, G1_BLOCKER_IDS, G2_BLOCKER_IDS, G3_PREREQ_IDS } from '../lib/constants.mjs'

const AWF_ROOT = join(here, '..')
const REPO_ROOT = join(AWF_ROOT, '..')
const suite = createSuite('structure.test')

function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text)
  assert.ok(m, '缺少 frontmatter')
  return parseYaml(m[1])
}

function listSkillDirs() {
  return readdirSync(join(AWF_ROOT, 'skills')).filter((n) => statSync(join(AWF_ROOT, 'skills', n)).isDirectory())
}

suite.test('配置根 awf/awf-config.yaml 存在、kind=awf-config、必备键值与设计口径一致', () => {
  assert.equal(existsSync(join(AWF_ROOT, 'awf-config.yaml')), true)
  const { config, path } = loadConfig()
  assert.equal(relative(REPO_ROOT, path), 'awf/awf-config.yaml')
  assert.equal(config.kind, 'awf-config')
  assert.equal(config.defaults.change_tier, '标准')
  assert.equal(config.defaults.max_actions, 8)
  assert.equal(config.defaults.max_actions_cap, 20)
  const b = budgetsOf(config)
  assert.equal(b.dispatch.per_us, 20)
  assert.deepEqual(b.dispatch.per_stage, { A1: 1, A2: 1, A3: 6, A4: 1, A5: 1, B0: 0 })
  assert.equal(b.a1_images_max, 10)
  assert.equal(b.a5_independent_queries_min, 10)
  assert.equal(b.file_changes_max, 25)
  assert.equal(b.new_files_max, 3)
  const l = limitsOf(config)
  assert.equal(l.wf2_rework_round, 2)
  assert.equal(l.g1_rejection, 2)
  assert.equal(l.g2_rejection, 2)
  assert.equal(l.g3_rejection, 2)
  const acc = acceptanceOf(config)
  assert.equal(acc.id_pattern, 'AC-\\d{3}')
  assert.equal(acc.min_assertions_per_ac, 1)
  assert.deepEqual(acc.assertion_kinds, ['异常', '返回值', '数据', '调用次数', '日志', 'HTTP状态'])
  assert.equal(config.change_classes['AC变更'].rebaseline, true)
  assert.equal(config.change_classes['需求措辞'].render_only, true)
  assert.equal(config.change_classes['触点变更'].rerun_from, 'A3')
  assert.equal(config.change_classes['代码基线命中'].gates.includes('G2'), true)
  assert.equal(config.branch.worktree_root, 'awf/worktrees')
  assert.equal(config.fetch.timeout_ms, 30000)
  assert.equal(config.baseline.require_g1_approved, true)
  assert.equal(Array.isArray(config.baseline.freeze_inputs), true)
  assert.equal(config.baseline.freeze_inputs.length, 6)
  assert.equal(config.project_skills.max_load_per_task, 3)
  assert.equal(config.project_skills.slots.length, 8)
  for (const key of ['kg', 'runtime', 'registry', 'observe', 'platform']) {
    const p = config.external_platforms[key]
    assert.ok(p && typeof p === 'object', `external_platforms.${key} 缺失`)
    assert.equal(p.command, null)
    assert.ok(p.capability && p.fallback)
  }
})

suite.test('配置根 paths：条目齐全、必填字段齐全；除目标仓库知识文件外引用的文件真实存在', () => {
  const { config } = loadConfig()
  const allowedMissing = ['block-creating', 'block-stage', 'block-artifact', 'evidence-gap', 'fallback-skeleton', 'ignore']
  const pathKeys = Object.keys(config.paths)
  for (const expected of ['skills.awf-start', 'skills.awf-gate', 'skills.awf-status', 'skills.awf-run', 'skills.awf-rerun', 'skills.awf-batch', 'workflow.wf1', 'workflow.wf2', 'adapter.verify', 'adapter.baseline', 'adapter.fetch', 'adapter.branch', 'adapter.ext', 'adapter.state', 'adapter.changes']) {
    assert.ok(pathKeys.includes(expected), `配置缺 paths.${expected}`)
  }
  const missing = []
  for (const [key, entry] of Object.entries(config.paths)) {
    assert.equal(typeof entry.path, 'string', `${key}.path 缺失`)
    assert.ok(entry.path.length > 0, `${key}.path 为空`)
    assert.ok(Array.isArray(entry.readers) && entry.readers.length > 0, `${key}.readers 缺失`)
    assert.ok(allowedMissing.includes(entry.missing), `${key}.missing 非法：${entry.missing}`)
    assert.equal(typeof entry.stores, 'string', `${key}.stores 缺失`)
    if (key.startsWith('knowledge.')) continue
    if (entry.path.includes('<') || entry.path.includes('{')) continue
    const abs = join(REPO_ROOT, entry.path)
    if (!existsSync(abs)) missing.push(`${key} -> ${entry.path}`)
  }
  assert.deepEqual(missing, [], `配置 paths 引用了不存在的文件：${missing.join(', ')}`)
})

suite.test('agents/：五个专业子代理、frontmatter name 与文件名一致、均有职责与边界', () => {
  const files = readdirSync(join(AWF_ROOT, 'agents')).filter((f) => f.endsWith('.md')).sort()
  assert.deepEqual(files, [
    'a1-requirement-collector.md',
    'a2-requirement-analyst.md',
    'a3-impact-analyst.md',
    'a4-technical-designer.md',
    'a5-design-reviewer.md',
  ])
  for (const file of files) {
    const text = readFileSync(join(AWF_ROOT, 'agents', file), 'utf8')
    const fm = frontmatter(text)
    assert.equal(fm.name, file.replace(/\.md$/, ''), `${file} name 不一致`)
    assert.ok(typeof fm.description === 'string' && fm.description.length > 20, `${file} 缺 description`)
    assert.ok(typeof fm.tools === 'string' && fm.tools.length > 0, `${file} 缺 tools`)
    assert.ok(text.includes('## 边界') || text.includes('边界'), `${file} 缺边界说明`)
  }
})

suite.test('skills/：领域技能、六个操作技能 disable-model-invocation: true、项目技能占位元数据', () => {
  const dirs = listSkillDirs()
  for (const name of ['awf-workflow', 'awf-doc-writing', 'awf-evidence-retrieval', 'awf-legacy-saas', 'awf-design-review', 'awf-requirement-fetch', 'awf-checklists']) {
    assert.ok(dirs.includes(name), `缺领域技能 ${name}`)
  }
  const ops = ['awf-start', 'awf-run', 'awf-gate', 'awf-status', 'awf-rerun', 'awf-batch']
  for (const name of ops) {
    assert.ok(dirs.includes(name), `缺操作技能 ${name}`)
    const fm = frontmatter(readFileSync(join(AWF_ROOT, 'skills', name, 'SKILL.md'), 'utf8'))
    assert.equal(fm['disable-model-invocation'], true, `${name} 必须 disable-model-invocation: true`)
    assert.equal(fm.name, name)
    assert.ok(fm.description.length > 10)
  }
  const projectSlots = ['project-index', 'project-starter', 'project-web', 'project-tenant', 'project-persistence', 'project-integration', 'project-observability', 'project-testing', 'project-conventions']
  for (const name of projectSlots) {
    assert.ok(dirs.includes(name), `缺项目技能占位 ${name}`)
    const fm = frontmatter(readFileSync(join(AWF_ROOT, 'skills', name, 'SKILL.md'), 'utf8'))
    assert.equal(fm.metadata.status, '占位')
    assert.ok(fm.metadata.slot)
    assert.ok(Array.isArray(fm.metadata.applicable_stages))
    assert.equal(fm.metadata.last_verified_commit, null)
    const text = readFileSync(join(AWF_ROOT, 'skills', name, 'SKILL.md'), 'utf8')
    assert.ok(text.includes('evidence-gap') || text.includes('占位'))
  }
  // 领域技能不能要求禁用模型调用；内容必须引用配置根作为唯一事实源
  const workflowSkill = readFileSync(join(AWF_ROOT, 'skills', 'awf-workflow', 'SKILL.md'), 'utf8')
  for (const token of [...STATES, 'G1', 'G2', 'G3', 'C01', 'C29', 'ART-26', 'C18']) {
    assert.ok(workflowSkill.includes(token), `awf-workflow 技能缺 ${token}`)
  }
})

suite.test('Workflow 脚本：meta 纯字面量、阶段标题与 meta.phases 一致、无 Node API/时间/随机/import', () => {
  for (const [file, wfName, expectedTitles] of [
    ['wf1-requirement.js', 'awf-wf1', ['Preflight', '取数固化', 'A1 需求获取', 'A2 需求结构化', '问题清单与停点']],
    ['wf2-design.js', 'awf-wf2', ['入口校验', 'A3 D1 业务影响', 'A3 整合', 'A4 技术设计', 'A5 独立评审']],
  ]) {
    const text = readFileSync(join(AWF_ROOT, 'workflows', file), 'utf8')
    const m = /^export const meta = (\{[\s\S]*?\n\})\n/.exec(text)
    assert.ok(m, `${file} 顶部缺 export const meta 字面量`)
    const meta = new Function(`return (${m[1]})`)()
    assert.equal(meta.name, wfName)
    assert.ok(meta.description.length > 20)
    assert.ok(meta.whenToUse.length > 10)
    assert.ok(Array.isArray(meta.phases) && meta.phases.length > 4)
    const titles = meta.phases.map((p) => p.title)
    for (const t of expectedTitles) assert.ok(titles.includes(t), `${file} phases 缺 ${t}`)
    for (const p of meta.phases) {
      assert.ok(typeof p.detail === 'string' && p.detail.length > 0)
    }
    const body = text.slice(m[0].length)
    for (const forbidden of [/\bDate\.now\b/, /\bnew\s+Date\b/, /\bMath\.random\b/, /\brequire\s*\(/, /\bimport\s+/, /\bprocess\./, /\bchild_process\b/, /\bnode:/]) {
      assert.equal(forbidden.test(body), false, `${file} 含禁止的 Node/时间 API：${forbidden}`)
    }
    // AsyncFunction 可解析（无顶层 import/Node API 依赖）
    new (Object.getPrototypeOf(async function () {}).constructor)('args', 'agent', 'parallel', 'log', 'phase', 'budget', `return (async () => {\n${body}\n})`)
  }
  const wf2 = readFileSync(join(AWF_ROOT, 'workflows', 'wf2-design.js'), 'utf8')
  assert.ok(wf2.includes('parallel('), 'WF2 必须并行派发 D2–D5')
  assert.ok(wf2.includes('等待影响确认'))
  assert.ok(wf2.includes('已终止'))
  assert.ok(wf2.includes('rework_required') || wf2.includes('reworkRequired'))
})

suite.test('插件清单与入口文档：plugin.json 指向 skills/agents/workflows；README/AWF.md 存在', () => {
  const plugin = JSON.parse(readFileSync(join(AWF_ROOT, '.claude-plugin', 'plugin.json'), 'utf8'))
  assert.equal(plugin.name, 'awf')
  assert.equal(plugin.version, '3.0.0')
  assert.equal(plugin.skills, './skills/')
  assert.equal(plugin.workflows, './workflows/')
  assert.equal(plugin.agents.length, 5)
  for (const a of plugin.agents) assert.equal(existsSync(join(AWF_ROOT, a)), true, `plugin.agents 指向不存在 ${a}`)
  assert.equal(plugin.metadata.states, 18)
  assert.equal(plugin.metadata.config, 'awf-config.yaml')
  assert.ok(plugin.metadata.checks.includes('C18'))
  for (const f of ['README.md', 'AWF.md', 'awf-config.yaml']) {
    assert.equal(existsSync(join(AWF_ROOT, f)), true, `缺 ${f}`)
  }
  const awfMd = readFileSync(join(AWF_ROOT, 'AWF.md'), 'utf8')
  for (const token of ['G1', 'G2', 'G3', 'B0', 'ART-53', '18', 'disable-model-invocation']) {
    assert.ok(awfMd.includes(token), `AWF.md 缺 ${token}`)
  }
})

suite.test('常量清单与设计文档一致（C01–C29、门禁编号、三档变更分级、8 槽位）', () => {
  assert.equal(Object.keys(CHECKS).length, 29)
  assert.equal(G1_BLOCKER_IDS.length, 11)
  assert.equal(G2_BLOCKER_IDS.length, 8)
  assert.equal(G3_PREREQ_IDS.length, 10)
  const { config } = loadConfig()
  assert.deepEqual(Object.keys(config.change_tier), ['轻量', '标准', '严格'])
  assert.deepEqual(config.project_skills.slots.map((s) => s.slot), ['starter', 'web', 'tenant', 'persistence', 'integration', 'observability', 'testing', 'conventions'])
})

const out = suite.summarize()
if (out.failed > 0) process.exit(1)
