import { describe, it, expect } from 'vitest'
import { createProject } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { addCandidates, entries, pairPdf } from './records'
import { clearFilters, filterEntries, organize, sortEntries } from './organization'
import { removeTopic, saveTopic, scopedEntries, topicIndex, unfiled } from './topics'

function fixture() {
  const p = createProject('主题')
  p.papers.push(
    { ...createPaper('a', 'Beta.pdf', 12), year: '2024', authors: 'Wu', tags: 'ABC，原有' },
    { ...createPaper('b', 'Alpha.pdf', 12), authors: 'Chen' },
  )
  addCandidates(p, [{ title: 'Study', authors: 'Lin', year: '2023', doi: '', abstract: '', tags: '对照' }])
  const candidate = p.candidates![0].id
  const root = saveTopic(p, '检索').id!
  const left = saveTopic(p, '模型', root).id!
  const right = saveTopic(p, '基准', root).id!
  const other = saveTopic(p, '实验').id!
  function attach(topicId: string, ...ids: string[]) {
    return organize(p, new Set(ids), { type: 'attach', topicId })
  }
  attach(left, 'a', candidate, 'missing')
  attach(right, 'a')
  return { p, root, left, right, other, candidate, attach, index: () => topicIndex(p.topics, entries(p)) }
}
describe('项目文献主题', () => {
  it('父主题汇总去重，筛选交集可恢复并清除，未归类可单列', () => {
    const { p, root, left, candidate, index } = fixture()
    const tree = index()
    expect(tree.rows.map((row) => row.path)).toEqual(['检索', '检索 / 模型', '检索 / 基准', '实验'])
    expect(scopedEntries(tree, root)).toEqual(new Set(['a', candidate]))
    expect(tree.byEntry.get('a')?.map((row) => row.topic.name)).toEqual(['模型', '基准'])
    expect(scopedEntries(tree, unfiled)).toEqual(new Set(['b']))
    p.libraryTopic = left
    p.libraryFilter = 'abstract'
    p.librarySort = 'year-desc'
    p.filter = '对照'
    const restored = JSON.parse(JSON.stringify(p))
    expect(filterEntries(restored, new Map(), tree).map((item) => item.id)).toEqual([candidate])
    clearFilters(restored)
    expect(restored.librarySort).toBe('year-desc')
    expect(filterEntries(restored, new Map(), tree).map((item) => item.id)).toEqual(['a', candidate, 'b'])
  })
  it('支持改名和跨层移动，拒绝同级重名、循环和丢失的上级', () => {
    const { p, root, left, other, index } = fixture()
    expect(saveTopic(p, ' 检索 ')).toHaveProperty('error')
    expect(saveTopic(p, '', root)).toHaveProperty('error')
    expect(saveTopic(p, '主题', 'absent')).toHaveProperty('error')
    expect(saveTopic(p, '检索', left, root)).toHaveProperty('error')
    expect(saveTopic(p, '模型', left, left)).toHaveProperty('error')
    p.libraryCollapsed = [root, other]
    expect(saveTopic(p, '网络模型', other, left)).toEqual({ id: left })
    expect(p.libraryCollapsed).toEqual([root])
    expect(index().byTopic.get(left)?.path).toBe('实验 / 网络模型')
    expect(index().byTopic.get(root)?.entries).toEqual(new Set(['a']))
  })
  it('删去主题分支时保留原文献、标签与其他主题', () => {
    const { p, root, other, left, attach, index } = fixture()
    attach(other, 'a')
    p.libraryCollapsed = [root]
    p.libraryTopic = left
    removeTopic(p, root)
    expect(p.libraryTopic).toBeUndefined()
    expect(p.libraryCollapsed).toEqual([])
    expect(entries(p)).toHaveLength(3)
    expect(index().byTopic.get(other)?.entries).toEqual(new Set(['a']))
    expect(p.papers[0].tags).toBe('ABC，原有')
  })
  it('对旧项目、失效范围和不完整的导入层级安全回落', () => {
    expect(topicIndex(undefined, [{ id: 'x' }]).unassigned).toEqual(new Set(['x']))
    const tree = topicIndex(
      [
        { id: 'a', name: 'A', parentId: 'b', entryIds: [] },
        { id: 'b', name: 'B', parentId: 'a', entryIds: ['ghost', 'present'] },
        { id: 'c', name: 'C', parentId: 'absent', entryIds: [] },
      ],
      [{ id: 'present' }],
    )
    expect(tree.rows).toHaveLength(3)
    expect(scopedEntries(tree, 'a')).toEqual(new Set(['present']))
    expect(scopedEntries(tree, 'absent')).toBeUndefined()
  })
  it('批量维护标签与主题只修改选中条目，保留文献对比和筛选状态', () => {
    const { p, left, candidate, index } = fixture()
    const ids = new Set(['a', candidate])
    p.comparisonIds = ['b']
    p.candidates![0].screening = { status: 'excluded', reason: '重复' }
    expect(organize(p, ids, { type: 'add', tags: 'ＡＢＣ；新， 新，abc' })).toBe(2)
    expect(p.papers[0].tags).toBe('ABC，原有，新')
    expect(p.candidates![0].tags).toBe('对照，ＡＢＣ，新')
    expect(organize(p, ids, { type: 'remove', tags: 'abc，新' })).toBe(2)
    expect(p.papers[0].tags).toBe('原有')
    expect(p.candidates![0].tags).toBe('对照')
    expect(organize(p, ids, { type: 'detach', topicId: left })).toBe(2)
    expect(index().unassigned).toEqual(new Set(['b', candidate]))
    expect(p.papers[1].tags).toBe('')
    expect(p.comparisonIds).toEqual(['b'])
    expect(p.candidates![0].screening.reason).toBe('重复')
  })
  it('与已有 PDF 合并后保留双方的主题且消除重复关联', () => {
    const { p, root, left, right, other, candidate, attach, index } = fixture()
    p.libraryTopic = root
    attach(other, candidate)
    expect(pairPdf(p, candidate, { id: 'a', name: 'Beta.pdf', size: 12 })).toBe('')
    expect(p.libraryTopic).toBe(root)
    expect(
      index()
        .byEntry.get('a')
        ?.map((row) => row.topic.id),
    ).toEqual([left, right, other])
    expect(p.topics?.find((t) => t.id === left)?.entryIds).toEqual(['a'])
    expect(p.papers[0].tags).toBe('ABC，原有，对照')
  })
  it('补配新 PDF 时将主题和对比项指向新 ID', () => {
    const { p, candidate, left, index } = fixture()
    p.comparisonIds = [candidate]
    p.libraryTopic = left
    expect(pairPdf(p, candidate, { id: 'new', name: 'study.pdf', size: 50 })).toBe('')
    expect(p.comparisonIds).toEqual(['new'])
    expect(p.libraryTopic).toBe(left)
    expect(index().byTopic.get(left)?.entries).toEqual(new Set(['a', 'new']))
  })
  it('排序保留原顺序供复原，年份缺失项始终在末尾', () => {
    const { p, candidate } = fixture()
    const all = entries(p)
    expect(sortEntries(all, 'title').map((i) => i.id)).toEqual(['b', 'a', candidate])
    expect(sortEntries(all, 'author').map((i) => i.id)).toEqual(['b', candidate, 'a'])
    expect(sortEntries(all, 'year-asc').map((i) => i.id)).toEqual([candidate, 'a', 'b'])
    expect(sortEntries(all, 'year-desc').map((i) => i.id)).toEqual(['a', candidate, 'b'])
    expect(sortEntries(all, 'default').map((i) => i.id)).toEqual(['a', 'b', candidate])
  })
})
