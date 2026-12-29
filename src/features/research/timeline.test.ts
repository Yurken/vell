import { expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import { emptyDiagram } from '../plots/diagram'
import { createPlot } from '../plots/model'
import { currentLocation, navigate } from '../workspace/shared'
import { filterTimeline, timeline } from './timeline'
import { setPlanDone } from './shared'

it('仅在计划完成时记录当时的内容，重复勾选不改时间，撤回后移除完成记录', () => {
  const p = createProject('课题')
  p.plans = [
    {
      id: 'a',
      kind: '任务',
      done: false,
      date: '',
      versions: [{ text: '核对指标', created: 10, sources: [] }],
    },
  ]
  const item = p.plans[0]
  setPlanDone(item, true)
  const time = item.completedAt!
  item.versions.unshift({ text: '核对下一批指标', created: time + 1, sources: [] })
  setPlanDone(item, true)
  expect(timeline(p)[1]).toMatchObject({
    at: time,
    hit: { title: '核对指标', category: '完成计划', tab: 'home', planId: item.id },
  })
  expect(timeline(p)[2].planRevision).toBe(1)
  setPlanDone(item, false)
  expect(item.completedAt).toBeUndefined()
  expect(timeline(p)).toHaveLength(2)
})

it('按记录时间交错排列计划版本、导图与绘图，计划跳转概览，不把截止日当作活动', () => {
  const p = createProject('课题')
  p.plans = [
    {
      id: 'plan',
      kind: '假设',
      date: '2030-03-01',
      done: false,
      versions: [
        { created: 40, text: '修订假设', sources: [] },
        { created: 10, text: '初步假设', sources: [] },
      ],
    },
  ]
  p.mindMaps = [{ id: 'map', updated: 30, nodes: [{ id: 'root', topic: '研究路线' }] }]
  p.plots = [{ ...emptyDiagram('动机图'), updated: 20 }]
  const before = structuredClone(p)
  const rows = timeline(p)
  expect(rows).toMatchObject([
    { at: 40, hit: { tab: 'home', planId: 'plan', title: '修订假设', category: '假设 · 第 2 版' } },
    { at: 30, hit: { tab: 'mindmap', title: '研究路线' } },
    { at: 20, hit: { tab: 'plots', title: '动机图' } },
    { at: 10, hit: { tab: 'home', planId: 'plan', title: '初步假设', category: '假设 · 第 1 版' } },
  ])
  expect(p).toEqual(before)
})

it('一张导图只计一次活动，按节点原文来源过滤，仅当前导图恢复有效的节点选区', () => {
  const p = createProject('课题')
  const a = { paperId: 'a', page: 1, quote: '基线实验' }
  const b = { paperId: 'b', page: 3, quote: '指标差异' }
  p.mindMaps = [
    {
      id: 'first',
      updated: 10,
      nodes: [
        { id: 'root', topic: '  结果\n比较 ' },
        { id: 'child', parentId: 'root', topic: '第一组' },
      ],
    },
    {
      id: 'second',
      updated: 20,
      nodes: [
        { id: 'root', topic: '结果 比较', source: a },
        { id: 'child', parentId: 'root', topic: '第二组', source: b },
      ],
    },
  ]
  p.mindMapId = 'second'
  p.mindNodeId = 'child'
  const rows = filterTimeline(timeline(p), '思维导图')
  expect(rows).toMatchObject([
    { hit: { title: '结果 比较', mindMapId: 'second', mindNodeId: 'child' }, sources: [a, b] },
    { hit: { title: '结果 比较', mindMapId: 'first', mindNodeId: 'root' }, sources: [] },
  ])
  expect(filterTimeline(rows, '指标', 'b')).toEqual([rows[0]])
  expect(filterTimeline(rows, '指标', 'a')).toHaveLength(0)
  expect(filterTimeline(rows, '综述', 'a', new Map([['a', '综述']]))).toEqual([rows[0]])
  p.mindNodeId = 'removed'
  expect(timeline(p)[0].hit.mindNodeId).toBe('root')
  for (const { hit } of rows) {
    expect(navigate(p, hit)).toBe(true)
    expect(currentLocation(p)).toMatchObject({
      tab: 'mindmap',
      mindMapId: hit.mindMapId,
      mindNodeId: hit.mindNodeId,
    })
  }
})

it('同名画布和数据图按各自 ID 打开，不用数据表和来源字符串匹配搜索或文献', () => {
  const p = createProject('课题')
  const chart = { ...createPlot('结果图', '时间,样本\n1,2', '私有来源'), updated: 10 }
  const diagram = { ...emptyDiagram('结果图'), updated: 10 }
  p.plots = [chart, diagram]
  const rows = filterTimeline(timeline(p), '绘图')
  expect(rows.map(({ hit }) => hit.plotId)).toEqual([chart.id, diagram.id])
  expect(filterTimeline(rows, '样本')).toHaveLength(0)
  expect(filterTimeline(rows, '私有来源')).toHaveLength(0)
  expect(filterTimeline(rows, '结果图', 'a')).toHaveLength(0)
  for (const { hit } of rows) {
    expect(navigate(p, hit)).toBe(true)
    expect(currentLocation(p)).toMatchObject({ tab: 'plots', plotId: hit.plotId })
  }
  p.plots = [diagram]
  expect(navigate(p, rows[0].hit)).toBe(false)
  expect(p.plotId).toBe(diagram.id)
})

it('缺少图形记录或更新时间无效时，不生成活动或补入当前时间', () => {
  const p = createProject('课题')
  expect(timeline(p)).toEqual([])
  p.mindMaps = [{ id: 'old', nodes: [{ id: 'root', topic: '导图' }], updated: 0 }]
  p.plots = [{ ...emptyDiagram(), updated: 8640000000000001 }]
  expect(timeline(p)).toEqual([])
})
