import { expect, it, vi } from 'vitest'
import { emptyWorkspace } from '../../shared/model'
import { appendExcerpt, checkExcerpts, type Excerpt } from './excerpts'
import { retainAt } from './retain'

const rect = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }
const source = { paperId: 'temporary', page: 3, quote: '', rect }
const entry = { source, ocr: '图中校正文字' }

it('临时识字不用文本图层，用户保留时才按真实文件和框选区域写成笔记', async () => {
  const w = emptyWorkspace()
  const p = w.projects[0]
  const read = vi.fn()
  const items = appendExcerpt([entry], entry)
  expect(items).toHaveLength(1)
  await checkExcerpts(items, source.paperId, 3, read)
  expect(read).not.toHaveBeenCalled()
  expect(p.notes).toHaveLength(0)
  const file = { id: 'file', size: 40, name: 'scan.pdf' }
  const retain = () => retainAt(w, file, { page: 3, zoom: 100 }, { id: p.id }, items)
  retain()
  retain()
  expect(p.notes).toHaveLength(1)
  expect(p.notes[0]).toMatchObject({
    text: entry.ocr,
    source: { paperId: file.id, page: 3, quote: '', rect },
  })
  expect(JSON.stringify(w)).not.toContain('temporary')
  expect(p.messages).toHaveLength(0)
})

it('临时识字拒绝越界选区、过期文献、错页、混用译文和伪造原句', async () => {
  const invalid: Excerpt[] = [
    { ...entry, ocr: '   ' },
    { ...entry, translation: { language: '日语', text: '内容' } },
    ...[
      { rect: undefined },
      { rect: { ...rect, x: 0.9 } },
      { rect: { ...rect, w: NaN } },
      { paperId: 'other' },
      { page: 4 },
      { page: 0 },
      { page: 1.5 },
      { quote: '伪造引文' },
      { textRegion: true },
      { start: 0, end: 4 },
    ].map((change) => ({ ...entry, source: { ...source, ...change } })),
  ]
  for (const item of invalid)
    await expect(checkExcerpts([item], source.paperId, 3, async () => entry.ocr)).rejects.toThrow('无法核对')
})
