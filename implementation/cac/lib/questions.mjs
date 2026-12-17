/**
 * ART-26 问题文档的机械投影（§2.5.2 / §12.1.2）。
 *
 * ART-26 是视图，不是事实源：它 100% 由 ART-10.gaps[]、ART-10.blocks[scope=unknown]、
 * ART-20.open_questions[] / conflicts[] / rules[confidence=low] / decisions[status=pending]、
 * ART-25 的不可自动验证 AC、ART-00.answers[] 与 deferred[] 投影而来。
 * 本模块不新增任何信息，也不调用模型。
 */

import { asArray, asObject, isNonEmptyString } from './util.mjs'

const SYSTEM_OWNER = '待指定（G1 前由 A0 补齐责任人）'

function existingQ(spec) {
  return isNonEmptyString(spec?.renders_to) && /^Q-\d+$/.test(spec.renders_to.trim()) ? spec.renders_to.trim() : null
}

/**
 * 收集全部待确认问题与答复状态。
 * 返回 [{q_id, blocking, source_type, source_id, raised_from, question, why_human, consequence,
 *          owner, options[], status, answer, answered_by, answered_at, answer_source, deferred}]。
 */
export function collectQuestions(art) {
  const src = asObject(art['ART-10'])
  const req = asObject(art['ART-20'])
  const acDoc = asObject(art['ART-25'])
  const manifest = asObject(art['ART-00'])
  const answers = asArray(manifest.answers)
  const deferred = asArray(req.deferred)

  const findDeferred = (...keys) => deferred.find((d) => keys.some((k) => k && (d.source_id === k || d.q_id === k || d.item === k || d.ref === k || d.id === k)))
  const raw = []
  // 1) A1 获取缺口
  for (const gap of asArray(src.gaps)) {
    raw.push({
      q_id: existingQ(gap),
      blocking: gap.blocking === true || gap.affects_backend === true,
      source_type: 'GAP',
      source_id: gap.id ?? null,
      raised_from: gap.block_id ?? gap.id ?? null,
      question: gap.impact ?? gap.what ?? gap.action ?? gap.id ?? '未登记的获取缺口',
      why_human: gap.action ?? gap.how_to_fill ?? '静态分析或自动取数无法取得该信息',
      consequence: gap.impact ?? gap.would_mislead ?? '影响后端范围判断与后续设计依据',
      owner: gap.owner ?? SYSTEM_OWNER,
      options: asArray(gap.suggested_options),
      status: gap.status ?? 'open',
      deferred: findDeferred(gap.id, gap.renders_to),
    })
  }
  // 2) A1 范围未定内容块
  for (const block of asArray(src.blocks)) {
    if (block.scope !== 'unknown') continue
    raw.push({
      q_id: existingQ(block),
      blocking: true,
      source_type: 'UNKNOWN_BLOCK',
      source_id: block.id ?? null,
      raised_from: block.id ?? null,
      question: `内容块「${block.title ?? block.id}」归属未定：归后端、归前端还是本期不做？`,
      why_human: '内容块归属决定后端范围，需要人判断',
      consequence: '范围未定会使后端范围清单不完整，并影响后续影响分析与设计范围',
      owner: block.owner ?? SYSTEM_OWNER,
      options: ['归后端', '归前端', '本期不做'],
      status: 'open',
      deferred: findDeferred(block.id, block.renders_to),
    })
  }
  // 3) A2 待确认问题（已 resolved 的不再是待确认问题，不进 ART-26）
  for (const oq of asArray(req.open_questions)) {
    if (oq.status === 'resolved') continue
    raw.push({
      q_id: existingQ(oq),
      blocking: oq.blocking === true,
      source_type: 'OQ',
      source_id: oq.id ?? null,
      raised_from: oq.raised_from ?? oq.id ?? null,
      question: oq.question ?? oq.id ?? '未登记问题',
      why_human: oq.why_human ?? '该问题需要业务/产品判断，静态分析无法确定',
      consequence: oq.consequence_if_unanswered ?? '该项未确认将导致需求与验收标准缺失依据',
      owner: oq.owner ?? SYSTEM_OWNER,
      options: asArray(oq.suggested_options),
      status: oq.status ?? 'open',
      resolution: oq.resolution ?? null,
      deferred: findDeferred(oq.id, oq.renders_to),
    })
  }
  // 4) A2 冲突
  for (const conflict of asArray(req.conflicts)) {
    if (conflict.status === 'resolved') continue
    raw.push({
      q_id: existingQ(conflict),
      blocking: true,
      source_type: 'CONFLICT',
      source_id: conflict.id ?? null,
      raised_from: conflict.id ?? null,
      question: conflict.subject ?? `冲突 ${conflict.id}`,
      why_human: '正文/附件/规范之间存在冲突，需要人裁决口径',
      consequence: '冲突未裁决会导致规则与 AC 自相矛盾，影响注册与设计',
      owner: conflict.owner ?? SYSTEM_OWNER,
      options: [],
      status: 'open',
      text_a: conflict.text_a ?? null,
      text_b: conflict.text_b ?? null,
      between: asArray(conflict.between),
      deferred: findDeferred(conflict.id, conflict.renders_to),
    })
  }
  // 5) A2 低置信规则（未由 OQ 覆盖时转成问题）
  const oqText = asArray(req.open_questions).map((q) => `${q.question ?? ''} ${q.raised_from ?? ''}`).join('\n')
  for (const rule of asArray(req.rules)) {
    if (rule.confidence !== 'low' || rule.decision_status === 'rejected') continue
    if (oqText.includes(rule.id)) continue
    raw.push({
      q_id: existingQ(rule),
      blocking: true,
      source_type: 'LOW_RULE',
      source_id: rule.id ?? null,
      raised_from: rule.id ?? null,
      question: `低置信规则 ${rule.id} 的口径需要确认：${rule.description ?? ''}`,
      why_human: '规则来自推断或低置信来源，不能直接作为已确认需求',
      consequence: '未确认前只能按 inferred 处理并 confirmation_required=true',
      owner: rule.owner ?? SYSTEM_OWNER,
      options: ['确认规则口径', '修改规则口径', '暂不纳入本期'],
      status: 'open',
      deferred: findDeferred(rule.id, rule.renders_to),
    })
  }
  // 6) A2 待定决策
  for (const dec of asArray(req.decisions)) {
    if (dec.status !== 'pending') continue
    raw.push({
      q_id: existingQ(dec),
      blocking: dec.blocking === true,
      source_type: 'DECISION',
      source_id: dec.id ?? null,
      raised_from: dec.id ?? null,
      question: `待定决策 ${dec.id}：${dec.question ?? dec.description ?? dec.title ?? ''}`,
      why_human: '决策需由人选定选项，A0/A2 不得代选',
      consequence: dec.consequence ?? '决策未定会使相关规则与 AC 保持 pending',
      owner: dec.owner ?? SYSTEM_OWNER,
      options: asArray(dec.options).map((o) => (typeof o === 'string' ? o : o?.label ?? o?.name ?? JSON.stringify(o))),
      status: 'pending',
      deferred: findDeferred(dec.id, dec.renders_to),
    })
  }
  // 7) 不可自动验证的 AC（非阻断，人工验证方法必须写清）
  for (const ac of asArray(acDoc.acceptance_criteria)) {
    if (ac.automatable !== false) continue
    raw.push({
      q_id: existingQ(ac),
      blocking: false,
      source_type: 'AC_MANUAL',
      source_id: ac.id ?? null,
      raised_from: ac.id ?? null,
      question: `AC ${ac.id} 不可自动化，需人工验证：${ac.title ?? ''}`,
      why_human: ac.non_automatable_reason ?? '该验收标准无法写成自动断言',
      consequence: 'G3 的 notes 必须列出该人工验证项及其 manual_verification',
      owner: ac.owner ?? ac.role_scope ?? SYSTEM_OWNER,
      options: [],
      status: 'open',
      deferred: findDeferred(ac.id, ac.renders_to),
    })
  }

  // 分配稳定的 Q-NNN：优先沿用 renders_to，再按出现顺序补号
  const used = new Set(raw.map((r) => r.q_id).filter(Boolean))
  let seq = 0
  const nextQ = () => {
    do { seq += 1 } while (used.has(`Q-${String(seq).padStart(3, '0')}`))
    const id = `Q-${String(seq).padStart(3, '0')}`
    used.add(id)
    return id
  }
  const items = raw.map((r) => {
    const qId = r.q_id ?? nextQ()
    const match = (answer) => answer && (answer.q_id === qId || (r.source_id && answer.q_id === r.source_id) || (r.raised_from && answer.q_id === r.raised_from))
    const answer = answers.find(match)
    const answered = answer && isNonEmptyString(answer.answer)
    return {
      ...r,
      q_id: qId,
      answered,
      answer: answered ? answer.answer : null,
      answered_by: answered ? answer.answered_by ?? null : null,
      answered_at: answered ? answer.answered_at ?? null : null,
      answer_source: answered ? answer.source ?? null : null,
      status: answered ? 'answered' : r.status,
      blocking: r.blocking === true,
    }
  })
  return items
}

/** 把问题按阻断/非阻断分组，保持出现顺序。 */
export function partitionQuestions(items) {
  const list = asArray(items)
  return {
    blocking: list.filter((q) => q.blocking === true),
    nonBlocking: list.filter((q) => q.blocking !== true),
  }
}

function lineScalar(v) {
  if (v === null || v === undefined || v === '') return '_(未填写)_'
  return String(v).replace(/\n+/g, ' ')
}

/** 渲染 ART-26（问题文档）。纯函数、确定性输出（不含当前时间）。 */
export function renderArt26(usId, art) {
  const questions = collectQuestions(art)
  const { blocking, nonBlocking } = partitionQuestions(questions)
  const manifest = asObject(art['ART-00'])
  const sourceVersions = [
    `ART-10:v${asObject(asObject(art['ART-10']).artifact).version ?? '?'}`,
    `ART-20:v${asObject(asObject(art['ART-20']).artifact).version ?? '?'}`,
    `ART-25:v${asObject(asObject(art['ART-25']).artifact).version ?? '?'}`,
  ].join(' / ')

  const lines = []
  lines.push(`# ${usId} 待确认问题（${questions.length} 条，其中阻断 ${blocking.length} 条）`)
  lines.push('')
  lines.push(`> 来源 ${sourceVersions} · 本文件是视图，由适配器机械渲染，不参与判定`)
  lines.push('> 答复方式：由责任人回答后，A0 逐条录入 ART-00.answers[]，再重渲染本文件；不要直接改本文件的其他部分。')
  lines.push('')

  const renderItem = (q, index) => {
    lines.push(`### ${q.q_id} · ${q.blocking ? '阻断' : '非阻断'} · 来自 ${q.source_type}${q.source_id ? ` ${q.source_id}` : ''} · 责任人：${lineScalar(q.owner)}`)
    lines.push(`- **问题**：${lineScalar(q.question)}`)
    if (q.why_human) lines.push(`- **为什么必须由人答**：${lineScalar(q.why_human)}`)
    if (q.text_a || q.text_b) {
      lines.push(`- **冲突双方**：${lineScalar(q.text_a)} ｜ ${lineScalar(q.text_b)}${q.between?.length ? `（${q.between.join(' / ')}）` : ''}`)
    }
    if (q.consequence) lines.push(`- **不答的后果**：${lineScalar(q.consequence)}`)
    if (asArray(q.options).length > 0) {
      lines.push(`- **可选答复**：${q.options.map((o, i) => `${String.fromCharCode(65 + i)}) ${o}`).join('  ')}`)
    }
    if (q.deferred) {
      lines.push(`- **延期登记**：责任人 ${lineScalar(q.deferred.owner)} · 期限 ${lineScalar(q.deferred.due)}${q.deferred.note ? ` · ${q.deferred.note}` : ''}`)
    }
    if (q.answered) {
      lines.push(`- **答复（已录入）**：${lineScalar(q.answer)}`)
      lines.push(`  - 答复人：${lineScalar(q.answered_by)} · 答复时间：${lineScalar(q.answered_at)}${q.answer_source ? ` · 来源：${q.answer_source}` : ''}`)
    } else {
      lines.push(`- **答复**：＿＿＿＿＿＿＿＿＿＿＿＿＿＿`)
    }
    lines.push('')
    if (index === 0) lines.push('')
  }

  lines.push('## 一、阻断项（不答则 G1 不得通过）')
  lines.push('')
  if (blocking.length === 0) lines.push('_(无阻断项)_')
  else blocking.forEach((q, i) => renderItem(q, i))
  lines.push('')
  lines.push('## 二、非阻断项（可延后，但需记责任人与期限）')
  lines.push('')
  if (nonBlocking.length === 0) lines.push('_(无非阻断项)_')
  else nonBlocking.forEach((q, i) => renderItem(q, i))
  lines.push('')
  lines.push('---')
  lines.push('')
  lines.push(`> 本文件由 \`node .cac/lib/verify.mjs --us ${usId} --render ART-26\` 从 ART-10 / ART-20 / ART-25 / ART-00 机械生成。`)
  lines.push('> 需要补充答复时，写入 ART-00.answers[]（q_id / answer / answered_by / answered_at / source），不要改本文件。')
  lines.push('')
  if (!isNonEmptyString(manifest.status)) {
    // manifest 缺失时仍然渲染；不额外生成信息
  }
  return lines.join('\n')
}
