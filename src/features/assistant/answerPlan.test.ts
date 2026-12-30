import { describe, expect, it } from 'vitest'
import { createProject, type Message, type Source, type PlanVersion } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { planFromAnswer, saveAnswerPlan } from './answerPlan'

const exact: Source = { paperId: 'p1', page: 3, quote: '文中原句', start: 10, end: 14 }
const fields = { kind: '任务', date: '2027-03-01' } as const
const version = (sources: PlanVersion['sources'] = []) => ({ created: 12, text: '仅保留任务', sources })
function example() {
  const project = createProject('A')
  project.papers.push(createPaper('p1', '文献一.pdf', 100), createPaper('p2', '文献二.pdf', 100))
  const message: Message = {
    question: '问题',
    answer: '检查指标\n复测阈值',
    sessionId: 'previous',
    id: 'answer',
    source: exact,
  }
  project.messages.push(message)
  return { project, message }
}

describe('回答转研究计划', () => {
  it('历史答复可截取、修改和保存，原句不自动成为证据', () => {
    const { project, message } = example()
    const seed = planFromAnswer(project, message, '复测阈值')!
    expect(seed.text).toBe('复测阈值')
    expect(planFromAnswer(project, message, '其他消息')?.text).toBe(message.answer)
    expect(project.plans ?? []).toHaveLength(0)
    const id = saveAnswerPlan(project, seed, fields, version())
    expect(project.plans?.[0]).toEqual({ ...fields, done: false, id, versions: [version()] })
    expect(project.planId).toBe(id)
  })
  it('可按渲染后的回答截取计划，恢复全文和保存校验仍使用原始 Markdown', () => {
    const { project, message } = example()
    message.answer = '实验建议\n\n- **核对**指标\n- 复测阈值'
    const rendered = '实验建议\n\n核对指标\n复测阈值'
    const excerpt = '核对指标\n复测阈值'
    const seed = planFromAnswer(project, message, excerpt, rendered)!
    expect(seed.text).toBe(excerpt)
    const list = '实验建议\n\n核对指标\n\n复测阈值'
    expect(planFromAnswer(project, message, excerpt, list)?.text).toBe(excerpt)
    expect(seed.answer).toBe(message.answer)
    expect(planFromAnswer(project, message, excerpt)?.text).toBe(message.answer)
    expect(planFromAnswer(project, message, '其他消息', rendered)?.text).toBe(message.answer)
    message.answer = rendered
    expect(saveAnswerPlan(project, seed, fields, version())).toBeUndefined()
  })
  it('重复原句去重，不同页、文献和精确选区分别可选，关联关系由用户指定', () => {
    const { project, message } = example()
    const other = { ...exact, paperId: 'p2' }
    const another = { ...exact, start: 18, end: 22 }
    message.materialSources = [{ ...exact }, other, another, { ...exact, paperId: 'missing' }]
    const seed = planFromAnswer(project, message)!
    expect(seed.choices).toEqual([exact, other, another])
    const entry = { kind: '反例', source: exact } as const
    expect(saveAnswerPlan(project, seed, fields, version([entry, entry]))).toBeUndefined()
    const chosen = version([entry, { kind: '参考', source: other }])
    saveAnswerPlan(project, seed, fields, chosen)
    expect(project.plans?.[0].versions[0]).toEqual(chosen)
  })
  it('整页研读只允许明确的页锚点，不将分析或提纲伪装为原句', () => {
    const { project, message } = example()
    message.study = { paperId: 'p1', task: '复现提纲', start: 7, count: 2 }
    expect(planFromAnswer(project, message)?.choices).toEqual([])
    message.coverage = { total: 2, pages: [0, 1] }
    const seed = planFromAnswer(project, message)!
    const page = { paperId: 'p1', page: 7, quote: '' }
    expect(seed.choices).toEqual([page, { ...page, page: 8 }])
    for (const source of [exact, { ...page, page: 9 }, { ...page, quote: message.answer }]) {
      expect(saveAnswerPlan(project, seed, fields, version([{ source, kind: '支持' }]))).toBeUndefined()
    }
    saveAnswerPlan(project, seed, fields, version([{ source: page, kind: '参考' }]))
    expect(project.plans?.[0].versions[0].sources[0].source).toEqual(page)
  })
  it('拒绝跨项目、未完成、失败、变更和已删除的消息', () => {
    const { project, message } = example()
    const seed = planFromAnswer(project, message)!
    const other = structuredClone(project)
    other.id = 'other'
    expect(planFromAnswer(other, message)).toBeUndefined()
    expect(saveAnswerPlan(other, seed, fields, version())).toBeUndefined()
    for (const change of [{ busy: true }, { error: '任务已停止' }, { error: '未完成' }, { answer: ' ' }]) {
      project.messages = [{ ...message, ...change }]
      expect(planFromAnswer(project, project.messages[0])).toBeUndefined()
      expect(saveAnswerPlan(project, seed, fields, version())).toBeUndefined()
    }
    project.messages = [{ ...message, answer: '已替换' }]
    expect(saveAnswerPlan(project, seed, fields, version())).toBeUndefined()
    project.messages = []
    expect(saveAnswerPlan(project, seed, fields, version())).toBeUndefined()
  })
  it('文献失效等到恢复，现有本项目笔记摘录可单独引用', () => {
    const { project, message } = example()
    const seed = planFromAnswer(project, message)!
    project.papers.shift()
    expect(saveAnswerPlan(project, seed, fields, version([{ kind: '参考', source: exact }]))).toBeUndefined()
    const note = { ...exact, paperId: 'p2' }
    project.notes.push({ id: 'n', modified: 100, text: '备注', source: note })
    const doc = version([{ kind: '支持', source: note }])
    saveAnswerPlan(project, seed, fields, doc)
    expect(project.plans?.[0].versions[0]).toEqual(doc)
  })
})
