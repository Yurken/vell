import { expect, test } from 'vitest'
import { createProject, freshConversation } from '../../shared/model'
import {
  matchingMemories,
  memoryContext,
  memoryRecords,
  memoryRetry,
  memoryReview,
  memoryRevision,
  permittedHistory,
  saveMemory,
  setMemoryPause,
} from './memories'
import { triggerMatcher } from './memoryTriggers'

const text = '显存不足时，批量大小调整为 24。'
const triggers = ['每批次的样本数', 'batch size']
const input = { text, triggers, recall: 'relevant' as const }

test('可用任一短语指向同一结论，不额外把短语加入普通对话或按问题查询', () => {
  const p = createProject('多种问法')
  saveMemory(p, input)
  Object.assign(p, freshConversation(p))
  for (const q of [
    '为什么减少每批次的样本数？',
    '调整 Batch    Size 吗？',
    'ＢＡＴＣＨ　ＳＩＺＥ',
    'batch\nsize',
  ]) {
    const local = memoryContext(p, q, q, 128000)
    expect(local.selected.map((m) => m.text)).toEqual([text])
    expect(local.suffix).toContain(text)
    expect(memoryRecords(p, q)).toMatchObject([{ text }])
    expect(local.suffix + JSON.stringify(memoryRecords(p, q))).not.toMatch(
      /triggers|每批次的样本数|batch size/,
    )
  }
  for (const q of ['显存不足', '批量大小', 'Microbatch Size', 'batch sizes', 'batch_size', '每批次的订单数'])
    expect(memoryRecords(p, q), q).toEqual([])
  expect(memoryRecords(p)).toMatchObject([{ triggers }])
})

test('触发短语只匹配完整词和编号，正则符号只按字面处理，第一次碰到残词仍会继续查找', () => {
  for (const [term, no, yes] of [
    ['训练集', '足球训练集训营安排', '训练集与验证集如何划分'],
    ['GPU', 'aGPU', '如何降低GPU占用'],
    ['R28', 'R280 R28-1 R28_A R28.5', 'R27–R28'],
    ['TKG-42', 'TKG-42_A', 'TKG－42 的结果'],
    ['42_A', 'TKG-42_A', '编号 42_A'],
    ['0.35', '10.35 和 0.351', '结果 0.35。'],
    ['C++', 'C 语言', 'C++ 怎么构建'],
    ['Fig. 2', 'FigA 2', 'see Fig. 2'],
    ['.*MRR', 'higher MRR', '.*MRR'],
  ]) {
    expect(triggerMatcher(no)(term), no).toBe(false)
    expect(triggerMatcher(yes)(term), yes).toBe(true)
    expect(triggerMatcher(no + '，' + yes)(term), term).toBe(true)
  }
})

test('数值触发短语不能借用其他数值的尾数、截去负号、指数或百分号', () => {
  const p = createProject('数值')
  saveMemory(p, { ...input, triggers: ['0.34'] })
  for (const value of ['0.347', '10.34', '−0.34', '＋０．３４', '0.34e-2', '0.34%', '0.34 ‰', '0.34.1'])
    expect(memoryRecords(p, '本次实测 ' + value + '。'), value).toEqual([])
  expect(memoryRecords(p, '比较 −0.34 和 ０．３４。')).toHaveLength(1)
  expect(triggerMatcher('版本 3.11.6')('3.11')).toBe(false)
  expect(triggerMatcher('误差为 −０．３４％')('-0.34%')).toBe(true)
})

test('短语不能绕过正文和出处的编号核对、模块、暂停或失效状态', () => {
  const p = createProject('复核')
  p.notes = [
    { id: 'a', text: 'R280 TKG-42_A', modified: 1 },
    { id: 'b', text: 'R290 TKG-42_B', modified: 1 },
  ]
  const sources = p.notes.map((note) => ({ noteId: note.id, sourceQuote: note.text }))
  const { memoryId } = saveMemory(p, { ...input, text: 'MOD-1 ' + text, scope: 'write', sources })
  const q = 'R280 TKG-42_A MOD-1 batch size'
  expect(memoryRecords(p, q)).toEqual([])
  p.view = 'write'
  for (const wrong of ['R280 TKG-42_B', 'R28', 'R280 MOD-2', 'MOD-2'])
    expect(memoryRecords(p, wrong + ' batch size')).toEqual([])
  expect(memoryRecords(p, 'MOD-1 显存不足')).toEqual([])
  expect(memoryRecords(p, q)).toHaveLength(1)
  setMemoryPause(p, memoryId, true)
  expect(memoryRecords(p, q)).toEqual([])
  Object.assign(p, freshConversation(p))
  expect(memoryRecords(p, q)).toHaveLength(1)
  p.notes[1].text += ' 已变更'
  expect(memoryRecords(p, q)).toEqual([])
  expect(memoryRecords(p, undefined, undefined, true)).toMatchObject([{ triggers, sourceStatus: 'changed' }])
})

test('更新时省略保留，显式清空才恢复按正文，切换模式清除，变更会撤销旧引用和重试', () => {
  const p = createProject('审批')
  const { memoryId, updated } = saveMemory(p, input)
  const before = memoryRevision(p)
  const retry = () => memoryRetry(p, memoryId, input)
  expect(retry()).toMatchObject({ triggers })
  const same = saveMemory(p, { memoryId, text })
  expect(same).toMatchObject({ triggers, unchanged: true, updated })
  expect(memoryRevision(p)).toBe(before)
  p.messages.push({
    id: 't',
    sessionId: p.sessionId,
    question: 'Batch size',
    answer: '24',
    memoryRefs: [{ id: memoryId, updated }],
  })
  const history = () => permittedHistory(p, new Map([['t', 'project']])).history
  expect(history().size).toBe(1)
  const clear = { memoryId, text, triggers: [] }
  expect(memoryReview(p, clear).fields).toContainEqual(['原触发短语', triggers.join('\n')])
  expect(memoryReview(p, clear).fields).toContainEqual(['触发短语', '恢复按正文匹配'])
  expect(saveMemory(p, clear)).not.toHaveProperty('triggers')
  expect(memoryRecords(p, '显存不足')).toHaveLength(1)
  expect(history().size).toBe(0)
  expect(memoryRevision(p)).not.toBe(before)
  expect(retry).toThrow(/已更改/)
  expect(memoryRetry(p, memoryId, { memoryId, ...input })).toBeUndefined()
  for (const recall of ['always', 'manual'] as const) {
    const args = { memoryId, text, recall }
    saveMemory(p, { memoryId, ...input })
    expect(memoryReview(p, args).fields).toContainEqual(['触发短语', '不再使用'])
    expect(saveMemory(p, args)).not.toHaveProperty('triggers')
    expect(memoryRecords(p, '别的问题')).toHaveLength(Number(recall === 'always'))
  }
})

test('保存拒绝非法短语且保留原限制，内存异常不回退到按正文匹配', () => {
  const p = createProject('拒绝')
  const copy = [...triggers]
  const { memoryId, triggers: response } = saveMemory(p, { ...input, triggers: copy })
  copy.pop()
  response?.pop()
  expect(p.assistantMemories![0].triggers).toEqual(triggers)
  const revision = memoryRevision(p)
  for (const value of [
    ['\t'],
    ['!@#'],
    ['口令是虚构内容'],
    ['tＯＫＥＮ＝test'],
    ['ok\nfail'],
    ['ab', 'ＡＢ'],
    ['ab cd', 'ab   cd'],
  ]) {
    expect(() => saveMemory(p, { memoryId, text, triggers: value })).toThrow(/短语/)
    expect(memoryRevision(p)).toBe(revision)
    p.assistantMemories![0].triggers = value
    expect(memoryRecords(p, '显存不足 ab cd')).toEqual([])
    p.assistantMemories![0].triggers = [...triggers]
  }
  p.assistantMemories![0].triggers = []
  expect(memoryRecords(p, '显存不足')).toEqual([])
  p.assistantMemories![0].recall = 'always'
  expect(memoryRecords(p, '显存不足')).toEqual([])
})

test('短语命中先于普通词项，仍服从始终使用、编号与本轮容量', () => {
  const p = createProject('排序')
  saveMemory(p, input)
  saveMemory(p, { text: '全局格式', recall: 'always' })
  saveMemory(p, { text: 'R28 编号信息', recall: 'relevant' })
  for (let i = 0; i < 18; i++) saveMemory(p, { text: 'batch size ' + i, recall: 'relevant' })
  const q = 'R28 batch size'
  expect(
    matchingMemories(p, q)
      .slice(0, 3)
      .map((m) => m.text),
  ).toEqual(['全局格式', 'R28 编号信息', text])
  const response = memoryContext(p, q, q, 128000)
  expect(response.selected).toHaveLength(16)
  expect(response.skipped).toBe(5)
  expect(memoryContext(p, q, q, 128).suffix).toBe('')
})
