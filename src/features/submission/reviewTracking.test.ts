import { expect, test } from 'vitest'
import { createProject, type Run, type Submission } from '../../shared/model'
import { recordForRun, reviewTarget } from './reviewEvidence'
import { acceptTracking, trackingOffer } from './reviewTracking'
import {
  selectSupplement,
  suggestSupplement,
  setSupplementTrack,
  previewSupplement,
  confirmSupplement,
  supplementResults,
} from './supplement'
import { outcomeDraft, saveOutcome } from '../experiments/outcome'
import { retryPlan, saveRecords } from '../experiments/recordChanges'

function setup() {
  const p = createProject('跨域比较')
  const entry: Submission = {
    id: 'sub',
    draftId: p.draftId,
    status: '返修',
    venue: '语言研究',
    deadline: '',
    comments: [
      { id: '1', text: '原实验设置', reply: '上一条回复', resolved: false },
      { id: '2', text: '跨域评估', reply: '保留手写。', resolved: false },
    ],
  }
  const c = entry.comments[1]
  p.review = { submissionId: entry.id, commentId: c.id, filter: 'pending', query: '跨域' }
  p.submissions.push(entry)
  const plan: Run = {
    id: 'a',
    name: '评估',
    log: '本机日志',
    config: '本机配置',
    status: '计划中',
    result: '目标 98%',
    created: 1,
  }
  const other: Run = { ...plan, id: 'b', created: 2 }
  const copy: Run = {
    ...plan,
    id: 'copy',
    created: 3,
    previousId: plan.id,
    status: '已记录',
    result: '副本 97%',
  }
  p.runs = [copy, other, plan]
  const offer = (r: Run = plan, comment = c) =>
    trackingOffer(p, reviewTarget(p, entry, comment), recordForRun(p, r, comment))!
  return { p, entry, c, plan, other, copy, offer }
}

test('同名运行、普通副本、失败中间值都不能抢占。复跑只回填实测且尊重原选择', () => {
  const { p, plan, other, copy, offer, c } = setup()
  const before = structuredClone(c)
  expect(acceptTracking(p, offer())).toBe(true)
  const task = p.supplement!
  expect(task.planRunId).toBe(plan.id)
  expect(selectSupplement(p, task.id, copy.id)).toBe(false)
  expect(suggestSupplement(p, task.id, copy.id)).toBe(false)
  const save = (r: Run, result: string) => saveOutcome(p, r, { ...outcomeDraft(p, r)!, result }, task.id)
  expect(save(other, '96%').id).toBeTruthy()
  expect(
    saveOutcome(
      p,
      plan,
      { ...outcomeDraft(p, plan)!, status: '失败', failure: '中断', result: '90%' },
      task.id,
    ).id,
  ).toBeTruthy()
  const failed = p.runs[0]
  expect(task.candidateId).toBeUndefined()
  expect(supplementResults(p)).toEqual([])
  expect(saveRecords(p, [retryPlan(failed)])).toBe('')
  const retry = p.runs[0]
  const measured = save(retry, '85%').id
  const next = save(retry, '86%').id
  expect(task.candidateId).toBe(measured)
  expect(supplementResults(p).map((r) => r.id)).toEqual([next, measured])
  expect(c).toEqual(before)
  expect(acceptTracking(p, offer())).toBe(true)
  expect(task.candidateId).toBe(measured)
  const preview = previewSupplement(p)!
  expect(preview.reply).toContain('85%')
  expect(preview.reply).not.toMatch(/9\d%|86%|本机|中断/)
  expect(confirmSupplement(p, preview.key)).toBe(true)
  expect(c).toMatchObject({ runId: measured, reply: preview.reply, resolved: false })
  expect(p.review).toMatchObject({ submissionId: 'sub', commentId: '2', query: '跨域', filter: 'pending' })
  expect(p.supplement).toBeUndefined()
})

test('切换计划或意见均要核对原任务，过期确认与旧表单不能写入新任务', () => {
  const { p, entry, plan, other, offer } = setup()
  expect(acceptTracking(p, offer())).toBe(true)
  const latest = offer(other)
  expect(latest.replacing).toBe(true)
  expect(acceptTracking(p, latest)).toBe(false)
  const old = p.supplement!
  expect(old.planRunId).toBe(plan.id)
  const id = saveOutcome(p, plan, { ...outcomeDraft(p, plan)!, result: '85%' }, old.id).id!
  expect(acceptTracking(p, latest, true)).toBe(false)
  expect(setSupplementTrack(p, old.id, other.id, plan.id, undefined)).toBe(false)
  expect(setSupplementTrack(p, old.id, other.id, plan.id, id)).toBe(true)
  expect(old.candidateId).toBeUndefined()
  p.review = { submissionId: entry.id, commentId: '1' }
  const change = offer(plan, entry.comments[0])
  expect(change.switching).toBe(true)
  expect(acceptTracking(p, change)).toBe(false)
  expect(p.supplement).toBe(old)
  expect(acceptTracking(p, change, true)).toBe(true)
  expect(p.supplement?.id).not.toBe(old.id)
  expect(suggestSupplement(p, old.id, id)).toBe(false)
  expect(p.supplement?.candidateId).toBeUndefined()
  expect(entry.comments[1].reply).toBe('保留手写。')
})

test('已预览记录的上游计划或登记路径变化，不能凭名称或相同结果提交', () => {
  const { p, plan, other, offer, c } = setup()
  expect(acceptTracking(p, offer())).toBe(true)
  const task = p.supplement!
  saveOutcome(p, plan, { ...outcomeDraft(p, plan)!, result: '85%' }, task.id)
  const preview = previewSupplement(p)!
  plan.name = '其他试验'
  expect(confirmSupplement(p, preview.key, true)).toBe(false)
  plan.name = other.name
  p.runs[0].previousId = other.id
  expect(previewSupplement(p)).toBeUndefined()
  expect(confirmSupplement(p, preview.key, true)).toBe(false)
  expect(c.reply).toBe('保留手写。')
  expect(supplementResults(p)).toEqual([])
})

test('计划已改、切换了意见或旧轮已归档时，点击跟踪不创建任务', () => {
  const { p, entry, plan, offer, c } = setup()
  const initial = offer()
  plan.result = '新目标'
  expect(acceptTracking(p, initial)).toBe(false)
  const current = offer()
  p.review!.commentId = '1'
  expect(acceptTracking(p, current, true)).toBe(false)
  p.review!.commentId = c.id
  p.submissions.push({ ...entry, id: 'new', previousId: entry.id, comments: [] })
  expect(acceptTracking(p, current, true)).toBe(false)
  expect(p.supplement).toBeUndefined()
})
