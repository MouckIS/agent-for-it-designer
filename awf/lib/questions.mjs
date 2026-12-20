/**
 * 人读视图的机械渲染（§2.5.2 / §10.7.3 / §12.1.2）。
 *
 * 视图不是事实源：100% 由 ART-00/10/20/30/40/50 投影而来，不版本化、不参与判定。
 * 这里不调用任何模型，也不新增事实——没有后果的问题不会出现在渲染里，因为
 * 后果来自产物字段（consequence_if_unanswered / impact）。
 */

import { asArray, asObject, isNonEmptyString } from './util.mjs'
import { ARTIFACTS } from './constants.mjs'

const pad3 = (n) => String(n).padStart(3, '0')
const Q_RE = /^Q-\d{3,}$/

function qIdOf(spec) {
  return isNonEmptyString(spec?.renders_to) && Q_RE.test(spec.renders_to.trim()) ? spec.renders_to.trim() : null
}

/**
 * 收集 ART-26 的全部问题与答复状态。
 * 来源：ART-10.gaps[]、ART-10.blocks[scope=未知]、ART-20.open_questions[]、
 *       ART-20.conflicts[]、ART-20.rules[confidence=低]、ART-20.decisions[status=待确认]。
 * 全部问题都是必答项（不设延期字段）。
 */
export function collectQuestions(art) {
  const src = asObject(art['ART-10'])
  const req = asObject(art['ART-20'])
  const manifest = asObject(art['ART-00'])
  const answers = asArray(manifest.answers)
  const raw = []

  // 1) A1 获取缺口（含 图片数量超限）
  for (const gap of asArray(src.gaps)) {
    raw.push({
      q_id: qIdOf(gap),
      source_type: 'GAP',
      source_stage: 'A1',
      source_id: gap.id ?? null,
      raised_from: gap.block_id ?? gap.id ?? null,
      question: gap.question ?? gap.impact ?? gap.action ?? `获取缺口 ${gap.id ?? ''}`.trim(),
      why_human: gap.why_human ?? gap.action ?? '静态分析或自动取数无法取得该信息',
      consequence: gap.consequence_if_unanswered ?? gap.impact ?? '影响后端范围判断与后续设计依据',
      options: asArray(gap.suggested_options),
      status: gap.status ?? '待答复',
      raw: gap,
    })
  }

  // 2) A1 范围未定内容块（适配器机械生成，不由 A2 判断）
  for (const block of asArray(src.blocks)) {
    if (block.scope !== '未知') continue
    raw.push({
      q_id: qIdOf(block),
      source_type: 'UNKNOWN_BLOCK',
      source_stage: 'A1',
      source_id: block.id ?? null,
      raised_from: block.id ?? null,
      question: `内容块「${block.title ?? block.id ?? ''}」归属未定：归后端、归前端还是本期不做？`,
      why_human: '内容块归属决定后端范围，需要人判断',
      consequence: block.consequence_if_unanswered ?? '范围未定会使后端范围清单不完整，并影响后续影响分析与设计范围',
      options: ['归后端', '归前端', '本期不做'],
      status: '待答复',
      raw: block,
    })
  }

  // 3) A2 待确认问题（全部保留到答复回收；已答复状态不能替代 ART-00.answers[]）
  for (const oq of asArray(req.open_questions)) {
    raw.push({
      q_id: qIdOf(oq),
      source_type: 'OQ',
      source_stage: 'A2',
      source_id: oq.id ?? null,
      raised_from: oq.raised_from ?? oq.id ?? null,
      question: oq.question ?? oq.id ?? '未登记问题',
      why_human: oq.why_human ?? '该问题需要业务/产品判断，静态分析无法确定',
      consequence: oq.consequence_if_unanswered ?? '该项未确认将导致需求与验收标准缺失依据',
      options: asArray(oq.suggested_options),
      status: oq.status ?? '待答复',
      resolution: oq.resolution ?? null,
      raw: oq,
    })
  }

  // 4) A2 冲突
  for (const conflict of asArray(req.conflicts)) {
    raw.push({
      q_id: qIdOf(conflict),
      source_type: 'CONFLICT',
      source_stage: 'A2',
      source_id: conflict.id ?? null,
      raised_from: conflict.id ?? null,
      question: conflict.subject ?? `冲突 ${conflict.id ?? ''}`.trim(),
      why_human: '正文/附件/规范之间存在冲突，需要人裁决口径',
      consequence: conflict.consequence_if_unanswered ?? '冲突未裁决会导致规则与 AC 自相矛盾，影响设计与实现',
      options: [],
      status: conflict.status ?? '未解决',
      text_a: conflict.text_a ?? null,
      text_b: conflict.text_b ?? null,
      between: asArray(conflict.between),
      raw: conflict,
    })
  }

  // 5) 低置信规则（转成 OQ 后渲染；若已有 OQ 指向该规则则不重复）
  const oqText = asArray(req.open_questions)
    .map((q) => `${q.question ?? ''} ${q.raised_from ?? ''} ${q.rule_ref ?? ''}`)
    .join('\n')
  for (const rule of asArray(req.rules)) {
    if (rule.confidence !== '低' || rule.decision_status === '已否决') continue
    if (oqText.includes(rule.id)) continue
    raw.push({
      q_id: qIdOf(rule),
      source_type: 'LOW_RULE',
      source_stage: 'A2',
      source_id: rule.id ?? null,
      raised_from: rule.id ?? null,
      question: `低置信规则 ${rule.id ?? ''} 的口径需要确认：${rule.description ?? ''}`,
      why_human: '规则置信度为低，不得直接作为显式需求或已确认结论',
      consequence: rule.consequence_if_unanswered ?? '未确认前只能按推断处理并 confirmation_required=true',
      options: ['确认规则口径', '修改规则口径', '暂不纳入本期'],
      status: '待答复',
      raw: rule,
    })
  }

  // 6) 待定决策
  for (const dec of asArray(req.decisions)) {
    if (dec.status !== '待确认') continue
    raw.push({
      q_id: qIdOf(dec),
      source_type: 'DECISION',
      source_stage: 'A2',
      source_id: dec.id ?? null,
      raised_from: dec.id ?? null,
      question: `待定决策 ${dec.id ?? ''}：${dec.question ?? dec.description ?? dec.title ?? ''}`,
      why_human: '决策需由人选定选项，A0/A2 不得代选',
      consequence: dec.consequence_if_unanswered ?? dec.consequence ?? '决策未定会使相关规则与 AC 保持待确认',
      options: asArray(dec.options).map((o) => (typeof o === 'string' ? o : o?.label ?? o?.name ?? JSON.stringify(o))),
      status: '待确认',
      raw: dec,
    })
  }

  // 分配稳定 Q-NNN：优先沿用 renders_to，再按来源固定顺序补号。
  const used = new Set(raw.map((r) => r.q_id).filter(Boolean))
  let seq = 0
  const nextQ = () => {
    do { seq += 1 } while (used.has(`Q-${pad3(seq)}`))
    const id = `Q-${pad3(seq)}`
    used.add(id)
    return id
  }

  const items = raw.map((r) => {
    const qId = r.q_id ?? nextQ()
    const record = [...answers].reverse().find((a) => asObject(a).q_id === qId) ?? null
    const answered = Boolean(record && isNonEmptyString(record.answer))
    return {
      q_id: qId,
      source_type: r.source_type,
      source_label: r.source_stage,
      source_id: r.source_id,
      raised_from: r.raised_from,
      question: r.question,
      why_human: r.why_human,
      consequence: r.consequence,
      options: r.options,
      status: r.status,
      text_a: r.text_a ?? null,
      text_b: r.text_b ?? null,
      between: r.between ?? [],
      answered,
      answer: answered ? record.answer : null,
      answered_at: answered ? record.answered_at ?? null : null,
      answer_source: answered ? record.source ?? null : null,
    }
  })
  return items
}

/** 渲染 ART-26 问题清单（纯函数、确定性输出，不含当前时间）。 */
export function renderArt26(usId, art) {
  const questions = collectQuestions(art)
  const manifest = asObject(art['ART-00'])
  const src = asObject(art['ART-10'])
  const req = asObject(art['ART-20'])
  const versionOf = (id) => asObject(asObject(art[id]).artifact).version ?? '?'
  const lines = []
  lines.push(`# ${usId} 待确认问题（${questions.length} 条，全部必须答复后才可过 G1）`)
  lines.push('')
  lines.push(`> 生成时间 ${manifest.updated_at ?? '未记录'} · 来源 ART-20:v${versionOf('ART-20')} / ART-10:v${versionOf('ART-10')}`)
  lines.push('> 答复方式：在「答复」行填写；由 A0 逐条录入 ART-00.answers[]，不要直接改本文件的其他部分。')
  lines.push('')
  lines.push(`> 当前状态：已答复 ${questions.filter((q) => q.answered).length} / ${questions.length}`)
  lines.push('')

  if (questions.length === 0) {
    lines.push('_（当前没有待确认问题；仍须完成 G1 需求审批）_')
    lines.push('')
  }

  for (const q of questions) {
    lines.push(`### ${q.q_id} · 来自 ${q.source_id ?? q.raised_from ?? '未登记'}（${q.source_label}）`)
    lines.push(`- **问题**：${lineText(q.question)}`)
    lines.push(`- **需人答原因**：${lineText(q.why_human)}`)
    lines.push(`- **不答的后果**：${lineText(q.consequence)}`)
    if (q.source_type === 'CONFLICT') {
      const sides = q.between.length > 0 ? q.between.join(' ↔ ') : '双方'
      lines.push(`- **冲突双方**：${sides}`)
      if (q.text_a) lines.push(`  - A：${lineText(q.text_a)}`)
      if (q.text_b) lines.push(`  - B：${lineText(q.text_b)}`)
    }
    if (q.options.length > 0) {
      const opts = q.options.map((o, i) => `${String.fromCharCode(65 + i)}) ${lineText(o)}`).join('  ')
      lines.push(`- **可选答复**：${opts}`)
    }
    if (q.answered) {
      lines.push(`- 答复：${lineText(q.answer)}（${q.answer_source ?? '来源未记'} · ${q.answered_at ?? '时间未记'}）`)
    } else {
      lines.push('- 答复：＿＿＿＿＿＿＿＿＿＿＿＿＿＿')
    }
    lines.push('')
  }

  // 投影摘要：只读，不新增信息
  const unansweredCount = questions.filter((q) => !q.answered).length
  lines.push('---')
  lines.push(`> 未答复 ${unansweredCount} 条。C27 要求全部问题在 ART-00.answers[] 有非空答复（含 answered_at 与 source），任一未答复 G1 不得通过。`)
  lines.push('')
  return lines.join('\n')
}

function lineText(v) {
  if (v === null || v === undefined || v === '') return '_(未填写)_'
  return String(v).replace(/\s*\n+\s*/g, ' ')
}

/** 渲染 ART-53 终止报告（仅 已终止 时；四节必须齐全）。 */
export function renderArt53(usId, art) {
  const m = asObject(art['ART-00'])
  const term = asObject(m.termination)
  const review = asObject(art['ART-50'])
  const versionOf = (id) => {
    const doc = asObject(art[id])
    return doc.artifact ? `ART-${id.slice(4)}:v${doc.artifact.version ?? '?'}` : null
  }
  const kept = ['ART-20', 'ART-30', 'ART-40', 'ART-50'].map(versionOf).filter(Boolean)
  const issues = asArray(review.issues)
  const openIssues = issues
    .filter((i) => i.status !== '已关闭' && i.status !== '已接受')
    .sort((a, b) => (a['级别'] === '阻断' ? -1 : 0) - (b['级别'] === '阻断' ? -1 : 0))
  const rounds = asArray(m.transitions).filter((t) => t.to === '设计返工' || t.to === '重建基线')
  const revisions = asArray(review.revision_instructions)
  const lines = []

  lines.push(`# ${usId} 终止报告（${term.reason ?? '流程终止'}）`)
  lines.push('')
  lines.push(`> 终止时间 ${term.at ?? '未记录'} · 原因 ${term.reason ?? '未记录'}${term.detail ? `（${lineText(term.detail)}）` : ''}`)
  lines.push(`> 保留产物：${kept.length ? kept.join(' / ') : '（无）'}`)
  lines.push('')

  lines.push('## 一、未决问题（按阻断性排序）')
  lines.push('')
  if (openIssues.length === 0) {
    lines.push('_（没有未关闭的 A5 评审问题；终止触发见返工轨迹。）_')
    lines.push('')
  } else {
    openIssues.forEach((issue, i) => {
      const id = issue.id ?? `ISSUE-${pad3(i + 1)}`
      lines.push(`### ${id} · ${issue['级别'] ?? '提示'} · ${issue.status ?? '未关闭'} · 来源 A5 ${id}`)
      lines.push(`- **问题**：${lineText(issue.description ?? '')}`)
      if (asArray(issue.references).length) lines.push(`- **引用**：${asArray(issue.references).join(', ')}`)
      if (asArray(issue.evidence).length) lines.push(`- **证据**：${asArray(issue.evidence).join(', ')}`)
      lines.push(`- **当前状态**：${issue.status ?? '未关闭'}`)
      if (issue.recommendation) lines.push(`- **建议**：${lineText(issue.recommendation)}`)
      if (issue.return_to) lines.push(`- **回流目标**：${issue.return_to}`)
      lines.push('')
    })
  }

  lines.push('## 二、返工轨迹')
  lines.push('')
  lines.push('| 轮次 | 触发 | 回流目标 | 本轮改了什么 | A5 结论 |')
  lines.push('| --- | --- | --- | --- | --- |')
  if (rounds.length === 0) {
    lines.push('| — | （无返工迁移记录） | — | — | — |')
  } else {
    rounds.forEach((t, i) => {
      lines.push(`| ${i + 1} | ${t.reason ?? '—'} | ${t.to ?? '—'} | ${t.revised ?? '—'} | ${t.conclusion ?? '—'} |`)
    })
  }
  lines.push('')

  lines.push('## 三、如果继续，建议怎么做')
  lines.push('')
  if (revisions.length === 0) {
    lines.push('_（ART-50.revision_instructions[] 为空，无继续建议可投影。）_')
  } else {
    for (const rev of revisions) {
      lines.push(`- **${rev.id ?? 'REV'}**${rev.target ? ` → ${rev.target}` : ''}：${lineText(rev.instruction ?? rev.description ?? rev.text ?? '')}`)
    }
  }
  lines.push('')

  lines.push('## 四、已确认可用的部分')
  lines.push('')
  const g1 = asObject(asObject(m.approvals).G1)
  const g2 = asObject(asObject(m.approvals).G2)
  const bf = asObject(m.baseline_freeze)
  if (art['ART-20']) {
    lines.push(`- ART-20:v${asObject(asObject(art['ART-20']).artifact).version ?? '?'}：${g1.status === '通过' && bf.passed === true ? '需求基线已确认，可直接复用（重跑需重新过 B0）' : '需求尚未通过 G1 / B0，仅可作草稿参考'}`)
  }
  if (art['ART-30']) {
    lines.push(`- ART-30:v${asObject(asObject(art['ART-30']).artifact).version ?? '?'}：影响分析分片（${g2.status === '通过' ? '已通过 G2' : '未通过 G2'}）；按维度标注可用性，结论不得直接交付`)
  }
  if (art['ART-40']) {
    lines.push(`- ART-40:v${asObject(asObject(art['ART-40']).artifact).version ?? '?'}：设计草稿 + 失效范围，仅可参考，不得直接交付`)
  }
  if (art['ART-50']) {
    lines.push(`- ART-50:v${asObject(asObject(art['ART-50']).artifact).version ?? '?'}：全部轮次评审报告保留，是 ART-53 的主要素材`)
  }
  lines.push(`- ART-00.baselines[]：${asArray(m.baselines).length} 条历史基线记录保留`)
  lines.push('')
  lines.push('---')
  lines.push('')
  lines.push('> 已终止是终态，不可恢复；要重做必须新建 US 实例（新 run_id，状态从 已创建 开始），并在新实例 ART-00.environment_baseline.prior_termination_ref 引用本报告。')
  lines.push('')
  return lines.join('\n')
}

/** 通用视图：把事实源 YAML 摊成 Markdown（只求可读，不求可逆）。 */
export function renderGenericView(vid, fromId, doc) {
  const spec = ARTIFACTS[fromId] ?? { dir: '', file: '' }
  const header = []
  header.push(`<!-- 人读视图 ${vid} · 由 ${fromId} 渲染 · 不是版本化产物，不参与判定 -->`)
  header.push(`<!-- source: ${spec.dir}/${spec.file} -->`)
  header.push('')
  header.push(`# ${viewTitle(vid)}`)
  header.push('')
  if (vid === 'ART-31' && Array.isArray(doc?.unmodeled) && doc.unmodeled.length > 0) {
    header.push(`> ⚠ 未建模/未确认的影响源：${doc.unmodeled.length} 个（G2 审批前必须逐条知悉或接受）`)
    header.push('')
  }
  if (vid === 'ART-51' && doc?.conclusion) {
    header.push(`> 评审结论：${doc.conclusion}`)
    header.push('')
  }
  const lines = [...header, ...yamlToMarkdown(doc, 0), '', '---', '', `> 本文件由 \`node awf/lib/verify.mjs --us <US> --render ${vid}\` 从 \`${spec.dir}/${spec.file}\` 生成。`]
  return `${lines.join('\n')}\n`
}

function viewTitle(vid) {
  return {
    'ART-11': '后端范围视图',
    'ART-21': '需求澄清视图',
    'ART-31': '影响分析视图',
    'ART-41': '技术设计视图',
    'ART-51': '评审报告视图',
  }[vid] ?? vid
}

function yamlToMarkdown(value, depth = 0) {
  const out = []
  const pad = '  '.repeat(Math.min(depth, 5))
  if (value === null || value === undefined || value === '') return [`${pad}_(空)_`]
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}_(空)_`]
    for (const item of value) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const label = item.id ?? item.name ?? item.path ?? item.ref_id ?? null
        out.push('')
        out.push(`${pad}### ${label ?? '条目'}`)
        out.push('')
        out.push(...yamlToMarkdown(item, depth))
      } else {
        out.push(`${pad}- ${String(item)}`)
      }
    }
    return out
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (v && typeof v === 'object' && Object.keys(v).length > 0) {
        out.push('')
        out.push(`${pad}**${k}**`)
        out.push('')
        out.push(...yamlToMarkdown(v, depth + 1))
      } else {
        out.push(`${pad}- **${k}**：${v === null || v === undefined || v === '' ? '_(空)_' : String(v)}`)
      }
    }
    return out
  }
  return [`${pad}${String(value)}`]
}
