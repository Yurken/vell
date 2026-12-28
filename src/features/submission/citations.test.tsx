// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { createProject, type Source, type Submission } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { hasFrozenPapers, submittedContent, submittedMarkdown } from './citations'
import { PassageSources } from './PassageSources'
import { refreshReviews } from './reviewState'
import { saveSubmittedCopy } from './shared'

vi.mock('../tools/useTools', () => ({ openResource: vi.fn() }))
afterEach(() => vi.unstubAllGlobals())
const first: Source = { paperId: 'a', page: 7, quote: '摘录一', start: 0, end: 3 }
const second: Source = { paperId: 'a', page: 7, quote: '摘录二', start: 8, end: 11 }
const third: Source = { paperId: 'b', page: 7, quote: '摘录三' }

function data() {
  const p = createProject('材料')
  p.papers.push(createPaper('a', '甲.pdf', 1), createPaper('b', '乙.pdf', 1))
  p.runs.push({ id: 'r', name: '复现', config: '', result: 'acc=81%', log: '内部日志', created: 0 })
  const d = p.drafts[0]
  d.blocks = [
    {
      id: 'b',
      text: '综合证据',
      runId: 'r',
      web: {
        id: 'w',
        title: '网页记录',
        authors: 'Lin',
        year: '2026',
        doi: '',
        url: 'https://example.org/',
        accessed: '2026-12-01',
        quote: '摘录四',
      },
      extraSources: [first, second, third, { ...first, page: 9 }],
    },
  ]
  const entry: Submission = {
    id: 's',
    draftId: d.id,
    venue: '刊物',
    status: '返修',
    deadline: '',
    comments: [{ id: 'c', text: '请给出依据', reply: '据此修订', resolved: true, blockId: 'b' }],
  }
  p.submissions.push(entry)
  expect(saveSubmittedCopy(entry, d, p)).toBe(true)
  return { p, d, copy: entry.snapshot! }
}

it('按网页、同页多处、同题不同页和不同文献顺序冻结，送审 Markdown 不携带原句', () => {
  const { p, d, copy } = data()
  p.papers[0].title = '修改后的题名'
  d.blocks[0].extraSources = []
  d.blocks[0].web!.title = '修改后的标题'
  p.runs[0].name = '修改后的实验'
  expect(copy.papers?.map((x) => x.id)).toEqual(['w', 'a', 'b'])
  expect(hasFrozenPapers(copy)).toBe(true)
  expect(copy.blocks[0].extraSources).toHaveLength(4)
  const markdown = submittedMarkdown(copy)
  expect(markdown).toContain(
    '综合证据 [网页记录 · https://example.org/ · 访问日期 2026-12-01] [甲，第 7 页] [乙，第 7 页] [甲，第 9 页]',
  )
  expect(markdown).toContain('实验 · 复现')
  expect(markdown).not.toMatch(/摘录|修改后|内部日志/)
  copy.papers = copy.papers?.filter((x) => x.id !== 'b')
  expect(hasFrozenPapers(copy)).toBe(false)
  expect(submittedMarkdown(copy)).toContain('[原文，第 7 页]')
})

it('可点击每个保存的选区，包括同一文献同页的另一处，已移除书目可恢复', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const { p, copy } = data()
  p.removedPapers = [{ paper: p.papers.pop()!, removed: 1, topicIds: [] }]
  p.papers[0].title = '当前题名'
  const open = vi.fn()
  const host = document.createElement('section')
  const root = createRoot(host)
  const item = submittedContent(copy).paragraphs[0]
  try {
    await act(async () =>
      root.render(<PassageSources project={p} block={item.block} sources={item} openSource={open} />),
    )
    const buttons = [...host.querySelectorAll('button')]
    expect(buttons.map((b) => b.textContent)).toEqual([
      '网页 · 网页记录',
      '甲 · 第 7 页',
      '第 2 处',
      '已移除 · 乙 · 第 7 页',
      '甲 · 第 9 页',
    ])
    for (const button of buttons.slice(1)) button.click()
    expect(open.mock.calls.map(([source]) => source)).toEqual(copy.blocks[0].extraSources)
  } finally {
    await act(async () => root.unmount())
  }
})

it('空附加引用兼容旧稿，增删同页选区或改变页码都需重审，归档意见保持原状', () => {
  const { p, d } = data()
  const b = d.blocks[0]
  b.source = first
  delete b.web
  delete b.extraSources
  const previous = structuredClone(p)
  b.extraSources = []
  refreshReviews(previous, p)
  expect(p.submissions[0].comments[0].resolved).toBe(true)
  b.extraSources = [second]
  refreshReviews(previous, p)
  expect(p.submissions[0].comments[0].recheck).toBe('关联段落已变更')
  expect(p.submissions[0].comments[0].reviewed).toEqual({ paragraph: '综合证据', run: undefined })
  p.submissions[0].comments[0].resolved = true
  for (const extras of [[], [{ ...second, page: 8 }], [{ ...second, start: 7 }]]) {
    const next = structuredClone(p)
    next.drafts[0].blocks[0].extraSources = extras
    refreshReviews(p, next)
    expect(next.submissions[0].comments[0].resolved).toBe(false)
  }
  p.submissions.push({ ...p.submissions[0], id: 'next', previousId: 's', comments: [] })
  const next = structuredClone(p)
  next.drafts[0].blocks[0].extraSources = []
  refreshReviews(p, next)
  expect(next.submissions[0].comments[0].resolved).toBe(true)
})
