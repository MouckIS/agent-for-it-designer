/**
 * 测试夹具：构造一个通过全部机械校验的最小 US 目录树（含真实 git 工作树）。
 * 仅在测试中使用；不进入运行时证据。
 */

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { dump as dumpYaml } from '../lib/yaml.mjs'
import { initialManifest } from '../lib/state.mjs'

export const US = 'US-2026-001'
export const here = dirname(fileURLToPath(import.meta.url))
export const TMP = join(here, '.tmp')

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

export function freshDir(name) {
  const dir = join(TMP, name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return dir
}

export function initGitRepo(dir) {
  mkdirSync(join(dir, 'src/main/java/com/xxx'), { recursive: true })
  mkdirSync(join(dir, 'docs/spec'), { recursive: true })
  writeFileSync(join(dir, 'src/main/java/com/xxx/RefundService.java'), 'class RefundService {}\n', 'utf8')
  writeFileSync(join(dir, 'docs/spec/spec-001.md'), '# 多租户数据隔离规范\n', 'utf8')
  git(['init', '-q'], dir)
  git(['config', 'user.email', 'awf@example.test'], dir)
  git(['config', 'user.name', 'awf-test'], dir)
  git(['add', '.'], dir)
  git(['commit', '-q', '-m', 'init'], dir)
  return git(['rev-parse', 'HEAD'], dir)
}

export function baseEnv({ repoDir, commit, specPath }) {
  return {
    repository: { name: 'org/etp', base_commit: commit },
    worktree: { path: repoDir, base_commit: commit, head_commit: commit, dirty: false },
    knowledge_graph: { commit, lag_commits: 0, lag_policy: { max_lag_commits: 0 } },
    documentation: {
      docs: [
        {
          doc_id: 'SPEC-001',
          title: '多租户数据隔离规范',
          version: '1.0',
          status: '有效',
          effective_from: '2026-01-01',
          applicable_modules: ['refund'],
          path: specPath,
        },
      ],
    },
    skills: { version: '1.0.0', status: '有效' },
    knowledge_layers: {
      l0: { path: join(repoDir, 'docs/spec/spec-001.md') },
      l1: { path: join(repoDir, 'docs/spec/spec-001.md') },
    },
    runtime_channels: { R1: 'on', R2: 'off', R3: 'off', R4: 'off' },
    modules: ['refund'],
    superseded_commits: [],
  }
}

export function goodArt10() {
  return {
    artifact: { id: 'ART-10', type: 'source-package', status: '草稿', version: 1, bundle_id: 'A1-001' },
    source: {
      source_url: 'file:///tmp/US-2026-001.md',
      fetched_at: '2026-12-17T09:00:00Z',
      content_hash: 'sha256:0123456789abcdef',
      snapshot: '01-source/raw.md',
      provider: 'file',
    },
    assets: [
      {
        id: 'ASSET-001',
        path: '01-source/assets/refund-dialog.png',
        type: '图片',
        original_name: 'refund-dialog.png',
        kind: '原型',
        parse_status: '已解析',
        text: '退款金额 [输入框] 退款渠道 [下拉：原路退回 / 退回余额] 按钮：确认退款 / 取消',
        description: '退款申请弹窗，确认后提交退款请求。',
        backend_signals: ['POST /api/refund/apply', 'refundAmount', 'refundChannel=ORIGINAL|BALANCE'],
        related_blocks: ['BLK-002'],
        confidence: '高',
        missing_parts: [],
      },
    ],
    blocks: [
      { id: 'BLK-001', title: '退款申请入口', location: '正文 §2.1', scope: '后端', reason: null },
      { id: 'BLK-002', title: '退款字段与枚举（图内）', location: '图 ASSET-001', scope: '后端', reason: null, related_assets: ['ASSET-001'] },
      { id: 'BLK-003', title: '退款弹窗交互样式', location: '图 ASSET-001', scope: '前端', reason: '纯视觉交互，接口信息已单独成 BLK-002' },
    ],
    excluded: [{ block_id: 'BLK-003', category: '前端', reason: '纯视觉交互，接口信息已单独成 BLK-002' }],
    gaps: [],
    external_refs: [],
  }
}

export function goodArt20() {
  return {
    artifact: { id: 'ART-20', type: 'requirement-package', status: '草稿', version: 1, bundle_id: 'A2-001' },
    rules: [
      {
        id: 'R-004',
        description: '退款渠道为退回余额时，退款金额不得超过账户可用余额',
        source: { type: '显式', reference: 'ASSET-001 text / BLK-002' },
        confidence: '高',
        behavior_change: '是',
        confirmation_required: false,
        decision_status: '已确认',
        category: '计费',
        risk: '高',
        source_block: 'BLK-002',
        ac_refs: ['AC-004'],
      },
    ],
    acceptance_criteria: [
      {
        id: 'AC-004',
        rule_ids: ['R-004'],
        title: '余额渠道退款金额超过可用余额时拒绝',
        level: '单元',
        preconditions: [
          { given: '账户可用余额', value: 100, unit: 'CNY', setup_hint: 'AccountFixture.givenBalance(tenantId, userId, 100)' },
        ],
        steps: [
          {
            action: '调用 RefundService.applyRefund',
            input: { tenantId: 'T-001', userId: 'U-001', amount: 150, channel: 'BALANCE' },
            stub: [{ target: 'AccountService.getAvailableBalance', returns: 100 }],
          },
        ],
        then: [
          { assertion_kind: '异常', target: 'BizException', expected: 'BALANCE_NOT_ENOUGH' },
          { assertion_kind: '数据', target: 'account.available_balance', expected: 100, compare: 'equals' },
        ],
        role_scope: '财务',
        tenant_scope: '所有租户',
        automatable: true,
        test_hint: {
          class: 'RefundServiceBalanceTest',
          method: 'applyRefund_balanceChannel_amountExceedsBalance_throws',
          framework: 'junit5',
        },
        non_automatable_reason: null,
        manual_verification: null,
      },
    ],
    decisions: [],
    open_questions: [],
    conflicts: [],
    baseline_behavior: [
      {
        id: 'BB-001',
        description: '现有退款接口不做余额校验，超额会透支',
        evidence: { type: '静态分析', reference: 'src/main/java/com/xxx/RefundService.java:10' },
        change: false,
      },
    ],
    scope_errors: [],
  }
}

export function goodArt30() {
  return {
    artifact: { id: 'ART-30', type: 'impact-package', status: '草稿', version: 1, bundle_id: 'A3-001' },
    change_semantics: {
      entry: 'B',
      entity: 'refund_record.channel',
      interface: 'POST /api/refund/apply',
      before: '退款渠道仅原路退回',
      after: '增加退回余额渠道并校验余额',
      unchanged: ['原路退回流程', '退款审批流程'],
      dimension_prejudge: {
        value_domain: true, precision: true, timing: false, historical_data: false, performance: false, idempotency: true,
      },
      source_ref: 'DEC-001',
    },
    biz_functions: [
      {
        id: 'BIZ-0001',
        name: '退款申请',
        aliases: ['退款'],
        domain: '退款',
        actors: ['财务'],
        importance: '高',
        change_frequency: '中',
        modeled: true,
        knowledge_source: '业务图谱',
      },
    ],
    entry_points: [
      {
        id: 'EP-001',
        kind: 'rest',
        method: 'POST',
        path: '/api/refund/apply',
        handler: 'RefundController.apply',
        entry_point_mapping: 'R-004 → POST /api/refund/apply → RefundController.apply',
        static_reviewed: true,
      },
    ],
    impacts: [
      {
        id: 'IMPACT-007',
        rule_refs: ['R-004'],
        acceptance_refs: ['AC-004'],
        impact_type: '必改',
        target: {
          module: 'refund',
          file: 'src/main/java/com/xxx/RefundService.java',
          symbol: 'RefundService.applyRefund',
          line: 142,
        },
        evidence: [
          { type: '静态分析', reference: 'src/main/java/com/xxx/RefundService.java:142' },
          { type: '运行时证明', reference: 'trace:refund-apply-001', time_window: '2026-12-01..2026-12-07' },
        ],
        business: {
          biz_function_refs: ['BIZ-0001'],
          knowledge_source: '业务图谱',
          entry_points: ['EP-001'],
          confidence: '高',
        },
        horizontal_kinds: ['api'],
        external_refs: [],
        data_contract_refs: ['DC-001'],
        sensitivity: {
          value_domain: true,
          precision: true,
          timing: false,
          historical_data: false,
          performance: false,
          idempotency: true,
          insensitive_reason: {
            timing: '金额校验与时间无关',
            historical_data: '只作用于新单',
            performance: '无新增查询',
          },
          verdict: '敏感',
          reason: '余额渠道金额上限是新业务约束',
        },
        reason: 'RefundService.applyRefund 增加余额渠道校验分支',
        constraints: ['原路退回流程行为不得改变'],
        risk: '高',
        risk_rule_hits: ['RSK-05', 'RSK-07'],
        status: '已确认',
      },
    ],
    evidence_gaps: [],
    conflicts: [],
    degradations: [],
    biz_impact: [
      {
        biz_function_ref: 'BIZ-0001',
        biz_function_name: '退款申请',
        impact_summary: '余额渠道退款新增余额校验',
        impact_kind: '行为变更',
        affected_actors: ['财务'],
        impact_ids: ['IMPACT-007'],
        external_actor_refs: [],
        sensitivity_verdict: '敏感',
        knowledge_source: '业务图谱',
        confidence: '高',
      },
    ],
    external_actors: [],
    external_coverage: { complete: true },
    data_contracts: [
      {
        id: 'DC-001',
        table: 'refund_record',
        field: 'channel',
        semantic: '退款渠道：ORIGINAL=原路退回，BALANCE=退回余额',
        contract: '外部',
        writers: ['RefundService'],
        readers: ['ReconciliationJob'],
        reconciliation: true,
        change_policy: 'add_only',
        last_verified_at: '2026-12-01',
      },
    ],
    interface_table_edges: [
      {
        id: 'ITE-001',
        interface: 'POST /api/refund/apply',
        table: 'refund_record',
        field: 'channel',
        evidence: { type: '静态分析', reference: 'src/main/resources/mapper/RefundMapper.xml:22' },
      },
    ],
    unmodeled: [],
    unmodeled_check: {
      manual_dba: { checked: true, hit: false, note: '已核对 DBA 变更群近 90 天任务' },
      wild_script: { checked: true, hit: false, note: '已检索运维脚本仓库' },
      unregistered_consumer: { checked: true, hit: false, note: '已核对消费方登记' },
      oral_agreement: { checked: true, hit: false, note: '已与业务确认无口头约定' },
    },
    cross_checks: [
      { type: 'requirement_code_match', finding: 'R-004 与 RefundService:142 现有分支一致' },
    ],
  }
}

export function goodArt40() {
  return {
    artifact: { id: 'ART-40', type: 'technical-design-package', status: '草稿', version: 1, bundle_id: 'A4-001' },
    designs: [
      {
        id: 'DESIGN-002',
        impact_refs: ['IMPACT-007'],
        ac_refs: ['AC-004'],
        rules: ['R-004'],
        description: '在 RefundService.applyRefund 入口增加余额校验',
        status: '已确认',
        approach: '1. 在 RefundService.applyRefund 参数校验后插入渠道判断\n2. 渠道=BALANCE 时调用 AccountService.getAvailableBalance\n3. 金额 > 可用余额时抛 BizException(BALANCE_NOT_ENOUGH)',
        alternatives: '在 Controller 层校验（否决：多入口会漏）',
        section: '退款服务 / 校验',
      },
    ],
    adrs: [
      {
        id: 'ADR-001',
        title: '余额校验放在 RefundService',
        status: '已采纳',
        context: ['多入口调用退款服务'],
        options: [
          { name: 'Service 层统一校验', selected: true, rejected_because: null },
          { name: 'Controller 层校验', selected: false, rejected_because: '多入口会漏' },
        ],
        consequences: ['所有入口统一受约束'],
        references: ['DESIGN-002'],
      },
    ],
    file_changes: [
      {
        seq: 1,
        path: 'src/test/java/com/xxx/RefundServiceBalanceTest.java',
        operation: '新增',
        kind: '测试',
        impact_refs: ['IMPACT-007'],
        design_refs: ['DESIGN-002'],
        ac_refs: ['AC-004'],
        reason: '先写失败测试：余额不足应拒绝（TDD 第一步）',
      },
      {
        seq: 2,
        path: 'src/main/java/com/xxx/RefundService.java',
        operation: '修改',
        kind: '生产',
        impact_refs: ['IMPACT-007'],
        design_refs: ['DESIGN-002'],
        reason: '增加余额校验分支（使 seq=1 的测试转绿）',
      },
    ],
    ac_test_mapping: [
      {
        ac_id: 'AC-004',
        design_ref: 'DESIGN-002',
        test_files: [
          {
            path: 'src/test/java/com/xxx/RefundServiceBalanceTest.java',
            method: 'applyRefund_balanceChannel_amountExceedsBalance_throws',
            framework: 'junit5',
            seq: 1,
          },
        ],
        coverage: '完整',
        note: null,
        stub_requirements: [{ target: 'AccountService.getAvailableBalance', strategy: 'mockito_stub' }],
        fixtures: ['AccountFixture'],
      },
    ],
    migration: { required: false, reason: '不改表结构', steps: [], order: null, rollback: null },
    compatibility: {
      required: true,
      strategy: '接口向后兼容：仅新增可选校验与错误码',
      contracts: [
        'IMPACT-007 RefundService.applyRefund 接口契约兼容：新增可选参数',
        'POST /api/refund/apply 返回错误码 BALANCE_NOT_ENOUGH',
      ],
      deviations: [],
    },
    observability: {
      logging: '记录余额不足拒绝日志',
      metrics: 'refund_reject_total',
      tracing: '沿用现有 traceId',
      audit: '退款拒绝审计',
    },
    rollback: {
      strategy: '回滚应用版本即可',
      data_rollback: '不涉及数据回滚',
      release_order: '先发布应用再放开流量',
      gray_strategy: '按租户灰度 5% → 50% → 100%',
    },
    checklist: [
      { id: 'CHK-LAYER', result: '通过', reason: null },
      { id: 'CHK-TDD', result: '通过', reason: null },
      { id: 'CHK-MIG', result: '通过', reason: null },
      { id: 'CHK-COMPAT', result: '通过', reason: null },
      { id: 'CHK-OBS', result: '通过', reason: null },
    ],
    coverage_notes: [],
  }
}

export function goodArt50() {
  const baseQueries = [
    { query: 'RefundController 调用 RefundService.applyRefund', scope: 'src/main/java', kind: 'caller', impact_ref: 'IMPACT-007', reused_from_a3: false },
    { query: '调用方检索 RefundService.applyRefund', scope: 'src/main/java', kind: 'caller', impact_ref: 'IMPACT-007', reused_from_a3: false },
    { query: 'POST /api/refund/apply 消费方与契约', scope: 'src', kind: 'contract_consumer', impact_ref: 'IMPACT-007', reused_from_a3: false },
    { query: '租户上下文 RefundService', scope: 'src', kind: 'tenant', reused_from_a3: false },
    { query: '退款配置项 refund.channel', scope: 'src/main/resources', kind: 'config', reused_from_a3: false },
    { query: '退款接口 MQ 消费方', scope: 'src', kind: 'other', reused_from_a3: false },
    { query: 'refund_record 数据读写路径', scope: 'src', kind: 'other', reused_from_a3: false },
    { query: 'RefundService 幂等与并发', scope: 'src', kind: 'other', reused_from_a3: false },
    { query: '退款历史数据兼容', scope: 'src', kind: 'other', reused_from_a3: false },
    { query: '退款权限点与角色', scope: 'src', kind: 'other', reused_from_a3: false },
  ]
  return {
    artifact: { id: 'ART-50', type: 'review-report', status: '草稿', version: 1, bundle_id: 'A5-001' },
    conclusion: '通过',
    round: 1,
    issues: [],
    conditions: [],
    revision_instructions: [],
    independent_verification: {
      queries: baseQueries,
      layers_reviewed: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8'],
    },
    ac_verification: [
      {
        ac_id: 'AC-004',
        verdict: '通过',
        assertion_check: 'then[0] 是 异常 + BALANCE_NOT_ENOUGH，可写成 assertThrows + 错误码断言',
        test_mapping_check: 'RefundServiceBalanceTest 的方法名与 test_hint 一致，stub 覆盖 AccountService',
        issue: null,
      },
    ],
    checklist: [{ id: 'CHK-A5-IND', result: '通过', reason: null }],
  }
}

function writeFileDeep(path, content) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content, typeof content === 'string' ? 'utf8' : undefined)
}

export function writeArtifact(usRoot, id, doc) {
  const spec = {
    'ART-00': ['00-workflow', 'workflow-manifest.yaml'],
    'ART-10': ['01-source', 'source-package.yaml'],
    'ART-20': ['02-requirement', 'requirement-package.yaml'],
    'ART-30': ['03-impact', 'impact-package.yaml'],
    'ART-40': ['04-design', 'technical-design-package.yaml'],
    'ART-50': ['05-review', 'review-report.yaml'],
  }[id]
  assert.ok(spec, `未知产物 ${id}`)
  const path = join(usRoot, spec[0], spec[1])
  writeFileDeep(path, dumpYaml(doc))
  return path
}

/**
 * 构造完整 US 目录。可覆盖：
 *   status, approvals, artifactOverrides, envOverrides, answers, answers, baselineFreeze, skipWrite[]
 */
export function prepareUs(dirName, opts = {}) {
  const usId = opts.usId ?? US
  const rootDir = freshDir(dirName)
  const repoDir = join(rootDir, 'repo')
  mkdirSync(repoDir, { recursive: true })
  const commit = initGitRepo(repoDir)
  const specPath = join(repoDir, 'docs/spec/spec-001.md')
  const docsRoot = join(rootDir, 'docs/awf')
  const usRoot = join(docsRoot, usId)
  mkdirSync(usRoot, { recursive: true })

  // 源文件与附件
  writeFileDeep(join(usRoot, '01-source/raw.md'), '# US-2026-001\n\n退款申请支持退回余额渠道，退款金额不得超过可用余额。\n')
  writeFileDeep(join(usRoot, '01-source/assets/refund-dialog.png'), 'PNGDATA')

  const env = { ...baseEnv({ repoDir, commit, specPath }), ...(opts.envOverrides ?? {}) }
  const manifest = initialManifest({
    usId,
    changeTier: opts.changeTier ?? '标准',
    environmentBaseline: env,
    at: '2026-12-17T09:00:00Z',
  })
  manifest.status = opts.status ?? '基线已确认'
  manifest.code_baseline = opts.codeBaseline ?? {
    source_branch: 'master',
    base_commit: commit,
    tier: opts.changeTier ?? '标准',
    worktree: repoDir,
    dirty: false,
    baseline_branch: null,
    created_at: '2026-12-17T09:00:00Z',
  }
  if (opts.approvals) manifest.approvals = { ...manifest.approvals, ...opts.approvals }
  if (opts.answers) manifest.answers = opts.answers
  if (opts.baselineFreeze) manifest.baseline_freeze = opts.baselineFreeze
  if (opts.manifest) Object.assign(manifest, opts.manifest)

  const art = {
    manifest,
    'ART-10': opts.art10 ?? goodArt10(),
    'ART-20': opts.art20 ?? goodArt20(),
    'ART-30': opts.art30 ?? goodArt30(),
    'ART-40': opts.art40 ?? goodArt40(),
    'ART-50': opts.art50 ?? goodArt50(),
  }
  const skip = new Set(opts.skipWrite ?? [])
  writeArtifact(usRoot, 'ART-00', manifest)
  for (const id of ['ART-10', 'ART-20', 'ART-30', 'ART-40', 'ART-50']) {
    if (skip.has(id)) continue
    writeArtifact(usRoot, id, art[id])
  }
  return {
    rootDir,
    repoDir,
    commit,
    specPath,
    root: docsRoot,
    usRoot,
    usId,
    env,
    art,
    cliArgs: ['--us', usId, '--root', docsRoot],
    manifestPath: join(usRoot, '00-workflow/workflow-manifest.yaml'),
  }
}
