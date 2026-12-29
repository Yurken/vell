import { expect, it } from 'vitest'
import { createProject, type MindMap } from '../../shared/model'
import { find } from '../workspace/find'
import { currentLocation, navigate, remember, travel } from '../workspace/shared'
import { recentPlaces } from '../workspace/recentPosition'
import { fromTree, toTree } from './tree'

const map: MindMap = {
  id: 'map',
  updated: 1,
  nodes: [
    { id: 'root', topic: '文献综述' },
    {
      id: 'child',
      topic: '查询时间',
      parentId: 'branch',
      noteId: 'note',
      source: { paperId: 'a'.repeat(64), page: 7, quote: '查询原文' },
    },
    { id: 'branch', topic: '研究设计', parentId: 'root', expanded: false, direction: 0 },
    { id: 'other', topic: '实验', parentId: 'root', direction: 1 },
  ],
}

it('以纯文本构造独立画布树，往返时保留兄弟顺序、折叠与来源，忽略渲染属性和父指针', () => {
  const original = structuredClone(map)
  const unsafe = {
    dangerouslySetInnerHTML: '<i>不可执行</i>',
    image: { url: 'https://example.org/a.png' },
    style: { color: 'red' },
  }
  Object.assign(original.nodes[1], unsafe)
  const tree = toTree(original)
  const child = tree.children![0].children![0]
  for (const key of Object.keys(unsafe)) expect(child).not.toHaveProperty(key)
  child.parent = tree.children![0]
  const result = fromTree(tree)
  child.metadata!.source!.quote = '修改'
  expect(result).toEqual([map.nodes[0], map.nodes[2], map.nodes[1], map.nodes[3]])
  expect(original.nodes[1].source?.quote).toBe('查询原文')
  expect(JSON.stringify(result)).not.toContain('不可执行')
})

it('搜索定位到单个节点，在项目历史中恢复导图，并跳过已删除的图', () => {
  const p = createProject('项目')
  p.mindMaps = [map]
  const hits = find(p, '查询时间')
  expect(hits).toHaveLength(1)
  expect(hits[0]).toMatchObject({ tab: 'mindmap', mindMapId: map.id, mindNodeId: 'child' })
  expect(hits[0].source).toBeUndefined()
  expect(navigate(p, hits[0])).toBe(true)
  const place = currentLocation(p)
  remember(p, place)
  navigate(p, { tab: 'home' })
  expect(recentPlaces(p)[0]).toMatchObject({
    name: '文献综述',
    place: { tab: 'mindmap', mindMapId: map.id, mindNodeId: 'child' },
  })
  p.mindMaps = []
  expect(travel(p, 'back')).toBeUndefined()
  expect(p.view).toBe('home')
})
