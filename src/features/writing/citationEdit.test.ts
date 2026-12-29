import { expect, it } from 'vitest'
import { blockSources, citedPages, currentDraft, createProject } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { applyInsert, asMarkdown, makeSnapshot, restoreDraft, references } from './shared'
import { asTex } from './texWriter'
import { changes } from './changes'
import { replaceCitations } from './citationEdit'
import { links } from '../research/shared'
import { undoChange } from './passage'

function setup() {
  const p = createProject('研究')
  p.papers.push(createPaper('a', '原始论文.pdf', 60), createPaper('b', '后续论文.pdf', 50))
  const d = currentDraft(p)
  const b = d.blocks[0]
  b.text = '同一段结论'
  return { p, d, b }
}
const a = { paperId: 'a', page: 7, quote: '私有摘录 A' }
const second = { ...a, quote: '私有摘录 B' }
const other = { ...a, paperId: 'b', page: 8 }
it('同页不同锚点都能返回，书目和脚注按页去重，快照与恢复副本独立', () => {
  const { p, d, b } = setup()
  b.source = a
  const old = makeSnapshot(d, p)
  expect(replaceCitations(p, d, b, [a])).toBe(false)
  expect(applyInsert(p, { attachTo: b, source: second, text: '' }, b.id)).toBe(true)
  expect(applyInsert(p, { attachTo: b, source: other, text: '不写入' }, b.id)).toBe(true)
  expect(d.blocks).toHaveLength(1)
  expect(blockSources(b)).toEqual([a, second, other])
  expect(citedPages(b)).toEqual([a, other])
  expect(asMarkdown(p, d)).toContain('同一段结论 [原始论文，第 7 页] [后续论文，第 8 页]')
  expect(asTex(p, d).match(/\\cite\[/g)).toHaveLength(2)
  expect(asTex(p, d)).not.toContain('私有摘录')
  expect(changes(old, p, d).map((x) => x.label)).toContain('出处 · 第 1 段')
  expect(links(p)).toHaveLength(3)
  const v = makeSnapshot(d, p)
  p.papers[1].title = '另一标题'
  undoChange(d, [])
  expect(blockSources(d.blocks[0])).toEqual([a, second])
  expect(references(p, d)).toHaveLength(1)
  expect(asMarkdown(p, restoreDraft(v))).toContain('后续论文')
})
it('网页和额外 PDF 并存，证据图分别建边，未保存更改或失效锚点无法提交', () => {
  const { p, d, b } = setup()
  b.web = {
    id: 'w',
    title: '来源网站',
    authors: '',
    year: '',
    doi: '',
    url: '',
    accessed: '2026-12-27',
    quote: '私有网页',
  }
  const stale = structuredClone(b)
  b.text = '新正文'
  expect(replaceCitations(p, d, stale, [a])).toBe(false)
  expect(replaceCitations(p, d, b, [{ ...a, page: 0 }])).toBe(false)
  expect(replaceCitations(p, d, b, [{ ...a, paperId: 'missing' }])).toBe(false)
  expect(replaceCitations(p, d, b, [a, other])).toBe(true)
  expect(references(p, d).map((r) => r.id)).toEqual(['w', 'a', 'b'])
  expect(links(p).map((r) => [r.web?.id, r.source?.paperId])).toEqual([
    ['w', undefined],
    [undefined, 'a'],
    [undefined, 'b'],
  ])
  expect(asMarkdown(p, d)).not.toContain('私有')
})
