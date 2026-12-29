import { expect, it } from 'vitest'
import type { MindMap } from '../../shared/model'
import {
  defaultPresentation as defaults,
  presentationSlides,
  validPresentation,
  type PresentationSettings,
} from './presentation'

// A descendant may be stored before its parent. The presentation must follow
// the tree, including folded branches, without touching the canvas.
const map: MindMap = {
  id: 'm',
  updated: 1,
  nodes: [
    { id: 'r', topic: '论文' },
    { id: 'a1', topic: '数据', parentId: 'a' },
    { id: 'a', topic: '方法', parentId: 'r', expanded: false },
    { id: 'b', topic: '结论', parentId: 'r' },
    { id: 'a2', topic: '算法', parentId: 'a' },
  ],
}

function steps(options: Partial<PresentationSettings>) {
  return presentationSlides(map, { ...defaults, ...options }).map((s) =>
    s.kind === 'topic' ? s.node.id : s.node.id + ':' + s.shown,
  )
}

it('允许受支持的放映设置，拒绝空配置、原型字段、未知枚举或同时关闭两种页面', () => {
  expect(validPresentation(defaults)).toBe(true)
  expect(validPresentation({ ...defaults, ratio: '9:16', theme: 'pine', layout: 'tree' })).toBe(true)
  for (const value of [[], {}, true, null, undefined, 'auto']) expect(validPresentation(value)).toBe(false)
  for (const field of Object.keys(defaults)) {
    for (const value of ['constructor', '__proto__', 'unknown', {}, 42])
      expect(validPresentation({ ...defaults, [field]: value })).toBe(false)
  }
  expect(validPresentation({ ...defaults, topics: 'off', lists: 'off' })).toBe(false)
})

it('逐项深入分支、先完整列举、整页和分层演示顺序各自独立，保留原图折叠状态', () => {
  const before = structuredClone(map)
  expect(steps({})).toEqual(['r', 'r:1', 'a', 'a:1', 'a:2', 'r:2'])
  expect(steps({ mode: 'reveal' })).toEqual(['r', 'r:1', 'r:2', 'a', 'a:1', 'a:2'])
  expect(steps({ mode: 'page' })).toEqual(['r', 'r:2', 'a', 'a:2'])
  expect(steps({ topics: 'all', mode: 'page' })).toEqual(['r', 'r:2', 'a', 'a:2', 'a1', 'a2', 'b'])
  expect(steps({ topics: 'all', mode: 'level' })).toEqual(['r', 'r:2', 'a', 'a:2', 'b', 'a1', 'a2'])
  expect(map).toEqual(before)
})

it('关闭主题页或列表页仍可遍历全部内容，只有根节点时保留单页', () => {
  expect(steps({ lists: 'off' })).toEqual(['r', 'a', 'a1', 'a2', 'b'])
  expect(steps({ topics: 'off' })).toEqual(['r:1', 'a:1', 'a:2', 'r:2'])
  const single = { ...map, nodes: map.nodes.slice(0, 1) }
  expect(presentationSlides(single, { ...defaults, topics: 'off' })).toMatchObject([
    { kind: 'topic', node: single.nodes[0] },
  ])
})

it('自动为带插图或公式的叶节点保留独立主题页，普通备注不触发额外展示', () => {
  const illustrated = structuredClone(map)
  illustrated.nodes[1].content = { equation: 'a^2 + b^2 = c^2' }
  illustrated.nodes[3].content = { picture: 'data:image/png;base64,...' }
  illustrated.nodes[4].content = { note: '个人备注' }
  const topics = presentationSlides(illustrated, defaults).filter((slide) => slide.kind === 'topic')
  expect(topics.map((s) => s.node.id)).toEqual(['r', 'a', 'a1', 'b'])
})

it('横排列表分页后保持兄弟顺序和连续编号，小标题取直接子节点摘要', () => {
  const wide = {
    ...map,
    nodes: [
      map.nodes[0],
      ...Array.from({ length: 8 }, (_, i) => ({ id: String(i), topic: String(i), parentId: 'r' })),
    ],
  }
  const pages = presentationSlides(wide, { ...defaults, layout: 'row', mode: 'page' })
  expect(pages.slice(1)).toMatchObject([
    { offset: 0, shown: 3 },
    { offset: 3, shown: 3 },
    { offset: 6, shown: 2 },
  ])
  expect(pages.flatMap((s) => (s.kind === 'list' ? s.items.map(({ node }) => node.id) : []))).toEqual(
    wide.nodes.slice(1).map((n) => n.id),
  )
  const [, caption] = presentationSlides(map, { ...defaults, layout: 'caption' })
  expect(caption.kind === 'list' && caption.items[0].caption).toBe('数据 · 算法')
})

it('深层单分支不依赖调用栈，也不会因自动隐藏单项列表漏掉叶节点', () => {
  const nodes: MindMap['nodes'] = [{ id: '0', topic: '研究' }]
  for (let i = 1; i <= 12000; i++) nodes.push({ id: String(i), parentId: String(i - 1), topic: String(i) })
  const slides = presentationSlides({ ...map, nodes }, defaults)
  expect(slides).toHaveLength(12001)
  expect(slides.at(-1)?.node.id).toBe('12000')
})
