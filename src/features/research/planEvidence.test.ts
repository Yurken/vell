import { expect, it } from 'vitest'
import { currentProject, emptyWorkspace, type Source } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { linkPlanEvidence, relationOf } from './planEvidence'
import { links, savePlan } from './shared'

function setup() {
  const project = currentProject(emptyWorkspace())
  project.papers.push(createPaper('a', '来源甲.pdf', 12), createPaper('b', '来源乙.pdf', 16))
  const source: Source = { paperId: 'a', page: 7, quote: '样本分层', start: 1, end: 5 }
  const other: Source = { ...source, paperId: 'b' }
  savePlan(
    project,
    { kind: '假设', date: '2028-01-02' },
    { text: '分层不改变结果', created: 100, sources: [{ kind: '支持', source }] },
  )
  const plan = project.plans![0]
  const target = () => ({
    projectId: project.id,
    planId: plan.id,
    version: structuredClone(plan.versions[0]),
  })
  return { project, plan, source, other, target }
}

it('反例与旧依据分别保存在新版本，同句不同原件或不同位置互不覆盖', () => {
  const { project, plan, source, other, target } = setup()
  plan.done = true
  const first = target().version
  expect(linkPlanEvidence(project, target(), other, '反例')).toBeUndefined()
  expect(project.plans).toHaveLength(1)
  expect(plan).toMatchObject({ kind: '假设', done: true, date: '2028-01-02' })
  expect(plan.versions[1]).toEqual(first)
  expect(relationOf(plan.versions[0], source)).toBe('支持')
  expect(relationOf(plan.versions[0], other)).toBe('反例')
  expect(links(project).map((item) => item.label)).toEqual(['假设 · 支持', '假设 · 反例'])
  expect(linkPlanEvidence(project, target(), { ...source, start: 12, end: 16 }, '参考')).toBeUndefined()
  expect(plan.versions[0].sources).toHaveLength(3)
  other.quote = '之后手动更改'
  expect(plan.versions[0].sources[1].source.quote).toBe('样本分层')
  expect(plan.versions[1].sources[1].source.quote).toBe('样本分层')
})

it('相同原文与关系不制造重复记录，调整关系保留上一版', () => {
  const { project, plan, source, target } = setup()
  expect(linkPlanEvidence(project, target(), { ...source }, '支持')).toContain('已关联')
  expect(plan.versions).toHaveLength(1)
  expect(linkPlanEvidence(project, target(), source, '反例')).toBeUndefined()
  expect(plan.versions).toHaveLength(2)
  expect(plan.versions[0].sources).toEqual([{ kind: '反例', source }])
  expect(plan.versions[1].sources).toEqual([{ kind: '支持', source }])
})

it('版本过期、项目切换、文献和计划移除均不写入，不以新计划替换缺失目标', () => {
  const { project, plan, other, target } = setup()
  const old = target()
  plan.versions[0].text = '已变更'
  expect(linkPlanEvidence(project, old, other, '反例')).toContain('已修订')
  const next = target()
  expect(linkPlanEvidence({ ...project, id: '另一个项目' }, next, other, '支持')).toBeTruthy()
  expect(linkPlanEvidence(project, next, { ...other, quote: '' }, '支持')).toContain('原文不可用')
  expect(linkPlanEvidence(project, next, { ...other, page: 0 }, '支持')).toContain('原文不可用')
  expect(linkPlanEvidence({ ...project, papers: [] }, next, other, '参考')).toContain('原文不可用')
  project.plans = []
  expect(linkPlanEvidence(project, next, other, '反例')).toContain('计划已移除')
  expect(project.plans).toEqual([])
  expect(plan.versions).toHaveLength(1)
  expect(plan.versions[0].sources).toHaveLength(1)
})
