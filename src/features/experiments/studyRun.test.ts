import { it, expect } from 'vitest'
import { createProject, type StudyRecord } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { studyRunDraft, saveStudyRun, existingStudyRun, studyOfRun } from './studyRun'
import { retryPlan, saveRecords } from './recordChanges'
import { hasResult } from './comparisonData'
import { manifest, decodeManifest } from '../backup/shared'
import { emptyWorkspace } from '../../shared/model'
function sample() {
  const p = createProject('复现')
  const paper = createPaper('a'.repeat(64), '论文.pdf', 800)
  const record: StudyRecord = {
    id: 'study',
    paperId: paper.id,
    task: '复现提纲',
    created: 1,
    start: 3,
    count: 2,
    text: '按相同划分报告 F1',
  }
  paper.studies = [structuredClone(record)]
  p.papers.push(paper)
  return { p, paper, record }
}
it('自动带入提纲只填写条件，页码不推断、原句与报告值不虚构；可从恢复副本定位原研读', () => {
  const { p, record } = sample()
  expect(studyRunDraft(p, record)).toBeUndefined()
  expect(studyRunDraft(p, record, 2)).toBeUndefined()
  expect(studyRunDraft(p, { ...record, task: '翻译' }, 3)).toBeUndefined()
  const draft = studyRunDraft(p, record, 4)!
  expect(draft).toMatchObject({
    source: { page: 4, quote: '' },
    config: record.text,
    status: '计划中',
    result: '',
    log: '',
  })
  expect(draft.reported).toBeUndefined()
  draft.result = '预期 F1 0.9'
  expect(saveStudyRun(p, record, 4, draft)).toBeUndefined()
  expect(hasResult(p.runs[0])).toBe(false)
  expect(saveStudyRun(p, record, 4, draft)).toContain('已有')
  expect(existingStudyRun(p, record, 4)).toBe(p.runs[0])
  const restored = decodeManifest(manifest({ ...emptyWorkspace(), projects: [p], active: p.id })).projects[0]
  expect(studyOfRun(restored, restored.runs[0])?.record).toEqual(record)
  restored.papers[0].studies = []
  expect(studyOfRun(restored, restored.runs[0])).toBeUndefined()
  expect(restored.runs[0].config).toBe(record.text)
})
it('保存前材料改变、原件移除或尝试直接记作已完成不会留下运行记录', () => {
  const { p, paper, record } = sample()
  const draft = studyRunDraft(p, record, 3)!
  expect(saveStudyRun(p, record, 3, { ...draft, status: '已记录' })).toBeTruthy()
  paper.studies![0].text = '另一个版本'
  expect(saveStudyRun(p, record, 3, draft)).toBeTruthy()
  p.papers = []
  expect(saveStudyRun(p, record, 3, draft)).toBeTruthy()
  expect(p.runs).toHaveLength(0)
})

it('研究计划和代码快照失效时拒绝保存。复跑保留关联，提纲优先打开最初的实验', () => {
  const { p, record } = sample()
  const draft = studyRunDraft(p, record, 4)!
  expect(saveStudyRun(p, record, 4, { ...draft, planId: 'lost' })).toContain('计划')
  expect(saveStudyRun(p, record, 4, { ...draft, codeSnapshotId: 'lost' })).toContain('快照')
  expect(p.runs).toHaveLength(0)
  saveStudyRun(p, record, 4, draft)
  const original = p.runs[0]
  original.status = '失败'
  expect(saveRecords(p, [retryPlan(original)])).toBe('')
  expect(studyOfRun(p, p.runs[0])?.source.page).toBe(4)
  expect(existingStudyRun(p, record, 4)).toBe(original)
})
