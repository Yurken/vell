import { expect, test } from 'vitest'
import { createProject, currentDraft, newBlock, newDraft } from '../../shared/model'
import { archivedChecks, checks } from '../submission/materials'
import { diagnose } from '../tools/shared'
import { firstNumber, unmatchedSpans } from './citationNumbers'
import { archivedIssues, reviewIssues, reviewRows } from './reviewFindings'
import { makeSnapshot } from './shared'

function setup() {
  const project = createProject('统计方法')
  currentDraft(project).blocks = [newBlock('另一份文稿 TODO')]
  const draft = newDraft('投稿稿')
  project.drafts.push(draft)
  project.runs.push({
    id: 'r',
    name: '对照实验',
    created: 1,
    result: '准确率 79%',
    config: 'private-config 87%',
    log: 'private-log 23',
    reported: 'private-reported 17',
  })
  return { project, draft }
}

test('原文偏移容纳 UTF-16 代理对、连字展开和全角字形，排除引文及 F1', () => {
  const text = '🧪 ﬁ [12, 15–18] F1，７９．０％，８７．０％，−.５０，𝟚，87%'
  const unsupported = unmatchedSpans(text, ['79%'])
  expect(unsupported.map(({ offset, length }) => text.slice(offset, offset + length))).toEqual([
    '８７．０％',
    '−.５０',
    '𝟚',
  ])
  expect(firstNumber(text)).toMatchObject({ offset: text.indexOf('７'), length: '７９．０％'.length })
  expect(firstNumber('F1 ［1, 4-6］')).toBeUndefined()
})

test('快速检查仅提示一处，显式核对能逐个定位同段的不同数值和占位符', () => {
  const { project, draft } = setup()
  const text = '观察到 13% 和 18% 的差异，随访 25 天，18.0% 待核对。'
  draft.blocks = [newBlock('F1 [9]'), newBlock(text)]
  const ranges = (hits: ReturnType<typeof reviewIssues>) =>
    hits.map(({ passage }) => text.slice(passage!.offset, passage!.offset + passage!.length))
  expect(ranges(diagnose(project, draft))).toEqual(['待核对', '13%'])
  const hits = reviewIssues(project, draft)
  expect(ranges(hits)).toEqual(['待核对', '13%', '18%', '25'])
  expect(new Set(hits.map((h) => h.title)).size).toBe(hits.length)
  expect(hits.every((h) => h.passage?.blockId === draft.blocks[1].id)).toBe(true)
})

test('核对显式指定的投稿稿，只使用实验结果，写作、工具和预审位置一致', () => {
  const { project, draft } = setup()
  const text = '共 23 组，排除 17 组，准确率由 79% 升至 ８７％。'
  draft.blocks = [{ ...newBlock(text), runId: 'r' }]
  expect(diagnose(project, draft)).toEqual([])
  expect(reviewRows(project, draft)[0].missing).toEqual(['23', '17', '87%'])
  const hits = reviewIssues(project, draft)
  expect(hits).toHaveLength(3)
  expect(hits.every((h) => h.category === '数值待核对' && h.draftId === draft.id)).toBe(true)
  expect(hits[2].passage).toEqual({ blockId: draft.blocks[0].id, offset: text.indexOf('８'), length: 3 })
  expect(checks(project, draft)[1].items).toEqual(hits)
  expect(JSON.stringify(hits)).not.toMatch(/private|另一份/)
  draft.blocks[0].text = '准确率为 ７９．０％。'
  expect(reviewIssues(project, draft)).toEqual([])
})

test('未完成和缺失实验只提示实际状态，不用配置、日志或失败结果猜测差异', () => {
  const { project, draft } = setup()
  draft.blocks = [{ ...newBlock('汇总 90%'), runId: 'r' }]
  project.runs[0].status = '失败'
  expect(reviewIssues(project, draft).map((h) => h.category)).toEqual(['实验失败'])
  project.runs[0].status = '计划中'
  expect(reviewIssues(project, draft).map((h) => h.category)).toEqual(['实验未运行'])
  project.runs = []
  expect(reviewIssues(project, draft).map((h) => h.category)).toEqual(['实验记录缺失'])
})

test('归档只用冻结结果比对，不追踪今天的文稿、笔记或实验，也不返回跳转和材料', () => {
  const { project, draft } = setup()
  draft.blocks = [{ ...newBlock('送审稿记录为 87%。'), runId: 'r', noteId: 'n' }]
  const snapshot = makeSnapshot(draft, project)
  project.runs[0].result = '更新结果 87%'
  draft.blocks[0].text = '新稿 TODO'
  const saved = archivedIssues(snapshot)
  expect(saved).toEqual([{ title: '第 1 段 · 送审稿记录为 87%。', category: '数值待核对', archived: true }])
  expect(archivedChecks(snapshot)[1].items).toEqual(saved)
  expect(archivedIssues({ ...snapshot, runs: undefined }).map((h) => h.category)).toEqual(['实验记录缺失'])
})
