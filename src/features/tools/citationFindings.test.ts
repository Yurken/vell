import { expect, it } from 'vitest'
import { createProject, newBlock, type Source } from '../../shared/model'
import { archivedChecks, checks } from '../submission/materials'
import { createPaper } from '../workspace/shared'
import { reviewIssues, reviewRequest, reviewRows } from '../writing/reviewFindings'
import { makeSnapshot } from '../writing/shared'
import { diagnose } from './shared'

const a = 'a'.repeat(64)
const b = 'b'.repeat(64)
const page = (paperId: string, number = 4): Source => ({ paperId, page: number, quote: '' })
const book = (id: string) => ({ id, title: '同一篇名', authors: '作者', year: '2024', doi: '' })

it('没有 PDF 和书目时允许先补书目，未保存过的送审条目仍然只读', () => {
  const p = createProject('缺件稿')
  const d = p.drafts[0]
  d.blocks = [{ ...newBlock('方法'), source: page(a) }]
  const copy = makeSnapshot(d, p)
  expect(reviewIssues(p, d).map((h) => h.category)).toEqual(['原文缺失', '书目信息不全', '仅有页码'])
  const repair = () => reviewRows(p)[0].evidence[0].repair
  expect(repair()).toMatchObject({
    source: { paperId: a, page: 4 },
    original: true,
    metadata: true,
    excerpt: false,
  })
  d.frozenPapers = [book(a)]
  expect(repair()).toMatchObject({ original: true, metadata: false, excerpt: false })
  p.papers = [createPaper(a, '本地文件.pdf', 300)]
  expect(repair()).toMatchObject({ original: false, metadata: false, excerpt: true })
  d.blocks[0].source!.quote = '人工核对过的原句'
  expect(repair()).toBeUndefined()
  const saved = archivedChecks(copy)[2].items
  expect(saved.map((hit) => hit.category)).toEqual(['未留存书目', '仅有页码'])
  expect(saved.every((hit) => hit.archived && !('repair' in hit))).toBe(true)
})

it('核对引用按文献提供一次书目操作，按不同页提供原句操作，框选不抹去，同页已有原句不重复要求', () => {
  const p = createProject('引用')
  const d = p.drafts[0]
  p.papers = [a, b].map((id) => createPaper(id, '同题.pdf', 123))
  d.frozenPapers = [{ ...book(a), authors: '' }, book(b)]
  d.blocks = [
    {
      ...newBlock('方法'),
      source: page(a),
      extraSources: [
        page(a),
        page(a, 5),
        { ...page(a, 6), rect: { x: 0, y: 0, w: 1, h: 1 } },
        page(b),
        { ...page(b), quote: '仅供手动勾选' },
      ],
    },
  ]
  const [row] = reviewRows(p)
  const repairs = row.evidence.flatMap((e) => e.repair ?? [])
  expect(repairs.filter((r) => r.metadata)).toHaveLength(1)
  expect(repairs.filter((r) => r.excerpt).map((r) => r.source)).toEqual([
    { paperId: a, page: 4 },
    { paperId: a, page: 5 },
  ])
  expect(row.issues).toEqual(['仅有页码', '选区无原句'])
  expect(row.evidence.at(-1)?.label).toBe('引用 4 · 同一篇名 · 第 4 页')
  expect(row.evidence.at(-1)?.material?.label).toBe('同一篇名 · 第 4 页')
  expect(reviewRequest(row, []).materials).toEqual([{ label: '正文 · 第 1 段', text: '方法' }])
})

it('旧稿没有附带原句和年份时仍列缺项，PDF 已有也不构造可发送内容', () => {
  const p = createProject('旧稿')
  const d = p.drafts[0]
  p.papers = [{ ...createPaper(a, '原件.pdf', 123), ...book(a) }]
  const source = page(a)
  const saved = book(a)
  Reflect.deleteProperty(source, 'quote')
  Reflect.deleteProperty(saved, 'year')
  d.frozenPapers = [saved]
  d.blocks = [{ ...newBlock('正文'), source }]
  expect(reviewIssues(p, d).map((hit) => hit.category)).toEqual(['书目信息不全', '仅有页码'])
  expect(reviewRequest(reviewRows(p)[0], [0]).materials).toEqual([{ label: '正文 · 第 1 段', text: '正文' }])
})

it('PDF 状态、版本书目与原句独立检查，补入 PDF 后不能捏造原句或采用其他版本书目', () => {
  const p = createProject('副本')
  const d = p.drafts[0]
  d.frozenPapers = [{ ...book(a), authors: '  ' }, book(b)]
  d.blocks = [
    {
      ...newBlock('比较结果'),
      source: page(a),
      extraSources: [page(a), { ...page(b), quote: '尚未授权的原句' }],
    },
  ]
  const snapshot = makeSnapshot(d, p)
  const issues = diagnose(p, d)
  expect(issues.map((hit) => hit.category)).toEqual(['原文缺失', '书目信息不全', '仅有页码', '原文缺失'])
  expect(issues).toEqual(checks(p, d)[2].items)
  expect(issues[0].title).not.toBe(issues[3].title)
  expect(issues.map((hit) => hit.passage?.citation)).toEqual(
    [a, a, a, b].map((paperId) => ({ paperId, page: 4 })),
  )
  expect(JSON.stringify(issues)).not.toContain('尚未授权')
  expect(reviewRequest(reviewRows(p)[0], [0, 1]).materials).toEqual([
    { label: '正文 · 第 1 段', text: '比较结果' },
  ])
  p.papers = [{ ...createPaper(a, '本机文件.pdf', 123), ...book(a) }]
  expect(reviewIssues(p, d).map((hit) => hit.category)).toEqual(['书目信息不全', '仅有页码', '原文缺失'])
  expect(reviewRows(p)[0].evidence[0]).toMatchObject({ info: '仅有页码', open: page(a) })
  expect(reviewRequest(reviewRows(p)[0], [0, 1]).materials).toHaveLength(1)
  p.removedPapers = [{ paper: p.papers.pop()!, removed: 1, topicIds: [] }]
  expect(diagnose(p, d).map((hit) => hit.category)).toEqual([
    '原文已移除',
    '书目信息不全',
    '仅有页码',
    '原文缺失',
  ])
  expect(reviewRows(p)[0].evidence[0].recover).toBeUndefined()
  d.blocks = [newBlock('后续修改')]
  d.frozenPapers = []
  const saved = archivedChecks(snapshot)[2].items
  expect(saved.map((hit) => hit.category)).toEqual(['书目信息不全', '仅有页码'])
  expect(saved.every((hit) => hit.archived && !('passage' in hit))).toBe(true)
  expect(archivedChecks({ ...snapshot, papers: undefined })[2].items.map((hit) => hit.category)).toEqual([
    '未留存书目',
    '仅有页码',
    '未留存书目',
  ])
})

it('选区中的手填文字不当作原句，同一页多个选区合并检查但不同页与不同文献分别定位', () => {
  const p = createProject('选区')
  const d = p.drafts[0]
  p.papers = [a, b].map((id) => ({ ...createPaper(id, '原文.pdf', 123), ...book(id) }))
  const region = { ...page(a), quote: '用户手填图名', rect: { x: 0, y: 0, w: 1, h: 1 } }
  d.blocks = [
    {
      ...newBlock('图表比较'),
      source: region,
      extraSources: [
        region,
        { ...region, page: 5 },
        { ...region, paperId: b },
        { ...page(a, 0), quote: '页码无效' },
      ],
    },
  ]
  const issues = reviewIssues(p, d)
  expect(issues.map((hit) => hit.category)).toEqual(['选区无原句', '选区无原句', '选区无原句', '页码待核对'])
  expect(issues.map((hit) => hit.passage?.citation)).toEqual([
    { paperId: a, page: 4 },
    { paperId: a, page: 5 },
    { paperId: b, page: 4 },
    { paperId: a, page: 0 },
  ])
  const [row] = reviewRows(p)
  expect(reviewRequest(row, [0, 1, 2, 3]).materials).toHaveLength(1)
  expect(row.issues).toEqual(['选区无原句', '页码待核对'])
})
