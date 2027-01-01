import { expect, it } from 'vitest'
import { createProject, currentProject, emptyWorkspace, uid } from '../../shared/model'
import { prepareConflict } from '../workspace/conflict'
import { parseWorkspace } from '../workspace/parse'
import { editQuestion, limitQuestion } from '../workspace/edits'
import {
  changeQuestion,
  isIsolatedMessage,
  mayPause,
  needsConfirmation,
  questionState,
} from './questionTransfer'
import { historyFor } from './shared'

it('失败或停止的仅本轮问题再次填入时仍隔离旧对话，普通同会话问题不受影响', () => {
  const p = createProject('重试')
  const saved = { id: uid(), sessionId: p.sessionId, question: '普通问题', answer: '旧对话' }
  p.messages.push(saved)
  expect(historyFor(p)).toHaveLength(2)
  expect(isIsolatedMessage({ ...saved, error: '停止' })).toBe(false)
  for (const state of [
    { unsent: true },
    { excludeFromHistory: true, error: '失败' },
    { excludeFromHistory: true, error: '停止' },
    { materialLabels: ['旧版材料'] },
    { matrix: true },
    { materialSources: [{ paperId: 'p', quote: '', page: 1 }] },
  ]) {
    const message = { ...saved, ...state, question: '仅限本轮' }
    const isolated = isIsolatedMessage(message)
    expect(
      changeQuestion(p, questionState(p), { action: 'replace', prompt: message.question, isolated }),
    ).toBe(true)
    expect(historyFor(p)).toEqual([])
  }
})

it('当前页、选区或资料单独存在也不能直接替换，空问题不能占用暂存位', () => {
  const p = createProject('空白项目')
  const state = questionState(p)
  expect(needsConfirmation(state, false, '新问题')).toBe(false)
  expect(needsConfirmation(state, true, '新问题')).toBe(true)
  expect(needsConfirmation(state, true)).toBe(true)
  expect(mayPause(state)).toBe(false)
  expect(changeQuestion(p, state, { action: 'pause', prompt: '新问题' })).toBe(false)
  expect(p.assistantPaused).toBeUndefined()
  p.assistantDraft = '原问题'
  expect(needsConfirmation(questionState(p), false, '原问题')).toBe(false)
  expect(needsConfirmation(questionState(p), false, '新问题')).toBe(true)
  expect(needsConfirmation(questionState(p), true, '原问题')).toBe(true)
})

it('互换不丢失原文，普通替换不覆盖已有暂存，清除仅影响暂存位', () => {
  const p = createProject('对比')
  const original = ' 原始问题  \n第二行\n'
  p.assistantDraft = original
  expect(changeQuestion(p, questionState(p), { action: 'pause', prompt: '当前问题' })).toBe(true)
  expect(p.assistantPaused).toBe(original)
  expect(mayPause(questionState(p))).toBe(false)
  expect(changeQuestion(p, questionState(p), { action: 'pause', prompt: '第三个问题' })).toBe(false)
  expect(p.assistantDraft).toBe('当前问题')
  expect(changeQuestion(p, questionState(p), { action: 'replace', prompt: '第三个问题' })).toBe(true)
  expect(p.assistantPaused).toBe(original)
  expect(changeQuestion(p, questionState(p), { action: 'swap' })).toBe(true)
  expect(p.assistantDraft).toBe(original)
  expect(p.assistantPaused).toBe('第三个问题')
  expect(p.assistantDraftOnly).toBe(true)
  expect(changeQuestion(p, questionState(p), { action: 'clear' })).toBe(true)
  expect(p.assistantPaused).toBeUndefined()
  expect(p.assistantDraft).toBe(original)
  expect(p.assistantDraftOnly).toBe(true)
  expect(changeQuestion(p, questionState(p), { action: 'restore' })).toBe(false)
})

it('旧确认不能跨项目、跨模型会话或覆盖已修改的问题', () => {
  const p = createProject('实验')
  p.assistantPaused = '待恢复'
  p.assistantDraft = '留在这里'
  const state = questionState(p)
  for (const fields of [
    { id: uid() },
    { sessionId: uid() },
    { assistantDraft: '手动修改' },
    { assistantPaused: '新暂存' },
    { assistantDraftOnly: true },
  ]) {
    const stale = { ...p, ...fields }
    const before = structuredClone(stale)
    expect(changeQuestion(stale, state, { action: 'restore' })).toBe(false)
    expect(changeQuestion(stale, state, { action: 'clear' })).toBe(false)
    expect(changeQuestion(stale, state, { action: 'replace', prompt: '新问题' })).toBe(false)
    expect(stale).toEqual(before)
  }
})

it('先写问题或先选资料都保留范围限制，清空问题后不影响新草稿', () => {
  const p = createProject('草稿')
  limitQuestion(p.sessionId)(p)
  expect(p.assistantDraftOnly).toBeUndefined()
  editQuestion('这篇文献')(p)
  limitQuestion('结束的会话')(p)
  expect(p.assistantDraftOnly).toBeUndefined()
  limitQuestion(p.sessionId)(p)
  expect(p.assistantDraftOnly).toBe(true)
  editQuestion('继续修改')(p)
  expect(p.assistantDraftOnly).toBe(true)
  editQuestion('   ')(p)
  expect(p.assistantDraftOnly).toBeUndefined()
  editQuestion('根据附件回答', true)(p)
  expect(p.assistantDraftOnly).toBe(true)
  editQuestion('', true)(p)
  expect(p.assistantDraftOnly).toBeUndefined()
})

it('恢复后的问题即使继续编辑或重启也保留隔离，普通问题自动衔接', () => {
  const workspace = emptyWorkspace()
  const p = currentProject(workspace)
  p.messages = [
    { id: uid(), sessionId: p.sessionId, question: '上次请求', answer: '旧工具结果', tools: ['read_page'] },
  ]
  p.assistantPaused = '待恢复'
  expect(historyFor(p)).toHaveLength(2)
  expect(changeQuestion(p, questionState(p), { action: 'restore' })).toBe(true)
  editQuestion('补充问题')(p)
  const restored = currentProject(parseWorkspace(JSON.stringify(workspace)))
  expect(restored.assistantDraft).toBe('补充问题')
  expect(restored.assistantPaused).toBeUndefined()
  expect(historyFor(restored)).toEqual([])
  expect(changeQuestion(restored, questionState(restored), { action: 'replace', prompt: '新请求' })).toBe(
    true,
  )
  expect(historyFor(restored)).toHaveLength(2)
})

it('冲突副本把两条未发问题放入旧会话，保留本机草稿，手动取回时仍只带文字', () => {
  const saved = emptyWorkspace()
  const local = structuredClone(saved)
  const p = currentProject(local)
  p.assistantDraft = '待发问题'
  p.assistantDraftOnly = true
  p.assistantPaused = '暂存问题'
  const remote = structuredClone(saved)
  currentProject(remote).assistantDraft = '已在另一窗口修改'
  const plan = prepareConflict({ local, saved, record: { revision: 2, data: JSON.stringify(remote) } })
  const copy = plan.added[0]
  expect(copy.messages.map((m) => m.question)).toEqual(['暂存问题', '待发问题'])
  expect(copy.messages.every((m) => m.unsent && m.excludeFromHistory && m.sessionId === p.sessionId)).toBe(
    true,
  )
  expect(copy.assistantDraft).toBeUndefined()
  expect(copy.assistantPaused).toBeUndefined()
  expect(copy.assistantDraftOnly).toBeUndefined()
  expect(plan.next.projects[0].assistantDraft).toBe('已在另一窗口修改')
  expect(
    changeQuestion(copy, questionState(copy), {
      action: 'replace',
      prompt: copy.messages[0].question,
      isolated: true,
    }),
  ).toBe(true)
  expect(copy.assistantDraft).toBe('暂存问题')
  expect(historyFor(copy)).toEqual([])
  expect(p.assistantPaused).toBe('暂存问题')
})
