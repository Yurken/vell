import { expect, test } from 'vitest'
import { createProject, currentDraft, newBlock, type Project, type Source } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { removePaper, restorePaper } from '../library/removal'
import { mergeEntries, mergePlan } from '../library/merge'
import { addCandidates } from '../library/records'
import { parseBibliography } from '../library/bibliography'
import { asMarkdown, makeSnapshot, restoreDraft, snapshot } from './shared'
import { asBib } from './texWriter'
import { changes } from './changes'
import { updates, applyUpdates } from './versionEvidence'
import { DraftHistory } from './history'
import { updateDraftTimes } from '../research/timeline'

function scenario() {
  const project = createProject('研究')
  const draft = currentDraft(project)
  const source: Source = { paperId: 'a', page: 3, quote: '原文一', start: 3, end: 6 }
  const a = createPaper('a', '早期题名.pdf', 60)
  const b = createPaper('b', '第二篇.pdf', 40)
  a.doi = '10.5555/example'
  project.papers.push(a, b)
  for (const id of ['x', 'y'])
    project.runs.push({
      id,
      name: id,
      source: structuredClone(source),
      result: 'acc=81%',
      log: 'private-log',
      config: 'private-params',
      created: 2,
    })
  draft.blocks = [
    {
      ...newBlock('性能'),
      source,
      extraSources: [{ ...source, paperId: 'b', quote: '第二句' }],
      runIds: ['x', 'y'],
    },
    { ...newBlock('另一段'), runId: 'x' },
  ]
  snapshot(draft, project)
  const copy = draft.versions[0]
  const restored = restoreDraft(copy)
  project.drafts.unshift(restored)
  project.draftId = restored.id
  return { project, draft, copy, restored, a, b }
}

test('书目合并后保留原题名与锚点，只给勾选项跟随最新信息，已移除和彻底缺失的书目继续导出', () => {
  const { project: p, copy, restored: d, a } = scenario()
  const before = structuredClone(copy)
  addCandidates(p, parseBibliography('@article{Article, title={Combined},doi={10.5555/other},year={2026}}'))
  const other = p.candidates![0]
  other.doi = a.doi
  expect(mergeEntries(p, a.id, other.id, mergePlan(other, a))).toBe('')
  expect(a.title).toBe('Combined')
  expect(asBib(p, d)).toContain('早期题名')
  expect(removePaper(p, 'b')).toBe(true)
  const first = updates(p, d)
  expect(first.rows.find((x) => x.id === 'b')?.issue).toBe('原文已移除')
  expect(applyUpdates(p, first, ['paper:b'])).toBe(false)
  expect(restorePaper(p, 'b')?.id).toBe('b')
  expect(applyUpdates(p, first, ['paper:b'])).toBe(false)
  p.papers = p.papers.filter((f) => f.id !== 'b')
  const review = updates(p, d)
  expect(review.rows.find((x) => x.id === 'b')?.issue).toBe('原文缺失')
  expect(applyUpdates(p, review, ['paper:a', 'paper:b'])).toBe(false)
  expect(d.versions).toHaveLength(0)
  expect(applyUpdates(p, review, ['paper:a'])).toBe(true)
  expect(asBib(p, d)).toContain('Combined')
  expect(asMarkdown(p, d)).toContain('第二篇')
  expect(asBib(p, d)).toContain('第二篇')
  expect(makeSnapshot(d, p).papers?.map((r) => r.title)).toEqual(['Combined', '第二篇'])
  expect(d.blocks).toEqual(before.blocks)
  expect(copy).toEqual(before)
  expect(d.versions[0].papers).toEqual(before.papers)
})

test('单换实验原文、同页换选区也能查出，当前书目不会覆盖修订前的题名', () => {
  const { project: p, draft, copy, a } = scenario()
  p.runs[0].source!.page = 9
  const reports = changes(copy, p, draft)
  expect(reports).toHaveLength(1)
  expect(reports[0].label).toBe('实验记录')
  expect(reports[0].before).toContain('第 3 页')
  expect(reports[0].after).toContain('第 9 页')
  p.runs[0].source!.page = 3
  p.runs[0].source!.start = 2
  expect(changes(copy, p, draft)[0].label).toBe('实验记录')
  a.title = '新题名'
  draft.blocks[0].source!.page = 6
  const source = changes(copy, p, draft).find((r) => r.label.startsWith('出处'))
  expect(source?.before).toContain('早期题名')
  expect(source?.after).toContain('新题名')
  expect(JSON.stringify(changes(copy, p, draft))).not.toContain('private-')
})

test('无当时实验或书目的旧稿不从当前数据推断历史，记录缺失和未完成实验不能切换', () => {
  const { project: p, copy, draft, restored: d } = scenario()
  const old = { ...copy, papers: undefined, runs: undefined }
  expect(restoreDraft(old).frozenRuns).toBeUndefined()
  p.runs[0].result = '变更'
  expect(changes(old, p, draft)).toEqual([])
  p.runs[0].status = '失败'
  p.runs.pop()
  const data = updates(p, d)
  expect(data.rows.filter((r) => r.kind === '实验').map((r) => r.issue)).toEqual([
    '当前实验失败',
    '实验记录缺失',
  ])
  expect(applyUpdates(p, data, ['run:x'])).toBe(false)
  expect(applyUpdates(p, data, ['run:y'])).toBe(false)
  expect(makeSnapshot(d, p).runs).toEqual(copy.runs)
})

test('更新前重查来源、正文和项目，结果仅变化时也要重新确认', () => {
  const { project: p, restored: d } = scenario()
  const baseline = updates(p, d)
  expect(baseline.rows.find((x) => x.id === 'x')?.paragraphs).toEqual([1, 2])
  expect(JSON.stringify(baseline.rows)).not.toContain('private-')
  expect(applyUpdates(p, { ...baseline, projectId: 'other' }, ['run:x'])).toBe(false)
  expect(applyUpdates(p, { ...baseline, draftId: 'other' }, ['run:x'])).toBe(false)
  p.runs[0].result = 'acc=82%'
  expect(applyUpdates(p, baseline, ['run:x'])).toBe(false)
  const second = updates(p, d)
  p.runs[0].source!.page = 2
  expect(applyUpdates(p, second, ['run:x'])).toBe(false)
  const third = updates(p, d)
  d.blocks[0].text = '替换正文'
  expect(applyUpdates(p, third, ['run:x'])).toBe(false)
  expect(d.versions).toHaveLength(0)
})

test('恢复副本切换依据可撤销和重做，版本与送审稿始终保留旧记录', () => {
  const initial = scenario()
  const history = new DraftHistory()
  let p = initial.project
  p.submissions.push({
    id: 's',
    venue: '刊',
    draftId: initial.draft.id,
    status: '已投稿',
    comments: [],
    deadline: '',
    snapshot: structuredClone(initial.copy),
  })
  p.runs[0].result = 'acc=91%'
  p.papers[0].title = '新题名'
  const before = structuredClone(initial.copy)
  function edit(fn: (next: Project) => void) {
    const next = structuredClone(p)
    fn(next)
    updateDraftTimes(p, next, (old, d) => history.track(p, next, old, d))
    p = next
  }
  const value = () => makeSnapshot(currentDraft(p), p).runs?.map((r) => r.result)
  const text = () => currentDraft(p).blocks[0].text
  edit((next) => {
    currentDraft(next).blocks[0].text = '修订前'
  })
  edit((next) => expect(applyUpdates(next, updates(p, currentDraft(p)), ['paper:a', 'run:x'])).toBe(true))
  expect(value()).toEqual(['acc=91%', 'acc=81%'])
  edit((next) => {
    currentDraft(next).blocks[0].text = '修订后'
  })
  edit((next) => history.travel(next, 'undo'))
  expect(text()).toBe('修订前')
  expect(value()).toEqual(['acc=91%', 'acc=81%'])
  expect(history.label(p)).toBe('撤销依据更新')
  edit((next) => history.travel(next, 'undo'))
  expect(value()).toEqual(['acc=81%', 'acc=81%'])
  expect(asBib(p, currentDraft(p))).toContain('早期题名')
  edit((next) => history.travel(next, 'undo'))
  expect(text()).toBe('性能')
  expect(value()).toEqual(['acc=81%', 'acc=81%'])
  edit((next) => history.travel(next, 'redo'))
  expect(text()).toBe('修订前')
  expect(value()).toEqual(['acc=81%', 'acc=81%'])
  edit((next) => history.travel(next, 'redo'))
  expect(value()).toEqual(['acc=91%', 'acc=81%'])
  edit((next) => history.travel(next, 'redo'))
  expect(text()).toBe('修订后')
  expect(value()).toEqual(['acc=91%', 'acc=81%'])
  expect(asBib(p, currentDraft(p))).toContain('新题名')
  expect(p.submissions[0].snapshot).toEqual(before)
  expect(p.drafts[1].versions[0]).toEqual(before)
  expect(currentDraft(p).versions[0].runs).toEqual(before.runs)
})
