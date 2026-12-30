import { test, expect } from 'vitest'
import { appendTopics, createMindMap } from './maps'
import { mindSteps, runMindDrawing } from './mindDrawing'
import { createProject } from '../../shared/model'

test('续绘按全局编号连接，保留先前节点的编号和方向，完整绘制时先父后子', () => {
  const map = createMindMap('阅读提纲')
  appendTopics(map, [{ topic: '方法', parent: 0 }])
  const first = structuredClone(map)
  appendTopics(map, [
    { topic: '实验', parent: 0 },
    { topic: '注意力', parent: 1 },
    { topic: '自注意力', parent: 3 },
    { topic: '局限', parent: 0 },
  ])
  expect(map.nodes.slice(0, 2)).toEqual(first.nodes)
  expect(map.nodes.map((n) => n.direction)).toEqual([undefined, 0, 1, undefined, undefined, 0])
  expect(map.nodes[3].parentId).toBe(first.nodes[1].id)
  expect(mindSteps(map).map((s) => s.node.topic)).toEqual([
    '阅读提纲',
    '方法',
    '注意力',
    '自注意力',
    '实验',
    '局限',
  ])
  expect(mindSteps(map, first).map((s) => s.node.topic)).toEqual(['注意力', '自注意力', '实验', '局限'])
})

test('修改导图只经过可见改动，不停在折叠子节点，也不漏掉同级分支', () => {
  const map = createMindMap('研究')
  appendTopics(map, [
    { topic: '模型', parent: 0 },
    { topic: '嵌入', parent: 1 },
    { topic: '实验', parent: 0 },
  ])
  map.nodes[1].expanded = false
  const revised = structuredClone(map)
  revised.nodes[2].topic = '输入嵌入'
  revised.nodes[3].topic = '实验分析'
  expect(mindSteps(revised, map)).toEqual([{ node: revised.nodes[3], previous: map.nodes[3] }])
  expect(mindSteps(map, map)).toEqual([])
})

test('没有可显示的窗口时不将首批草案作为完整结果提交', async () => {
  const target = createMindMap('背景')
  const project = createProject('示例')
  await expect(runMindDrawing({ project, edit: () => {}, target, pending: true })).rejects.toThrow(
    '需要打开 Vell',
  )
})
