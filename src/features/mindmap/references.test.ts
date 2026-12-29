import { expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import { paperImpact, removePaper, restorePaper } from '../library/removal'
import { versionImpact } from '../library/versionImpact'
import { readerReferences } from '../reader/references'
import { createPaper, newNote } from '../workspace/shared'
import { shortTopic } from './references'

it('长选区标题合并换行，截断不丢失原文的 Unicode 字符边界', () => {
  expect(shortTopic('  研究\n问题\t一 ')).toBe('研究 问题 一')
  expect(shortTopic('文'.repeat(70) + '📝标题')).toBe('文'.repeat(70) + '…')
})

it('文献与版本影响保留节点的原始锚点，反查时定位同页的各个导图节点', () => {
  const p = createProject('项目')
  const paper = createPaper('a', 'A.pdf', 1)
  p.papers = [paper, createPaper('b', 'B.pdf', 1)]
  const source = { paperId: 'a', page: 2, quote: '相同原文', start: 5, end: 9 }
  const other = { ...source, paperId: 'b' }
  const note = newNote('已修改', other)
  p.notes = [note]
  p.mindMaps = [
    {
      id: 'm',
      updated: 1,
      nodes: [
        { id: 'root', topic: '实验' },
        { id: 'x', topic: '方法', parentId: 'root', source, noteId: note.id },
        { id: 'y', topic: '结果', parentId: 'root', source },
        { id: 'other', topic: '对照', parentId: 'root', source: other },
      ],
    },
  ]
  const hits = readerReferences(p, 'a', 3).map((row) => row.hit)
  expect(hits).toEqual([
    { tab: 'mindmap', mindMapId: 'm', mindNodeId: 'x', title: '实验 · 方法', category: '思维导图' },
    { tab: 'mindmap', mindMapId: 'm', mindNodeId: 'y', title: '实验 · 结果', category: '思维导图' },
  ])
  expect(readerReferences(p, 'a', 1)).toEqual([])
  expect(versionImpact(p, paper)).toMatchObject([{ source, uses: hits.map((hit) => ({ hit })) }])
  expect(paperImpact(p, 'a')).toEqual([
    { label: '思维导图', items: ['实验 · 方法 · 第 2 页', '实验 · 结果 · 第 2 页'] },
  ])
  p.notes = []
  removePaper(p, paper.id)
  expect(readerReferences(p, 'a', 3)).toEqual([])
  restorePaper(p, paper.id)
  expect(readerReferences(p, 'a', 3).map((row) => row.hit)).toEqual(hits)
})
