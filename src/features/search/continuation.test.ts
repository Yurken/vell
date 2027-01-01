import { afterEach, expect, it } from 'vitest'
import { createProject, currentDraft, paperTab, type Project } from '../../shared/model'
import { createPaper, find, newNote } from '../workspace/shared'
import { forgetSearch, resumeSearch, saveSearch, type SearchState } from './continuation'
import { exactPages, projectPassages } from './corpus'
import { splitTargets } from './split'
import { literalPassages } from './transfer'

afterEach(() => forgetSearch())

function data() {
  const project = createProject('课题')
  const a = createPaper('a', '第一篇.pdf', 3)
  const b = createPaper('b', '第二篇.pdf', 10)
  a.page = 6
  project.papers = [a, b]
  const s = { paperId: 'a', page: 2, quote: '原句', start: 1, end: 3 }
  const t = { paperId: 'b', page: 4, quote: '另一句', start: 11, end: 14 }
  return { project, a, b, s, t }
}

const state = (p: Project, s: Partial<SearchState>) =>
  saveSearch(p.id, {
    q: '原句',
    scope: 'all',
    advanced: false,
    selected: '',
    paused: false,
    include: false,
    top: 95,
    picked: [],
    ...s,
  })

it('恢复时复核原文锚点、网页和选中项顺序，同名的其他项目不可读取，取消仅影响本项目', () => {
  const { project: p, s } = data()
  const other = createProject(p.name)
  const web = {
    id: 'web',
    url: 'https://example.org',
    title: '原句',
    authors: '',
    year: '',
    doi: '',
    quote: '网页',
    accessed: '',
  }
  p.notes = [newNote('原句一', s), { ...newNote('原句二'), web }, newNote('原句三'), newNote('原句四')]
  const items = literalPassages(p, find(p, '原句'), '原句')
    .map((row) => row.item!)
    .reverse()
  const expanded = items[3]
  state(p, { picked: items, expanded, current: expanded.id, visited: expanded })
  expect(resumeSearch(other)).toBeUndefined()
  expect(resumeSearch(p)?.picked.map((x) => x.material.text)).toEqual([
    '原句四',
    '原句三',
    '原句二',
    '原句一',
  ])
  state(other, { q: '另一个检索' })
  s.start = 14
  web.url = 'https://example.org/changed'
  const resume = resumeSearch(p)!
  expect(resume.picked.map((x) => x.material.text)).toEqual(['原句四', '原句三'])
  expect(resume.lost).toBe(2)
  expect(resume.current).toBeUndefined()
  expect(resume.staleCurrent).toBe(true)
  expect(resume.expanded).toBeUndefined()
  forgetSearch(p.id)
  expect(resumeSearch(p)).toBeUndefined()
  expect(resumeSearch(other)?.q).toBe('另一个检索')
})

it('移除原件后不扩大扫描范围，保留其他已验证内容，拒绝失效 PDF 锚点', () => {
  const { project: p, a, b } = data()
  const [item] = exactPages([{ id: a.id, title: a.title, pages: ['原句结合正文'] }], '原句', 5)
  state(p, { scope: 'papers', include: true, selected: a.id, picked: [item], expanded: item })
  a.title = '人工修订'
  expect(resumeSearch(p)?.picked[0].material.label).toBe('人工修订 · 第 1 页')
  p.papers = [b]
  expect(resumeSearch(p)).toMatchObject({ include: false, selected: '', picked: [], lost: 1 })
  p.papers = [a, b]
  item.hit.source!.end = 199
  state(p, { picked: [item] })
  expect(resumeSearch(p)?.picked).toEqual([])
})

it('改名后返回不将旧编号的排序应用到新编号的同一段文字', () => {
  const { project: p } = data()
  p.notes = [{ ...newNote('笔记说明。'.repeat(200) + 'MRR 为 0.347'), title: 'R28' }]
  const ranked = projectPassages(p, 'notes').map((row) => ({ ...row, match: '混合' as const }))
  const visited = ranked.at(-1)!
  state(p, { q: 'R28 MRR', advanced: true, ranked, current: visited.id, visited, expanded: visited })
  expect(resumeSearch(p)?.ranked).toHaveLength(ranked.length)
  p.notes[0].title = 'R29'
  expect(resumeSearch(p)).toMatchObject({ ranked: [], current: undefined, staleCurrent: true, expanded: undefined })
})

it('恢复本机排序时不把旧段落挪到同名文稿，也不混淆正文的附加引文', () => {
  const { project: p, s, t } = data()
  const draft = currentDraft(p)
  draft.blocks = [{ id: 'same', text: '正文', extraSources: [s, t] }]
  p.drafts.push({ ...structuredClone(draft), id: 'copy' })
  const items = projectPassages(p, 'write')
  const ranked = items.map((row) => ({ ...row, match: '语义' as const }))
  state(p, { advanced: true, ranked, picked: items, expanded: items[1], splitIndex: 1 })
  expect(resumeSearch(p)?.ranked).toHaveLength(2)
  expect(resumeSearch(p)?.splitIndex).toBe(1)
  p.drafts[1].blocks[0].extraSources = [s]
  const resume = resumeSearch(p)!
  expect(resume.ranked?.map((x) => x.hit.draftId)).toEqual([draft.id])
  expect(resume.picked.map((x) => x.hit.draftId)).toEqual([draft.id])
  expect(resume.expanded).toBeUndefined()
  expect(resume.splitIndex).toBeUndefined()
})

it('分屏优先使用命中的原句，支持整篇阅读位置及多出处，隐藏已移除的 PDF', () => {
  const { project: p, a, b, s, t } = data()
  const hit = { title: a.title, category: '文献', tab: paperTab(a.id) }
  const targets = splitTargets(p)
  expect(targets({ hit })[0].source).toEqual({ paperId: a.id, page: 6, quote: '' })
  expect(targets({ hit: { ...hit, source: s } })[0].source).toEqual(s)
  expect(targets({ hit: { ...hit, source: t } })).toEqual([])
  const [page] = exactPages([{ id: a.id, title: a.title, pages: ['这是原句的一部分。'] }], '原句', 1)
  expect(targets({ hit: page.hit, item: page })[0].source.quote).toBe('原句')
  currentDraft(p).blocks = [{ id: 'd', text: '正文', source: s, extraSources: [s, t] }]
  const [item] = projectPassages(p, 'write')
  expect(targets({ item, hit: item.hit }).map((x) => x.source)).toEqual([s, t])
  p.papers = [b]
  expect(splitTargets(p)({ item, hit: item.hit }).map((x) => x.source)).toEqual([t])
})
