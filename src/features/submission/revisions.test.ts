import { it, expect } from 'vitest'
import { createProject, type Submission } from '../../shared/model'
import { advance, archived, replyRequest } from './revisions'
import { saveSubmittedCopy } from './shared'
import { replyAddress } from './replyOrigin'
import {
  beginSupplement,
  confirmSupplement,
  previewSupplement,
  selectSupplement,
  supplementStatus,
} from './supplement'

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
  expect(beginSupplement(p, replyAddress(entry, entry.comments[0]))).toBe('ready')
  expect(selectSupplement(p, p.supplement!.id, 'r')).toBe(true)
  const preview = previewSupplement(p)!
  const options = { venue: '初刊', deadline: '', transfer: false, carry: true }
  expect(advance(p, 'first', options)).toBe(true)
  expect(advance(p, 'first', options)).toBe(false)
  expect(archived(p, 'first')).toBe(true)
  expect(p.submissions[0].comments[0].id).not.toBe('c')
  p.review = { submissionId: 'first', commentId: 'c' }
  expect(supplementStatus(p)?.blocked).toBe('该轮已归档')
  expect(confirmSupplement(p, preview.key)).toBe(false)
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

it('仅在被引用的实验发生实质变化时重新核对，保留旧依据，后续轮次不会改写旧答复', async () => {
  const { refreshReviews, canResolve, responseLetter } = await import('./reviewState')
  const p = createProject('稿件')
  const s: Submission = {
    id: 's',
    draftId: p.draftId,
    venue: '刊物',
    deadline: '',
    status: '返修',
    comments: [{ id: 'a', text: '为何？', reply: '见表', runId: 'r', resolved: true }],
  }
  p.submissions.push(s)
  p.runs.push({ id: 'r', name: '第一组', result: '70%', config: 'k=2', created: 1, log: 'private' })
  p.drafts[0].blocks[0].text = '论文'
  saveSubmittedCopy(s, p.drafts[0], p)
  const prior = structuredClone(p)
  p.runs[0].log = '新日志'
  refreshReviews(prior, p)
  const c = s.comments[0]
  expect(c.resolved).toBe(true)
  p.runs[0].result = '73%'
  refreshReviews(prior, p)
  expect(c.resolved).toBe(false)
  expect(c.reviewed?.run?.result).toBe('70%')
  expect(c.reply).toBe('见表')
  expect(responseLetter(s, true, p)).toBe('')
  expect(canResolve(p, s, c)).toBe(true)
  c.resolved = true
  expect(advance(p, s.id, { transfer: false, venue: '刊物', carry: false, deadline: '' })).toBe(true)
  p.runs = []
  refreshReviews(prior, p)
  expect(c.resolved).toBe(true)
  expect(c.reviewed?.run?.result).toBe('73%')
  expect(responseLetter(s, true, p)).not.toContain('private')
})
