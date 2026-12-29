import { expect, it } from 'vitest'
import { createProject, currentDraft, emptyWorkspace } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import {
  canAttach,
  attachOriginals,
  missingOriginals,
  canSupply,
  availableOriginals,
  type Supply,
} from './originals'

function fixture() {
  const w = emptyWorkspace()
  const p = w.projects[0],
    d = currentDraft(p)
  const a = createPaper('a'.repeat(64), '本机私有文件.pdf', 11)
  a.tags = '私有内容'
  a.method = '不得共享'
  a.page = 9
  const b = createPaper('b'.repeat(64), '私有二.pdf', 10)
  const owner = createProject('资料库')
  owner.papers = [a, b]
  w.projects.push(owner)
  const source = { paperId: a.id, page: 5, quote: '' }
  const other = { paperId: b.id, page: 5, quote: '' }
  d.blocks = [
    { id: 'x', text: '主论点', source, extraSources: [other] },
    { id: 'y', text: '引用', source },
  ]
  d.frozenPapers = [
    { id: a.id, title: '引用时题名', authors: '甲', year: '2026', doi: '10.1/a', bibKey: 'x' },
  ]
  const rows = missingOriginals(p, d)
  const found = availableOriginals(w, p.id, rows)
  const items = rows.map((row) => {
    const { size, projectId } = found.get(row.source.paperId)!
    return { row, file: { id: row.source.paperId, size }, donorId: projectId }
  })
  return { w, p, d, a, b, owner, rows, found, items }
}

it('同一文件跨段落只补一次，同一页码的两篇文献独立匹配，恢复不带入标签、文件名、进度或对比内容', () => {
  const { p, d, w, a, owner, rows, items } = fixture()
  const draft = structuredClone(d),
    before = structuredClone(owner)
  expect(rows).toHaveLength(2)
  expect(canAttach(w, p.id, items)).toBe(true)
  attachOriginals(p, items)
  expect(currentDraft(p)).toEqual(draft)
  expect(p.view).toBe('home')
  expect(p.papers[0]).toMatchObject({
    id: a.id,
    title: '引用时题名',
    tags: '',
    method: '',
    page: 1,
    bibKey: 'x',
  })
  expect(JSON.stringify(p)).not.toMatch(/私有|不得共享/)
  expect(missingOriginals(p, d)).toEqual([])
  expect(canAttach(w, p.id, items)).toBe(false)
  expect(owner).toEqual(before)
})
it('已移除原件不自动补回，其余项目的回收记录不作为来源', () => {
  const { p, d, w, a, b, owner, rows, items } = fixture()
  p.removedPapers = [{ paper: a, topicIds: [], removed: 2 }]
  owner.removedPapers = [{ paper: b, topicIds: [], removed: 1 }]
  owner.papers = [a]
  expect(missingOriginals(p, d).map((r) => r.source.paperId)).toEqual([b.id])
  expect(canSupply(p, a.id)).toBe(false)
  expect(availableOriginals(w, p.id, rows).has(b.id)).toBe(false)
  expect(canAttach(w, p.id, items)).toBe(false)
})
it('核验期间切换项目、删除来源、改变大小或重复提交均不允许补入', () => {
  const { w, p, owner, items } = fixture()
  const invalid: Supply[] = [
    { ...items[1], donorId: p.id },
    { ...items[1], file: { ...items[1].file, size: 27 } },
    { ...items[1], file: { ...items[0].file } },
    { ...items[0] },
  ]
  for (const bad of invalid) expect(canAttach(w, p.id, [items[0], bad])).toBe(false)
  w.active = owner.id
  expect(canAttach(w, p.id, items)).toBe(false)
  w.active = p.id
  owner.papers.pop()
  expect(canAttach(w, p.id, items)).toBe(false)
  expect(p.papers).toEqual([])
})
it('本机移除来源后，用户重新选择的同一文件仍可独立补入，忽略错误的题名记录', () => {
  const { w, p, b, items } = fixture()
  w.projects = [p]
  const item: Supply = {
    row: { ...items[1].row, reference: items[0].row.reference },
    file: { ...items[1].file, name: '重命名.pdf' },
  }
  expect(canAttach(w, p.id, [item])).toBe(true)
  attachOriginals(p, [item])
  expect(p.papers[0]).toMatchObject({ title: '重命名', id: b.id })
})
