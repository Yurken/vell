import { expect, test } from 'vitest'
import { currentProject, emptyWorkspace, type Run, type Submission } from '../../shared/model'
import { copies, decodeManifest, manifest } from '../backup/shared'
import { outcomeDraft, saveOutcome } from '../experiments/outcome'
import { retryPlan, saveRecords } from '../experiments/recordChanges'
import { linkedRun } from '../experiments/shared'
import { parseWorkspace } from '../workspace/parse'
import { trackKey, trackedRuns, trackRuns } from './supplementTrack'

function record(id: string, options: Partial<Run> = {}): Run {
  return { id, name: '复测', created: 1, log: '私有日志', config: '私有设置', result: '测量值 8', ...options }
}

function setup() {
  const workspace = emptyWorkspace()
  const p = currentProject(workspace)
  const root = record('root', { status: '计划中' })
  const failed = record('fail', { previousId: root.id, outcome: true, status: '失败' })
  const retry = record('retry', { previousId: failed.id, retry: true, status: '计划中' })
  const result = record('value', { previousId: retry.id, outcome: true })
  const other = record('copy', { previousId: root.id })
  p.runs = [result, other, retry, root, failed]
  const comment = { id: 'c', text: '补充复测', reply: '', resolved: false }
  const entry: Submission = {
    id: 's',
    draftId: p.draftId,
    venue: '会议',
    deadline: '',
    status: '返修',
    comments: [comment],
  }
  p.submissions.push(entry)
  p.supplement = {
    id: 'task',
    submissionId: entry.id,
    draftId: p.draftId,
    round: 1,
    commentId: comment.id,
    planRunId: root.id,
    candidateId: result.id,
    initial: { venue: entry.venue, text: comment.text, reply: comment.reply },
  }
  return { workspace, p, root, failed, retry, result, other, entry, comment, task: p.supplement }
}

test('只沿登记和复跑关系接续，保留当前排序，允许单独跟踪失败与复跑计划', () => {
  const { p, root, failed, retry, result, other } = setup()
  root.planId = other.planId = '研究计划'
  const direct = record('direct', { previousId: root.id, outcome: true, status: '已记录' })
  const again = record('again', { previousId: failed.id, retry: true, status: '失败' })
  const recovered = record('recovered', { previousId: again.id, retry: true })
  const done = record('done', { previousId: failed.id, retry: true, status: '已记录' })
  p.runs.unshift(recovered, direct, again, done)
  expect(trackedRuns(p)).toEqual([recovered, direct, again, done, result, retry, root, failed])
  expect(trackRuns(p, failed.id)).toEqual([recovered, again, done, result, retry, failed])
  expect(trackRuns(p, retry.id)).toEqual([result, retry])
  for (const id of [other.id, result.id, root.planId, 'absent', '', ' ']) expect(trackRuns(p, id)).toEqual([])
  expect(trackKey(p, other.id)).toBeUndefined()
})

test('拒绝双标、错误状态、悬空引用、普通副本以及这些记录派生的后续结果', () => {
  const { p, root, failed, retry, result } = setup()
  const invalid: Partial<Run>[] = [
    { outcome: true, retry: true, previousId: root.id },
    { outcome: true, previousId: failed.id },
    { outcome: true, previousId: root.id, status: '计划中' },
    { retry: true, previousId: root.id },
    { retry: true, previousId: result.id },
    { outcome: true, previousId: result.id },
    { retry: true, previousId: 'unknown' },
    { previousId: root.id, status: '计划中' },
    { outcome: true, previousId: root.id, status: '无效' as Run['status'] },
    { outcome: 'true' as unknown as boolean, previousId: root.id },
  ]
  for (const [i, patch] of invalid.entries()) {
    const parent = record('bad' + i, patch)
    p.runs.push(parent, record('child' + i, { previousId: parent.id, outcome: true }))
  }
  expect(trackedRuns(p)).toEqual([result, retry, root, failed])
  failed.previousId = 'missing'
  expect(trackedRuns(p)).toEqual([root])
  expect(trackRuns(p, failed.id)).toEqual([])
  expect(trackRuns(p, retry.id)).toEqual([])
  expect(trackKey(p, result.id)).toBeUndefined()
})

test('空标识与重复标识阻断整个分支，根存在环或被伪造时不可跟踪', () => {
  const { p, root, failed, retry, result } = setup()
  p.runs.push(
    record('', { outcome: true, previousId: root.id }),
    record(' ', { outcome: true, previousId: root.id }),
  )
  expect(trackedRuns(p)).toEqual([result, retry, root, failed])
  root.previousId = failed.id
  root.retry = true
  expect(trackedRuns(p)).toEqual([])
  expect(trackRuns(p, retry.id)).toEqual([])
  delete root.previousId
  expect(trackedRuns(p)).toEqual([])
  delete root.retry
  root.outcome = true
  expect(trackedRuns(p)).toEqual([])
  delete root.outcome
  p.runs.push({ ...failed })
  expect(trackedRuns(p)).toEqual([root])
  expect(trackKey(p, result.id)).toBeUndefined()
  p.runs.push({ ...root })
  expect(trackedRuns(p)).toEqual([])
})

test('确认依据覆盖完整路径，不因兄弟分支、顺序、日志或参数变更而失效', () => {
  const { p, failed, retry, result } = setup()
  const before = trackKey(p, result.id)!
  expect(JSON.parse(before).map((item: Run) => item.id)).toEqual(['root', 'fail', 'retry', 'value'])
  expect(before).not.toMatch(/私有|测量值/)
  p.runs.reverse()
  const second = { ...failed, id: 'other-failure' }
  p.runs.push(second)
  retry.log = '新日志'
  failed.config = '新参数'
  expect(trackKey(p, result.id)).toBe(before)
  failed.name = '另一次'
  expect(trackKey(p, result.id)).not.toBe(before)
  failed.name = second.name
  failed.created += 1
  expect(trackKey(p, result.id)).not.toBe(before)
  failed.created = second.created
  expect(trackKey(p, result.id)).toBe(before)
  retry.previousId = second.id
  expect(trackKey(p, result.id)).not.toBe(before)
  retry.retry = false
  expect(trackKey(p, result.id)).toBeUndefined()
})

test('重启与备份副本保留跟踪；旧任务保持自由选择；损坏的字段不能扩大候选范围', () => {
  const { workspace, p, task, result } = setup()
  const key = trackKey(p, result.id)
  const reopened = currentProject(parseWorkspace(JSON.stringify(workspace)))
  const restored = copies(workspace, decodeManifest(manifest(workspace))).projects[0]
  expect(restored.id).not.toBe(p.id)
  for (const project of [reopened, restored]) {
    expect(project.supplement).toEqual(task)
    expect(trackKey(project, result.id)).toBe(key)
  }
  task.planRunId = 'missing'
  expect(trackedRuns(p)).toEqual([])
  expect(trackKey(p, result.id)).toBeUndefined()
  for (const value of [null, 0, false, {}, [], '', '  ']) {
    Object.assign(task, { planRunId: value })
    expect(trackedRuns(p)).toEqual([])
    expect(trackKey(p, result.id)).toBeUndefined()
    expect(() => manifest(workspace)).toThrow()
  }
  delete task.planRunId
  expect(trackedRuns(p)).toBeUndefined()
  expect(trackKey(p, result.id)).toBe('')
  expect(() => manifest(workspace)).not.toThrow()
  delete p.supplement
  expect(trackKey(p, result.id)).toBe('')
})

test('活动任务锁定待完成的计划和失败记录，仍允许登记与复跑，但不锁同名副本或已记录值', () => {
  const { p, root, other } = setup()
  p.runs = [root, { ...other, previousId: undefined, status: '计划中' }]
  expect(linkedRun(p, other.id)).toBe(false)
  expect(linkedRun(p, root.id)).toBe(true)
  expect(saveRecords(p, [{ ...root, name: '改名' }], root)).not.toBe('')
  expect(root.name).toBe('复测')
  const latest = saveOutcome(p, root, { ...outcomeDraft(p, root)!, status: '失败', failure: '中断' })
  const failure = p.runs[0]
  expect(failure.id).toBe(latest.id)
  expect(linkedRun(p, failure.id)).toBe(true)
  expect(saveRecords(p, [retryPlan(failure)])).toBe('')
  const next = p.runs[0]
  expect(linkedRun(p, next.id)).toBe(true)
  const final = saveOutcome(p, next, { ...outcomeDraft(p, next)!, result: '73%' })
  expect(p.runs[0].id).toBe(final.id)
  expect(linkedRun(p, p.runs[0].id)).toBe(false)
  expect(trackedRuns(p)).toEqual([p.runs[0], next, failure, root])
})

test('意见解决、移除、移至别轮或归档后不再额外锁定，已有的普通引用保护不变', () => {
  const { p, root, failed, entry, comment, task } = setup()
  p.runs = [root, failed]
  expect(linkedRun(p, failed.id)).toBe(true)
  comment.resolved = true
  expect(linkedRun(p, failed.id)).toBe(false)
  expect(linkedRun(p, root.id)).toBe(true)
  comment.resolved = false
  entry.comments = []
  expect(linkedRun(p, failed.id)).toBe(false)
  entry.comments = [comment]
  task.round++
  expect(linkedRun(p, failed.id)).toBe(false)
  task.round--
  p.submissions.unshift({ ...entry, id: 'next', previousId: entry.id })
  expect(linkedRun(p, failed.id)).toBe(false)
  p.submissions.shift()
  delete task.planRunId
  expect(linkedRun(p, failed.id)).toBe(false)
})

test('长链逆序加载也能定位最末次，遍历不依赖栈深', () => {
  const { p, root } = setup()
  p.runs = [root]
  for (let i = 1; i <= 10000; i++)
    p.runs.push(
      record(String(i), {
        status: '失败',
        previousId: p.runs[i - 1].id,
        ...(i === 1 ? { outcome: true } : { retry: true }),
      }),
    )
  p.runs.reverse()
  expect(trackedRuns(p)).toHaveLength(p.runs.length)
  expect(JSON.parse(trackKey(p, '10000')!)).toHaveLength(p.runs.length)
})
