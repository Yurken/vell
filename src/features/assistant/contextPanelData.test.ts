import { expect, it } from 'vitest'
import { createProject, type Run } from '../../shared/model'
import { emptyDiagram } from '../plots/diagram'
import { createPlot } from '../plots/model'
import { createPaper, newNote, tabs } from '../workspace/shared'
import { panelContent } from './contextPanelData'
import { panelTabs } from './panelTabs'

it('每页均保留 Vell 和两个不同的工具，空项目仍能打开各工具', () => {
  const p = createProject('新项目')
  for (const view of [...tabs, 'pdf:document' as const]) {
    p.view = view
    const modes = panelTabs(view)
    expect(modes[0]).toBe('assist')
    expect(new Set(modes).size).toBe(3)
    for (const mode of modes) {
      if (mode === 'assist' || mode === 'notes' || mode === 'sources') continue
      expect(panelContent(p, mode)).toEqual({ rows: [], empty: expect.stringMatching(/\S/) })
    }
  }
})

it('计划、失败记录、已记录结果和指标独立显示，指标保留原单位和对应实验', () => {
  const p = createProject('重复实验')
  const base: Run = { id: 'a', name: '测试', config: '', log: '完整日志', created: 1, result: '准确率=80' }
  p.runs = [
    { ...base, status: '计划中', expected: '目标 90%' },
    { ...base, id: 'b', created: 2, status: '失败', failure: '超时' },
    { ...base, id: 'c', created: 3, unit: '%', result: '准确率=83；延迟=8ms；缺失=N/A' },
    { ...base, id: 'd', created: 4, result: '未记录' },
  ]
  expect(panelContent(p, 'planned').rows).toMatchObject([{ id: 'a', detail: '目标 90%' }])
  expect(panelContent(p, 'results').rows).toMatchObject([
    { id: 'b', detail: '失败 · 超时' },
    { id: 'c', detail: p.runs[2].result },
    { id: 'd', detail: '尚无结果' },
  ])
  expect(panelContent(p, 'metrics').rows).toMatchObject([
    {
      title: '测试 · 第 3 次',
      detail: '准确率 83% · 延迟 8ms',
      target: { hit: { tab: 'experiments', runId: 'c' } },
    },
  ])
})

it('图表和示意图按各自 ID 定位，最近使用能恢复阅读页码', () => {
  const p = createProject('研究')
  const chart = createPlot('观测曲线', 'x,y\n1,3\n2,4', '导入')
  const diagram = emptyDiagram('流程')
  p.plots = [chart, diagram]
  expect(panelContent(p, 'figures').rows).toMatchObject([
    { detail: '折线图 · y', target: { hit: { tab: 'plots', plotId: chart.id } } },
    { detail: '示意图 · 0 个节点', target: { hit: { tab: 'plots', plotId: diagram.id } } },
  ])
  const paper = createPaper('file', '综述.pdf', 150)
  p.papers.push(paper)
  p.history = { back: [{ tab: 'pdf:file', page: 7, scroll: 266 }], forward: [] }
  expect(panelContent(p, 'recent').rows[0].target).toMatchObject({
    place: { tab: 'pdf:file', page: 7, scroll: 266 },
  })
})

it('证据关系合并相同的原文位置，保留各自引用，缺少 PDF 时仍可打开笔记', () => {
  const p = createProject('证据')
  const source = { paperId: 'ref', page: 5, quote: '实验结论' }
  p.papers = [createPaper('ref', '综述.pdf', 150)]
  p.notes = [newNote('研究问题', source), newNote('结论', source)]
  expect(panelContent(p, 'origins').rows).toMatchObject([{ target: { source } }])
  p.papers = []
  expect(panelContent(p, 'origins').rows).toHaveLength(0)
  expect(panelContent(p, 'usages').rows).toMatchObject(
    p.notes.map(({ id }) => ({ target: { hit: { tab: 'notes', noteId: id } } })),
  )
})
