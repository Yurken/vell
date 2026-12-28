import { expect, it } from 'vitest'
import { createProject, newBlock, type SubmissionTarget, type Submission } from '../../shared/model'
import { currentEntry, replaceMaterial, activeRounds, manuscriptAbstract, frozenContents } from './materials'
import { advance } from './revisions'
import { saveSubmittedCopy } from './shared'
import { due } from '../research/shared'
import { find } from '../workspace/shared'

it('同名刊会也按轮次写入；新旧版本有冲突时拒绝覆盖，并能从全局检索打开', () => {
  const p = createProject('a')
  const d = p.drafts[0]
  d.blocks = [newBlock('摘要', true), newBlock('摘要内容'), newBlock('实验', true), newBlock('不应带入')]
  expect(manuscriptAbstract(d)).toBe('摘要内容')
  const entry: Submission = {
    id: 'a',
    draftId: d.id,
    venue: '期刊',
    deadline: '2029-01-02',
    comments: [],
    status: '准备中',
  }
  p.submissions.push(entry)
  const target: SubmissionTarget = {
    submissionId: entry.id,
    draftId: d.id,
    venue: entry.venue,
    field: 'letter',
  }
  expect(replaceMaterial(p, target, '', '原始投稿信')).toBe(true)
  expect(replaceMaterial(p, target, '', '过期投稿信')).toBe(false)
  expect(replaceMaterial(p, { ...target, venue: '另一家' }, '原始投稿信', '覆盖')).toBe(false)
  expect(find(p, '原始投稿信')[0]).toMatchObject({ submissionField: 'letter', review: { submissionId: 'a' } })
  expect(saveSubmittedCopy(entry, d, p)).toBe(true)
  expect(frozenContents(entry)).toEqual(['投稿信.txt'])
  expect(replaceMaterial(p, target, '原始投稿信', '新信')).toBe(true)
  expect(entry.sentMaterials?.letter).toBe('原始投稿信')
  expect(advance(p, 'a', { transfer: false, venue: '', deadline: '2029-02-20', carry: false })).toBe(true)
  expect(currentEntry(p, target)).toBeUndefined()
  expect(due(p).map((x) => x.date)).toEqual(['2029-02-20'])
  expect(activeRounds(p, false, '期刊')).toHaveLength(1)
  expect(activeRounds(p, true, '期刊')).toHaveLength(2)
})
