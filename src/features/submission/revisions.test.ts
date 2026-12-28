import { it, expect } from 'vitest'
import { createProject, type Submission } from '../../shared/model'
import { advance, archived, replyRequest } from './revisions'
import { activeReviewTarget, attachResult, saveSubmittedCopy } from './shared'

it('已归档的回复不能从实验模块补写，重复开始下一轮不会建立分叉', () => {
  const p = createProject('Vell')
  const entry: Submission = {
    id: 'first',
    draftId: p.draftId,
    venue: '初刊',
    deadline: '',
    status: '返修',
    comments: [{ id: 'c', text: '补充实验', reply: '计划增加对照组', resolved: false }],
  }
  p.submissions.push(entry)
  p.runs.push({ id: 'r', name: '第二组', config: '', result: 'F1=0.4', log: '', created: 0 })
  p.drafts[0].blocks[0].text = '第一轮'
  saveSubmittedCopy(entry, p.drafts[0], p)
  const prior = structuredClone(entry)
  const options = { venue: '初刊', deadline: '', transfer: false, carry: true }
  expect(advance(p, 'first', options)).toBe(true)
  expect(advance(p, 'first', options)).toBe(false)
  expect(archived(p, 'first')).toBe(true)
  expect(p.submissions[0].comments[0].id).not.toBe('c')
  p.review = { submissionId: 'first', commentId: 'c' }
  expect(activeReviewTarget(p)).toBeUndefined()
  expect(attachResult(p, 'c', 'r')).toBe(false)
  expect(entry).toEqual(prior)
})

it('复用恢复过的冻结元数据，失败实验与未关联段落不会加入回复材料', () => {
  const p = createProject('Vell')
  const d = p.drafts[0]
  d.blocks = [
    { id: 'a', text: '正文', runId: 'r' },
    { id: 'b', text: '无关段落' },
  ]
  d.frozenRuns = [{ id: 'r', name: '旧名', result: 'F1=0.4' }]
  p.runs = [{ id: 'r', name: '新名', result: 'F1=0.8', status: '失败', config: '', log: '', created: 0 }]
  const entry: Submission = {
    id: 'first',
    draftId: p.draftId,
    venue: '初刊',
    deadline: '',
    status: '返修',
    comments: [{ id: 'c', text: '补充实验', reply: '', resolved: false, blockId: 'a', runId: 'r' }],
  }
  expect(saveSubmittedCopy(entry, d, p)).toBe(true)
  expect(entry.snapshot?.runs).toEqual(d.frozenRuns)
  const prompt = replyRequest(p, entry, entry.comments[0])
  expect(JSON.stringify(prompt.materials)).not.toMatch(/无关段落|F1=0.8/)
  expect(prompt.materials.map((m) => m.text)).toEqual(['补充实验', '正文'])
})
