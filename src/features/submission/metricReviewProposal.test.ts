import { expect, test } from 'vitest'
import { createProject, currentDraft, newBlock, type Submission } from '../../shared/model'
import { captureMetric, metricText } from '../experiments/metricEvidence'
import { summarize, type SummaryOptions } from '../experiments/metricSummary'
import { metricContext, metricProposal, confirmMetric, type MetricChoice } from './metricReviewProposal'
import { reviewTarget } from './reviewSelection'
import { saveSubmittedCopy } from './shared'

const choice: MetricChoice = { version: 'live', calculation: true, samples: false }
function fixture() {
  const p = createProject('汇总复核')
  const draft = currentDraft(p)
  p.runs = [70, 90, 77].map((value, i) => ({
    id: 'r' + i,
    created: i,
    name: '记录' + i,
    group: '内部组名',
    sampleCount: i ? 30 : 10,
    result: 'accuracy=' + value + '%',
    config: 'private',
    log: 'private',
    seed: 'private-seed',
  }))
  const options: SummaryOptions = {
    metric: 'accuracy',
    unit: '%',
    groupBy: 'group',
    rule: '按样本数加权平均',
    excluded: new Set(['r2']),
  }
  const report = captureMetric(summarize(p.runs, options)[0], options)!
  const b = newBlock(metricText(report))
  b.metricSummary = report
  b.runIds = ['r0', 'r1']
  draft.blocks = [b, newBlock('此前关联段落。')]
  const s: Submission = {
    id: 'entry',
    venue: '研究',
    status: '返修',
    draftId: draft.id,
    deadline: '',
    comments: [
      {
        id: 'c',
        text: '说明口径',
        resolved: true,
        reply: '手稿。',
        runId: 'r1',
        blockId: draft.blocks[1].id,
      },
    ],
  }
  p.submissions.push(s)
  expect(saveSubmittedCopy(s, draft, p)).toBe(true)
  const c = s.comments[0]
  p.review = { submissionId: s.id, commentId: c.id, filter: 'resolved', query: '说明' }
  const selection = { blockId: b.id, target: reviewTarget(p, s, c) }
  const preview = () => metricProposal(metricContext(p, selection)!, choice)!
  return { p, s, c, b, report, selection, preview }
}

test('只用确定的来源版本。送审稿与当前稿采用不同规则时，先核对差异，再更新段落与回复', () => {
  const { p, c, b, report, selection } = fixture()
  report.rule = '算术平均'
  report.value = 80
  b.text = metricText(report)
  const context = metricContext(p, selection)!
  const live = metricProposal(context, choice)!
  const sentChoice: MetricChoice = { ...choice, version: 'sent' }
  const sent = metricProposal(context, sentChoice)!
  expect(live.issues).toContain('送审稿与当前文稿的汇总依据不同')
  expect(live.addition).toContain('80%')
  expect(sent.addition).toContain('85%')
  expect(sent.addition).not.toMatch(/80%|77%|记录|内部|private/)
  expect(confirmMetric(p, selection, sentChoice, sent.key)).toBe(false)
  expect(confirmMetric(p, selection, sentChoice, live.key, true)).toBe(false)
  expect(c.reply).toBe('手稿。')
  expect(confirmMetric(p, selection, sentChoice, sent.key, true)).toBe(true)
  expect(c).toMatchObject({ reply: sent.reply, resolved: false, blockId: b.id, runId: 'r1' })
  expect(p.review).toMatchObject({ commentId: 'c', filter: 'all', query: '说明' })
  expect(b.text).toContain('80%')
})

test('缺失实测时只引用已存汇总，必须核对；同一实验的实时值再次变化后重新预览', () => {
  const { p, selection, preview } = fixture()
  const run = p.runs.shift()!
  const missing = preview()
  expect(missing.issues).toContain('部分纳入的实验记录已移除')
  expect(confirmMetric(p, selection, choice, missing.key)).toBe(false)
  run.result = 'accuracy=99%'
  p.runs.unshift(run)
  expect(confirmMetric(p, selection, choice, missing.key, true)).toBe(false)
  const changed = preview()
  expect(changed.issues).toContain('纳入的实验记录已变化')
  run.result = 'accuracy=88%'
  expect(confirmMetric(p, selection, choice, changed.key, true)).toBe(false)
  const fresh = preview()
  expect(fresh.reply).toContain('85%')
  expect(confirmMetric(p, selection, choice, fresh.key, true)).toBe(true)
})

test('换稿、意见变化、明细篡改、段落移除、重复来源、跨项目与归档均拒绝旧汇总', () => {
  type Case = ReturnType<typeof fixture>
  const edits: ((f: Case) => void)[] = [
    ({ p }) => {
      p.id = 'other'
    },
    ({ s }) => {
      s.draftId = 'other'
    },
    ({ s, p }) => {
      p.submissions.push({ ...s, id: 'next', previousId: s.id })
    },
    ({ p }) => {
      currentDraft(p).blocks.shift()
    },
    ({ p }) => {
      p.runs.push({ ...p.runs[0] })
    },
    ({ c }) => {
      c.reply = '更新的手稿'
    },
    ({ report }) => {
      report.rows[0].sampleCount = 40
    },
    ({ p }) => {
      p.review!.commentId = 'other'
    },
  ]
  for (const change of edits) {
    const f = fixture()
    const saved = f.preview()
    change(f)
    const before = structuredClone(f.p)
    expect(confirmMetric(f.p, f.selection, choice, saved.key, true)).toBe(false)
    expect(f.p).toEqual(before)
  }
})

test('确认只提交同一组选项和预览，保留回复；排除项实时变化不影响核对', () => {
  const { p, selection, preview, c } = fixture()
  const saved = preview()
  expect(saved.issues).toEqual([])
  expect(confirmMetric(p, selection, { ...choice, samples: true }, saved.key, true)).toBe(false)
  p.runs[2].result = '30%'
  expect(confirmMetric(p, selection, choice, saved.key)).toBe(true)
  expect(c.reply).toBe('手稿。\n\n' + saved.addition)
})
