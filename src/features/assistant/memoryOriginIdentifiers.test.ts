import { expect, test } from 'vitest'
import { createProject, type Project } from '../../shared/model'
import { memoryContext, memoryRecords, saveMemory } from './memories'
import { originIdentifiers } from './memoryOrigin'

const quote = 'R28 实测 MRR 为 0.347'
const fact = '实测 MRR 为 0.347'

test.each(['note', 'run'])('%s 一份出处中的多行实验要逐行核对，行号超过 32 也不能合并', (kind) => {
  const p = createProject('研究')
  const table = Array.from({ length: 35 }, (_, i) => 'R' + i + ' TKG-' + i + ' MRR=' + i).join('\n')
  p.notes = [{ id: 'n', text: table, modified: 1 }]
  p.runs = [{ id: 'r', name: '实验', result: table, config: '', log: '', created: 1 }]
  const source = kind === 'note' ? { noteId: 'n' } : { runId: 'r' }
  saveMemory(p, { ...source, text: fact, recall: 'relevant', sourceQuote: table, triggers: ['MRR'] })
  for (const q of ['R0 TKG-32', 'R33 TKG-1', 'R34 TKG-30']) expect(matches(p, q + ' MRR')).toEqual([])
  for (const q of ['R33 TKG-33', 'R1 TKG-1', 'R32 R34 TKG-34']) expect(matches(p, q + ' MRR')).toEqual([fact])
})

test('记忆正文中的并列表格同样不能跨行拼接编号', () => {
  const p = createProject('研究')
  const text = 'R28 TKG-42_A MRR=0.347；R29 TKG-42_B MRR=0.999'
  saveMemory(p, { text, recall: 'relevant' })
  expect(matches(p, 'R28 TKG-42_B MRR')).toEqual([])
  expect(matches(p, 'R29 TKG-42_B MRR')).toEqual([text])
})

test.each(['note', 'run'])('%s 同一行与标题冲突时需明确选中所属编号，不把相邻内容自动加入记忆', (kind) => {
  const p = createProject('研究')
  const text = 'R28 TKG-42_A MRR=0.347\r\nR29 TKG-42_B MRR=0.999'
  p.notes = [{ id: 'n', title: 'R28', text, modified: 1 }]
  p.runs = [{ id: 'r', name: 'R28', result: text, config: '', log: '', created: 1 }]
  const source = kind === 'note' ? { noteId: 'n' } : { runId: 'r' }
  const input = { ...source, text: 'MRR=0.999', recall: 'relevant' as const }
  expect(() => saveMemory(p, { ...input, sourceQuote: 'MRR=0.999' })).toThrow('本行编号')
  expect(p.assistantMemories).toBeUndefined()
  saveMemory(p, { ...input, sourceQuote: 'R29 TKG-42_B MRR=0.999' })
  expect(matches(p, 'R28 MRR')).toEqual([])
  expect(matches(p, 'R29 MRR')).toEqual([input.text])
  expect(memoryContext(p, 'R29 MRR', '', 128000).suffix).not.toMatch(/TKG|0\.347/)
  const range = p.assistantMemories![0].origin!.range!
  range.start = text.indexOf('MRR=0.999')
  expect(matches(p, 'R28 MRR')).toEqual([])
  expect(memoryRecords(p)[0].sourceStatus).toBe('changed')
})

function matches(p: Project, question: string) {
  const { selected, suffix } = memoryContext(p, question, question, 128000)
  const texts = selected.map((m) => m.text)
  expect(memoryRecords(p, question).map((m) => m.text)).toEqual(texts)
  expect(suffix).not.toContain(quote)
  return texts
}

test.each(['note', 'run'])('%s 摘录中的编号可排除冲突，不单独触发召回', (kind) => {
  const p = createProject('项目')
  p.notes = [{ id: 'n', title: '最终结论', text: quote, modified: 1 }]
  p.runs = [{ id: 'r', name: '基线', result: quote, config: '', log: 'R27', created: 1 }]
  const source = kind === 'note' ? { noteId: 'n' } : { runId: 'r' }
  saveMemory(p, { ...source, recall: 'relevant', text: fact, sourceQuote: quote })
  expect(matches(p, 'R27 MRR')).toEqual([])
  expect(matches(p, 'R28 MRR')).toEqual([fact])
  expect(matches(p, 'R28')).toEqual([])
})

test('各出处先以选段覆盖同族标题，再合并不同来源的编号，不使用选段以外的正文', () => {
  const p = createProject('项目')
  p.notes = [{ id: 'n', text: '# R29 TKG-42_A\n' + quote + '\nR27 对照', modified: 1 }]
  p.runs = [{ id: 'r', name: 'R30', result: 'MRR=0.352', config: '', log: '', created: 1 }]
  const sources = [{ noteId: 'n', sourceQuote: quote }, { runId: 'r', sourceQuote: 'MRR=0.352' }]
  const text = '两个实验的 MRR 分别为 0.347 和 0.352'
  saveMemory(p, { text, sources, recall: 'relevant' })
  for (const q of ['R27 MRR', 'R29 MRR', 'TKG_42_B R28 MRR']) expect(matches(p, q)).toEqual([])
  for (const q of ['R28 MRR', 'R30 MRR', 'TKG-42_A R30 MRR']) expect(matches(p, q)).toEqual([text])
  p.notes[0].text = '新的 R27 摘录'
  expect(matches(p, 'R30 MRR')).toEqual([])
})

test('无标题笔记只用导入文件名或明确选择的引用，不用首行或未选的 PDF 原文', () => {
  const p = createProject('项目')
  p.notes = [
    { id: 'a', fileName: 'R31.md', text: 'R29 基线', modified: 1 },
    { id: 'b', text: 'R27 实验', modified: 1 },
    { id: 'c', text: '', modified: 1, source: { paperId: 'p', page: 1, quote: 'R30 原文' } },
    { id: 'd', text: '', modified: 1, source: { paperId: 'p', page: 1, quote } },
  ]
  const sources = [{ noteId: 'a' }, { noteId: 'b' }, { noteId: 'c' }, { noteId: 'd', sourceQuote: quote }]
  saveMemory(p, { text: fact, sources, recall: 'relevant' })
  expect(originIdentifiers(p, p.assistantMemories![0])).toEqual(new Map([['r', new Set(['28', '31'])]]))
  expect(matches(p, 'R31 MRR')).toEqual([fact])
  expect(matches(p, 'R29 MRR')).toEqual([])
})

test('记忆正文中的明确编号仍优先于笔记选段', () => {
  const p = createProject('项目')
  p.notes = [{ id: 'n', text: quote, modified: 1 }]
  const text = 'R32 的 MRR 尚需复现'
  saveMemory(p, { text, noteId: 'n', sourceQuote: quote, recall: 'relevant' })
  expect(matches(p, 'R28 MRR')).toEqual([])
  expect(matches(p, 'R32 MRR')).toEqual([text])
})

test('多来源中同时出现的编号保留配对，不把两条笔记拼成一项未记录的实验', () => {
  const p = createProject('项目')
  p.notes = [
    { id: 'a', title: 'R28 TKG-42_A', text: 'MRR 0.347', modified: 1 },
    { id: 'b', title: 'R29 TKG-42_B', text: 'MRR 0.352', modified: 1 },
  ]
  const sources = [{ noteId: 'a' }, { noteId: 'b' }]
  const text = '实测 MRR 为 0.347 和 0.352'
  saveMemory(p, { text, sources, recall: 'relevant' })
  for (const q of ['R28 TKG-42_A MRR', 'R29 TKG-42_B MRR', 'R28、R29 TKG-42_A MRR', 'R29 MRR'])
    expect(matches(p, q)).toEqual([text])
  for (const q of ['R28 TKG-42_B MRR', 'R29 TKG-42_A MRR', 'R28 TKG-42_A', 'R27 MRR'])
    expect(matches(p, q)).toEqual([])
  const first = 'R28 的对照项目'
  saveMemory(p, { text: first, sources, recall: 'relevant' })
  expect(matches(p, 'R28 TKG-42_B')).toEqual([])
  expect(matches(p, 'R28 TKG-42_A')).toEqual([first])
})

test('独立编号可补充已有出处，明确的实验编号优先于两份来源', () => {
  const p = createProject('项目')
  p.notes = [
    { id: 'a', title: 'R28 TKG-42_A', text: 'MRR 0.347', modified: 1 },
    { id: 'b', title: 'R29 TKG-42_B', text: 'MRR 0.352', modified: 1 },
  ]
  p.runs = [{ id: 'r', name: 'R30', result: 'MRR 0.350', config: '', log: '', created: 1 }]
  const sources = [{ noteId: 'a' }, { noteId: 'b' }, { runId: 'r' }]
  saveMemory(p, { text: fact, sources, recall: 'relevant' })
  expect(matches(p, 'R30 TKG-42_B MRR')).toEqual([fact])
  expect(matches(p, 'R28 TKG-42_B MRR')).toEqual([])
  const other = 'R32 的对照项目'
  saveMemory(p, { text: other, sources, recall: 'relevant' })
  expect(matches(p, 'R32 TKG-42_A')).toEqual([other])
  expect(matches(p, 'R32 TKG-42_C')).toEqual([])
})

test('三族编号两两有相符的记录，但没有一条同时符合三个编号时也不召回', () => {
  const p = createProject('三组实验')
  p.notes = ['R28 TKG-42_A MOD-1', 'R28 TKG-42_B MOD-2', 'R29 TKG-42_A MOD-2'].map((title, i) => ({
    id: String(i), title, text: '实测 MRR', modified: i + 1,
  }))
  const sources = p.notes.map((n) => ({ noteId: n.id }))
  saveMemory(p, { text: fact, sources, recall: 'relevant' })
  for (const q of ['R28 TKG-42_A', 'R28 MOD-2', 'TKG-42_A MOD-2', 'R28 TKG-42_B MOD-2'])
    expect(matches(p, q + ' MRR')).toEqual([fact])
  expect(matches(p, 'R28 TKG-42_A MOD-2 MRR')).toEqual([])
})

test('笔记的 Markdown 只看可见链接文字，跳过图片路径、链接标题和引用地址', () => {
  const p = createProject('项目')
  const excerpt = '[**R28**](https://example.test/path(R30) "R31") ![TKG-42_A](img/TKG-42_B.png)'
  p.notes = [
    {
      id: 'a',
      text: '# [MOD-4](/MOD-5)\r\n' + excerpt + '\r\n[另见][R32]\r\n\r\n[R32]: /R33',
      modified: 1,
    },
  ]
  saveMemory(p, {
    text: fact,
    noteId: 'a',
    sourceQuote: excerpt + '\n[另见][R32]\n\n[R32]: /R33',
    recall: 'relevant',
  })
  expect(matches(p, 'R28 TKG-42_A MOD-4 MRR')).toEqual([fact])
  for (const q of ['R30', 'R31', 'R32', 'R33', 'TKG-42_B', 'MOD-5']) expect(matches(p, q + ' MRR')).toEqual([])
})

test('笔记中的代码字面量、实验原文和非 Markdown 摘录保持原义', () => {
  const p = createProject('项目')
  const inline = '`[R28](/R29)`\n\n~~~md\n[R30](/R31)\n~~~'
  const pdf = '[R32](/R33)'
  const run = '[R34](/R35)'
  p.notes = [
    { id: 'a', text: inline, modified: 1 },
    { id: 'b', text: '', source: { paperId: 'p', page: 1, quote: pdf }, modified: 1 },
  ]
  p.runs = [{ id: 'r', name: '基线', result: run, config: '', log: '', created: 1 }]
  const sources = [
    { noteId: 'a', sourceQuote: inline },
    { noteId: 'b', sourceQuote: pdf },
    { runId: 'r', sourceQuote: run },
  ]
  saveMemory(p, { text: fact, sources, recall: 'relevant' })
  for (let i = 28; i <= 35; i++) expect(matches(p, 'R' + i + ' MRR')).toEqual([fact])
  expect(matches(p, 'R36 MRR')).toEqual([])
})
