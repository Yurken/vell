// @vitest-environment jsdom
import { act, type PropsWithChildren } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { createProject, type Note, type Source } from '../../shared/model'
import { createPaper, newNote } from '../workspace/shared'
import { AddToMindMap } from './AddToMindMap'
import { appendMindNode, createMindMap } from './maps'

vi.mock('../../shared/ui', () => ({
  TaskPanel: ({ children }: PropsWithChildren) => children,
  CancelEdit: () => null,
}))

let root: ReturnType<typeof createRoot>
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

const paper = createPaper('p', '选题.pdf', 1)
const source = { paperId: paper.id, quote: '研究目的和方法。'.repeat(20), page: 3, start: 5, end: 165 }
function render(input: { note: Note } | { source: Source }) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.body.appendChild(document.createElement('div'))
  const p = createProject('分析')
  p.papers = [paper]
  const opened = vi.fn()
  root = createRoot(host)
  const show = () =>
    act(async () => {
      root.render(
        <AddToMindMap
          {...input}
          project={p}
          edit={(change) => change(p)}
          onAdded={opened}
          onClose={vi.fn()}
        />,
      )
    })
  const submit = () => act(async () => host.querySelector('button')!.click())
  const select = (index: number, value: string) =>
    act(async () => {
      const field = host.querySelectorAll('select')[index]
      field.value = value
      field.dispatchEvent(new Event('change', { bubbles: true }))
    })
  return { p, host, show, opened, submit, select }
}

it('新建导图时用短标题并保留原文、选区起止点和跳转目标', async () => {
  const { p, host, show, submit, opened } = render({ source })
  await show()
  const [name, topic] = host.querySelectorAll('input')
  expect(name.value).toBe(paper.title)
  expect(topic.value).toMatch(/^研究目的.{1,68}…$/)
  await submit()
  const map = p.mindMaps![0]
  const [head, child] = map.nodes
  expect(head.topic).toBe(paper.title)
  expect(child).toMatchObject({ parentId: head.id, topic: topic.value, source })
  expect(child.source).not.toBe(source)
  expect(p).toMatchObject({ mindMapId: map.id, mindNodeId: child.id })
  expect(opened).toHaveBeenCalledWith(
    expect.objectContaining({ tab: 'mindmap', mindMapId: map.id, mindNodeId: child.id }),
  )
})

it('切换导图后可选折叠分支下的父节点，保留笔记和框选的双向定位', async () => {
  const note = newNote('# 图像样本\n细节', {
    paperId: paper.id,
    quote: '',
    page: 3,
    rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
  })
  const { p, host, show, submit, select } = render({ note })
  p.notes = [note]
  const first = createMindMap('旧导图')
  const second = createMindMap('新导图')
  const branch = appendMindNode(second, second.nodes[0].id, { topic: '图表' })
  const parent = appendMindNode(second, branch.id, { topic: '结果' })
  branch.expanded = false
  p.mindMaps = [first, second]
  await show()
  await select(0, second.id)
  expect(host.querySelectorAll('select')[1].value).toBe(second.nodes[0].id)
  await select(1, parent.id)
  await submit()
  expect(first.nodes).toHaveLength(1)
  expect(branch.expanded).not.toBe(false)
  expect(second.nodes.at(-1)).toMatchObject({
    parentId: parent.id,
    topic: '图像样本',
    noteId: note.id,
    source: note.source,
  })
})

it('无原文的笔记可加入新导图，不覆盖之前的导图或生成 PDF 引用', async () => {
  const note = newNote('继续讨论')
  const { p, host, show, submit, select } = render({ note })
  p.notes = [note]
  const old = createMindMap('旧导图')
  p.mindMaps = [old]
  await show()
  await select(0, '')
  expect(host.querySelectorAll('input')[0].value).toBe(p.name)
  await submit()
  const [map, previous] = p.mindMaps
  expect(previous).toBe(old)
  expect(map.nodes[1]).toMatchObject({ topic: note.text, noteId: note.id, parentId: map.nodes[0].id })
  expect(map.nodes[1]).not.toHaveProperty('source')
})

it('父节点已移除时不改投其他分支或切换视图', async () => {
  const { p, host, show, submit, opened } = render({ source })
  const map = createMindMap('研究')
  p.mindMaps = [map]
  p.mindMapId = map.id
  p.mindNodeId = appendMindNode(map, map.nodes[0].id, { topic: '背景' }).id
  await show()
  map.nodes.pop()
  await submit()
  expect(opened).not.toHaveBeenCalled()
  expect(map.nodes).toHaveLength(1)
  expect(host.querySelector('[role=alert]')).toBeTruthy()
})
