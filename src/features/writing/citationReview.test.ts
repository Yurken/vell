import { readMaterial } from '../assistant/taskMaterials'
import { expect, test } from 'vitest'
import { createProject, currentDraft, newBlock, type Run, type Source } from '../../shared/model'
import { compose } from '../assistant/shared'
import { removePaper } from '../library/removal'
import { createPaper } from '../workspace/shared'
import { numberTerms, unmatchedNumbers } from './citationNumbers'
import { attachExcerpt, relatedExcerpts, savedExcerpts } from './excerptSuggestions'
import { exactQuote, reviewRequest, reviewRows } from './reviewFindings'

const source: Source = { paperId: 'p', page: 7, quote: '样本为 80%。', start: 10, end: 18 }
const web = {
  id: 'url',
  title: '网页',
  authors: '',
  year: '',
  doi: '',
  url: 'https://example.org',
  accessed: '2026-03-01',
  quote: '原始样本 47 项。',
}
const run: Run = {
  id: 'r',
  name: '对照',
  created: 1,
  result: 'acc=88%',
  config: 'private-config',
  log: 'private-log',
  reported: 'private-reported',
}
function setup() {
  const p = createProject('项目')
  const d = currentDraft(p)
  const f = createPaper('p', '论文.pdf', 120)
  p.papers.push(f)
  p.notes.push({ id: 'n', text: '私有笔记', modified: 1, source: structuredClone(source) })
  p.runs.push({ ...run })
  return { p, d, f }
}

test('按数字字面核对，兼容标点、负数、小数及百分号，保留单位转换线索', () => {
  expect([...numberTerms('F1 [1, 4-6] −0.500 ８０.０％ 1,000 .2 5e−6').keys()]).toEqual([
    '-0.5',
    '80%',
    '1000',
    '0.2',
    '5e-6',
  ])
  expect(unmatchedNumbers('提高 7% 到 80%，80% [3]', ['达到 80.00 %', '共 7 项'])).toEqual(['7%'])
  expect(unmatchedNumbers('样本 80%，共 9 项', ['0.8', '9'])).toEqual(['80%'])
  expect(unmatchedNumbers('23', [])).toEqual([])
})

test('按文稿位置列出线索，跳过标题和空白，不给仅有页码、框选和缺失原文添加可发送文字', () => {
  const { p, d } = setup()
  const region = {
    ...source,
    quote: '手填图题',
    rect: { x: 0, y: 0, w: 1, h: 1 },
    start: undefined,
    end: undefined,
  }
  expect(exactQuote({ ...region, start: 2, end: 6 })).toBeTruthy()
  d.blocks = [
    newBlock('第一节 2026', true),
    newBlock(),
    newBlock('已有 ２７ 项'),
    { ...newBlock('结果'), source: { ...source, quote: '' } },
    { ...newBlock('图表'), source: region },
    { ...newBlock('失联'), source: { ...source, paperId: 'absent' } },
    newBlock('参考 [2]'),
  ]
  const rows = reviewRows(p)
  expect(rows.map((row) => row.number)).toEqual([3, 4, 5, 6, 7])
  expect(rows.map((row) => row.issues)).toEqual([
    ['数字未关联来源'],
    ['仅有页码'],
    ['选区无原句'],
    ['原文缺失'],
    [],
  ])
  for (const row of rows)
    expect(reviewRequest(row, [0]).materials).toEqual([
      { label: '正文 · 第 ' + row.number + ' 段', text: row.block.text },
    ])
  expect(rows[1].evidence[0].open?.page).toBe(7)
  expect(rows[3].evidence[0].open).toBeUndefined()
})

test('多个同页原句分别核对，重复锚点和实验去重，未勾选材料不随正文进入请求', () => {
  const { p, d } = setup()
  const next = { ...source, start: 30, end: 36, quote: '共 20 例' }
  d.blocks = [
    {
      ...newBlock('47 项中的 20 例，比例 80%，指标 88% 和 89%。'),
      web,
      extraSources: [source, next, source],
      runId: 'r',
      runIds: ['r', 'r'],
    },
  ]
  const [row] = reviewRows(p)
  expect(row.missing).toEqual(['89%'])
  expect(row.issues).toEqual(['数值待核对'])
  expect(row.evidence).toHaveLength(4)
  const request = reviewRequest(row, [1, 3])
  expect(request.materials).toEqual([
    { label: '正文 · 第 1 段', text: d.blocks[0].text },
    { label: '论文 · 第 7 页', text: source.quote, source },
    { label: '实验结果 · 对照', text: run.result, runId: run.id },
  ])
  const sent = compose(request.prompt, request.materials)
  expect(sent).not.toContain(run.result)
  expect(sent).toContain('read_material')
  expect(
    request.materials
      .map((_, i) => readMaterial(request.materials, { id: 'M' + (i + 1) }).result.text)
      .join('\n'),
  ).toContain(run.result)
  expect(sent).not.toMatch(/runId|paperId|private|私有笔记/)
  expect(JSON.stringify(request)).not.toMatch(/private|私有笔记/)
  expect(reviewRequest(row, []).materials).toHaveLength(1)
  expect(reviewRequest(row, [0]).materials[1]).toMatchObject({ text: web.quote, web })
})

test('原文被移除、实验失败、状态不全的旧快照不能作已核实材料，结果变更需区分版本', () => {
  const { p, d } = setup()
  d.blocks = [{ ...newBlock('指标 88%'), source, runId: 'r' }]
  d.frozenRuns = [{ id: 'r', name: '旧版', result: 'acc=77%' }]
  expect(removePaper(p, 'p')).toBe(true)
  let [row] = reviewRows(p)
  expect(row.issues).toContain('原文已移除')
  expect(row.evidence[0].open).toEqual(source)
  expect(row.issues).toContain('版本结果有变更')
  expect(reviewRequest(row, [0, 1]).materials.slice(1)).toEqual([
    { label: '当前实验结果 · 对照', text: 'acc=88%', runId: 'r' },
  ])
  p.runs[0].status = '失败'
  row = reviewRows(p)[0]
  expect(row.issues).toContain('实验失败')
  expect(reviewRequest(row, [0, 1]).materials).toHaveLength(1)
  p.runs = []
  row = reviewRows(p)[0]
  expect(row.issues).toContain('实验记录缺失')
  expect(reviewRequest(row, [0, 1]).materials).toHaveLength(1)
})

test('摘录按可查的字面重合排序，只取原句，不把笔记或页码写成引用', () => {
  const { p, d, f } = setup()
  const other = { ...source, quote: '筛选标准调整。', page: 2 }
  f.evidence = { dataset: other, result: source }
  p.notes.push({ id: 'x', text: '模型回答 75%', modified: 1, source: { paperId: 'p', page: 4, quote: '' } })
  d.blocks = [newBlock('筛选标准调整为 80%。')]
  const options = savedExcerpts(p, d.blocks[0])
  expect(options).toHaveLength(2)
  const ranked = relatedExcerpts(d.blocks[0].text, options)
  expect(ranked.map((x) => x.match)).toEqual(['80%', '筛选标'])
  expect(JSON.stringify(ranked)).not.toMatch(/模型回答|私有笔记/)
})

test('补引确认时复核项目、正文、原句，保留网页、实验和其他出处，支持撤销且不追加重复值', () => {
  const { p, d } = setup()
  const block = { ...newBlock('样本 80%。'), web, runId: 'r', extraSources: [{ ...source, page: 15 }] }
  d.blocks = [block]
  const target = { projectId: p.id, draftId: d.id, block: structuredClone(block) }
  const choice = savedExcerpts(p, block)[0]
  expect(attachExcerpt(p, { ...target, projectId: 'other' }, choice)).toBe(false)
  expect(attachExcerpt(p, { ...target, draftId: 'other' }, choice)).toBe(false)
  block.text = '有更新'
  expect(attachExcerpt(p, target, choice)).toBe(false)
  block.text = target.block.text
  p.notes[0].source = { ...source, quote: '内容不同' }
  expect(attachExcerpt(p, target, choice)).toBe(false)
  p.notes[0].source = source
  expect(d.lastRewrite).toBeUndefined()
  expect(attachExcerpt(p, target, choice)).toBe(true)
  expect(block).toEqual({ ...target.block, extraSources: [...target.block.extraSources, source] })
  expect(d.lastRewrite).toEqual({ before: target.block, after: block })
  expect(attachExcerpt(p, { ...target, block }, choice)).toBe(false)
})
