// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { createProject, newBlock, newDraft } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { makeSnapshot } from '../writing/shared'
import { Evidence } from './Evidence'
import { evidenceIndex, filterLinks } from './evidenceReferences'
import { links } from './shared'
import { filterTimeline, timeline } from './timeline'

vi.mock('../tools/useTools', () => ({ openResource: vi.fn() }))
afterEach(() => vi.unstubAllGlobals())

const a = 'a'.repeat(64)
const b = 'b'.repeat(64)
const first = { paperId: a, page: 7, quote: '' }
const second = { paperId: b, page: 7, quote: '' }

function manuscript() {
  const p = createProject('收到的副本')
  const d = p.drafts[0]
  const entry = (id: string, title: string) => ({ id, title, authors: 'Li', year: '2020', doi: '' })
  d.frozenPapers = [entry(a, '稿件题名'), entry(b, '另一篇')]
  d.blocks = [{ ...newBlock('同页的两篇文献'), source: first, extraSources: [second] }]
  const snapshot = makeSnapshot(d, p)
  snapshot.papers![0].title = '送审题名'
  p.submissions.push({
    id: 'submission',
    draftId: d.id,
    venue: '学报',
    status: '已投稿',
    comments: [],
    deadline: '',
    snapshot,
  })
  p.removedPapers = [{ paper: createPaper(b, '旧题名.pdf', 1), removed: 1, topicIds: [] }]
  return { p, d, snapshot }
}

it('证据列表和时间线均可按独立标题、笔记正文筛选', () => {
  const p = createProject('笔记')
  const note = { id: 'n', title: '复核指标', text: '样本缺失', modified: 1, source: first }
  p.notes = [note]
  const records = links(p)
  const moments = timeline(p)
  for (const term of [note.title, note.text]) {
    expect(filterLinks(records, new Map(), term)).toMatchObject([{ detail: note.text, source: first }])
    expect(filterTimeline(moments, term)).toMatchObject([
      { hit: { noteId: note.id, title: note.title }, detail: note.text },
    ])
  }
})

it('按文件拆分同页引用，筛选保留草稿和送审稿各自的题名，补入原件后不跟随本地改名', () => {
  const { p, d, snapshot } = manuscript()
  const before = structuredClone(snapshot)
  const rows = links(p)
  const index = evidenceIndex(p, rows, [])
  expect(index.rows).toMatchObject([
    { id: a, count: 2, status: '原文缺失' },
    { id: b, count: 2, status: '已移除' },
  ])
  expect(filterLinks(rows, index.files, '送审题名', a)).toMatchObject([
    { frozen: true, source: first, reference: snapshot.papers![0] },
  ])
  expect(filterLinks(rows, index.files, '送审题名', b)).toHaveLength(0)
  p.papers.push(createPaper(a, '本地新标题.pdf', 10))
  const fresh = links(p)
  const current = evidenceIndex(p, fresh, [])
  expect(current.rows[0].status).toBe('')
  expect(filterLinks(fresh, current.files, '稿件题名', a)).toMatchObject([
    { hit: { draftId: d.id }, reference: d.frozenPapers![0] },
  ])
  expect(filterLinks(fresh, current.files, '本地新标题', a)).toHaveLength(0)
  expect(snapshot).toEqual(before)
})

it('同名同页仍按文件分别筛选，同文献多页只计一次活动', () => {
  const { p, d } = manuscript()
  p.submissions = []
  p.removedPapers = []
  d.frozenPapers![1].title = d.frozenPapers![0].title
  d.blocks[0].extraSources!.push({ ...second, page: 8 })
  const records = links(p)
  const { rows, files } = evidenceIndex(p, records, [])
  expect(rows.map((r) => r.title)).toEqual(['稿件题名（1）', '稿件题名（2）'])
  expect(filterLinks(records, files, '稿件题名', b).map((r) => r.source?.page)).toEqual([7, 8])
  expect(evidenceIndex(p, [], timeline(p)).rows.map((r) => r.count)).toEqual([1, 1])
})

it('时间线按文稿、保存版本、送审版本分别过滤，不借用当前实验的来源或推断副本编辑时间', () => {
  const { p, d } = manuscript()
  d.versions.push(makeSnapshot(d, p))
  d.versions[0].papers![0].title = '早期版本题名'
  d.blocks[0].runId = 'f'
  d.frozenRuns = [{ id: 'f', name: '冻结实验', result: '1', source: first }]
  p.runs.push({
    id: 'f',
    name: '实验',
    result: '2',
    config: '',
    log: '',
    created: 3,
    source: { paperId: '其他', page: 7, quote: '新实验' },
  })
  p.drafts.push(newDraft())
  const items = timeline(p)
  expect(items.filter((row) => !row.at)).toMatchObject([{ hit: { draftId: d.id }, sources: [first, second] }])
  expect(filterTimeline(items, '另一篇', a)).toHaveLength(0)
  expect(filterTimeline(items, '稿件题名', a)).toMatchObject([{ at: undefined }])
  expect(filterTimeline(items, '早期版本题名', a)).toMatchObject([{ version: d.versions[0] }])
  expect(filterTimeline(items, '送审题名', a)).toMatchObject([{ hit: { submitted: true } }])
  expect(evidenceIndex(p, [], items).rows.find((row) => row.id === a)?.count).toBe(3)
})

it('列表、图谱和时间线展示冻结引用，可恢复已移除项，只有可用原件和原句才能发起核对', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const { p, d } = manuscript()
  const host = document.createElement('div')
  const root = createRoot(host)
  const open = vi.fn()
  const prepare = vi.fn()
  const show = () =>
    act(async () => {
      root.render(<Evidence project={p} edit={vi.fn()} prepare={prepare} pick={vi.fn()} openSource={open} />)
    })
  const texts = (selector: string) => [...host.querySelectorAll(selector)].map((x) => x.textContent)
  try {
    await show()
    expect(texts('.rel-item .cite')).toEqual([
      expect.stringContaining('稿件题名 · 第 7 页'),
      expect.stringContaining('已移除 · 另一篇'),
      expect.stringContaining('送审题名 · 第 7 页'),
      expect.stringContaining('已移除 · 另一篇'),
    ])
    p.evidenceMap = true
    await show()
    await act(async () => vi.dynamicImportSettled())
    expect(host.querySelectorAll('.ev-group')).toHaveLength(2)
    const groups = host.querySelectorAll('.ev-root')
    expect(groups[0].textContent).toContain('稿件题名')
    expect(groups[0].textContent).toContain('送审题名')
    expect(groups[0].querySelectorAll('.cite[title="补入原件"]')).toHaveLength(2)
    groups[1].querySelector<HTMLButtonElement>('.cite')!.click()
    expect(open).toHaveBeenCalledWith(second)
    expect(host.textContent).not.toContain('核对引用')
    p.evidenceTimeline = true
    await show()
    expect(host.textContent).toContain('时间未记录')
    expect(texts('.moment .cite')).toHaveLength(4)
    p.evidenceFilter = a
    await show()
    expect(texts('.moment .cite')).toEqual([
      expect.stringContaining('送审题名'),
      expect.stringContaining('稿件题名'),
    ])
    p.evidenceTimeline = false
    d.blocks[0].source = { ...first, quote: '历史原句' }
    await show()
    expect(host.textContent).not.toContain('核对引用')
    p.papers.push(createPaper(a, '本地题名.pdf', 34))
    await show()
    expect(texts('.ev-root .ghost')).toEqual(['核对引用'])
    host.querySelector<HTMLButtonElement>('.ev-root .ghost')!.click()
    expect(prepare).toHaveBeenCalledWith(
      expect.objectContaining({
        materials: [
          { label: '稿件题名 · 第 7 页', text: '历史原句', source: d.blocks[0].source },
          { label: '文稿 · ' + d.title, text: d.blocks[0].text },
        ],
      }),
    )
  } finally {
    await act(async () => root.unmount())
  }
})
