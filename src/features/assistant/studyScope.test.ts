import { describe, expect, it, vi } from 'vitest'
import { createProject, type Message, type StudyTarget } from '../../shared/model'
import { studyFile } from './studyFile'
import { createPaper } from '../workspace/shared'
import { keepStudy, studyRequest } from './studyScope'

function example() {
  const project = createProject('研读')
  const paper = createPaper('private-id', '题名.pdf', 99)
  project.papers.push(paper)
  const target: StudyTarget = { paperId: paper.id, task: '翻译', language: '中文', start: 7, count: 2 }
  const prompt = studyRequest(project, target).prompt
  const message: Message = {
    id: 'm',
    question: prompt,
    answer: '【第 7 页】\n译文七\n【第 8 页】\n译文八\n',
    created: 123,
    model: 'mock',
    sessionId: project.sessionId,
    study: target,
    coverage: { total: 2, pages: [0, 1] },
  }
  project.messages.push(message)
  return { project, paper, message, target }
}

describe('研读只授予文件和页码范围', () => {
  it('只给 Agent 任务与文件别名，拒绝已移除文献、额外字段和错误范围', () => {
    const { project, target } = example()
    const { prompt, file, isolated, materialLabels } = studyRequest(project, target)
    expect(file).toEqual({ paper: 1, start: 7, count: 2 })
    expect(isolated).toBe(true)
    expect(materialLabels).toEqual([])
    expect(JSON.stringify({ prompt, file })).not.toMatch(/题名|private-id|译文七|read_location/)
    expect(() => studyRequest(project, { ...target, start: 0 })).toThrow()
    expect(() => studyRequest(project, { ...target, task: '精读' })).toThrow()
    project.papers = []
    expect(() => studyRequest(project, target)).toThrow()
  })
  it('只在首次有效读取时打开文件，搜索不会计入已读，长页必须续读，停止后立即撤销', async () => {
    const { paper, target } = example()
    const controller = new AbortController()
    const read = vi.fn(async (page: number) => (page === 7 ? '证据'.repeat(4000) : '结果'))
    const open = vi.fn(async () => ({ total: 9, read }))
    const call = studyFile(paper, 'paper:1', target, controller.signal, open)
    const args = { id: 'paper:1', page: 7 }
    for (const other of [
      { ...args, id: 'paper:2' },
      { ...args, page: 9 },
      { ...args, page: 6 },
      { ...args, path: 'private.pdf' },
    ])
      await expect(call('read_paper', other)).rejects.toThrow()
    await expect(call('read_project', args)).rejects.toThrow()
    expect(open).not.toHaveBeenCalled()
    expect((await call('search_paper', { id: args.id, query: '证据' })).coverage).toBeUndefined()
    expect(read.mock.calls.flat()).toEqual([7, 8])
    expect(await call('read_paper', args)).toMatchObject({
      result: { nextOffset: 7000 },
      coverage: { offset: 0, length: 7000, size: 8000 },
    })
    expect(await call('read_paper', { ...args, offset: 7000 })).toMatchObject({
      result: { nextOffset: null },
      coverage: { offset: 7000, length: 1000 },
    })
    expect(open).toHaveBeenCalledTimes(1)
    controller.abort()
    await expect(call('read_paper', args)).rejects.toThrow()
  })
  it('不把缺少对应页的翻译存为完整记录', () => {
    const { project, message, paper } = example()
    message.answer = '【第 7 页】\n译文七'
    expect(() => keepStudy(project, message.id)).toThrow('译文缺页')
    expect(paper.studies).toBeUndefined()
  })
  it('保留全文、页码和模型，重复保留不覆盖，删除会话不丢记录', () => {
    const { project, message, paper, target } = example()
    keepStudy(project, message.id)
    message.answer = '已更改的回复'
    keepStudy(project, message.id)
    project.messages = []
    expect(paper.studies).toEqual([
      { ...target, id: 'm', text: '【第 7 页】\n译文七\n【第 8 页】\n译文八\n', model: 'mock', created: 123 },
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
      { coverage: undefined },
      { coverage: { total: 2, pages: [1] } },
      { coverage: { total: 2, pages: [0, 0] } },
      { coverage: { total: 3, pages: [0, 1] } },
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
