import { it, expect } from 'vitest'
import { emptyWorkspace, currentProject, paperTab } from '../../shared/model'
import { removePaper, paperImpact } from '../library/removal'
import { topicIndex } from '../library/topics'
import { fileBatch, selectedEntries, localListing } from './folder'
import { decodeManifest, manifest } from '../backup/shared'
import { find, createPaper } from '../workspace/shared'
import { timeline } from '../research/timeline'
import { splitTargets } from '../search/split'
const pdf = (id: string, relative: string) => ({ name: 'copy.pdf', relative, id, size: 128 })
it('按路径匹配同级主题，保留多处归属和恢复前的信息', () => {
  const p = currentProject(emptyWorkspace())
  const a = 'a'.repeat(64),
    b = 'b'.repeat(64)
  p.topics = [
    { id: 'p', name: '项目一', entryIds: [] },
    { id: 'root', parentId: 'p', name: 'Ａ', entryIds: [] },
    { id: 'child', parentId: 'root', name: '组', entryIds: [] },
  ]
  p.libraryCollapsed = ['p', 'root', 'child']
  p.papers = [{ ...createPaper(a, 'old.pdf', 1234), title: '修订题名' }]
  removePaper(p, a)
  const rows = [pdf(a, '组/2018/新名字.pdf'), pdf(a, '组/2019/同一篇.pdf'), pdf(b, '新文献.pdf')]
  const layout = { root: 'a', target: 'p', subfolders: true }
  expect(fileBatch(p, rows, layout)).toEqual({ added: 1, existing: 1, restored: 1 })
  expect(fileBatch(p, rows, layout).existing).toBe(3)
  expect(p.libraryTopic).toBe('root')
  expect(p.libraryCollapsed).toEqual([])
  const index = topicIndex(p.topics, p.papers)
  expect(index.rows).toHaveLength(5)
  expect(index.byTopic.get('root')?.entries).toEqual(new Set([a, b]))
  expect(index.byEntry.get(a)?.map((t) => t.topic.name)).toEqual(['2018', '2019'])
  expect(p.papers.map((f) => f.title)).toEqual(['新文献', '修订题名'])
  expect(p.papers.map((f) => f.fileName)).toEqual(['新文献.pdf', 'old.pdf'])
})
it('选择性重试限定原文件夹与相对路径，忽略隐藏、空与超限内容', () => {
  const f = (rel: string, size = 100) =>
    ({ name: rel.split('/').at(-1), size, webkitRelativePath: '根/' + rel }) as File
  const folder = localListing([
    f('.隐藏/x.pdf'),
    f('b.PDF'),
    f('a/b.PDF'),
    f('c.pdf', 0),
    f('d.pdf', 128 * 1024 ** 2 + 1),
    f('a.app/x.pdf'),
    f('b.html'),
  ])
  expect(folder.entries.map((x) => x.id).sort()).toEqual(['1', '2'])
  const paths = new Set(['a/b.PDF', 'c.pdf'])
  expect(selectedEntries(folder, { name: '另一个根', paths }).size).toBe(0)
  expect(selectedEntries(folder, { name: '根', paths })).toEqual(new Set(['2']))
  expect(localListing(Array.from({ length: 505 }, (_, i) => f(i + '.pdf'))).truncated).toBe(true)
})
it('归档和恢复研读记录，分屏定位起始页，译文不充当原文', () => {
  const w = emptyWorkspace(),
    p = currentProject(w)
  const id = 'b'.repeat(64)
  const record = {
    id: 's',
    paperId: id,
    task: '翻译' as const,
    start: 3,
    count: 2,
    text: '分层采样',
    created: 9328,
    language: '中文',
  }
  p.papers.push({ ...createPaper(id, 'test.pdf', 512), studies: [record] })
  const restored = decodeManifest(manifest(w)).projects[0]
  const hit = find(restored, '分层采样')[0]
  expect(hit).toMatchObject({ tab: paperTab(id), studyId: 's' })
  expect(hit.source).toBeUndefined()
  expect(splitTargets(restored)({ hit })[0].source).toEqual({ paperId: id, page: 3, quote: '' })
  expect(timeline(restored).find((row) => row.hit.studyId === 's')).toMatchObject({
    sources: [],
    paperId: id,
    at: 9328,
  })
  expect(paperImpact(p, id)[0].label).toBe('研读记录')
  for (const bad of [{ paperId: 'a'.repeat(64) }, { text: '  ' }, { count: 65 }, { start: 0 }, { id: '' }]) {
    p.papers[0].studies = [{ ...record, ...bad }]
    expect(() => decodeManifest(manifest(w))).toThrow()
  }
  p.papers[0].studies = [record, record]
  expect(() => decodeManifest(manifest(w))).toThrow()
})
