import { expect, test } from 'vitest'
import { createProject, freshConversation, type MemoryScope } from '../../shared/model'
import {
  deleteMemory,
  matchingMemories,
  memoryContext,
  memoryRecords,
  memoryReview,
  memoryRevision,
  permittedHistory,
  recallModes,
  rememberCommand,
  saveMemory,
  setMemoryPause,
} from './memories'
import { conversationPlan, estimateTokens } from './conversation'
import { memoryScopes } from './memoryScope'
import { materialIssue } from './shared'
import { needsReview, originState, requestedOrigin } from './memoryOrigin'

test('记忆锚定单个原文选段，拒绝拼接、歧义、空白和无效字符，换行按源文件定位', () => {
  const p = createProject('项目')
  const noteId = 'n'
  const body = '重复\r\n🔥\r\n有效依据\r\n重复'
  p.notes.push({ id: noteId, text: body, modified: 1, source: { paperId: 'p', page: 4, quote: '论文摘录' } })
  const args = { text: '实验约定', noteId, recall: 'always' as const }
  for (const sourceQuote of ['重复', ' ', '有效依据\n重复\n论文摘录', 'X'.repeat(801), '\udfff']) {
    expect(() => saveMemory(p, { ...args, sourceQuote })).toThrow()
  }
  expect(() => saveMemory(p, { text: '结论', sourceQuote: '论文摘录' })).toThrow()
  expect(p.assistantMemories).toBeUndefined()
  const result = saveMemory(p, { ...args, sourceQuote: '🔥\n有效依据' })
  const memory = p.assistantMemories![0]
  expect(result).toMatchObject({ sourceRange: { field: 'text', start: 4, end: 12 } })
  expect(originState(p, memory.origin!).quote).toBe('🔥\r\n有效依据')
  expect(
    JSON.stringify([memory, result, memoryRecords(p), memoryContext(p, '问', '问', 16000)]),
  ).not.toContain('有效依据')
  expect(saveMemory(p, { text: '实验约定', memoryId: memory.id })).toMatchObject({ unchanged: true })
  expect(saveMemory(p, { ...args, sourceQuote: '论文摘录', memoryId: memory.id })).toMatchObject({
    unchanged: false,
    sourceRange: { field: 'pdf', start: 0, end: 4 },
  })
  expect(originState(p, memory.origin!).quote).toBe('论文摘录')
  p.notes[0].source!.quote = '修改后的摘录'
  expect(originState(p, memory.origin!)).toMatchObject({ quote: undefined, status: 'changed' })
  expect(memoryRecords(p)[0]).not.toHaveProperty('sourceRange')
  expect(memoryContext(p, '问', '问', 16000).selected).toHaveLength(0)
})

test('实验只能摘录实测结果，参数、预期、报告和私有日志均不能作为实测选段', () => {
  const p = createProject('项目')
  p.runs.push({
    id: 'r',
    name: '实验',
    config: 'K=5',
    expected: '0.501',
    reported: '0.304',
    log: '私有日志',
    result: 'MRR=0.345',
    created: 1,
  })
  for (const sourceQuote of ['K=5', '0.501', '0.304', '私有日志', '观测结果\nMRR=0.345'])
    expect(() => requestedOrigin(p, { runId: 'r', sourceQuote })).toThrow(/实测结果/)
  for (const sourceQuote of ['0.34', '345', 'MRR=0', '0.3'])
    expect(() => requestedOrigin(p, { runId: 'r', sourceQuote })).toThrow(/完整/)
  const review = memoryReview(p, { text: '本轮基线', runId: 'r', sourceQuote: '0.345' })
  expect(review.fields).toContainEqual(['选段上下文', 'MRR=0.345'])
  expect(JSON.stringify(review)).not.toMatch(/日志|0\.501|0\.304/)
  const origin = requestedOrigin(p, { runId: 'r', sourceQuote: '0.345' })!
  expect(origin.range).toEqual({ field: 'result', start: 4, end: 9 })
  expect(originState(p, { ...origin, range: { field: 'result', start: 30, end: 38 } }).status).toBe('changed')
  p.runs[0].result = 'MRR=0.315'
  expect(originState(p, origin)).toMatchObject({ status: 'changed', quote: undefined })
  p.runs[0].result = '差值=-1.21e-3,同比=6.2%'
  for (const sourceQuote of ['1.21e-3', '-1.21', '6.2'])
    expect(() => requestedOrigin(p, { runId: 'r', sourceQuote })).toThrow(/完整/)
  expect(requestedOrigin(p, { runId: 'r', sourceQuote: '-1.21e-3' })?.range?.field).toBe('result')
})

test('笔记正文在文件中被改动时不再召回旧结论、勾选或受影响的历史，重新核对后只用新版', () => {
  const p = createProject('研究')
  const noteId = 'local-note'
  p.notes.push({ id: noteId, title: '分组方法', text: '2022 前为训练集', modified: 5 })
  const args = { noteId, text: '按年份划分训练集', recall: 'always' as const }
  const saved = saveMemory(p, args)
  const m = p.assistantMemories![0]
  const selection = [{ id: 'picked', memoryId: m.id, memoryUpdated: m.updated, label: '记忆', text: m.text }]
  const recall = () => memoryContext(p, '继续', '继续', 16384)
  expect(saved).toMatchObject({ sourceStatus: 'current', noteId })
  expect(recall().suffix).toContain(args.text)
  expect(recall().suffix).not.toMatch(/local-note|分组方法|2022/)
  expect(JSON.stringify(m)).not.toContain('2022')
  expect(materialIssue(p, selection)).toBeUndefined()
  const granted = new Map<string, MemoryScope>()
  for (const id of ['无关', '引用', '追问']) {
    granted.set(id, 'project')
    p.messages.push({
      id,
      question: id,
      answer: '答',
      sessionId: p.sessionId,
      excludeFromHistory: true,
      memoryRefs: id === '引用' ? [{ id: m.id, updated: m.updated }] : undefined,
    })
  }
  const history = () => [...permittedHistory(p, granted).history]
  expect(history()).toEqual(['无关', '引用', '追问'])
  const before = memoryRevision(p)
  p.notes[0].pinned = true
  expect(memoryRevision(p)).toBe(before)
  p.notes[0].text = '2022 后为训练集'
  expect(memoryRevision(p)).not.toBe(before)
  expect(history()).toEqual(['无关'])
  expect(recall().suffix).toBe('')
  expect(memoryRecords(p, '继续')).toEqual([])
  expect(memoryRecords(p)).toMatchObject([{ sourceStatus: 'changed', noteId }])
  expect(materialIssue(p, selection)).toContain('出处')
  const same = saveMemory(p, { memoryId: m.id, text: args.text })
  expect(same).toMatchObject({ unchanged: true, sourceStatus: 'changed' })
  const checked = saveMemory(p, { memoryId: m.id, updated: saved.updated, ...args })
  expect(checked).toMatchObject({ unchanged: false, sourceStatus: 'current' })
  expect(checked.updated).toBeGreaterThan(saved.updated)
  expect(recall().selected).toEqual([m])
  expect(history()).toEqual(['无关'])
  expect(materialIssue(p, selection)).toContain('重新选择')
})

test('同一结论须同时核对笔记和实验，任一出处变动后不再自动使用、手动勾选或沿用回答', () => {
  const p = createProject('实验')
  p.notes.push({ id: 'plan', text: '基线记录采用对照组', modified: 1 })
  p.runs.push({ id: 'trial', created: 1, name: '试验', config: '条件 A', result: 'MRR=0.347', log: '日志' })
  const note = { noteId: 'plan', sourceQuote: '采用对照组' }
  const run = { runId: 'trial', sourceQuote: '0.347' }
  const sources = [note, run]
  const input = { text: '按基线比较', recall: 'always' as const, sources }
  const { memoryId, updated } = saveMemory(p, input)
  const m = p.assistantMemories![0]
  expect(JSON.stringify(m)).not.toMatch(/采用对照组|MRR|0\.347|日志/)
  expect(saveMemory(p, { memoryId, updated, ...input })).toMatchObject({ unchanged: true })
  expect(memoryContext(p, '复现', '', 8192).suffix).not.toMatch(/采用对照组|MRR|条件 A|日志/)
  p.messages.push({
    id: 'use',
    sessionId: p.sessionId,
    memoryRefs: [{ id: m.id, updated }],
    question: '问题',
    answer: '答',
  })
  const allowed = () => permittedHistory(p, new Map([['use', 'project']])).history.has('use')
  const selection = [{ id: 'picked', memoryId, memoryUpdated: updated, label: '记忆', text: m.text }]
  expect(allowed()).toBe(true)
  expect(materialIssue(p, selection)).toBeUndefined()
  const initial = memoryRevision(p)
  p.runs[0].config = '条件 B'
  expect(memoryRevision(p)).not.toBe(initial)
  expect(allowed()).toBe(false)
  expect(memoryContext(p, '复现', '', 8192).selected).toEqual([])
  expect(materialIssue(p, selection)).toContain('出处')
  expect(memoryRecords(p, undefined, undefined, true)).toMatchObject([
    {
      sourceStatus: 'changed',
      sources: [
        { noteId: 'plan', sourceStatus: 'current', sourceRange: { field: 'text' } },
        { runId: 'trial', sourceStatus: 'changed' },
      ],
    },
  ])
  expect(memoryRecords(p)[0]).not.toHaveProperty('sources.1.sourceRange')
  expect(saveMemory(p, { memoryId, text: input.text })).toMatchObject({
    sourceStatus: 'changed',
    unchanged: true,
  })
  expect(() => saveMemory(p, { memoryId, ...note, text: input.text })).toThrow(/完整/)
  expect(saveMemory(p, { memoryId, updated, ...input })).toMatchObject({
    sourceStatus: 'current',
    unchanged: false,
  })
  expect(allowed()).toBe(false)
  expect(memoryContext(p, '复现', '', 8192).selected).toHaveLength(1)
  p.notes = []
  expect(memoryRecords(p)[0]).toMatchObject({
    sourceStatus: 'missing',
    sources: [{ sourceStatus: 'missing' }, { runId: 'trial', sourceStatus: 'current' }],
  })
  expect(needsReview(p, m)).toBe(true)
  expect(memoryReview(p, { memoryId, ...input, sources: [run] }).fields).toContainEqual([
    '将解除关联',
    '原记录已移除',
  ])
  saveMemory(p, { memoryId, ...input, sources: [run] })
  expect(m.origin?.id).toBe('trial')
  expect(m.additionalOrigins).toBeUndefined()
  expect(needsReview(p, m)).toBe(false)
})

test('多份出处不能混用、重复、过量或只保留验证成功的部分', () => {
  const p = createProject('记录')
  const sources = Array.from({ length: 9 }, (_, i) => ({ noteId: String(i), sourceQuote: '原句' }))
  p.notes = sources.map(({ noteId }) => ({ id: noteId, text: '原句', modified: 1 }))
  for (const bad of [
    { sources },
    { sources: [] },
    { sources: [sources[0], {}] },
    { sources: [sources[0], sources[0]] },
    { sources: [sources[0]], runId: '1' },
    { sources: [sources[0]], sourceQuote: '原句' },
    { sources: [sources[0]], unlinkSource: true },
    { sources: [sources[0], { noteId: '1', sourceQuote: '不存在' }] },
  ])
    expect(() => saveMemory(p, { text: '结论', ...bad })).toThrow()
  expect(p.assistantMemories).toBeUndefined()
  const { memoryId } = saveMemory(p, { text: '结论', sources: sources.slice(0, 8) })
  expect(memoryRecords(p)[0].sources).toHaveLength(8)
  saveMemory(p, { text: '结论', memoryId, unlinkSource: true })
  expect(p.assistantMemories![0]).not.toHaveProperty('origin')
  expect(p.assistantMemories![0]).not.toHaveProperty('additionalOrigins')
})

test('同一笔记多条记忆共用版本检查，重排文件字段不影响匹配，标题、原文或定位变化须立即复核', () => {
  const p = createProject('项目')
  const note = {
    id: 'id',
    modified: 1,
    title: '摘录',
    text: '两个不同决策',
    source: { paperId: 'p', page: 6, quote: '研究问题' },
  }
  p.notes.push(note)
  for (const text of ['首条结论', '次条结论']) {
    saveMemory(p, { noteId: note.id, text, recall: 'always' })
  }
  const count = () => memoryRecords(p, '继续').length
  expect(count()).toBe(2)
  note.source = { quote: '研究问题', page: 6, paperId: 'p' }
  expect(count()).toBe(2)
  note.source.page++
  expect(count()).toBe(0)
  note.source.page--
  expect(count()).toBe(2)
  note.title += '修订'
  expect(count()).toBe(0)
  note.title = '摘录'
  expect(count()).toBe(2)
  note.text = '两个不同条件'
  expect(count()).toBe(0)
  expect(memoryRecords(p, undefined, undefined, true)).toHaveLength(2)
})

test('移除出处保留记忆但不沿用，不按标题重连，解除关联需明确操作', () => {
  const p = createProject('研究')
  const note = { id: 'a', title: '同名', text: '研究笔记', modified: 1 }
  p.notes.push(note)
  const args = { text: '结论', recall: 'always' as const }
  const { memoryId } = saveMemory(p, { ...args, noteId: note.id })
  const before = structuredClone(p.assistantMemories)
  p.notes = [{ ...note, id: 'b' }]
  expect(memoryRecords(p)[0]).toMatchObject({ sourceStatus: 'missing', text: '结论' })
  expect(memoryRecords(p)[0]).not.toHaveProperty('noteId')
  expect(memoryRecords(p, '继续')).toEqual([])
  expect(() => saveMemory(p, { ...args, memoryId, noteId: 'b', unlinkSource: true })).toThrow()
  expect(() => saveMemory(p, { ...args, memoryId, noteId: 'a' })).toThrow()
  expect(() => saveMemory(p, { ...args, memoryId, noteId: 'b', runId: 'a' })).toThrow()
  expect(p.assistantMemories).toEqual(before)
  saveMemory(p, { memoryId, ...args, unlinkSource: true })
  expect(memoryRecords(p, '继续')[0]).not.toHaveProperty('sourceStatus')
  expect(p.assistantMemories![0]).not.toHaveProperty('origin')
})

test('实验出处只允许实测结果，参数、单位或结果变更暂停使用，日志和同名显示顺序不影响版本', () => {
  const p = createProject('实验')
  const run = { id: 'r', name: '对照', config: 'A', result: '0.123', created: 1, log: '私人日志' }
  const args = { runId: 'r', text: '结果使用三位小数', recall: 'relevant' as const }
  for (const status of ['计划中', '失败'] as const) {
    p.runs = [{ ...run, status }]
    expect(() => saveMemory(p, args)).toThrow(/实测/)
  }
  p.runs = [run]
  saveMemory(p, args)
  const m = p.assistantMemories![0]
  p.runs.unshift({ ...run, id: 's', created: 0 })
  run.log += '新增日志'
  expect(originState(p, m.origin!).record?.hit).toMatchObject({ runId: 'r', tab: 'experiments' })
  expect(memoryRecords(p, '结果')).toHaveLength(1)
  expect(JSON.stringify(memoryRecords(p))).not.toMatch(/日志|0\.123/)
  for (const change of [{ config: 'B' }, { unit: '%' }, { result: '0.124' }, { status: '失败' as const }]) {
    p.runs = [{ ...run, ...change }]
    expect(needsReview(p, m)).toBe(true)
    expect(memoryRecords(p, '结果')).toEqual([])
  }
})

test('共用同一实验的选段实时核对实测值和条件，不缓存过期预览或读取私有日志', () => {
  const p = createProject('实验')
  p.runs.push({ id: 'a', created: 1, name: '基线', config: 'K=1', result: 'MRR=0.312', log: '敏感' })
  const run = p.runs[0]
  for (const text of ['基线结果', '分组对照']) {
    saveMemory(p, { runId: run.id, sourceQuote: '0.312', text, recall: 'always' })
  }
  const state = () => originState(p, p.assistantMemories![0].origin!)
  const count = () => matchingMemories(p, '继续').length
  expect(count()).toBe(2)
  run.log = '额外日志'
  expect(count()).toBe(2)
  expect(state().record?.text).not.toMatch(/敏感|日志/)
  for (const field of [
    'name',
    'group',
    'unit',
    'reported',
    'config',
    'revision',
    'seed',
    'dataVersion',
    'environment',
    'interpretation',
  ] as const) {
    const old = run[field]
    run[field] = '新值'
    expect(count()).toBe(0)
    expect(state().quote).toBeUndefined()
    Object.assign(run, { [field]: old })
    expect(count()).toBe(2)
  }
  run.result = 'MRR=0.410'
  expect(count()).toBe(0)
  expect(state().record?.text).toContain('0.410')
  run.result = 'MRR=0.312'
  expect(state().quote).toBe('0.312')
  run.status = '失败'
  expect(count()).toBe(0)
  expect(state().record?.text).not.toContain('0.312')
  run.status = '已记录'
  expect(count()).toBe(2)
  run.sampleCount = 30
  expect(count()).toBe(0)
})

test('只有明确的记住指令进入本地保存，更新保留原权限，过期修改不能重建或覆盖', () => {
  expect(rememberCommand(' 请记住： 用中文\n先列结论 ')).toMatchObject({
    text: '用中文\n先列结论',
    scope: 'project',
  })
  expect(rememberCommand('论文提到记住：不适用')).toBeUndefined()
  expect(rememberCommand('你记住了吗？')).toBeUndefined()
  const p = createProject('A')
  const first = saveMemory(p, { text: '偏好', recall: 'always' })
  const next = saveMemory(p, { memoryId: first.memoryId, text: '偏好2', updated: first.updated })
  expect(next.recall).toBe('always')
  expect(next.updated).toBeGreaterThan(first.updated)
  expect(() => deleteMemory(p, first.memoryId, first.updated)).toThrow()
  expect(() => saveMemory(p, { ...first, text: '旧编辑' })).toThrow()
  expect(() => saveMemory(p, { text: ' 偏好2 ' })).toThrow()
  deleteMemory(p, next.memoryId, next.updated)
  expect(() => saveMemory(p, { ...first, text: '旧编辑' })).toThrow()
  expect(p.assistantMemories).toEqual([])
})

test('快捷记忆指令中的适用范围随草稿保留，切换范围不改动内容，未知范围不能退回整个项目', () => {
  const draft = '请记住: 先列结论\n保留原文：注意标点  '
  for (const value of memoryScopes) {
    const scoped = rememberCommand(draft)!.withScope(value)
    const next = rememberCommand(scoped)!
    expect(next).toMatchObject({ text: '先列结论\n保留原文：注意标点', scope: value })
    expect(next.withScope('project')).toBe(draft)
  }
  expect(rememberCommand('记住(未知模块)：只在这里使用')).toMatchObject({
    text: '只在这里使用',
    scope: undefined,
  })
  expect(rememberCommand('记住（PDF阅读）：先列术语')?.scope).toBe('pdf')
  expect(rememberCommand('请记住(PDF): 先列术语')?.scope).toBe('pdf')
})

test('中文、英文关键词可跨会话匹配，只选择当前项目，手动记忆不自动发给模型', () => {
  const p = createProject('A')
  const q = createProject('B')
  saveMemory(p, { text: '文献的中文标题' })
  saveMemory(p, { text: 'xERTE 模型的标注', recall: 'relevant' })
  saveMemory(p, { text: '文献采用 IEEE 引用', recall: 'relevant' })
  saveMemory(p, { text: '写作时用中文', recall: 'always' })
  const question = 'Xerte文献综述'
  const recall = memoryContext(p, question, question, 8192)
  expect(recall.selected[0].recall).toBe('always')
  expect(recall.suffix).toContain('IEEE')
  expect(recall.suffix).toContain('xERTE')
  expect(recall.suffix).not.toContain('标题')
  expect(memoryContext(p, '描述方案', '描述方案', 8192).selected).toHaveLength(1)
  expect(memoryContext(q, question, question, 8192).suffix).toBe('')
  saveMemory(p, { text: '已停用', memoryId: recall.selected[0].id, recall: 'manual' })
  expect(memoryContext(p, '描述方案', '描述方案', 8192).suffix).toBe('')
})

test('相关记忆精确区分实验编号，比较多个实验时只带入点名项和通用偏好', () => {
  const p = createProject('A')
  const keep = '实验指标显示三位小数'
  const first = 'TKG-42 批量大小为 24'
  const other = 'TKG-98 批量大小尚未确定'
  const a = 'R28 的实测 MRR 为 0.347'
  const b = 'R29 的实测 MRR 为 0.361'
  const generic = '正文 MRR 采用小数'
  const pair = 'TKG-42 在 R28 的实测结果'
  saveMemory(p, { text: keep, recall: 'always' })
  for (const text of [first, other, 'TKG-420 批量大小为 20', a, b, generic, pair])
    saveMemory(p, { text, recall: 'relevant' })
  const recall = (q: string) => memoryContext(p, q, q, 128000).selected.map((m) => m.text)
  expect(recall('TKG-98 的批量大小')).toEqual([keep, other])
  expect(recall('TKG-31 的批量大小')).toEqual([keep])
  expect(recall('对比 TKG-42 和 tKg_98 的批量大小').sort()).toEqual([keep, first, other, pair].sort())
  for (const q of ['ＴＫＧ－４２', 'TKG‑42', 'tkg42', 'TKG−42']) {
    expect(recall(q).sort()).toEqual([keep, first, pair].sort())
  }
  expect(recall('R27 的 MRR')).toEqual([keep, generic])
  expect(recall('R28 的 MRR')).toEqual([keep, a, pair, generic])
  expect(recall('TKG-42 在 R29 的 MRR')).not.toContain(pair)
  expect(recall('TKG 的批量大小')).toContain(other)
  expect(memoryRecords(p, 'R27 的 MRR').map((row) => row.text)).toEqual([keep, generic])
  p.assistantMemories!.find((m) => m.text === a)!.text = 'R27 的实测 MRR 为 0.345'
  expect(recall('R27 的 MRR')).toEqual([keep, 'R27 的实测 MRR 为 0.345', generic])
})

test('编号只在关联实验或笔记标题出现时，拒绝冲突编号，不从出处扩大自动匹配', () => {
  const p = createProject('实验')
  p.notes = [{ id: 'n', text: '# TKG-42_A 内部说明\nMRR=0.347', modified: 1 }]
  p.runs = [{ id: 'r', name: 'R28-1', result: 'MRR=0.347', config: '', log: '', created: 1 }]
  const fact = '实测 MRR 为 0.347。'
  const style = 'MRR 使用三位小数'
  const sources = [{ noteId: 'n' }, { runId: 'r' }]
  saveMemory(p, { text: style, recall: 'relevant' })
  saveMemory(p, { text: fact, recall: 'relevant', sources })
  for (const q of ['R27 MRR', 'R28 MRR', 'R28-2 MRR', 'TKG-42_B MRR', 'R28-1 TKG-42_B MRR']) {
    expect(memoryContext(p, q, q, 128000).selected.map((m) => m.text)).toEqual([style])
    expect(memoryRecords(p, q).map((r) => r.text)).toEqual([style])
  }
  expect(memoryRecords(p, 'R28-1')).toEqual([])
  const match = memoryContext(p, 'R28-1 TKG_42_A MRR', '', 128000)
  expect(match.suffix).toContain(fact)
  expect(match.suffix).not.toMatch(/内部说明|R28|TKG/)
  p.runs[0].result = 'MRR=0.401'
  expect(memoryContext(p, 'R28-1 MRR', '', 128000).suffix).not.toContain(fact)
})

test('带出处的记忆不会因长问题碰巧重合两个汉字而自动带出，短查询和明确主题仍可匹配', () => {
  const p = createProject('项目')
  p.notes = [
    { id: 'train', text: '仅在训练集上拟合。', modified: 1 },
    { id: 'batch', text: 'Batch size = 16', modified: 2 },
  ]
  const scale = '数据预处理\n标准化参数仅在训练集上拟合。'
  const gpu = '显存排查\n受显存限制，R28 的 batch size 为 16。'
  saveMemory(p, { text: scale, noteId: 'train', recall: 'relevant' })
  saveMemory(p, { text: gpu, noteId: 'batch', recall: 'relevant' })
  const matches = (q: string) => {
    const texts = memoryContext(p, q, q, 128000).selected.map((m) => m.text)
    expect(memoryRecords(p, q).map((m) => m.text)).toEqual(texts)
    return texts
  }
  for (const q of ['蒸馏水的标准沸点是多少？', '游泳训练应该如何安排休息？', '询问本次活动的参与人数限制'])
    expect(matches(q)).toEqual([])
  expect(matches('拟合')).toEqual([scale])
  expect(matches('我想核实一下之前模型的「拟合」细节')).toEqual([scale])
  expect(matches('标准化参数如何计算？')).toEqual([scale])
  expect(matches('我想了解这次运行占用多少显存')).toEqual([gpu])
  expect(matches('查询之前 R28 的评测结果')).toEqual([gpu])
  expect(matches('能帮忙回忆一下 batch 是多少吗？')).toEqual([gpu])
  expect(memoryRecords(p)).toHaveLength(2)
})

test('长问句明确点出的主题可以召回，跨词截出的半个词不算第二个命中', () => {
  const p = createProject('项目')
  const split = '切分策略\n训练集与测试集按时间切分。另见 [[数据预处理]]'
  const scale = '数据预处理\n标准化参数仅在训练集上拟合。'
  const metric = '效果复核\n长预测窗口的误差增大。'
  for (const [i, text] of [scale, metric, split].entries()) {
    p.notes.push({ id: String(i), text, modified: i + 1 })
    saveMemory(p, { text, noteId: String(i), recall: 'relevant' })
  }
  const recall = (q: string) => memoryContext(p, q, q, 128000).selected.map((m) => m.text)
  expect(recall('请帮我梳理足球训练集训营安排')).toEqual([])
  expect(recall('我们有几次能力测试需要准备？')).toEqual([])
  expect(recall('我想核实一下先前模型如何做的拟合')).toEqual([scale])
  expect(recall('汇总论文里关于误差的现象')).toEqual([metric])
  expect(recall('请总结论文里关于窗口的讨论')).toEqual([metric])
  expect(recall('讨论航天器的发射窗口变化')).toEqual([])
  expect(recall('怎么比较两只手表的误差？')).toEqual([])
  expect(recall('训练集的划分方法是什么？').sort()).toEqual([split, scale].sort())
  expect(recall('如何做训练数据的预处理？')[0]).toBe(scale)
  expect(recall('训练集')).toHaveLength(2)
  expect(recall('核对预处理时的“拟合”')).toContain(scale)
})

test('词界不稳定时独立的第二个关键词可佐证，单个弱线索不会跨句触发', () => {
  const p = createProject('项目')
  const records = [
    '样本划分\n测试集在最终盲评时解封。',
    '中文分词\n将超长文本从右侧截断。',
    '图像缩放\n下采样前启用抗锯齿。',
    '红外测温\n拍摄前标定红外相机。',
  ]
  for (const [i, text] of records.entries()) {
    p.notes.push({ id: String(i), text, modified: i + 1 })
    saveMemory(p, { text, noteId: String(i), recall: 'relevant' })
  }
  const recall = (q: string) => memoryRecords(p, q).map((m) => m.text)
  expect(recall('分别确认中文分词方案和测试集解封的时间。').sort()).toEqual(records.slice(0, 2).sort())
  expect(recall('帮我核实一下，之前决定什么时候才能开始盲评？')).toEqual([records[0]])
  expect(recall('请按最初的记录说明一下，标定用的是什么东西？')).toEqual([records[3]])
  expect(recall('准备在下周测试集成电路的耐热性')).toEqual([])
  expect(recall('水下采样时怎样给珊瑚礁的沉积物分装编号？')).toEqual([])
  expect(recall('那位网红外卖店主什么时候开始直播？')).toEqual([])
  expect(recall('请确认之前的决定。那个设备标定哪个人负责？')).toEqual([])
  expect(recall('我准备把方法部分写得更准确一些，之前是从哪边截断的？')).toEqual([records[1]])
  expect(recall('下采样')).toEqual([records[2]])
})

test('追问已约定的对象不依赖后面动词的分词，普通修饰语不能单独带出一条记忆', () => {
  const p = createProject('文稿')
  const rule = '图例放绘图区左上角，空白区域留给标注。'
  p.notes.push({ id: 'n', text: rule, modified: 1 })
  saveMemory(p, { text: rule, noteId: 'n', recall: 'relevant' })
  const recall = (q: string) => memoryRecords(p, q).map((m) => m.text)
  expect(recall('之前咱们说把图例放在哪来着？')).toEqual([rule])
  expect(recall('之前我们约定将图例放在哪里？')).toEqual([rule])
  expect(recall('我上次问过，如何去掉文档最后的空白页？')).toEqual([])
  saveMemory(p, { text: '最后一次约定另行存档。', noteId: 'n', recall: 'relevant' })
  expect(recall('我记不清图例最后怎么定的了。')).toEqual([rule])
})

test('跳过超长记忆，限制上下文，不截断，不自动加入疑似凭据', () => {
  const p = createProject('A')
  for (const text of ['密码：123456', 'api_key=abcd', ' ', 'x'.repeat(10001)])
    expect(() => saveMemory(p, { text, recall: 'always' })).toThrow()
  saveMemory(p, { text: '短偏好', recall: 'always' })
  expect(() => saveMemory(p, { text: '长偏好'.repeat(1200), recall: 'always' })).toThrow(/太长/)
  saveMemory(p, { text: '长偏好'.repeat(400), recall: 'always' })
  p.assistantMemories!.push({ id: 'external', updated: 123, text: 'api_key=abcd', recall: 'always' })
  const result = memoryContext(p, '请总结', '请总结', 4096)
  expect(result.suffix).toContain('短偏好')
  expect(result.suffix).not.toMatch(/长偏好|abcd/)
  expect(result.skipped).toBe(1)
  expect(estimateTokens(result.suffix)).toBeLessThanOrEqual(4096 * 0.12)
  expect(memoryContext(p, 'a', 'x'.repeat(63999), 128000).suffix).toBe('')
  expect(memoryContext(p, 'a', '字'.repeat(3100), 4096).suffix).toBe('')
})

test('自动使用上限只限制本轮提示，候选和分页仍保留其他匹配项，不改动原顺序', () => {
  const p = createProject('较多偏好')
  const question = '请总结这篇论文'
  p.assistantMemories = Array.from({ length: 18 }, (_, i) => ({
    id: 'm' + i,
    text: '写作要求第' + (i + 1) + '条',
    updated: 100 + i,
    recall: 'always',
  }))
  const eligible = matchingMemories(p, question)
  expect(eligible).toHaveLength(18)
  expect(eligible[0].id).toBe('m17')
  expect(memoryRecords(p, question).map((r) => r.id)).toEqual(eligible.map((m) => m.id))
  const automatic = memoryContext(p, question, question, 16384)
  expect(automatic.selected).toEqual(eligible.slice(0, 16))
  expect(automatic.skipped).toBe(2)
  expect(automatic.suffix).not.toMatch(/写作要求第[12]条/)
  expect(p.assistantMemories[0].id).toBe('m0')
  setMemoryPause(p, 'm17', true)
  const next = memoryContext(p, question, question, 16384)
  expect(next.selected).toEqual(eligible.slice(1, 17))
  expect(next.skipped).toBe(1)
})

test('新增记忆不打断追问，修改已用记忆只撤销受影响的回答和后续引用', () => {
  const p = createProject('A')
  const m = saveMemory(p, { text: '原偏好', recall: 'always' })
  const turns = ['before', 'used', 'follow']
  p.messages = turns.map((id) => ({ id, question: '问题', answer: '答复', sessionId: p.sessionId }))
  p.messages[1].memoryRefs = [{ id: m.memoryId, updated: m.updated }]
  const granted = new Map(turns.map((id) => [id, 'project'] as const))
  saveMemory(p, { text: '新偏好', recall: 'always' })
  expect([...permittedHistory(p, granted).history]).toEqual(turns)
  saveMemory(p, { memoryId: m.memoryId, text: '更新原偏好' })
  expect([...permittedHistory(p, granted).history]).toEqual(['before'])
})

test('暂停只影响本会话自动召回，不占用额度，不改变历史引用，换会话和恢复时遵循原设置', () => {
  const p = createProject('A')
  const manual = saveMemory(p, { text: '手动资料' })
  expect(() => setMemoryPause(p, manual.memoryId, true)).toThrow(/手动/)
  const ref = saveMemory(p, { text: '摘要先说明结果', recall: 'relevant', scope: 'write' })
  p.view = 'write'
  const recall = () => memoryContext(p, '写摘要', '写摘要', 8192)
  expect(recall().suffix).toContain('先说明结果')
  const before = memoryRevision(p)
  expect(setMemoryPause(p, ref.memoryId, true)).toMatchObject({ paused: true, scope: 'write' })
  expect(memoryRevision(p)).not.toEqual(before)
  expect(recall()).toEqual({ suffix: '', skipped: 0, conflicts: 0, selected: [] })
  expect(p.assistantMemories?.[1]?.updated).toBe(ref.updated)
  setMemoryPause(p, ref.memoryId, false)
  expect(memoryRevision(p)).toEqual(before)
  expect(recall().suffix).toContain('先说明结果')
  setMemoryPause(p, ref.memoryId, true)
  saveMemory(p, { memoryId: ref.memoryId, text: '摘要写结论' })
  expect(recall().suffix).toBe('')
  expect(() => setMemoryPause(p, ref.memoryId, false, ref.updated)).toThrow(/已更改/)
  Object.assign(p, freshConversation(p))
  expect(recall().suffix).toContain('摘要写结论')
  expect(memoryContext(p, '继续', '', 8192).suffix).toBe('')
  p.view = 'experiments'
  expect(recall().suffix).toBe('')
  const revision = memoryRevision(p)
  Object.assign(p, freshConversation(p))
  expect(memoryRevision(p)).not.toBe(revision)
})

test('自动记忆按当前模块与关键词共同筛选，编辑和手动停用不会意外扩大范围', () => {
  const p = createProject('项目')
  const list = (q = '引言') => memoryContext(p, q, q, 32000).selected.map((m) => m.text)
  saveMemory(p, { text: '中文', recall: 'always' })
  const note = saveMemory(p, { text: '引言要简短', recall: 'relevant', scope: 'write' })
  expect(list()).toEqual(['中文'])
  p.view = 'write'
  expect(list()).toEqual(['中文', '引言要简短'])
  expect(list('其他')).toEqual(['中文'])
  const edit = { memoryId: note.memoryId, text: '引言只写两段' }
  expect(saveMemory(p, { ...edit, recall: 'manual' }).scope).toBe('write')
  expect(list()).toEqual(['中文'])
  expect(saveMemory(p, { ...edit, recall: 'relevant' }).scope).toBe('write')
  expect(list()).toEqual(['中文', '引言只写两段'])
  p.view = 'experiments'
  expect(list()).toEqual(['中文'])
  expect(() => saveMemory(p, { ...edit, scope: 'pdf:paper-id' as MemoryScope })).toThrow('适用范围')
  expect(list()).toEqual(['中文'])
  saveMemory(p, { ...edit, scope: 'project' })
  expect(list()).toEqual(['中文', '引言只写两段'])
})

test('所有工作区独立匹配，PDF 阅读与文献库、文献对比分开，写作分屏以主工作区为准', () => {
  const p = createProject('项目')
  for (const scope of memoryScopes) saveMemory(p, { text: scope, recall: 'always', scope })
  for (const scope of memoryScopes) {
    if (scope === 'project') continue
    p.view = scope === 'pdf' ? 'pdf:unshared-id' : scope
    p.split = { paperId: 'another-id', page: 2, zoom: 100, scroll: 0 }
    const result = memoryContext(p, '继续', '继续', 4096)
    expect(result.selected.map((m) => m.text).sort()).toEqual(['project', scope].sort())
    expect(result.suffix).not.toContain('unshared-id')
    expect(result.skipped).toBe(0)
  }
})

test('模块内追问受同一范围约束，切换模块不会从历史或摘要带出，撤销只清除相关链', () => {
  const p = createProject('项目')
  const write = saveMemory(p, { text: '引言写作', recall: 'relevant', scope: 'write' })
  const exp = saveMemory(p, { text: '实验数据', recall: 'always', scope: 'experiments' })
  let granted = new Map<string, MemoryScope>()
  function add(id: string, ref?: typeof write) {
    granted = permittedHistory(p, granted).remember(id, !!ref)
    p.messages.push({
      id,
      sessionId: p.sessionId,
      question: id,
      answer: '必须保留' + id,
      excludeFromHistory: true,
      memoryRefs: ref && [{ id: ref.memoryId, updated: ref.updated }],
    })
  }
  const view = () => permittedHistory(p, granted).history
  add('通用轮次')
  p.view = 'write'
  add('起草摘要', write)
  add('延续写作')
  p.view = 'experiments'
  expect([...view()]).toEqual(['通用轮次'])
  add('比对实验', exp)
  for (let i = 0; i < 60; i++) add('后续实验' + i)
  const plan = conversationPlan(p, {}, view())
  expect(plan.stats.summarized).toBeGreaterThan(0)
  expect(JSON.stringify(plan.request)).not.toMatch(/起草摘要|延续写作/)
  setMemoryPause(p, exp.memoryId, true)
  expect([...view()]).toEqual(['通用轮次'])
  expect(JSON.stringify(conversationPlan(p, {}, view()).request)).not.toMatch(/比对实验|后续实验/)
  p.view = 'write'
  expect([...view()]).toEqual(['通用轮次', '起草摘要', '延续写作'])
  setMemoryPause(p, exp.memoryId, false)
  deleteMemory(p, write.memoryId)
  expect([...view()]).toEqual(['通用轮次'])
  add('普通问答')
  p.view = 'experiments'
  expect(view().has('后续实验59')).toBe(true)
  expect(view().has('普通问答')).toBe(true)
  p.view = 'write'
  expect([...view()]).toEqual(['通用轮次', '普通问答'])
})

test('切换快捷记忆的模块和使用方式不改变正文，重开时不会扩大自动使用范围', () => {
  const prompt = '  请记住：引用遵循 IEEE，附录保留原格式\n保留原文：a,b '
  const command = (s: string) => rememberCommand(s)!
  for (const scope of memoryScopes)
    for (const recall of recallModes) {
      const first = command(command(prompt).withScope(scope)).withRecall(recall)
      const second = command(command(prompt).withRecall(recall)).withScope(scope)
      expect(second).toBe(first)
      expect(command(first)).toMatchObject({ scope, recall, text: command(prompt).text })
      expect(command(command(first).withScope('project')).withRecall('always')).toBe(prompt)
    }
  expect(command('记住（相关时使用）：IEEE')).toMatchObject({ scope: 'project', recall: 'relevant' })
  expect(command('记住(write,manual): X')).toMatchObject({ scope: 'write', recall: 'manual' })
  const invalid = command('记住（写作，错误值）：保留公式')
  expect(invalid.recall).toBeUndefined()
  expect(command(invalid.withScope('project')).recall).toBeUndefined()
  expect(command(invalid.withRecall('manual'))).toMatchObject({ scope: 'write', recall: 'manual' })
  expect(command(command('记住（未知，手动勾选）：A').withRecall('always')).scope).toBeUndefined()
  expect(command('记住（写作，始终使用，笔记）：A').recall).toBeUndefined()
})

test('保存未变化的记忆保持版本、原有勾选和历史使用权限，先检查过期版本', () => {
  const p = createProject('项目')
  const ref = saveMemory(p, { text: '使用中文', recall: 'always' })
  const before = memoryRevision(p)
  p.messages = [
    {
      id: 'task',
      sessionId: p.sessionId,
      question: '问题',
      answer: '回答',
      memoryRefs: [{ id: ref.memoryId, updated: ref.updated }],
    },
  ]
  const result = saveMemory(p, {
    text: ' 使用中文  ',
    memoryId: ref.memoryId,
    updated: ref.updated,
    scope: 'project',
  })
  expect(result).toMatchObject({ ...ref, unchanged: true })
  expect(memoryRevision(p)).toBe(before)
  expect(permittedHistory(p, new Map([['task', 'project']])).history.has('task')).toBe(true)
  expect(() => saveMemory(p, { ...ref, text: '使用中文', updated: ref.updated - 1 })).toThrow(/已更改/)
  expect(() => saveMemory(p, { text: '内容', updated: ref.updated })).toThrow()
})
