import { describe, it, expect } from 'vitest'
import { createProject, currentDraft, type Message } from '../../shared/model'
import {
  applyPassage,
  canUndoChange,
  changedPart,
  passageRequest,
  undoChange,
  validSelection,
} from './passage'

function setup() {
  const project = createProject('项目')
  const draft = currentDraft(project)
  const block = draft.blocks[0]
  block.text = '前文示例后文'
  block.source = { paperId: 'paper', page: 3, quote: '原句', start: 4, end: 6 }
  block.runIds = ['A', 'B']
  const selection = { blockId: block.id, baseline: block.text, start: 2, end: 4 }
  const request = passageRequest(draft, block, selection, '润色', [])
  const message: Message = {
    id: 'request',
    question: request.prompt,
    answer: '修改',
    passage: request.materials[0].passage,
  }
  project.messages.push(message)
  const approval = { messageId: message.id, mode: 'replace' as const, text: '修改' }
  return { project, draft, block, selection, approval, message }
}

describe('段落修改', () => {
  it('替换和撤销都保留段落的来源与实验，拒绝重复采纳', () => {
    const { project, draft, block, approval, message } = setup()
    const original = structuredClone(block)
    expect(applyPassage(project, approval)).toMatchObject({ offset: 2, length: 2 })
    expect(block).toEqual({ ...original, text: '前文修改后文' })
    expect(message.passage?.applied).toBe(true)
    expect(applyPassage(project, approval)).toBeUndefined()
    expect(canUndoChange(draft)).toBe(true)
    undoChange(draft, project.messages)
    expect(draft.blocks[0]).toEqual(original)
    expect(message.passage?.applied).toBeUndefined()
  })
  it('选区外的改动和段落删除也使确认失效，不覆盖编辑后的内容', () => {
    const { project, draft, block, approval } = setup()
    block.text += '。'
    expect(applyPassage(project, approval)).toBeUndefined()
    expect(block.text).toBe('前文示例后文。')
    draft.blocks = []
    expect(applyPassage(project, approval)).toBeUndefined()
  })
  it('申请撤销时重新核对现有文字与关联，不丢失新增链接', () => {
    const { project, draft, block, approval } = setup()
    applyPassage(project, approval)
    block.runIds?.push('C')
    expect(canUndoChange(draft)).toBe(false)
    undoChange(draft, project.messages)
    expect(draft.blocks[0].runIds).toEqual(['A', 'B', 'C'])
    expect(block.text).toBe('前文修改后文')
  })
  it('差异完整保留代理对，拒绝越界和半个 Unicode 字符', () => {
    const { selection, block } = setup()
    block.text = '甲🙂乙'
    const range = { ...selection, baseline: block.text }
    expect(validSelection(range, block)).toBeUndefined()
    expect(validSelection({ ...range, start: 1, end: 8 }, block)).toBeUndefined()
    expect(validSelection({ ...range, start: 1, end: 3 }, block)).toBeTruthy()
    expect(changedPart('甲🙂乙', '甲🙃乙')).toEqual({
      prefix: '甲',
      suffix: '乙',
      removed: '🙂',
      added: '🙃',
    })
  })
})
