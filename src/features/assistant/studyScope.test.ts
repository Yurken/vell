import { describe, expect, it } from 'vitest'
import { createProject, type Message, type StudyTarget } from '../../shared/model'
import { studyMaterials, studyPrompt } from '../reader/study'
import { createPaper } from '../workspace/shared'
import { compose, historyFor, type Material } from './shared'
import { keepStudy, studyForRequest, studyPreview } from './studyScope'
import { locatePapers } from './paperLocations'

function example() {
  const project = createProject('研读')
  const paper = createPaper('private-id', '题名.pdf', 99)
  project.papers.push(paper)
  const target: StudyTarget = { paperId: paper.id, task: '翻译', language: '中文', start: 7, count: 2 }
  const prompt = studyPrompt(target.task, '中文')
  const items: Material[] = studyMaterials(paper.title, target, [
    { page: 7, text: '原文七' },
    { page: 8, text: '原文八' },
  ])!.map((m, i) => ({ ...m, id: String(i) }))
  const preview = studyPreview(prompt, items)
  const request = (materials = items, question = prompt, page = false) =>
    studyForRequest(project, preview, question, materials, page)
  const message: Message = {
    id: 'm',
    question: prompt,
    answer: '译文七\n译文八\n',
    created: 123,
    model: 'mock',
    sessionId: project.sessionId,
    study: request(),
  }
  project.messages.push(message)
  return { project, paper, message, target, items, request, prompt }
}

describe('研读授权仅适用于原始预览', () => {
  it('只传问题和文献位置，不附原文和本地标识，后续对话不复用研读', () => {
    const { items, prompt, request, target, project } = example()
    expect(request()).toEqual(target)
    const { direct, locations } = locatePapers(project, items)
    const sent = compose(prompt, direct, locations)
    expect(sent).toContain('read_location')
    expect(JSON.parse(sent.split('\n').at(-1)!)).toMatchObject([{ page: 7 }, { page: 8 }])
    expect(sent).not.toMatch(/原文七|原文八|private-id|paperId|study|source|language/)
    expect(compose(prompt, direct, locations, false)).not.toMatch(/原文七|原文八|read_location/)
    expect(historyFor(project)).toEqual([])
  })
  it('不混用其他次研读、自改问题、其他附件或当前页', () => {
    const { items, prompt, request, target } = example()
    expect(studyPreview(prompt, [items[0], { ...items[1], study: { ...target } }])).toBeUndefined()
    expect(studyPreview('任意问题', items)).toBeUndefined()
    expect(request(items, prompt + ' ')).toBeUndefined()
    expect(request(items, prompt, true)).toBeUndefined()
    expect(request([...items, { id: '附加', label: '附加', text: '额外' }])).toBeUndefined()
    expect(request(items.slice(1))).toBeUndefined()
    expect(request(items.slice().reverse())).toBeUndefined()
    expect(request([])).toBeUndefined()
  })
  it('题名、文献、授权页码、正文和原始选择不可替换', () => {
    const { items, request, paper, project } = example()
    const source = items[0].source!
    for (const change of [
      { id: 'new' },
      { text: '篡改' },
      { label: '替换' },
      { source: { ...source, quote: '选区' } },
      { source: { ...source, paperId: 'other' } },
      { source: { ...source, page: 8 } },
      { source: undefined },
      { study: undefined },
      { external: true },
    ])
      expect(request([{ ...items[0], ...change }, items[1]])).toBeUndefined()
    paper.title = '新题名'
    expect(request()).toBeUndefined()
    paper.title = '题名'
    project.papers = []
    expect(request()).toBeUndefined()
  })
  it('保留全文、页码和模型，重复保留不覆盖，删除会话不丢记录', () => {
    const { project, message, paper, target } = example()
    keepStudy(project, message.id)
    message.answer = '已更改的回复'
    keepStudy(project, message.id)
    project.messages = []
    expect(paper.studies).toEqual([
      { ...target, id: 'm', text: '译文七\n译文八\n', model: 'mock', created: 123 },
    ])
  })
  it('失败、停止、空回复、未完成、已移除和普通消息不可保留', () => {
    const { project, message, paper } = example()
    for (const change of [
      { busy: true },
      { error: '任务已停止' },
      { error: '超时' },
      { answer: ' ' },
      { study: undefined },
    ]) {
      project.messages = [{ ...message, ...change }]
      keepStudy(project, message.id)
    }
    project.messages = [message]
    project.papers = []
    keepStudy(project, message.id)
    expect(paper.studies).toBeUndefined()
  })
})
