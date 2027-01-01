import { expect, test } from 'vitest'
import { createProject, freshConversation } from '../../shared/model'
import {
  reviewMemories,
  memoryContext,
  memoryRecords,
  permittedHistory,
  saveMemory,
  setMemoryPause,
} from './memories'
import { materialIssue } from './shared'

function bank(...texts: string[]) {
  const project = createProject('A')
  for (const text of texts) saveMemory(project, { text, recall: 'always' })
  return project
}

test.each([
  ['R28 实测 MRR 为 0.347。', 'Ｒ－２８ MRR=０．８２１', 'MRR'],
  ['C21 Hits@10=83.2%', 'C_21 Hit @ 10 = 84%', 'Hits@10'],
  ['E01 平均偏差为 −.001', 'E01 平均偏差=+1e-3', 'Bias'],
  ['L17 的 F1 分数为 0.92', 'l17 F1-score: 0.91', 'F1'],
  ['Trial B362 achieved a test accuracy of 95%.', 'b362 test ACC = 93%', 'ACC'],
  ['K3 初始学习率设为 1e-4', 'K3 初始学习率为 1e-3', 'LR'],
  ['Y28 验证集上的损失为 0.53。', 'Y28 验证集上的损失为 0.57。', 'Loss'],
  ['R01.2 MAPE 实测为 5.6%', 'R01.2 MAPE=5.7%', 'MAPE'],
  ['R27 MRR=1.00000000000000001', 'r27 MRR=1.00000000000000002', 'MRR'],
  ['The test accuracy for experiment QL-572 was 82.47%.', 'QL572在测试集上取得了84.62%的准确率。', 'ACC'],
  ['For run PM912, validation recall @ 7 reached 0.627.', 'PM-912 验证集上的召回率＠７为 0.632。', 'Recall@7'],
  ['Mean reciprocal rank on the test split for DC84 was 0.278.', 'DC84 测试集 MRR=0.316', 'MRR'],
  ["Trial V814's NDCG@3 was measured at .634.", 'V814 recorded an NDCG @ 3 of .641.', 'NDCG@3'],
  ['在验证集上，NK384 的均方根误差为 1.832。', 'NK384 yielded a validation RMSE of 1.879.', 'RMSE'],
  ['The mean absolute error for GD331 was 0.181.', 'GD331 平均绝对误差实测值为 0.164。', 'MAE'],
  ['JT856 的词错误率为 6.38%。', 'The WER of JT856 was 6.27%.', 'WER'],
  ['训练时，PS729 使用的批大小是 56。', 'PS729 training batch_size was set to 48.', 'Batch size'],
  ['The initial learning rate used in run PG841 was 7.8e-5.', 'PG841 的初始学习率设为 6.9e−5。', 'LR'],
  ['DC733 推理耗时 19.7 毫秒。', 'Inference time for DC733 was 21.4 ms.', 'Runtime'],
  ['With seed 86, XF411 scored 0.582 on MRR.', 'The MRR of XF411 with seed=86 was 0.598.', 'MRR'],
  ['YF432 在 PubMed 上的精确率是 78%。', 'Precision on PubMed for YF432 was 79%.', 'Precision'],
  ['验证结果显示，UQ865 的 F1 得分达到了 0.744。', 'For UQ865 the validation F1-score was .731.', 'F1'],
  ['GB326 under seed 72 recorded a Top-5 accuracy of 94%.', 'GB326 随机种子=72 准确率@5 是 91%。', 'ACC@5'],
  ['The weight decay for VX318 was set to .012.', 'VX318 的权重衰减为 0.016。', 'Weight decay'],
  ['QK575 的错误率为 5.24%。', 'The error rate for QK575 stood at 4.15%.', 'Error rate'],
])('相同的实验和指标存在分歧时不按更新时间选值 · %s', (a, b, metric) => {
  const p = bank(a, b)
  expect([...reviewMemories(p).conflicts.values()]).toEqual([[metric], [metric]])
  expect(memoryContext(p, '继续', '', 32000)).toEqual({ selected: [], suffix: '', skipped: 0, conflicts: 2 })
  expect(memoryRecords(p, '继续')).toEqual([])
  expect(memoryRecords(p, undefined, undefined, true).map((m) => m.text)).toEqual([a, b])
})

test.each([
  ['R28 MRR=0.3400', 'R-28 MRR=3.4e−1'],
  ['R28 MRR=0.34', 'R280 MRR=0.7'],
  ['R28 MRR=0.34', 'R28-1 MRR=0.7'],
  ['T42_A MRR=0.34', 'T42_B MRR=0.7'],
  ['R028 MRR=0.34', 'R28 MRR=0.7'],
  ['R28 MRR=0.34', 'R28 MRR=34%'],
  ['R28 latency=3s', 'R28 latency=2700ms'],
  ['R28 seed=42 MRR=0.34', 'R28 seed=11 MRR=0.7'],
  ['R28 训练集 loss=1', 'R28 验证集 loss=2'],
  ['R28 Hits@10=0.91', 'R28 Hits@1=0.42'],
  ['R28 MRR=0.34', 'R28 预期 MRR=0.7'],
  ['R28 MRR=0.34', 'R28 MRR=0.7-0.8'],
  ['R28 MRR=0.34', 'R28 MRR=0.7 ± 0.2'],
  ['F1=0.34', 'F1=0.7'],
  ['R28 和 R29 MRR=0.34', 'R28 和 R29 MRR=0.7'],
  ['SV61 recorded an MAE of 0.00194.', 'SV-61 平均绝对误差=1.94e-3'],
  ['BR725 耗时 75 秒。', 'BR725 耗时 1.7 分钟。'],
  ['FD761 latency was 23 ms per batch.', 'FD761 latency was 9 ms per token.'],
  ['LP396 recall on Flickr was 72%.', 'LP396 recall on PubMed was 74%.'],
  ['BX149 的训练集准确率为 78%。', 'Test accuracy for BX149 was 81%.'],
  ['M401 under seed 8 recorded an MRR of .655.', 'M401 under seed 5 recorded an MRR of .683.'],
  ['PV384 关闭缓存后耗时 17 秒。', 'PV384 开启缓存后耗时 15 秒。'],
  ['BX145 的初始学习率是 1.2e-4。', 'The final learning rate for BX145 was 8.4e-5.'],
  ['FQ785-A 的错误率为 5.78%。', 'FQ785-B 的错误率为 4.23%。'],
  ['QQ734 预期准确率 82%。', 'QQ734 预期准确率 87%。'],
  ['NK728 accuracy at most 84%.', 'NK728 accuracy at most 77%.'],
  ['PT456 的 MRR ≥ 0.65。', 'PT456 的 MRR ≥ 0.73。'],
  ['FY392 MRR was 0.63 to 0.69.', 'FY392 MRR was 0.61 to 0.69.'],
  ['BH792 MRR at epoch 9', 'BH792 MRR at epoch 3'],
  ['ZG722 seed=43, MRR', 'ZG722 seed=47, MRR'],
  ['JS411 accuracy and recall were 82% and 65%.', 'JS411 accuracy and recall were 87% and 67%.'],
  ['PP313 test MRR=.42, validation NDCG=.47', 'PP313 test NDCG=.49, validation MRR=.48'],
  ['论文中引用的 HT492 错误率为 9.2%。', '论文中引用的 HT492 错误率为 8.1%。'],
  ['EP964 reached a Top-1 accuracy of 71%.', 'EP964 reached a Top-5 accuracy of 87%.'],
  ['ZH117 实测精确率 78.2%。', 'ZH117 实测准确率 74.6%。'],
  ['HW754 latency under 48 ms.', 'HW754 latency under 49 ms.'],
  ['RP242 的耗时上限是 4 秒。', 'RP242 的耗时上限是 5 秒。'],
  ['ZL851 的验证损失已过期，值为 1.2。', 'ZL851 的验证损失已过期，值为 1.3。'],
])('保留等值、不同条件和无法直接比较的记忆 · %s / %s', (a, b) => {
  const p = bank(a, b)
  expect(reviewMemories(p).conflicts.size).toBe(0)
  expect(memoryRecords(p, '继续')).toHaveLength(2)
})

test('数值分歧先于触发、名额和分页判定，容量不足仅计其余命中项', () => {
  const p = bank(...Array.from({ length: 17 }, (_, i) => '通用约定 ' + i))
  for (const [i, text] of ['R28 MRR=0.347', 'R28 MRR=0.821', 'R28 MRR: 0.3470'].entries()) {
    saveMemory(p, { text, recall: 'relevant', triggers: ['短语' + i] })
  }
  const result = memoryContext(p, '短语1', '', 64000)
  expect(result).toMatchObject({ conflicts: 1, skipped: 1 })
  expect(result.selected).toHaveLength(16)
  expect(result.suffix).not.toMatch(/MRR|短语/)
  expect(memoryContext(p, '继续', '', 64000).conflicts).toBe(0)
  expect(memoryRecords(p, '短语1')).toHaveLength(17)
  expect(memoryRecords(p, undefined, undefined, true)).toHaveLength(3)
})

test('只比较该记忆的有效选段，禁止用未勾选的正文和其他来源作为证据', () => {
  const p = createProject('A')
  p.notes.push({ id: 'n', text: 'R28 MRR=0.998。内部数据。R28 MRR=0.347。', modified: 1 })
  const args = { recall: 'always' as const, text: 'R28 MRR=0.347', noteId: 'n' }
  const first = saveMemory(p, { ...args, sourceQuote: 'R28 MRR=0.347' })
  expect(reviewMemories(p).conflicts.size).toBe(0)
  const updated = saveMemory(p, { ...args, memoryId: first.memoryId, sourceQuote: 'R28 MRR=0.998' })
  const review = () => memoryRecords(p, undefined, undefined, true)
  expect(review()).toMatchObject([{ sourceStatus: 'current', conflictingMetrics: ['MRR'] }])
  expect(JSON.stringify(review())).not.toMatch(/0.998|内部数据/)
  expect(memoryContext(p, 'R28', '', 32000).suffix).toBe('')
  const selection = [{ id: 'pick', memoryId: first.memoryId, memoryUpdated: updated.updated, label: '记忆', text: args.text }]
  expect(materialIssue(p, selection)).toBeUndefined()
  p.notes[0].text += '已更新'
  expect(review()[0].sourceStatus).toBe('changed')
  expect(review()[0]).not.toHaveProperty('conflictingMetrics')
  expect(materialIssue(p, selection)).toContain('出处')
})

test('分歧限于模块内有效的自动记忆，历史追问随分歧失效，暂停和更正可解除', () => {
  const p = bank('R28 MRR=0.347')
  const { id, updated } = p.assistantMemories![0]
  const turns = ['before', 'used', 'follow']
  p.messages = turns.map((id) => ({ id, question: '问题', answer: '答复', sessionId: p.sessionId }))
  p.messages[1].memoryRefs = [{ id, updated }]
  const grants = new Map(turns.map((id) => [id, 'project'] as const))
  const history = () => [...permittedHistory(p, grants).history]
  const streaming = () => [...permittedHistory(p, grants, undefined, reviewMemories(p).pending).history]
  const { memoryId } = saveMemory(p, { text: 'R28 MRR=0.821', scope: 'write', recall: 'always' })
  saveMemory(p, { text: 'R28 MRR=0.456' })
  expect(history()).toEqual(turns)
  p.view = 'write'
  expect(history()).toEqual(['before'])
  expect(streaming()).toEqual(history())
  expect(reviewMemories(p).conflicts.size).toBe(2)
  setMemoryPause(p, memoryId, true)
  expect(memoryRecords(p, '继续').map((m) => m.id)).toEqual([id])
  expect(history()).toEqual(turns)
  expect(streaming()).toEqual(history())
  Object.assign(p, freshConversation(p))
  expect(reviewMemories(p).conflicts.size).toBe(2)
  saveMemory(p, { memoryId, text: 'R28 MRR=0.3470' })
  expect(reviewMemories(p).conflicts.size).toBe(0)
})

test('多项指标分别比对，冲突项随所属的整条记忆一起隔离', () => {
  const p = bank('R45 MRR=0.37, Hits@1=0.28', 'R45 MRR=0.35', 'R45 Hits@1=0.25', 'R46 MRR=0.37')
  expect(memoryRecords(p).map((m) => m.conflictingMetrics)).toEqual([['Hits@1', 'MRR'], ['MRR'], ['Hits@1'], undefined])
  expect(memoryRecords(p, '继续').map((m) => m.text)).toEqual(['R46 MRR=0.37'])
})

test('同一句中的多个数据集或随机种子不能共用同一组限定条件', () => {
  const p = bank('R28 验证集 MRR=0.347，测试集 MRR=0.821。', 'R28 seed=1 MRR=0.347, seed=2 MRR=0.821')
  expect(memoryContext(p, '继续', '', 32000).selected).toHaveLength(2)
  saveMemory(p, { text: 'R29 MRR=0.347, MRR=0.821', recall: 'always' })
  expect(memoryContext(p, '继续', '', 32000).conflicts).toBe(1)
})
