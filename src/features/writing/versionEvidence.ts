import {
  blockSources,
  type Block,
  type Draft,
  type Project,
  type Snapshot,
  type Source,
  type Reference,
} from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { hasResult } from '../experiments/comparisonData'
import { snapshot } from './shared'

export type SavedRun = NonNullable<Snapshot['runs']>[number]
export const runIds = (b: Block) => [...new Set([...(b.runId ? [b.runId] : []), ...(b.runIds ?? [])])]
export const locationKey = (s?: Source) => s && [anchorKey(s), !!s.textRegion]
export const runKey = (r: SavedRun) => JSON.stringify([r.name, r.result, locationKey(r.source)])
export const referenceKey = (p: Reference) =>
  JSON.stringify([p.title, p.authors, p.venue, p.year, p.doi, p.bibKey, p.url, p.accessed, p.bib])
export const description = (r: Reference) =>
  [r.title, r.authors, r.venue, r.year, r.doi, r.bibKey, r.url, r.accessed].filter(Boolean).join(' · ')

export function lookup(project: Project) {
  const papers = new Map(project.papers.map((p) => [p.id, p]))
  const removed = new Set(project.removedPapers?.map((r) => r.paper.id))
  return {
    papers,
    runs: new Map(project.runs.map((r) => [r.id, r])),
    issue: (id: string) => (papers.has(id) ? '' : removed.has(id) ? '原文已移除' : '原文缺失'),
  }
}
export type Inventory = ReturnType<typeof lookup>

function locations(blocks: Block[], get: (b: Block) => string[]) {
  const used = new Map<string, number[]>()
  blocks.forEach((b, i) => {
    for (const id of new Set(get(b))) {
      const pages = used.get(id) ?? []
      pages.push(i + 1)
      used.set(id, pages)
    }
  })
  return used
}

type Update = {
  id: string
  key: string
  kind: '书目' | '实验'
  paragraphs: number[]
  title: string
  saved: string
  latest?: string
  issue: string
  savedSource?: Source
  latestSource?: Source
  // Exclude unrelated fields, including experiment logs, from the displayed diff and the stale check.
  signature: string
}

export function updates(p: Project, d: Draft) {
  const { papers, runs, issue } = lookup(p)
  const cites = locations(d.blocks, (b) => [
    ...blockSources(b).map((s) => s.paperId),
    ...(b.referenceIds ?? []),
  ])
  const related = locations(d.blocks, runIds)
  const rows: Update[] = []
  for (const saved of d.frozenPapers ?? []) {
    const { id } = saved
    const paragraphs = cites.get(id)
    if (!paragraphs || saved.url) continue
    const live = papers.get(id)
    rows.push({
      kind: '书目',
      key: 'paper:' + id,
      id,
      paragraphs,
      title: saved.title,
      saved: description(saved),
      latest: live && description(live),
      issue: issue(id),
      signature: JSON.stringify([referenceKey(saved), live && referenceKey(live)]),
    })
  }
  for (const saved of d.frozenRuns ?? []) {
    const { id } = saved
    const paragraphs = related.get(id)
    if (!paragraphs) continue
    const live = runs.get(id)
    const problem = !live
      ? '实验记录缺失'
      : hasResult(live)
        ? ''
        : live.status === '失败'
          ? '当前实验失败'
          : '当前实验无结果'
    const label = (r: SavedRun) => r.name + ' · ' + (r.result || '无结果')
    rows.push({
      kind: '实验',
      key: 'run:' + id,
      id,
      paragraphs,
      title: saved.name,
      saved: label(saved),
      savedSource: saved.source,
      latest: live && label(live),
      latestSource: live?.source,
      issue: problem,
      signature: JSON.stringify([runKey(saved), live && runKey(live), live?.status]),
    })
  }
  return { projectId: p.id, draftId: d.id, blocks: JSON.stringify(d.blocks), rows }
}

// A refresh changes the restored copy only. Keep unavailable and unselected
// records pinned, including a bibliography whose PDF is no longer in the library.
export function applyUpdates(p: Project, baseline: ReturnType<typeof updates>, selected: string[]) {
  if (!selected.length || p.id !== baseline.projectId || p.draftId !== baseline.draftId) return false
  const d = p.drafts.find((x) => x.id === baseline.draftId)
  if (!d) return false
  const fresh = updates(p, d)
  if (fresh.blocks !== baseline.blocks) return false
  const previous = new Map(baseline.rows.map((row) => [row.key, row]))
  const current = new Map(fresh.rows.map((row) => [row.key, row]))
  for (const key of selected) {
    const a = previous.get(key)
    const b = current.get(key)
    if (
      !a ||
      !b ||
      a.issue ||
      b.issue ||
      a.signature !== b.signature ||
      a.paragraphs.join() !== b.paragraphs.join()
    )
      return false
  }
  const keys = new Set(selected)
  snapshot(d, p)
  d.versions[0].label = '更新依据前'
  if (d.frozenPapers) {
    d.frozenPapers = d.frozenPapers.filter((f) => !keys.has('paper:' + f.id))
    if (!d.frozenPapers.length) delete d.frozenPapers
  }
  if (d.frozenRuns) {
    d.frozenRuns = d.frozenRuns.filter((r) => !keys.has('run:' + r.id))
    if (!d.frozenRuns.length) delete d.frozenRuns
  }
  return true
}
