import { expect, test } from 'vitest'
import {
  createProject,
  currentDraft,
  newBlock,
  newDraft,
  type Submission,
  type Run,
} from '../../shared/model'
import { makeSnapshot } from '../writing/shared'
import { associate, matchRecords, recordsFor, reviewMaterials, reviewTarget } from './reviewEvidence'
import { absentFields, requestedFields } from './reviewConditions'
import { canResolve } from './reviewState'

function setup() {
  const p = createProject('返修')
  const draft = currentDraft(p)
  draft.blocks = [newBlock('对照组', true), newBlock('对照组准确率为 73%。'), newBlock(''), newBlock('引言')]
  draft.blocks[1].source = { paperId: 'pdf', page: 2, quote: '不外发的原文' }
  const other = newDraft('其他文稿')
  other.blocks[0].text = '对照组准确率 82%'
  p.drafts.unshift(other)
  p.draftId = other.id
  const record: Run = {
    id: 'r',
    name: '对照组',
    result: 'accuracy=73%',
    log: 'private-log',
    config: 'private-config',
    created: 0,
    seed: '0',
    reported: 'private-reported',
  }
  p.runs = [
    record,
    { ...record, id: 'planned', name: '对照组预试', status: '计划中', result: '预期结果 100%' },
    { ...record, id: 'failed', name: '对照组复跑', status: '失败', result: '中断前 6%' },
    { ...record, id: 'blank', name: '对照组 A', result: 'acc=N/A' },
  ]
  const s: Submission = {
    id: 's',
    draftId: draft.id,
    status: '返修',
    venue: '会议',
    deadline: '',
    snapshot: makeSnapshot(draft, p),
    comments: [
      { id: 'first', text: '请说明', reply: '他人回复', resolved: false },
      {
        id: 'second',
        text: '请补充对照组 accuracy 的样本量、随机种子、单位。',
        reply: '我的回复',
        resolved: false,
      },
    ],
  }
  p.submissions.push(s)
  const c = s.comments[1]
  p.review = { submissionId: s.id, commentId: c.id, query: '对照组' }
  return { p, draft, s, c, target: reviewTarget(p, s, c), ...recordsFor(p, s, c) }
}

test('只匹配当前项目实验和投稿文稿的真实正文，计划和失败记录不暴露期望值或残留观测', () => {
  const { runs, paragraphs, c } = setup()
  const ranked = matchRecords(runs, c.text, false)
  expect(ranked[0].row.id).toBe('r')
  expect(ranked[0].matches).toContain('对照组')
  expect(matchRecords(paragraphs, c.text, false).map((r) => r.row.title)).toEqual(['第 2 段'])
  expect(matchRecords(paragraphs, '未命中', true)).toHaveLength(2)
  expect(matchRecords(paragraphs, '未命中', false)).toEqual([])
  expect(matchRecords(runs, 'ACCURACY', false).map((r) => r.row.id)).toEqual(['r'])
  expect(runs.filter((r) => r.available).map((r) => r.id)).toEqual(['r'])
  expect(runs[0].missing).toEqual(['样本数'])
  expect(runs.slice(1).every((r) => !r.text)).toBe(true)
  const context = reviewMaterials(c, [...runs, paragraphs[0]])
  expect(context.map((m) => m.label)).toEqual(['审稿意见', '实验结果 · 对照组', '当前正文 · 第 2 段'])
  expect(JSON.stringify([context, runs, paragraphs])).not.toMatch(/private-|预期结果|中断前|不外发|82%/)
})

test('只报告意见涉及且记录缺少的条件；正样本数、种子零、结果内单位和独立单位均可识别', () => {
  const { p } = setup()
  const fields = requestedFields(
    'sample size, random seed, groups, units, dataset version, commit and GPU 以及分组、参数',
  )
  const r = p.runs[0]
  expect(absentFields(fields, r)).toEqual(['样本数', '分组条件', '数据版本', '代码版本', '运行环境'])
  expect(
    absentFields(fields, {
      ...r,
      sampleCount: 100,
      group: '实验组',
      dataVersion: '1',
      revision: 'rev2',
      environment: 'CPU',
    }),
  ).toEqual([])
  expect(absentFields(requestedFields('单位'), { ...r, result: '0.3' })).toEqual(['单位'])
  expect(absentFields(requestedFields('单位'), { ...r, result: '0.3', unit: 'ms' })).toEqual([])
  expect(absentFields(requestedFields('请说明背景。'), r)).toEqual([])
})

test('关联只修改指定意见，不改回复、原稿和送审版，已关联项在全文筛选中保留', () => {
  const { p, c, s, draft, target, runs, paragraphs } = setup()
  const before = structuredClone({ draft, copy: s.snapshot, other: s.comments[0], reply: c.reply })
  expect(associate(p, target, [runs[0], paragraphs[0]])).toBe(true)
  expect(c.blockId).toBe(draft.blocks[1].id)
  expect(c.runId).toBe('r')
  expect({ draft, copy: s.snapshot, other: s.comments[0], reply: c.reply }).toEqual(before)
  expect(associate(p, target, [runs[0]])).toBe(false)
  const linked = matchRecords(recordsFor(p, s, c).runs, 'no match', false)
  expect(linked.map((x) => x.row.id)).toEqual(['r'])
  expect(linked[0].row.linked).toBe(true)
  c.resolved = true
  p.review!.filter = 'resolved'
  expect(associate(p, reviewTarget(p, s, c), [paragraphs[1]])).toBe(true)
  expect(c.resolved).toBe(false)
  expect(c.reply).toBe(before.reply)
  expect(p.review!.filter).toBe('all')
  expect(p.review!.query).toBe('对照组')
})

test('未完成结果不能关联或结案，重复和失效选择不造成部分写入', () => {
  const { p, c, s, draft, target, runs, paragraphs } = setup()
  for (const row of runs.slice(1)) {
    expect(associate(p, target, [paragraphs[0], row])).toBe(false)
    expect(canResolve(p, s, { ...c, runId: row.id })).toBe(false)
  }
  expect(associate(p, target, [paragraphs[0], paragraphs[1]])).toBe(false)
  draft.blocks[1].text = '另一次修改'
  expect(associate(p, target, [runs[0], paragraphs[0]])).toBe(false)
  p.runs[0].result = '新值'
  expect(associate(p, target, [runs[0]])).toBe(false)
  expect(c.runId).toBeUndefined()
  expect(c.blockId).toBeUndefined()
})

test('切项目、切意见、已归档及回复发生变化均拒绝写入', () => {
  const { p, c, s, target, runs } = setup()
  expect(associate(p, { ...target, projectId: 'other' }, [runs[0]])).toBe(false)
  p.review!.commentId = 'first'
  expect(associate(p, target, [runs[0]])).toBe(false)
  p.review!.commentId = c.id
  p.submissions.push({ ...s, id: 'next', previousId: s.id, comments: [] })
  expect(associate(p, target, [runs[0]])).toBe(false)
  p.submissions.pop()
  c.reply = '另一次回复'
  expect(associate(p, target, [runs[0]])).toBe(false)
  expect(c.runId).toBeUndefined()
})
