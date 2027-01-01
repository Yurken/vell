import { expect, test } from 'vitest'
import { createProject, type MemoryRange } from '../../shared/model'
import { splitsIdentifier } from '../search/identifiers'
import { memoryContext, memoryRecords, memoryReview, permittedHistory, saveMemory } from './memories'
import { originState, requestedOrigin, reviewSelection } from './memoryOrigin'
import { findQuote, quoteKey } from './memoryQuoteKey'
import { materialIssue } from './shared'

test('找回选段只提示当前版本的候选位置，不续用记忆或跨字段引用', () => {
  const p = createProject('核对')
  const before = 'R28 对照 MR=0.347'
  p.notes.push({ id: 'n', title: 'R28', text: before, modified: 1, source: { paperId: 'x', page: 1, quote: '说明' } })
  const note = p.notes[0]
  const args = { text: '实验数据', noteId: 'n', sourceQuote: 'MR=0.347', recall: 'always' as const }
  const saved = saveMemory(p, args)
  const item = p.assistantMemories![0]
  const original = structuredClone(item)
  const locate = () => memoryRecords(p, undefined, undefined, true)[0]?.reviewRange
  for (const text of [before + '9', before + '%', before + '\n' + before, 'R29 对照 MR=0.347', '新结论']) {
    note.text = text
    expect(locate(), text).toBeUndefined()
    expect(memoryContext(p, '问', '问', 8192).selected).toEqual([])
  }
  note.source!.quote = before
  expect(locate()).toBeUndefined()
  note.text = '新说明\n' + before
  expect(locate()).toBeUndefined()
  note.source!.quote = '说明'
  const next = '旧版已停用\n' + before + '\n见附录'
  note.text = next
  const start = next.indexOf('MR=')
  const range = { field: 'text', start, end: start + args.sourceQuote.length }
  expect(locate()).toEqual(range)
  expect(memoryRecords(p)[0]).not.toHaveProperty('reviewRange')
  expect(memoryRecords(p, undefined, undefined, true)[0]).not.toHaveProperty('sourceRange')
  expect(JSON.stringify(memoryRecords(p, undefined, undefined, true))).not.toMatch(/0\.347|quoteKey|旧版已停用/)
  const { record, quote, status } = originState(p, item.origin!)
  expect(quote).toBeUndefined()
  expect(status).toBe('changed')
  expect(reviewSelection(record!, item.origin!)?.quote).toBe(args.sourceQuote)
  expect(memoryReview(p, { ...args, memoryId: item.id }).fields).toContainEqual(['选段上下文', next])
  expect(memoryContext(p, '问', '问', 16384).suffix).toBe('')
  expect(item).toEqual(original)
  const updated = saveMemory(p, { ...args, memoryId: item.id, updated: saved.updated })
  expect(updated).toMatchObject({ memoryId: item.id, sourceStatus: 'current', sourceRange: range })
  expect(updated.updated).toBeGreaterThan(saved.updated)
  expect(memoryContext(p, '问', '问', 16384).selected).toEqual([item])
})

test('原文定位适配换行、表情和长文，并单独校验滚动值相同的不同字符串', () => {
  for (const quote of ['A', 'Aa', '中文🌱\r\n多行', '🔥'.repeat(400)]) {
    const key = quoteKey(quote)
    const text = 'BB'.repeat(4) + '文'.repeat(110000) + quote
    expect(findQuote(text, key, quote.length)).toBe(quote.replace(/\r\n/g, '\n'))
    expect(findQuote('BB', key, quote.length)).toBeUndefined()
  }
  expect(quoteKey('Aa').slice(0, 12)).toEqual(quoteKey('BB').slice(0, 12))
})

test('PDF、网页和实验只在原字段找回原句，版本未变时不返回候选', () => {
  const p = createProject('核对')
  p.notes.push({ id: 'n', text: '注释', modified: 1,
    source: { paperId: 'p', page: 1, quote: 'PDF 原句' },
    web: { id: 'w', url: 'https://example.org', title: '网页', accessed: '2026-12-31',
      authors: '', year: '', doi: '', quote: '网页原句' } })
  p.runs.push({ id: 'r', name: 'R2', config: '', log: '', created: 1, result: '实测=0.35' })
  for (const [i, sourceQuote] of ['PDF 原句', '网页原句', '实测=0.35'].entries()) {
    saveMemory(p, { text: '记忆' + i, sources: [{ ...(i === 2 ? { runId: 'r' } : { noteId: 'n' }), sourceQuote }] })
  }
  const read = () => memoryRecords(p, undefined, undefined, true)
  expect(read()).toEqual([])
  p.notes[0].source!.quote = '页首\nPDF 原句'
  p.notes[0].web!.quote = '网页原句\n页末'
  p.runs[0].result = '🙂实测=0.35'
  expect(read().map((row) => row.reviewRange)).toEqual([
    { field: 'pdf', start: 3, end: 9 }, { field: 'web', start: 0, end: 4 }, { field: 'result', start: 2, end: 9 },
  ])
  p.runs[0].expected = p.runs[0].result
  p.runs[0].result = '实测=0.353'
  expect(read()[2].reviewRange).toBeUndefined()
})

test('只拒绝编号内部的边界，保留原始 UTF-16 坐标和不同编号之间的分隔符', () => {
  const ids = ['R280', 'TKG-042_A', 'R28-1', 'R2.5.10', 'ＴＫＧ－４２＿Ａ', '𝑅₂₈', 'R−28', 'run' + '8'.repeat(95)]
  for (const id of ids) {
    const prefix = '🌿 试验\r\n**'
    const text = prefix + id + '**。'
    let at = prefix.length
    expect(splitsIdentifier(text, at)).toBe(false)
    for (const char of id) {
      at += char.length
      expect(splitsIdentifier(text, at), text + ' @' + at).toBe(at < prefix.length + id.length)
    }
  }
  for (const [left, right] of [
    ['R28', '–R29'], ['R28–', 'R29'], ['TKG-42_A-', 'R31'], ['R32', '.md'],
    ['R1.5', '.'], ['正文', 'R35'], ['R35', '和R36'], ['a', 'bc'], ['0.', '347'],
  ])
    expect(splitsIdentifier(left + right, left.length), left + '|' + right).toBe(false)
})

test('笔记正文、网页与 PDF 摘录、实测结果都检查选段两端，失败时不写入或透露上下文', () => {
  const p = createProject('核对')
  p.notes.push({
    id: 'n', text: '🌱\r\n本轮编号 R280，正文。', modified: 1,
    source: { paperId: 'P', page: 3, quote: '参照 TKG-42_A 结果' },
    web: {
      id: 'page',
      title: '素材',
      url: 'https://example.org',
      authors: '',
      year: '',
      doi: '',
      accessed: '2026-12-31',
      quote: '配套版本 V2.15.6。',
    },
  })
  p.runs.push({ id: 'r', name: '调试', created: 1, config: '', log: '', result: '测量 Ｒ１０－２，MRR=0.347。' })
  for (const sourceQuote of ['本轮编号 R28', '280，正文', 'TKG-42', '42_A 结果', 'V2.15', '15.6。', 'Ｒ１０', '１０－２']) {
    const source = sourceQuote.includes('１０') ? { runId: 'r' } : { noteId: 'n' }
    expect(() => saveMemory(p, { ...source, text: '结论', sourceQuote })).toThrow('请选取完整的编号，包括前缀和后缀。')
  }
  expect(p.assistantMemories).toBeUndefined()
  for (const [field, sourceQuote] of [
    ['text', '🌱\n本轮编号 R280'], ['pdf', 'TKG-42_A'], ['web', 'V2.15.6'], ['result', 'Ｒ１０－２'],
  ]) {
    const source = field === 'result' ? { runId: 'r' } : { noteId: 'n' }
    const origin = requestedOrigin(p, { ...source, sourceQuote })!
    expect(origin.range?.field).toBe(field)
    expect(originState(p, origin).quote?.replace(/\r\n/g, '\n')).toBe(sourceQuote)
  }
})

test('多处同文即使只有一处是完整编号也要用户补全上下文，不能代选另一处', () => {
  const p = createProject('核对')
  const note = { id: 'a', text: '第一条 R280\r\n第二条 R28。', modified: 1 }
  p.notes.push(note)
  expect(() => requestedOrigin(p, { noteId: note.id, sourceQuote: 'R28' })).toThrow(/出现多次/)
  const origin = requestedOrigin(p, { noteId: note.id, sourceQuote: '第二条 R28' })!
  expect(origin.range?.start).toBe(note.text.indexOf('第二条'))
})

test('笔记正文、PDF 和网页选段都保留数值的符号、精度及百分比，截短的旧选段暂停使用', () => {
  const p = createProject('核对')
  p.notes.push({
    id: 'n', modified: 1, text: '🌾\r\n验证集误差 −0.347，补充。',
    source: { paperId: 'P', page: 1, quote: '测试集增量 +２．６Ｅ－３‰。' },
    web: {
      id: 'page', title: '资料', url: 'https://example.org', authors: '', year: '', doi: '',
      accessed: '2026-12-31', quote: '报告准确率 92.06\u202f%。',
    },
  })
  for (const [field, value] of [['text', '−0.347'], ['pdf', '+２．６Ｅ－３‰'], ['web', '92.06\u202f%']]) {
    const ref = requestedOrigin(p, { noteId: 'n', sourceQuote: value })!
    expect(ref.range?.field).toBe(field)
    expect(originState(p, ref).quote).toBe(value)
    for (const sourceQuote of [value.slice(1), value.slice(0, -1)]) {
      expect(() => saveMemory(p, { noteId: 'n', sourceQuote, text: '记录指标' })).toThrow(/完整的数值/)
    }
    const end = ref.range!.start + value.slice(0, -1).trimEnd().length
    const clipped = { ...ref, range: { ...ref.range!, end } }
    expect(originState(p, clipped)).toMatchObject({ status: 'changed', quote: undefined })
  }
  expect(p.assistantMemories).toBeUndefined()
})

test('审批上下文向内收缩，保留本行的限定词，避免显示两端残缺的数值', () => {
  const p = createProject('核对')
  const sourceQuote = '本轮实测 0.347。'
  const left = '前'.repeat(72) + '排除后，'
  const right = '暂定，' + '后'.repeat(73)
  const text = '−0.459%' + left + sourceQuote + right + '＋２．４Ｅ－３‰'
  p.notes.push({ id: 'n', modified: 1, text })
  const review = memoryReview(p, { noteId: 'n', sourceQuote, text: '记录指标' })
  expect(review.fields).toContainEqual(['选段上下文', left + sourceQuote + right])
})

test('长实测表末尾的符号、指数和百分号不得截断，复用选段也要检查边界', () => {
  const p = createProject('测量')
  const prefix = '初值=0.235；'.repeat(4000)
  const value = '−1.25e-03％'
  p.runs.push({ id: 'r', name: '校准', config: '', log: '', created: 1, result: prefix + '误差=' + value + '。' })
  const ref = requestedOrigin(p, { runId: 'r', sourceQuote: value })!
  expect(originState(p, ref).quote).toBe(value)
  for (let i = 1; i < value.length; i++) {
    const end = ref.range!.start + i
    const clipped = { ...ref, range: { ...ref.range!, end } }
    expect(originState(p, clipped).status).toBe('changed')
    const sourceQuote = '误差=' + value.slice(0, i)
    expect(() => requestedOrigin(p, { runId: 'r', sourceQuote })).toThrow(/完整的实测数值/)
  }
})

test('已保存的无效选段进入待核对并停止自动、手动及历史使用，重选后恢复', () => {
  const p = createProject('核对')
  p.notes.push({ id: 'n', text: 'R280 实测记录', modified: 1 })
  saveMemory(p, { noteId: 'n', text: '记录实测值', recall: 'always', sourceQuote: 'R280' })
  const m = p.assistantMemories![0]
  const original = m.origin!.range!
  const ref = { id: m.id, updated: m.updated }
  p.messages.push({ id: 'turn', question: '处理', answer: '答', sessionId: p.sessionId, memoryRefs: [ref] })
  const marks = [{ id: 'x', text: m.text, label: '记忆', memoryId: m.id, memoryUpdated: m.updated }]
  expect(memoryContext(p, '继续', '', 16384).selected).toHaveLength(1)
  for (const change of [{ end: 3 }, { start: 1 }, { start: -1 }, { end: 1.25 }, { field: 'constructor' }]) {
    m.origin!.range = { ...original, ...change } as MemoryRange
    expect(originState(p, m.origin!)).toMatchObject({ status: 'changed', quote: undefined })
    expect(memoryRecords(p, undefined, undefined, true)[0]).not.toHaveProperty('sourceRange')
    expect(memoryContext(p, '继续', '', 16384).selected).toHaveLength(0)
    expect(materialIssue(p, marks)).toContain('出处')
    expect(permittedHistory(p, new Map([['turn', 'project']])).history.size).toBe(0)
  }
  const fixed = saveMemory(p, { memoryId: m.id, text: m.text, noteId: 'n', sourceQuote: 'R280' })
  expect(fixed.sourceStatus).toBe('current')
  expect(fixed.updated).toBeGreaterThan(ref.updated)
  expect(memoryContext(p, '继续', '', 16384).selected).toHaveLength(1)
})
