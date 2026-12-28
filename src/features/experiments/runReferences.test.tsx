import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createProject, newDraft, type Submission } from '../../shared/model'
import { RunUses } from './RunUses'
import { runUses } from './runReferences'
import { linkedRun } from './shared'

function data() {
  const p = createProject('测试')
  const d = p.drafts[0]
  const r = { id: 'x', name: '复现', result: 'F1=0.8', config: '', log: '原始日志', created: 0 }
  const sub: Submission = {
    id: 's1',
    venue: '研究季刊',
    round: 2,
    draftId: d.id,
    deadline: '',
    status: '返修',
    comments: [
      { id: 'a', text: '无关回复', reply: '', resolved: false },
      { id: 'b', text: '补充实验', reply: '待核对', resolved: false, runId: r.id },
    ],
  }
  p.runs = [r, { ...r, id: 'same-name', result: 'F1=0.6' }]
  p.submissions.push(sub)
  return { p, d, r, sub }
}

describe('实验使用位置', () => {
  it('按项目内明确标识定位，段落重复引用只列一次，重用段落 ID 的副本单独计入', () => {
    const { p, d, r } = data()
    d.blocks = [
      { id: 'a', text: '复现 F1=0.8' },
      { id: 'b', text: '汇总', runId: r.id, runIds: ['same-name', r.id, r.id] },
      { id: 'c', text: '另一条', runId: 'same-name' },
    ]
    const copy = newDraft('副本')
    copy.blocks = [{ id: 'b', text: '另写', runId: r.id }]
    p.drafts.push(copy)
    const uses = runUses(p, r.id)
    expect(uses).toHaveLength(3)
    expect(new Set(uses.map((row) => row.key)).size).toBe(3)
    expect(uses[0]).toMatchObject({
      context: '汇总来源 · 2 条',
      hit: { draftId: d.id, passage: { blockId: 'b', offset: 0, length: 0 }, fromRunId: r.id },
    })
    expect(uses[1].hit.draftId).toBe(copy.id)
    expect(uses[2].hit.review).toEqual({ submissionId: 's1', commentId: 'b' })
    expect(runUses(p, 'same-name').map((row) => row.hit.title)).toEqual(['汇总', '另一条'])
    p.runs.shift()
    expect(runUses(p, r.id)).toEqual([])
    expect(linkedRun(p, r.id)).toBe(true)
  })

  it('恢复稿、送审稿和归档意见各自保留当时值，不读取其他轮次、日志和私有回复', () => {
    const { p, d, r, sub } = data()
    const prior = { id: r.id, name: r.name, result: 'F1=0.3' }
    d.blocks = [{ id: 'b', text: '恢复稿', runIds: [r.id] }]
    d.frozenRuns = [prior]
    sub.snapshot = {
      id: 'v',
      created: 0,
      title: '送审',
      blocks: [{ id: 'b', text: '送审正文', runIds: [r.id] }],
      runs: [{ ...prior, result: 'F1=0.5' }],
    }
    sub.comments[1].reviewed = { run: { name: r.name, result: 'F1=0.7' } }
    p.submissions.unshift({ ...sub, id: 's2', previousId: sub.id, snapshot: undefined, comments: [] })
    const before = structuredClone(p)
    const rows = runUses(p, r.id)
    expect(rows.map((row) => row.saved?.run?.result)).toEqual(['F1=0.3', 'F1=0.5', 'F1=0.7'])
    expect(rows[1].hit).toMatchObject({
      submitted: true,
      submittedBlockId: 'b',
      review: { submissionId: sub.id },
    })
    const html = renderToStaticMarkup(<RunUses project={p} run={r} pick={() => {}} close={() => {}} />)
    expect(html).toContain('版本中 · F1=0.3')
    expect(html).toContain('送审时 · F1=0.5')
    expect(html).toContain('归档时 · F1=0.7')
    expect(html).toContain('当前 · F1=0.8')
    expect(html).not.toMatch(/原始日志|无关回复|待核对/)
    expect(p).toEqual(before)
  })

  it('未保存结果的旧送审稿不借用现值，重开的意见仍能比较上次核对的值', () => {
    const { p, r, sub } = data()
    sub.snapshot = { id: 'v', created: 0, title: '送审', blocks: [{ id: 'a', text: '原稿', runId: r.id }] }
    sub.comments[1].reviewed = { run: { name: '初版', result: '0' } }
    sub.comments[1].recheck = '关联实验已变更'
    const rows = runUses(p, r.id)
    expect(rows[0].saved?.run).toBeUndefined()
    expect(rows[1].context).toBe('待复核')
    const html = renderToStaticMarkup(<RunUses project={p} run={r} pick={() => {}} close={() => {}} />)
    expect(html).toContain('送审时未保存实验结果')
    expect(html).toContain('上次核对时 · 初版 · 0')
  })

  it('历史稿件只锁定实验，不能把历史段落定位为同 ID 的当前段落', () => {
    const { p, d, r, sub } = data()
    sub.comments = []
    d.versions = [{ id: 'v', created: 0, title: d.title, blocks: [{ ...d.blocks[0], runId: r.id }] }]
    expect(linkedRun(p, r.id)).toBe(true)
    expect(runUses(p, r.id)).toEqual([])
  })
})
