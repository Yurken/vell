import { expect, it } from 'vitest'
import { createProject, currentDraft, newBlock, newDraft, type Submission } from '../../shared/model'
import { appendMindNode, createMindMap } from '../mindmap/maps'
import { bindLink } from '../notes/links'
import { createPaper, newNote } from '../workspace/shared'
import { writingPanel } from './writingPanel'

function submission(id: string, draftId: string): Submission {
  return { id, draftId, venue: '期刊', status: '已投稿', deadline: '', comments: [] }
}

it('大纲只列当前文稿的章节，缺少标题时定位到非空正文和插图', () => {
  const p = createProject('写作')
  currentDraft(p).blocks[0].text = '另一篇文稿'
  const draft = newDraft('论文')
  p.drafts.push(draft)
  p.draftId = draft.id
  const first = newBlock('  研究\n方法 ', true)
  const second = newBlock('结果', true)
  const figure = { ...newBlock(), image: { id: 'img', name: '曲线.png', size: 300, kind: 'png' as const } }
  draft.blocks = [newBlock('前言'), first, newBlock(), second, figure]
  const { rows } = writingPanel(p, 'outline')
  expect(rows).toMatchObject([
    {
      title: '研究 方法',
      detail: '第 2 段',
      target: { hit: { tab: 'write', draftId: draft.id, passage: { blockId: first.id, offset: 0, length: 0 } } },
    },
    { title: '结果', detail: '第 4 段', target: { hit: { passage: { blockId: second.id } } } },
  ])
  first.section = second.section = false
  expect(writingPanel(p, 'outline').rows).toMatchObject([
    { title: '前言' },
    { id: rows[0].id },
    { id: rows[1].id },
    { title: '曲线.png', target: { hit: { passage: { blockId: figure.id } } } },
  ])
})

it('双链沿用笔记绑定，排除歧义、自引、代码与重复别名，保留原始引文', () => {
  const p = createProject('笔记')
  const paper = createPaper('paper', '模型.pdf', 100)
  p.papers = [paper]
  const source = { paperId: paper.id, page: 5, quote: '依据', start: 15, end: 17 }
  const main = newNote('# 当前\n[[旧名]] [[新名]] [[同名]] [[当前]] `[[反向]]`', source)
  const follow = newNote('# 新名\n正文')
  const back = newNote('# 反向\n[[当前]]')
  bindLink(main, '旧名', follow.id)
  p.notes = [back, main, follow, newNote('# 同名'), newNote('# 同名')]
  p.noteId = main.id
  const before = structuredClone(p)
  expect(writingPanel(p, 'links').rows).toMatchObject([
    { group: '原文', title: '模型', detail: '第 5 页 · 依据', target: { source } },
    { group: '链接到', title: '新名', target: { hit: { tab: 'notes', noteId: follow.id } } },
    { group: '反向链接', title: '反向', target: { hit: { noteId: back.id } } },
  ])
  expect(p).toEqual(before)
  p.papers = []
  expect(writingPanel(p, 'links').rows).toHaveLength(2)
})

it('笔记引用分别定位正文、送审稿、对比表和导图，不把旧版本当作当前正文', () => {
  const p = createProject('用稿')
  const note = newNote('依据')
  note.pinned = true
  p.notes = [newNote('其他'), note]
  const draft = currentDraft(p)
  const block = { ...newBlock('依据'), noteId: note.id }
  draft.blocks = [block]
  draft.versions = [{ id: 'old', title: '原稿', blocks: [block], created: 1 }]
  p.submissions = [{ ...submission('sent', draft.id), snapshot: draft.versions[0] }]
  const paper = createPaper('paper', '结果.pdf', 100)
  paper.result = '对比结果'
  paper.checks = { result: { noteId: note.id, checked: true, modified: 3 } }
  p.papers = [paper]
  const map = createMindMap('整理')
  const node = appendMindNode(map, map.nodes[0].id, { topic: '讨论', noteId: note.id })
  p.mindMaps = [map]
  const { rows } = writingPanel(p, 'links')
  expect(rows).toMatchObject([
    { target: { hit: { tab: 'write', draftId: draft.id, passage: { blockId: block.id } } } },
    { target: { hit: { tab: 'submission', submitted: true, submittedBlockId: block.id } } },
    { target: { hit: { tab: 'matrix', matrixCell: { paperId: paper.id, field: 'result' } } } },
    { target: { hit: { tab: 'mindmap', mindMapId: map.id, mindNodeId: node.id } } },
  ])
  expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length)
})

it('当前投稿置顶，区分同名刊会，默认清单、明确清空和具体意见分别处理', () => {
  const p = createProject('投稿')
  const prior = submission('s1', p.draftId)
  const current = submission('s2', p.draftId)
  current.previousId = prior.id
  current.checklist = [{ id: '0', label: '补充材料', done: true }]
  current.comments = [{ id: 'r', text: '增加对照', reply: '', resolved: false }]
  prior.comments = [{ id: 'r', text: '补引文', reply: '已补', resolved: true }]
  p.submissions = [prior, current]
  p.review = { submissionId: current.id, filter: 'resolved' }
  const before = structuredClone(p)
  const checks = writingPanel(p, 'checklist').rows
  expect(checks).toHaveLength(6)
  expect(checks[0]).toMatchObject({
    title: '补充材料',
    detail: '已完成',
    target: { hit: { tab: 'submission', review: p.review, checkItemId: '0' } },
  })
  expect(checks[1].group).toContain('已归档')
  expect(checks[1].id).not.toBe(checks[0].id)
  const { rows } = writingPanel(p, 'comments')
  expect(rows).toMatchObject([
    { title: '增加对照', target: { hit: { review: { submissionId: 's2', commentId: 'r' } } } },
    { title: '补引文', target: { hit: { review: { submissionId: 's1', commentId: 'r' } } } },
  ])
  expect(rows[0].target).not.toHaveProperty('hit.review.filter')
  expect(rows[0].id).not.toBe(rows[1].id)
  expect(p).toEqual(before)
  prior.checklist = []
  expect(writingPanel(p, 'checklist').rows).toHaveLength(1)
})

it('导图按树序定位折叠分支，待办在已完成任务前，切换后只显示当前导图', () => {
  const p = createProject('导图')
  const map = createMindMap('主图')
  p.mindMaps = [createMindMap('其他'), map]
  p.mindMapId = map.id
  const a = appendMindNode(map, map.nodes[0].id, { topic: '方法' })
  const b = appendMindNode(map, map.nodes[0].id, { topic: '结果' })
  const c = appendMindNode(map, a.id, { topic: '数据集' })
  a.expanded = false
  a.content = { task: { done: true } }
  c.content = { task: { done: false, date: '2026-12-31' } }
  const before = structuredClone(p)
  expect(writingPanel(p, 'branches').rows).toMatchObject([
    { title: '方法' },
    { title: '数据集', detail: '上级 · 方法', target: { hit: { mindNodeId: c.id, mindMapId: map.id } } },
    { title: '结果', target: { hit: { mindNodeId: b.id } } },
  ])
  expect(writingPanel(p, 'tasks').rows).toMatchObject([
    { group: '待办', title: '数据集', detail: '2026-12-31 · 方法' },
    { group: '已完成', title: '方法', target: { hit: { mindNodeId: a.id } } },
  ])
  expect(p).toEqual(before)
  p.mindMapId = p.mindMaps[0].id
  expect(writingPanel(p, 'branches').rows).toEqual([])
  expect(writingPanel(p, 'tasks').rows).toEqual([])
})

it('没有可导航内容时各面板提供空状态', () => {
  const p = createProject('新项目')
  for (const mode of ['outline', 'links', 'checklist', 'comments', 'branches', 'tasks'] as const)
    expect(writingPanel(p, mode)).toEqual({ rows: [], empty: expect.stringMatching(/\S/) })
})
