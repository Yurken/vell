import { describe, it, expect } from 'vitest'
import { emptyWorkspace, type Project } from '../../shared/model'
import { advance, replyRequest } from '../submission/revisions'
import { bringReview, findReviews, reviewHistory } from '../submission/reviewHistory'
import { saveSubmittedCopy } from '../submission/shared'
import { convertLegacy, type Legacy } from './legacy'
import { copies, decodeManifest, manifest } from './shared'

function fixture(rows: Legacy['rows'] = {}) {
  const data: Legacy['rows'] = {
    submissions: [
      { id: 'a', title: '稿一', venue_name: '初刊', status: 'submitted' },
      { id: 'b', title: '稿二', venue_name: '次刊', status: 'writing' },
    ],
    paper_versions: [{ id: 'draft', submission_id: 'a', content: '稿件正文', label: '修订稿' }],
    review_rounds: [
      { id: 'one', submission_id: 'a', round: '1', verdict: 'major_revision', received_at: '2024-04-01' },
      { id: 'other', submission_id: 'b', round: '1', verdict: 'reject' },
      { id: 'empty', submission_id: 'a', round: '12', verdict: 'accept' },
    ],
    review_comments: [
      { id: 'other', submission_id: 'b', round: '1', content: '另一篇意见' },
      {
        id: 'first',
        submission_id: 'a',
        round: '1',
        reviewer: 'R1',
        content: '补充对照',
        response: '已见旧稿附录',
        resolved: '1',
      },
      {
        id: 'last',
        submission_id: 'a',
        round: '2',
        reviewer: 'R2',
        content: '报告方差',
        response: '',
        resolved: '0',
      },
    ],
    ...rows,
  }
  return convertLegacy({
    edition: 'com.xiaoyan.desktop',
    token: 'synthetic',
    bytes: 100,
    rows: data,
    counts: Object.fromEntries(Object.entries(data).map(([key, items]) => [key, items.length])),
  })
}
function backup(p: Project) {
  return manifest({ ...emptyWorkspace(), projects: [p], active: p.id })
}

describe('试迁移历史审稿', () => {
  it('按投稿和轮次分开保留，不补造送审记录、正式结论或不存在的轮次', () => {
    const { project, mapped, issues } = fixture()
    const [a, b] = project.submissions
    expect(mapped).toBe(9)
    expect(issues.join('')).toContain('未区分模拟审稿与正式审稿')
    expect(a.status).toBe('已投稿')
    expect(b.status).toBe('准备中')
    expect(a.previousId).toBeUndefined()
    expect(a.snapshot).toBeUndefined()
    expect(a.round).toBeUndefined()
    expect(a.comments).toEqual([])
    expect(b.comments).toEqual([])
    expect(a.historicalReviews!.map((r) => r.number)).toEqual([12, 2, 1])
    const [empty, second, first] = a.historicalReviews!
    expect(empty.comments).toEqual([])
    expect(empty.decisions[0].verdict).toBe('accept')
    expect(second.decisions).toEqual([])
    expect(first.decisions).toMatchObject([{ verdict: 'major_revision', receivedAt: '2024-04-01' }])
    expect(first.comments).toMatchObject([
      { reviewer: 'R1', text: '补充对照', reply: '已见旧稿附录', resolved: true },
    ])
    expect(b.historicalReviews![0].comments[0].text).toBe('另一篇意见')
    expect(project.drafts[0].versions[0].title).toBe('修订稿')
    expect(findReviews(a.historicalReviews!, '旧稿附录')).toEqual([first])
    expect(findReviews(a.historicalReviews!, 'r2')).toEqual([second])
    expect(findReviews(a.historicalReviews!, '另一篇')).toEqual([])
  })
  it('同一轮多条结论逐条保留，错误轮次单列，缺少投稿不计入导入量', () => {
    const { project, mapped, issues } = fixture({
      review_rounds: [
        { id: 'd1', submission_id: 'a', round: '2', verdict: 'pending' },
        { id: 'd2', submission_id: 'a', round: '02', verdict: '旧版自定义' },
        { id: 'bad', submission_id: 'a', round: '0', verdict: 'reject' },
        { id: 'orphan', submission_id: 'missing', round: '1', verdict: 'reject' },
      ],
      review_comments: [
        { id: 'unassigned', submission_id: 'a', content: '无编号' },
        { id: 'invalid', submission_id: 'a', round: '9007199254740992', content: '超出范围' },
        { id: 'decimal', submission_id: 'a', round: '1.5', content: '旧编号' },
        { id: 'missing', submission_id: 'missing', round: '1' },
      ],
    })
    expect(mapped).toBe(9)
    const [a] = project.submissions
    expect(a.comments).toEqual([])
    const [round, unknown] = a.historicalReviews!
    expect(round.decisions.map((v) => v.verdict)).toEqual(['pending', '旧版自定义'])
    expect(unknown.number).toBeUndefined()
    expect(unknown.comments.map((v) => v.rawRound)).toEqual([undefined, '9007199254740992', '1.5'])
    expect(unknown.decisions[0].rawRound).toBe('0')
    expect(issues.join('')).toMatch(/4 条审稿记录缺少有效轮次.*1 个轮次有多条审稿结论.*2 条历史版本/)
    expect(decodeManifest(backup(project)).projects[0].submissions[0].historicalReviews).toEqual(
      a.historicalReviews,
    )
  })
  it('无轮次表仍识别带轮次的意见，完全未标记的投稿沿用旧格式并在预览提示', () => {
    const { project, issues } = fixture({
      review_rounds: [],
      review_comments: [
        { id: 'c', submission_id: 'a', round: '3', content: '三轮意见' },
        { id: 'u', submission_id: 'a', content: '未标意见' },
        { id: 'v', submission_id: 'b', content: '原意见', response: '原回复', resolved: '1' },
      ],
    })
    expect(project.submissions[0].historicalReviews!.map((r) => r.number)).toEqual([3, undefined])
    expect(project.submissions[0].comments).toEqual([])
    expect(project.submissions[1].historicalReviews).toBeUndefined()
    expect(project.submissions[1].comments).toMatchObject([
      { text: '原意见', reply: '原回复', resolved: true },
    ])
    expect(issues.join('')).toContain('没有轮次信息')
  })
  it('只带入选中的原文，重复操作定位已有副本，恢复后仍可回查且不覆盖新回复', () => {
    const { project: p } = fixture()
    const [a, b] = p.submissions
    const before = structuredClone(a.historicalReviews)
    const comment = a.historicalReviews![2].comments[0]
    expect(bringReview(p, b.id, comment.id)).toBe(false)
    expect(bringReview(p, a.id, comment.id)).toBe(true)
    const active = a.comments[0]
    expect(active).toMatchObject({
      text: '补充对照',
      reply: '',
      resolved: false,
      historicalCommentId: comment.id,
    })
    expect(active.id).not.toEqual(comment.id)
    expect(JSON.stringify(replyRequest(p, a, active))).not.toMatch(/旧稿附录|报告方差|另一篇意见/)
    active.reply = '新回复'
    active.text = '当前表述'
    p.review = { submissionId: a.id, query: '筛除', filter: 'resolved' }
    expect(bringReview(p, a.id, comment.id)).toBe(true)
    expect(p.review).toEqual({ submissionId: a.id, commentId: active.id })
    expect(a.comments).toHaveLength(1)
    const archive = decodeManifest(backup(p))
    const restored = copies(emptyWorkspace(), archive).projects[0]
    expect(bringReview(restored, a.id, comment.id)).toBe(true)
    expect(restored.submissions[0].comments).toEqual([active])
    expect(restored.submissions[0].historicalReviews).toEqual(before)
    expect(a.historicalReviews).toEqual(before)
  })
  it('再次导入同一旧库仍为独立项目，原意见标识稳定，本轮回复不跨项目复用', () => {
    const first = fixture().project
    const other = fixture().project
    const original = first.submissions[0]
    const id = original.historicalReviews![2].comments[0].id
    expect(bringReview(first, original.id, id)).toBe(true)
    original.comments[0].reply = '仅第一个项目的回复'
    const base = { ...emptyWorkspace(), active: first.id, projects: [first] }
    const second = copies(base, { projects: [other], active: other.id }).projects[0]
    expect(second.id).not.toBe(first.id)
    expect(second.submissions[0].historicalReviews).toEqual(original.historicalReviews)
    expect(second.submissions[0].comments).toHaveLength(0)
    expect(bringReview(second, original.id, id)).toBe(true)
    expect(second.submissions[0].comments[0].reply).toBe('')
    expect(original.comments[0].reply).toBe('仅第一个项目的回复')
  })
  it('返修带入的副本继续指向原意见，旧轮只读，转投不继承也不跨稿件猜测', () => {
    const { project: p } = fixture()
    const [a] = p.submissions
    const source = a.historicalReviews![2].comments[0]
    const other = a.historicalReviews![1].comments[0]
    expect(bringReview(p, a.id, source.id)).toBe(true)
    expect(saveSubmittedCopy(a, p.drafts[0], p)).toBe(true)
    expect(advance(p, a.id, { transfer: false, venue: '初刊', deadline: '', carry: true })).toBe(true)
    const revised = p.submissions[0]
    expect(reviewHistory(p, revised)).toBe(a.historicalReviews)
    expect(bringReview(p, a.id, other.id)).toBe(false)
    expect(bringReview(p, revised.id, source.id)).toBe(true)
    expect(revised.comments).toHaveLength(1)
    expect(bringReview(p, revised.id, other.id)).toBe(true)
    expect(revised.comments).toHaveLength(2)
    expect(a.comments).toHaveLength(1)
    expect(saveSubmittedCopy(revised, p.drafts[0], p)).toBe(true)
    expect(advance(p, revised.id, { transfer: true, venue: '新刊', deadline: '', carry: false })).toBe(true)
    const transferred = p.submissions[0]
    expect(reviewHistory(p, transferred)).toBeUndefined()
    expect(bringReview(p, transferred.id, source.id)).toBe(false)
    expect(transferred.comments).toEqual([])
  })
  it('备份拒绝重复轮次、重复意见、非法编号和错误的解决状态', () => {
    const { project } = fixture()
    const archive = decodeManifest(backup(project))
    for (const error of ['round', 'duplicate', 'invalid', 'resolved']) {
      const copy = structuredClone(archive)
      const list = copy.projects[0].submissions[0].historicalReviews!
      if (error === 'round') list[0].number = 2
      if (error === 'invalid') list[0].number = 0
      if (error === 'duplicate') list[1].comments.push(list[2].comments[0])
      if (error === 'resolved') Object.assign(list[2].comments[0], { resolved: 1 })
      expect(() => decodeManifest(JSON.stringify(copy))).toThrow()
    }
  })
})
