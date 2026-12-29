import { expect, test } from 'vitest'
import { currentDraft, createProject, newDraft, type Run } from '../../shared/model'
import { runUses } from '../experiments/runReferences'
import { linkedRun } from '../experiments/shared'
import { archivedChecks, checks } from '../submission/materials'
import { createPaper } from '../workspace/shared'
import { replaceCitations } from './citationEdit'
import { reviewRows } from './reviewFindings'
import { resolveRunLinks, runChoice } from './runCitations'
import { applyInsert, asMarkdown, makeSnapshot, type Insert } from './shared'

function setup() {
  const p = createProject('核对实验')
  const d = currentDraft(p)
  const b = d.blocks[0]
  b.text = '复测结果为 82%。'
  p.runs = ['a', 'b'].map(
    (id, i): Run => ({
      id,
      name: '复测',
      result: i ? '82%' : '75%',
      created: i + 1,
      config: 'PRIVATE 参数',
      log: 'PRIVATE 日志',
    }),
  )
  const [a, z] = p.runs
  const item: Insert = {
    projectId: p.id,
    draftId: d.id,
    run: structuredClone(z),
    text: z.result,
    attachTo: structuredClone(b),
  }
  return { p, d, b, a, z, item }
}

test('跨稿件只补实验出处，目标与原位置明确，不改正文或切换活动文稿', () => {
  const { p, d, b, z, item } = setup()
  const other = newDraft('另一稿')
  p.drafts.push(other)
  p.draftId = other.id
  const original = structuredClone(b)
  d.lastInsert = { id: b.id, text: b.text, after: 'earlier' }
  expect(checks(p, d)[1].items[0].category).toBe('数字未关联来源')
  expect(applyInsert(p, item, b.id)).toBe(true)
  expect(p.draftId).toBe(other.id)
  expect(d.blocks).toEqual([{ ...original, runId: z.id }])
  expect(d.lastInsert).toBeUndefined()
  expect(d.lastRewrite).toEqual({ before: original, after: b })
  expect(checks(p, d)[1].items).toEqual([])
  expect(runUses(p, z.id)[0].hit).toMatchObject({ tab: 'write', draftId: d.id, passage: { blockId: b.id } })
  expect(linkedRun(p, z.id)).toBe(true)
  expect(applyInsert(p, { ...item, attachTo: structuredClone(b) }, b.id)).toBe(false)
  expect(other.blocks[0].text).toBe('')
  expect(JSON.stringify(d)).not.toMatch(/PRIVATE/)
})

test('文献与多条实验一次提交；保留网页、笔记和旧送审稿，移除后仅当前文稿重新校验', () => {
  const { p, d, b, a, z } = setup()
  p.papers.push(createPaper('pdf', '原件.pdf', 50))
  b.web = {
    id: 'web',
    title: '网页',
    authors: '',
    year: '',
    doi: '',
    url: 'https://example.org',
    accessed: '2026-01-01',
    quote: '实测',
  }
  b.noteId = 'note'
  const source = { paperId: 'pdf', page: 2, quote: '待对照' }
  const baseline = structuredClone(b)
  expect(replaceCitations(p, d, baseline, [source], { add: p.runs.map(runChoice), remove: [] })).toBe(true)
  expect(d.lastRewrite).toEqual({ before: baseline, after: b })
  expect(b.runIds).toEqual([a.id, z.id])
  expect(reviewRows(p, d)[0].missing).toEqual([])
  const saved = makeSnapshot(d, p)
  d.versions.push(saved)
  const md = asMarkdown(p, d)
  expect(replaceCitations(p, d, structuredClone(b), [source], { add: [], remove: [z.id] })).toBe(true)
  expect(b.runId).toBe(a.id)
  expect(b.runIds).toBeUndefined()
  expect(reviewRows(p, d)[0].missing).toEqual(['82%'])
  expect(replaceCitations(p, d, structuredClone(b), [source], { add: [], remove: [a.id] })).toBe(true)
  expect(b).toEqual({ ...baseline, extraSources: [source] })
  expect(asMarkdown(p, d)).toEqual(md)
  expect(saved.blocks[0].runIds).toEqual(['a', 'b'])
  expect(saved.runs?.map((r) => r.result)).toEqual(['75%', '82%'])
  expect(archivedChecks(saved)[1].items).toEqual([])
  expect(linkedRun(p, z.id)).toBe(true)
})

test('单独添加实验时保留旧稿重复或缺失的 PDF 锚点，未改动的来源仍可随后单独整理', () => {
  const { p, d, b, z } = setup()
  const quote = { paperId: 'legacy', page: 6, quote: '历史摘录' }
  const sources = [quote, quote]
  b.extraSources = sources
  expect(replaceCitations(p, d, b, sources, { add: [runChoice(z)], remove: [] })).toBe(true)
  expect(b.extraSources).toBe(sources)
  expect(replaceCitations(p, d, b, [quote])).toBe(true)
  expect(b.runId).toBe(z.id)
})

test('指标汇总不能手改纳入记录，图片所属不可移除，仍可单独维护附加记录', () => {
  const { p, d, b, a, z } = setup()
  b.metricSummary = {
    metric: 'acc',
    group: '对照',
    groupBy: 'group',
    rule: '算术平均',
    unit: '%',
    value: 75,
    rows: [{ id: 'a', name: a.name, seed: '', reason: '', reading: { value: 75, unit: '%' } }],
  }
  b.runIds = ['a']
  const snapshot = structuredClone(b)
  expect(replaceCitations(p, d, b, [], { add: [runChoice(z)], remove: ['a'] })).toBe(false)
  expect(b).toEqual(snapshot)
  delete b.metricSummary
  delete b.runIds
  b.runId = a.id
  b.image = { id: 'pic', kind: 'png', size: 5, name: '图' }
  b.figure = true
  const image = structuredClone(b)
  expect(replaceCitations(p, d, b, [], { add: [runChoice(z)], remove: ['a'] })).toBe(false)
  expect(replaceCitations(p, d, b, [], { add: [runChoice(z)], remove: [] })).toBe(true)
  expect(b).toEqual({ ...image, runIds: ['b'] })
  expect(replaceCitations(p, d, b, [], { add: [], remove: ['b'] })).toBe(true)
  expect(b).toEqual(image)
})

type Setup = ReturnType<typeof setup>
const invalid: [string, (f: Setup) => void][] = [
  [
    '跨项目',
    ({ item }) => {
      item.projectId = 'other'
    },
  ],
  [
    '移除目标文稿',
    ({ item }) => {
      item.draftId = 'other'
    },
  ],
  [
    '段落被修改',
    ({ b }) => {
      b.text += '变化'
    },
  ],
  [
    '段落新增另一来源',
    ({ b }) => {
      b.runId = 'a'
    },
  ],
  [
    '实验结果变化',
    ({ z }) => {
      z.result = '90%'
    },
  ],
  [
    '实验条件变化',
    ({ z }) => {
      z.seed = '2'
    },
  ],
  [
    '结果作废',
    ({ z }) => {
      z.status = '失败'
    },
  ],
  [
    '计划未执行',
    ({ z }) => {
      z.status = '计划中'
    },
  ],
  [
    '实验删除',
    ({ p }) => {
      p.runs.pop()
    },
  ],
  [
    '冻结结果与当前不同',
    ({ d, z }) => {
      d.frozenRuns = [{ id: z.id, name: z.name, result: '33%' }]
    },
  ],
  [
    '混入图片',
    ({ item }) => {
      item.image = { id: 'pic', name: '图', kind: 'png', size: 5 }
    },
  ],
]
test.each(invalid)('%s，确认不写入任何变化', (_, change) => {
  const model = setup()
  change(model)
  const { p, item, b } = model
  const before = structuredClone(p)
  expect(applyInsert(p, item, b.id)).toBe(false)
  expect(p).toEqual(before)
})

test('选择失败或重复记录、失效引用时，整批变更都不写入', () => {
  const { p, d, b, a, z } = setup()
  const edit = { add: [runChoice(a), runChoice(z)], remove: [] }
  z.result = '其他结果'
  p.papers.push(createPaper('pdf', '文献.pdf', 500))
  const before = structuredClone(p)
  expect(replaceCitations(p, d, b, [{ paperId: 'pdf', page: 1, quote: '新增' }], edit)).toBe(false)
  expect(resolveRunLinks(p, d, b, { add: [runChoice(a), runChoice(a)], remove: [] }).issue).toBeTruthy()
  expect(resolveRunLinks(p, d, b, { add: [], remove: ['absent'] }).issue).toBeTruthy()
  expect(resolveRunLinks(p, d, { ...b, section: true }, edit).issue).toBeTruthy()
  expect(resolveRunLinks(p, d, { ...b, text: ' ' }, edit).issue).toBeTruthy()
  expect(p).toEqual(before)
})
