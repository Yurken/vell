import { expect, it } from 'vitest'
import { createProject, newBlock } from '../../shared/model'
import { reviewIssues } from '../writing/reviewFindings'
import { checkDestination, checkKey, markCheck, resumeCheck } from './checkTrail'

function sample() {
  const p = createProject('稿件')
  const d = p.drafts[0]
  const sources = ['a', 'b', 'b', 'c'].map((paperId, index) => ({
    paperId,
    page: index === 2 ? 8 : 4,
    quote: '私密原句',
  }))
  d.frozenPapers = ['a', 'b', 'c'].map((id) => ({
    id,
    title: '同一篇名',
    authors: '甲',
    year: '2025',
    doi: '',
  }))
  d.blocks = [{ ...newBlock('正文'), extraSources: sources }]
  const rows = reviewIssues(p, d)
  return { p, d, sources, rows }
}

it('段落中同名同页、同篇不同页分别返回，补入整篇后跳到原后继，不受新增问题或顺序影响', () => {
  const { p, d, rows, sources } = sample()
  expect(new Set(rows.map(checkKey)).size).toBe(4)
  const trail = markCheck(p, rows[1], rows)!
  const secondPage = markCheck(p, rows[2], rows)!
  expect(JSON.stringify(trail)).not.toContain('私密原句')
  const reversed = rows.slice().reverse()
  expect(resumeCheck(reversed, trail, p.id)).toBe(rows[1])
  expect(resumeCheck(reversed, secondPage, p.id)).toBe(rows[2])
  d.blocks[0].extraSources = [sources[1], sources[2], sources[3]]
  const partial = reviewIssues(p, d)
  expect(resumeCheck(partial, trail, p.id)).toBe(partial[0])
  d.blocks[0].extraSources = [sources[0], sources[3]]
  d.blocks.unshift(newBlock('TODO'))
  const remaining = reviewIssues(p, d)
  expect(resumeCheck(remaining, trail, p.id)).toBe(remaining.at(-1))
  expect(resumeCheck([], trail, p.id)).toBeUndefined()
})

it('同段同页旧记录保留偏移回退，跨项目、文稿与归档轮次不能错接', () => {
  const { p, d, rows } = sample()
  p.submissions = [{ id: 'one', draftId: d.id, venue: '甲刊', deadline: '', comments: [], status: '准备中' }]
  p.review = { submissionId: 'one', commentId: 'first' }
  const trail = markCheck(p, rows[2], rows, 'one')!
  expect(checkDestination(p, trail)).toMatchObject({
    tab: 'submission',
    submissionField: 'review',
    review: p.review,
  })
  expect(checkDestination({ ...p, id: 'other' }, trail)).toBeUndefined()
  expect(resumeCheck(rows, trail, 'other')).toBeUndefined()
  expect(
    resumeCheck(
      rows.map((hit) => ({ ...hit, draftId: 'other' })),
      trail,
      p.id,
    ),
  ).toBeUndefined()
  expect(
    resumeCheck(
      rows,
      { ...trail, current: { blockId: d.blocks[0].id, category: '原文缺失', offset: 0 } },
      p.id,
    ),
  ).toBe(rows[2])
  p.submissions.push({ ...p.submissions[0], id: 'two', previousId: 'one' })
  expect(checkDestination(p, trail)).toBeUndefined()
})
