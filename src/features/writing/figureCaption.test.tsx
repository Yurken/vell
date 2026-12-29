import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { createProject, currentDraft, newBlock, type Block } from '../../shared/model'
import { archivedChecks, checks } from '../submission/materials'
import { diagnose } from '../tools/shared'
import { createPaper } from '../workspace/shared'
import { CitationReview } from './CitationReview'
import { citationIssue, replaceCitations } from './citationEdit'
import { canCite } from './figureRules'
import { reviewIssues, reviewRows } from './reviewFindings'
import { runChoice } from './runCitations'
import { makeSnapshot } from './shared'

const image = { id: 'a'.repeat(64), kind: 'png' as const, name: '图.png', size: 64 }
const source = { paperId: 'b'.repeat(64), page: 3, quote: '', rect: { x: 0, y: 0, w: 1, h: 1 } }

function setup() {
  const p = createProject('文稿副本')
  const d = currentDraft(p)
  const b: Block = { ...newBlock('  '), figure: true, embedded: true, image }
  d.blocks = [newBlock('方法', true), b]
  p.runs = ['a', 'b'].map((id) => ({ id, name: id, result: '结果', config: '', log: '', created: 1 }))
  return { p, d, b }
}

it('空图题精确定位，保留关联核对，预审和归档都列入正文且不提供空正文请求', () => {
  const { p, d, b } = setup()
  b.runId = 'a'
  d.frozenRuns = [{ id: 'a', name: 'a', result: '原结果' }]
  const hit = {
    category: '缺少图题',
    title: '第 2 段 · 插图',
    draftId: d.id,
    passage: { blockId: b.id, offset: 0, length: 0 },
    tab: 'write',
  }
  expect(diagnose(p)).toEqual([hit])
  expect(reviewRows(p)[0].issues).toEqual(['缺少图题', '版本结果有变更'])
  expect(checks(p, d)[0].items).toEqual([hit])
  const snapshot = makeSnapshot(d, p)
  const render = () =>
    renderToStaticMarkup(<CitationReview project={p} edit={() => {}} jump={() => {}} prepare={() => {}} />)
  const html = render()
  expect(html).toContain('定位段落')
  expect(html).toContain('补充引用')
  expect(html).not.toMatch(/交给 Vell|仅正文|checkbox|空白段落/)
  b.text = '对照实验'
  expect(render()).toContain('交给 Vell')
  expect(reviewIssues(p, d).map((h) => h.category)).toEqual(['版本结果有变更'])
  expect(archivedChecks(snapshot)[0].items).toEqual([
    { category: hit.category, title: hit.title, archived: true },
  ])
})

it('无图题的嵌入图可增删引用，旧实验图仍锁定所属实验，PDF 图保留主选区', () => {
  const { p, d, b } = setup()
  p.papers = [createPaper(source.paperId, '材料.pdf', 123)]
  const extra = { ...source, page: 4 }
  expect(citationIssue(b, extra)).toBe('')
  expect(replaceCitations(p, d, b, [extra])).toBe(true)
  expect(replaceCitations(p, d, b, [])).toBe(true)
  delete b.embedded
  b.runId = 'a'
  expect(replaceCitations(p, d, b, [], { add: [], remove: ['a'] })).toBe(false)
  expect(replaceCitations(p, d, b, [], { add: [runChoice(p.runs[1])], remove: [] })).toBe(true)
  expect(b).toMatchObject({ image, runId: 'a', runIds: ['b'] })
  const area = { ...newBlock(), figure: true, source }
  d.blocks = [area]
  expect(replaceCitations(p, d, area, [extra])).toBe(true)
  expect(area).toMatchObject({ source, extraSources: [extra] })
  expect(diagnose(p)[0].category).toBe('缺少图题')
})

it('空白正文、章节及失效图不能仅凭图标记或残留位置开放关联和核对', () => {
  const { p, d, b } = setup()
  for (const block of [
    newBlock(),
    { ...b, section: true },
    { ...b, figure: false },
    { ...b, image: undefined, source },
    { ...b, image: { ...image, size: 0 } },
    { ...b, image: { ...image, id: '' } },
    { ...b, embedded: undefined },
    { ...newBlock(), figure: true, source: { ...source, textRegion: true } },
    { ...newBlock(), figure: true, source: { ...source, page: 0 } },
  ]) {
    d.blocks = [block]
    expect(canCite(block)).toBe(false)
    expect(reviewRows(p)).toEqual([])
    expect(diagnose(p)[0].category).toBe('空白段落')
    expect(replaceCitations(p, d, block, [], { add: [runChoice(p.runs[0])], remove: [] })).toBe(false)
  }
})
