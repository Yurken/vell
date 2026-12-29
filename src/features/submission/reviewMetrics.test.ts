import { expect, it } from 'vitest'
import { emptyWorkspace, type Project, type Run, type Submission } from '../../shared/model'
import { decodeManifest, manifest } from '../backup/shared'
import { captureMetric } from '../experiments/metricEvidence'
import { summarize, type SummaryOptions } from '../experiments/metricSummary'
import { validMetricSummary } from '../experiments/metricValidation'
import { archiveReviewEvidence, captureEvidence, refreshReviews, responseLetter } from './reviewState'
import { advance, replyRequest } from './revisions'
import { saveSubmittedCopy } from './shared'

function fixture() {
  const w = emptyWorkspace()
  const p = w.projects[0]
  const d = p.drafts[0]
  const b = d.blocks[0]
  p.runs = ['a', 'b', 'c'].map((id, i) => ({
    id,
    name: '内部实验' + id,
    created: i,
    group: '同组',
    sampleCount: 12,
    unit: '%',
    config: 'seed=17;path=/private/path',
    log: '日志',
    result: 'F1=' + (i ? 100 : 50) + ';loss=3',
  }))
  const options: SummaryOptions = {
    metric: 'F1',
    rule: '按样本数加权平均',
    unit: '%',
    groupBy: 'group',
    excluded: new Set(['c']),
  }
  const report = captureMetric(summarize(p.runs, options)[0], options)!
  expect(report.value).toBe(75)
  b.text = '测量结果见图。'
  b.runIds = ['a', 'b']
  b.metricSummary = report
  const s: Submission = {
    id: 'issue',
    draftId: d.id,
    status: '返修',
    deadline: '',
    venue: '期刊',
    comments: [{ id: 'c1', text: '请核实。', reply: '已补充。', resolved: true, blockId: b.id }],
  }
  p.submissions = [s]
  p.review = { submissionId: s.id, commentId: 'c1', filter: 'resolved' }
  return { w, p, d, b, report, s, c: s.comments[0] }
}

it('正文和引用编号未动时，总值或明细变化均重开并保留原依据', () => {
  for (const sameTotal of [false, true]) {
    const { p, c, report } = fixture()
    const previous = structuredClone(p)
    report.rows[0].reading!.value = sameTotal ? 100 : 25
    report.rows[1].reading!.value = sameTotal ? 50 : 100
    report.value = sameTotal ? 75 : 62.5
    expect(validMetricSummary(report)).toBe(true)
    refreshReviews(previous, p)
    expect(c).toMatchObject({ resolved: false, reply: '已补充。', recheck: '关联段落的指标汇总已变更' })
    expect(c.reviewed?.metricSummary?.rows[0].reading?.value).toBe(50)
    expect(p.review?.filter).toBe('all')
    previous.drafts[0].blocks[0].metricSummary!.rows[0].reading!.value = 9
    expect(c.reviewed?.metricSummary?.rows[0].reading?.value).toBe(50)
  }
})

it('即使段落对象未变，纳入项的测量、状态、用到的分组与种子变化或移除均重开', () => {
  const changes: Partial<Run>[] = [
    { result: 'F1=51' },
    { result: 'loss=3' },
    { status: '失败' },
    { status: '计划中' },
    { group: '新组' },
    { config: 'seed=27' },
    { sampleCount: 13 },
    { unit: 'ms' },
    { reported: '论文原值' },
    { interpretation: '样本偏少' },
  ]
  for (const change of [...changes, undefined]) {
    const { p, c, report } = fixture()
    const previous = { ...p, submissions: structuredClone(p.submissions) }
    p.runs = change ? [{ ...p.runs[0], ...change }, ...p.runs.slice(1)] : p.runs.slice(1)
    refreshReviews(previous, p)
    expect(c).toMatchObject({ resolved: false, recheck: '汇总纳入的实验已变更', reply: '已补充。' })
    expect(c.reviewed?.metricSummary).toEqual(report)
  }
})

it('无关指标、日志、无关配置和被排除的实验变动不影响意见，已核对过的偏差不反复重开', () => {
  const { p, c } = fixture()
  p.runs[0].result = 'F1=49'
  const previous = structuredClone(p)
  Object.assign(p.runs[0], { result: 'loss=4; F1=49.0%', log: '新日志', config: 'seed=17;path=/new' })
  p.runs[1].revision = 'new'
  p.runs[2].status = '失败'
  refreshReviews(previous, p)
  p.runs.pop()
  refreshReviews(previous, p)
  expect(c.resolved).toBe(true)
  expect(c.reviewed).toBeUndefined()
  p.runs[0].result = 'F1=48'
  refreshReviews(previous, p)
  expect(c.resolved).toBe(false)
})

it('没有关联汇总的已处理意见不索引实验表', () => {
  const { p, b } = fixture()
  delete b.metricSummary
  const previous = structuredClone(p)
  const inaccessible = (runs: Project['runs']) =>
    new Proxy(runs, {
      get() {
        throw new Error('不应读取无关实验表')
      },
    })
  previous.runs = inaccessible(previous.runs)
  p.runs = inaccessible(p.runs)
  expect(() => refreshReviews(previous, p)).not.toThrow()
})

it('换轮时分别保留已处理和待复核的依据，归档后不受工作稿和实测变化影响', () => {
  const { p, d, s, c, report } = fixture()
  saveSubmittedCopy(s, d, p)
  const pending = { ...c, id: 'c2', resolved: false, reviewed: captureEvidence(p, s, c) }
  s.comments.push(pending)
  report.rows[0].seed = '25'
  expect(advance(p, s.id, { transfer: false, venue: '期刊', deadline: '', carry: true })).toBe(true)
  const next = p.submissions[0]
  expect(next.comments).toHaveLength(1)
  expect(next.comments[0].reviewed?.metricSummary?.rows[0].seed).toBe('17')
  expect(pending.reviewed.metricSummary?.rows[0].seed).toBe('25')
  const previous = structuredClone(p)
  report.rows[0].seed = '31'
  p.runs = []
  refreshReviews(previous, p)
  expect(c.resolved).toBe(true)
  expect(c.reviewed?.metricSummary?.rows[0].seed).toBe('25')
  const letter = responseLetter(s, true, p)
  expect(letter).toContain('测量结果见图。')
  expect(letter).not.toMatch(/内部实验|F1|75|25|private/)
  expect(JSON.stringify(replyRequest(p, s, c))).not.toMatch(/内部实验|F1|metricSummary|private/)
})

it('仅冻结可复算且纳入编号一致的字段，支持代理对象且不保存未知扩展', () => {
  const { p, s, c, b, report } = fixture()
  Object.assign(report.rows[0].reading!, { log: '内部日志' })
  Object.assign(report, { config: '/private' })
  b.metricSummary = new Proxy(report, {})
  const saved = captureEvidence(p, s, c)
  expect(validMetricSummary(saved.metricSummary)).toBe(true)
  expect(JSON.stringify(saved)).not.toMatch(/内部日志|private/)
  b.runIds!.reverse()
  expect(captureEvidence(p, s, c).metricSummary).toBeUndefined()
})

it('备份独立复算核对记录，不依赖现有实验，旧版缺省字段可恢复', () => {
  const { w, p, s, c } = fixture()
  archiveReviewEvidence(p, s)
  p.runs = []
  const restore = () => decodeManifest(manifest(w)).projects[0].submissions[0].comments[0]
  expect(restore().reviewed).toEqual(c.reviewed)
  const saved = c.reviewed!.metricSummary!
  for (const mutate of [
    () => {
      saved.value = 78
    },
    () => {
      saved.rows[0].sampleCount = 0
    },
    () => {
      saved.rows[1].id = 'a'
    },
    () => {
      saved.rows[1].reading!.unit = 'ms'
    },
    () => {
      saved.rows[2].interpretation = '排除记录的解释'
    },
  ]) {
    const original = structuredClone(saved)
    mutate()
    expect(() => restore()).toThrow()
    Object.assign(saved, original)
  }
  delete c.reviewed!.metricSummary
  expect(restore().reviewed).toEqual({ paragraph: '测量结果见图。' })
})
