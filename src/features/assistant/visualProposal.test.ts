import { expect, it } from 'vitest'
import { currentProject, emptyWorkspace, type Message } from '../../shared/model'
import { decodeManifest, manifest } from '../backup/shared'
import { emptyDiagram } from '../plots/diagram'
import { createPaper } from '../workspace/shared'
import { parseWorkspace } from '../workspace/parse'
import { historyFor, recentMessages } from './shared'
import { applyEvent, type Event } from './taskEvents'
import { saveVisual, visualDraft, visualTarget } from './visualDraft'
import { validVisuals, visualProposal } from './visualProposal'

const graph = {
  title: 'xERTE',
  nodes: ['查询', '动态子图', '预测'],
  edges: [
    { from: 1, to: 2 },
    { from: 2, to: 3, label: '排序' },
  ],
}
const outline = {
  title: '论文精读',
  nodes: [
    { topic: '方法', parent: 0 },
    { topic: '实验', parent: 0 },
    { topic: 'TRGA', parent: 1 },
  ],
}

function example() {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const m: Message = { id: 'turn', question: '画出核心图', answer: '', sessionId: p.sessionId }
  p.messages.push(m)
  const context = { draftId: p.draftId, target: p.drafts[0].blocks[0], anchors: [] }
  function tool(name: string, visual: unknown, visualTools = true) {
    applyEvent(m, { type: 'tool', name, visual } as Event, { ...context, visualTools })
  }
  return { w, p, m, tool }
}

it('只接受范围内的图结构，每种工具每轮最多一份草案', () => {
  const { p, m, tool } = example()
  tool('propose_diagram', graph, false)
  m.matrix = true
  tool('propose_mindmap', outline)
  delete m.matrix
  for (const edges of [
    [],
    [{ from: 0, to: 1 }],
    [{ from: 1, to: 1 }],
    [{ from: 1, to: 4 }],
    [{ from: 1, to: 2, label: '字'.repeat(13) }],
    [
      { from: 1, to: 2 },
      { from: 1, to: 2 },
    ],
  ])
    tool('propose_diagram', { ...graph, edges })
  tool('propose_diagram', { ...graph, nodes: ['输入', ' ', '输出'] })
  tool('propose_diagram', { ...graph, savedId: 'existing' })
  tool('propose_mindmap', { ...outline, nodes: [{ topic: '越界', parent: 1 }] })
  tool('propose_mindmap', { ...outline, nodes: [{ topic: '越权', parent: 0, source: {} }] })
  tool('propose_mindmap', { ...outline, nodes: Array(65).fill(outline.nodes[0]) })
  expect(m.visuals).toBeUndefined()
  for (let i = 0; i < 2; i++) {
    tool('propose_diagram', graph)
    tool('propose_mindmap', outline)
  }
  expect(m.tools).toHaveLength(2)
  expect(m.visuals).toHaveLength(2)
  expect(p.plots).toBeUndefined()
  expect(p.mindMaps).toBeUndefined()
})

it('预览和确认分离，保存可编辑原生结构，重开或重复确认不覆盖、不重复插入', () => {
  const { w, p, m, tool } = example()
  p.plots = [emptyDiagram(graph.title)]
  const original = structuredClone(p.plots[0])
  tool('propose_diagram', graph)
  tool('propose_mindmap', outline)
  const pending = decodeManifest(manifest(w)).projects[0].messages[0].visuals!
  expect(pending).toEqual(m.visuals)
  for (const item of m.visuals!) {
    const draft = visualDraft(item)
    for (const patch of [{ busy: true }, { error: '中断' }, { unsent: true }, { sessionId: 'other' }]) {
      const stale = structuredClone(p)
      Object.assign(stale.messages[0], patch)
      expect(saveVisual(stale, m, item, draft)).toBeUndefined()
    }
    const hit = saveVisual(p, m, item, draft)
    expect(hit).toBeDefined()
    expect(visualTarget(p, item)).toEqual(hit)
    expect(saveVisual(p, m, item, visualDraft(item))).toEqual(hit)
    expect(JSON.stringify(historyFor(p))).not.toContain(item.savedId)
  }
  expect(p.plots).toEqual([expect.objectContaining({ name: 'xERTE (2)', kind: 'diagram' }), original])
  expect(p.mindMaps).toHaveLength(1)
  const nodes = p.mindMaps![0].nodes
  expect(nodes[3]).toMatchObject({ topic: 'TRGA', parentId: nodes[1].id })
  const saved = decodeManifest(manifest(w)).projects[0]
  expect(saved.mindMaps).toEqual(p.mindMaps)
  expect(saved.plots).toEqual(p.plots)
  expect(historyFor(p)[1].content).toContain('TRGA')
  expect(historyFor(p)[1].content).toContain('动态子图')
})

it('无效草案无法恢复，达到图表上限时保留草案和原图', () => {
  const { p, w, m, tool } = example()
  tool('propose_diagram', graph)
  const v = m.visuals![0]
  p.plots = Array.from({ length: 100 }, () => emptyDiagram())
  expect(() => saveVisual(p, m, v, visualDraft(v))).toThrow('100 张图')
  expect(v.savedId).toBeUndefined()
  expect(p.plots).toHaveLength(100)
  expect(visualProposal('propose_mindmap', graph)).toBeUndefined()
  expect(validVisuals([v, v])).toBe(false)
  Object.assign(v, { savedId: '../outside' })
  expect(() => parseWorkspace(JSON.stringify(w))).toThrow()
  expect(() => manifest(w)).toThrow()
})

it('只用当前授权重建已查文献位置，换序、移除、改会话时不误引旧编号或发送原文', () => {
  const { p, m } = example()
  const a = createPaper('private-a', 'private-path.pdf', 1)
  const b = createPaper('private-b', 'other.pdf', 1)
  p.papers = [a, b]
  p.view = 'plots'
  m.answer = 'xERTE 的核心是时序子图。'
  m.excludeFromHistory = true
  m.materialSources = [
    { paperId: a.id, page: 7, quote: 'private-text' },
    { paperId: a.id, page: 1, quote: '' },
    { paperId: a.id, page: 7, quote: '' },
    { paperId: b.id, page: 3, quote: '' },
  ]
  const grant = new Set([m.id])
  expect(historyFor(p)).toEqual([])
  expect(historyFor(p, grant)[1].content).toContain('paper:1 第 1、7 页')
  p.papers.reverse()
  const updated = historyFor(p, grant)[1].content
  expect(updated).toContain('paper:2 第 1、7 页')
  expect(updated).toContain('paper:1 第 3 页')
  expect(updated).not.toContain('private')
  expect(recentMessages(p, grant)[0].answer).toBe(updated)
  p.papers.pop()
  expect(historyFor(p, grant)[1].content).toContain('已移除')
  expect(historyFor(p, grant)[1].content).not.toContain('paper:2')
  p.sessionId = 'new'
  expect(historyFor(p, grant)).toEqual([])
})

it('参考图只生成绘图草案，确认后可保存、重开和备份，拒绝未授权或含外部链接的图元', () => {
  const { w, p, m, tool } = example()
  const input = {
    title: '参考图',
    width: 2000,
    height: 1200,
    drawing: 'O 200 180 64 64 445588 ddddff\nT 232 212 18 000000 i e₁\nA 445588 2 264 212 500 212',
  }
  tool('propose_drawing', input, false)
  expect(m.visuals).toBeUndefined()
  expect(
    visualProposal('propose_drawing', { ...input, drawing: 'I document 10 20 50 80 url(bad)' }),
  ).toBeUndefined()
  tool('propose_drawing', input)
  const item = m.visuals![0]
  expect(p.plots).toBeUndefined()
  expect(validVisuals([item])).toBe(true)
  const draft = visualDraft(item)
  expect(draft).toMatchObject({
    nodes: [{ shape: 'ellipse' }, { shape: 'text', label: 'e₁', size: 9 }],
    edges: [{ startPoint: [132, 106] }],
  })
  expect(saveVisual(p, m, item, draft)?.tab).toBe('plots')
  expect(currentProject(parseWorkspace(JSON.stringify(w))).plots).toEqual(p.plots)
  expect(decodeManifest(manifest(w)).projects[0].plots).toEqual(p.plots)
})
