// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { createProject, type MindNode } from '../../shared/model'
import { NodeContent, paintContent } from './NodeContent'
import { openResource } from '../tools/useTools'
import type { NodeContentData } from './content'

vi.mock('../tools/useTools', () => ({ openResource: vi.fn(async () => {}) }))

const picture =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGM08UhmgAEmBiQAABUHAONmK6DvAAAAAElFTkSuQmCC'
let root: ReturnType<typeof createRoot> | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('画布装饰不会修改可编辑标题，折叠备注不泄露正文，公式和图片均不载入外链', () => {
  const topic = document.createElement('div')
  topic.innerHTML = '<span class="text">标题</span><span class="tags">原文</span>'
  const data: NodeContentData = {
    note: '未公开备注',
    tags: ['<script>'],
    equation: 'x^2',
    picture,
    task: { done: true },
    sticker: 'book',
    attachment: { name: 'x.txt', text: '附件正文' },
  }
  paintContent(topic, data, false)
  expect(topic.querySelector('math')).not.toBeNull()
  expect(topic.querySelector('img.mm-node-picture')?.getAttribute('src')).toBe(picture)
  expect(topic.querySelector('img')?.width).toBe(160)
  expect(topic.querySelector('.mm-node-content svg')).not.toBeNull()
  expect(topic.textContent).toContain('已完成')
  expect(topic.textContent).not.toMatch(/未公开备注|附件正文/)
  paintContent(topic, data, true)
  expect(topic.querySelectorAll('.mm-node-content')).toHaveLength(1)
  expect(topic.textContent).toContain('未公开备注')
  expect(topic.querySelector('script')).toBeNull()
  paintContent(
    topic,
    { equation: '\\includegraphics{https://example.org/x}', picture: 'https://example.org/x' },
    true,
  )
  expect(topic.querySelector('img, a, iframe')).toBeNull()
  paintContent(topic, undefined, true)
  expect(topic.innerHTML).toBe('<span class="text">标题</span><span class="tags">原文</span>')
})

it('面板整项保存，记录和移除标签、任务、节点链接，网页仅在点按后打开', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const project = createProject('测试')
  const node: MindNode = { id: 'root', topic: '节点', content: { url: 'https://doi.org/test' } }
  project.mindMaps = [{ id: 'm', updated: 42, nodes: [node, { id: 'b', topic: '目标', parentId: 'root' }] }]
  const host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  const jump = vi.fn()
  function show() {
    root!.render(
      <NodeContent
        node={node}
        project={project}
        onJump={jump}
        onChange={(data) => {
          node.content = data
          show()
        }}
      />,
    )
  }
  await act(async () => show())
  const click = (el: HTMLElement) =>
    act(async () => {
      el.click()
    })
  const button = (name: string) =>
    [...host.querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') || b.textContent) === name,
    )!
  const open = (title: string) =>
    act(async () => {
      const el = [...host.querySelectorAll('details')].find((d) =>
        d.querySelector('summary')?.textContent?.startsWith(title),
      )!
      el.open = true
      el.dispatchEvent(new Event('toggle'))
    })
  const tag = host.querySelector<HTMLInputElement>('input[aria-label="添加标签"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(tag, '待核对')
    tag.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(button('添加标签'))
  expect(node.content?.tags).toEqual(['待核对'])
  await open('任务')
  await click(button('设为待办'))
  await click(host.querySelector('input[type=checkbox]')!)
  expect(node.content?.task?.done).toBe(true)
  await click(button('移除标签 待核对'))
  expect(node.content).toEqual({ url: 'https://doi.org/test', task: { done: true } })
  await open('链接')
  expect(openResource).not.toHaveBeenCalled()
  await click(button('打开网页'))
  expect(openResource).toHaveBeenCalledWith('https://doi.org/test')
  await act(async () => {
    const select = host.querySelector('select')!
    select.value = 'b'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await click(button('跳转到关联节点'))
  expect(jump).toHaveBeenCalledWith('b')
  expect(node.content?.targetId).toBe('b')
})
