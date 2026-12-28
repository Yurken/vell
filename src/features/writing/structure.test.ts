import { expect, it } from 'vitest'
import {
  blockSources,
  createProject,
  currentDraft,
  newBlock,
  newDraft,
  type Block,
  type Project,
  type Source,
} from '../../shared/model'
import { restructure, type StructureAction } from './structure'

const one: Source = { paperId: 'p', page: 7, quote: '原句', start: 0, end: 2 }
const two: Source = { ...one, quote: '另一处', start: 10, end: 13 }
const web = {
  id: 'url',
  title: '页面',
  quote: '摘录',
  authors: '',
  year: '',
  doi: '',
  url: 'https://example.org/',
  accessed: '2026-01-01',
}
const matrix = { paperId: 'p', field: 'result' } as const
const figure = { ...newBlock('插图'), figure: true, source: { ...one, rect: { x: 0, y: 0, w: 0.2, h: 0.3 } } }

function setup(...blocks: Block[]) {
  const p = createProject('测试')
  const d = currentDraft(p)
  d.blocks = structuredClone(blocks)
  return { p, d }
}

function blocked(p: Project, id: string, action: StructureAction, error: string, offset?: number) {
  const before = structuredClone(p)
  const result = restructure(p, id, action, offset)
  expect(result.error).toContain(error)
  expect(result.cursor).toBeUndefined()
  expect(p).toStrictEqual(before)
}

it('中段拆分保留原 ID、所有定位和关联，两份来源可独立修改', () => {
  const item = {
    ...newBlock('前文 👩‍🔬 后文'),
    source: one,
    extraSources: [two],
    runId: 'r',
    runIds: ['s', 't'],
    noteId: 'n',
    matrixCell: matrix,
  }
  const { p, d } = setup(item)
  const other = newDraft('其余文稿')
  p.drafts.push(structuredClone(other))
  d.versions.push({ id: 'v', title: '旧版', created: 1, blocks: structuredClone(d.blocks) })
  const saved = structuredClone(d.versions)
  const { cursor } = restructure(p, item.id, 'split', 3)
  const [left, right] = d.blocks
  expect(left).toEqual({ ...item, text: '前文 ' })
  expect(right.id).not.toBe(item.id)
  expect(right).toEqual({ ...item, id: right.id, text: '👩‍🔬 后文' })
  expect(cursor).toEqual({ blockId: right.id, offset: 0 })
  expect(d.cursor).toEqual(cursor)
  right.source!.quote = '变更'
  right.extraSources![0].quote = '变更'
  right.runIds!.pop()
  right.matrixCell!.field = 'method'
  expect(left).toEqual({ ...item, text: '前文 ' })
  expect(p.drafts[1]).toEqual(other)
  expect(d.versions).toStrictEqual(saved)
})

it('标题拆分后续为正文，首尾插入无引用的空段且始终保留原段 ID', () => {
  const title = newBlock('方法正文', true)
  const { p, d } = setup(title)
  d.cursor = { blockId: title.id, offset: 2 }
  restructure(p, title.id, 'split')
  expect(d.blocks[0]).toEqual({ ...title, text: '方法' })
  expect(d.blocks[1]).toMatchObject({ text: '正文', section: false })
  for (const offset of [0, figure.text.length]) {
    const { p, d } = setup(figure)
    const { cursor } = restructure(p, figure.id, 'split', offset)
    const [empty, original] = offset ? [d.blocks[1], d.blocks[0]] : d.blocks
    expect(empty).toEqual({ id: cursor!.blockId, text: '', section: false })
    expect(original).toStrictEqual(figure)
  }
  const empty = newBlock()
  const e = setup(empty)
  const result = restructure(e.p, empty.id, 'split', 0)
  expect(e.d.blocks[0].id).toBe(empty.id)
  expect(e.d.blocks[1].id).toBe(result.cursor?.blockId)
})

it('过期位置、代理对内部、未知段落和附图段中部不会改动文稿', () => {
  const text = newBlock('A😀B')
  const { p, d } = setup(text, figure)
  d.lastInsert = { id: text.id, after: 'x', text: text.text }
  d.lastRewrite = { before: text, after: text }
  d.cursor = { blockId: text.id, offset: 1 }
  for (const n of [NaN, 1.2, -1, 5]) blocked(p, text.id, 'split', '光标', n)
  blocked(p, text.id, 'split', '完整字符', 2)
  blocked(p, figure.id, 'split', '附图', 1)
  blocked(p, 'removed', 'heading', '未找到')
  expect(restructure(p, text.id, 'split', 3).cursor).toBeDefined()
  expect(d.blocks.map((b) => b.text)).toEqual(['A😀', 'B', '插图'])
  expect(d.lastInsert).toBeUndefined()
  expect(d.lastRewrite).toBeUndefined()
})

it('合并保留交界处光标、同页不同选区和来源顺序，精确重复仅保留一次', () => {
  const left = { ...newBlock('第一句。 '), source: one, extraSources: [two], runId: 'r', runIds: ['a', 'b'] }
  const later = { ...one, page: 10 }
  const right = {
    ...newBlock('第二句。'),
    noteId: 'n',
    source: two,
    extraSources: [later, one],
    runIds: ['b', 'c'],
  }
  const { p, d } = setup(left, right)
  d.lastInsert = { id: 'other', text: '', after: 'prior', batch: [{ id: right.id, text: right.text }] }
  d.lastRewrite = { before: left, after: left }
  const result = restructure(p, right.id, 'merge')
  expect(d.blocks).toHaveLength(1)
  expect(d.blocks[0]).toMatchObject({
    id: left.id,
    text: '第一句。 第二句。',
    noteId: 'n',
    runId: 'r',
    runIds: ['a', 'b', 'c'],
  })
  expect(blockSources(d.blocks[0])).toEqual([one, two, later])
  expect(result.cursor).toEqual({ blockId: left.id, offset: left.text.length })
  expect(d.cursor).toEqual(result.cursor)
  expect(d.lastInsert).toBeUndefined()
  expect(d.lastRewrite).toBeUndefined()
})

it('网页与多个 PDF 混合后拆分再合并，仍可定位每处来源', () => {
  const a = { ...newBlock('甲'), web, extraSources: [one], noteId: 'n' }
  const b = { ...newBlock('乙'), source: two }
  for (const [left, right] of [
    [a, b],
    [b, a],
  ]) {
    const { p, d } = setup(left, right)
    const expected = [...blockSources(left), ...blockSources(right)]
    restructure(p, right.id, 'merge')
    const original = structuredClone(d.blocks)
    expect(original[0]).toMatchObject({ web, extraSources: expected, noteId: 'n' })
    expect(original[0].source).toBeUndefined()
    const { cursor } = restructure(p, left.id, 'split', 1)
    expect(d.blocks[1].web).toEqual(web)
    expect(d.blocks[1].web).not.toBe(d.blocks[0].web)
    restructure(p, cursor!.blockId, 'merge')
    expect(d.blocks).toStrictEqual(original)
  }
})

it('无法合并的两种笔记、实验、对比项、网页及标题和附图有独立提示', () => {
  const cases: [Partial<Block>, Partial<Block>, string][] = [
    [{ noteId: 'a' }, { noteId: 'b' }, '笔记'],
    [{ runId: 'a' }, { runId: 'b' }, '实验'],
    [{ matrixCell: matrix }, { matrixCell: { ...matrix, field: 'method' } }, '对比'],
    [{ web }, { web: { ...web, quote: '另一段摘录' } }, '网页'],
    [{ section: true }, {}, '标题'],
    [{}, { section: true }, '标题'],
    [figure, {}, '附图'],
    [{}, figure, '附图'],
  ]
  for (const [left, right, message] of cases) {
    const { p, d } = setup({ ...newBlock('上'), ...left }, { ...newBlock('下'), ...right })
    blocked(p, d.blocks[1].id, 'merge', message)
  }
})

it('文献对比导航不能误指同页另一处，等待处理的修改建议保留目标段落', () => {
  const a = { ...newBlock('甲'), source: one }
  const b = { ...newBlock('乙'), source: two, matrixCell: matrix }
  const { p, d } = setup(a, b)
  blocked(p, b.id, 'merge', '对比项的原文')
  d.blocks[0].source = two
  p.messages.push({
    id: 'm',
    question: '修订',
    answer: '建议',
    proposal: {
      id: 'hint',
      target: b.id,
      draftId: d.id,
      status: 'pending',
      baseline: b.text,
      text: '修订后',
    },
  })
  blocked(p, b.id, 'merge', '修改建议')
  p.messages[0].proposal!.status = 'declined'
  expect(restructure(p, b.id, 'merge').cursor?.blockId).toBe(a.id)
  expect(d.blocks[0].source).toEqual(two)
  expect(d.blocks[0].matrixCell).toEqual(matrix)
})

it('保护当前稿审稿锚点，其他文稿即使沿用相同段落标识也不阻止合并', () => {
  const a = newBlock('上'),
    b = newBlock('下')
  const { p, d } = setup(a, b)
  const copy = newDraft('恢复版本')
  copy.blocks = structuredClone(d.blocks)
  p.drafts.push(copy)
  p.submissions.push({
    id: 's',
    status: '返修',
    venue: '期刊',
    deadline: '',
    draftId: d.id,
    comments: [{ id: 'c', text: '核对', reply: '', resolved: false, blockId: b.id }],
  })
  blocked(p, b.id, 'merge', '审稿意见')
  p.submissions[0].draftId = copy.id
  expect(restructure(p, b.id, 'merge').cursor?.blockId).toBe(a.id)
  expect(copy.blocks).toEqual([a, b])
})

it('章节成组移动，保留开头未分章内容，普通移动只调换相邻两段', () => {
  const pre = newBlock('序'),
    a = newBlock('甲', true),
    b = newBlock('乙', true),
    c = newBlock('丙', true)
  const body = newBlock('甲正文')
  const { p, d } = setup(pre, a, body, b, c, figure)
  const names = () => d.blocks.map((b) => b.text)
  d.cursor = { blockId: body.id, offset: 2 }
  const original = structuredClone(d.blocks)
  blocked(p, pre.id, 'sectionDown', '章节')
  blocked(p, a.id, 'sectionUp', '第一章')
  blocked(p, figure.id, 'sectionDown', '最后一章')
  const result = restructure(p, body.id, 'sectionDown')
  expect(result.cursor).toEqual({ blockId: body.id, offset: 2 })
  expect(names()).toEqual(['序', '乙', '甲', '甲正文', '丙', '插图'])
  restructure(p, a.id, 'sectionUp')
  expect(d.blocks).toEqual(original)
  restructure(p, b.id, 'sectionDown')
  expect(names()).toEqual(['序', '甲', '甲正文', '丙', '插图', '乙'])
  restructure(p, b.id, 'sectionUp')
  restructure(p, a.id, 'down')
  expect(names()).toEqual(['序', '甲正文', '甲', '乙', '丙', '插图'])
  restructure(p, a.id, 'up')
  expect(d.blocks).toEqual(original)
  blocked(p, pre.id, 'up', '第一段')
  blocked(p, figure.id, 'down', '最后一段')
  blocked(p, pre.id, 'merge', '前面')
})

it('只转换无关联的正文，保留其他段落的插入与改写记录', () => {
  const links: Partial<Block>[] = [
    { source: one },
    { extraSources: [one] },
    { noteId: 'n' },
    { matrixCell: matrix },
    { web },
    { runId: 'r' },
    { runIds: ['s'] },
    figure,
  ]
  const { p, d } = setup(newBlock('标题'), ...links.map((item) => ({ ...newBlock('正文'), ...item })))
  const [first, second] = d.blocks
  d.lastInsert = { id: second.id, after: 'other', text: second.text }
  d.lastRewrite = { before: second, after: second }
  for (const block of d.blocks.slice(1)) blocked(p, block.id, 'heading', block.figure ? '附图' : '标题')
  restructure(p, first.id, 'heading', 1)
  expect(d.blocks[0].section).toBe(true)
  expect(d.cursor).toEqual({ blockId: first.id, offset: 1 })
  restructure(p, first.id, 'heading')
  expect(d.blocks[0].section).toBe(false)
  expect(d.lastRewrite).toBeDefined()
  expect(d.lastInsert).toBeDefined()
})
