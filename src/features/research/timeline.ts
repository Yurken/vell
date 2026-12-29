import {
  blockSources,
  paperTab,
  type Block,
  type Project,
  type Draft,
  type Source,
  type Snapshot,
} from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { citationTitle, frozenReferences, momentPapers } from './evidenceReferences'
export { momentPapers } from './evidenceReferences'

export type Moment = {
  at?: number
  hit: Hit
  detail?: string
  sources: Source[]
  references?: ReturnType<typeof frozenReferences>
  version?: Snapshot
  paperId?: string
}

export function updateDraftTimes(previous: Project, next: Project, changed?: (old: Draft, d: Draft) => void) {
  const byId = new Map(previous.drafts.map((d) => [d.id, d]))
  for (const d of next.drafts) {
    const was = byId.get(d.id)
    if (was === d) continue
    if (
      !was ||
      was.title !== d.title ||
      (was.frozenPapers !== d.frozenPapers &&
        JSON.stringify(was.frozenPapers) !== JSON.stringify(d.frozenPapers)) ||
      (was.frozenRuns !== d.frozenRuns && JSON.stringify(was.frozenRuns) !== JSON.stringify(d.frozenRuns)) ||
      was.blocks.length !== d.blocks.length ||
      was.blocks.some((b, i) => {
        const n = d.blocks[i]
        if (n === b) return false
        return (
          n.id !== b.id ||
          n.text !== b.text ||
          n.section !== b.section ||
          n.figure !== b.figure ||
          n.embedded !== b.embedded ||
          n.image?.id !== b.image?.id ||
          n.extraSources?.length !== b.extraSources?.length ||
          (n.extraSources?.length && JSON.stringify(n.extraSources) !== JSON.stringify(b.extraSources)) ||
          JSON.stringify(n.source) !== JSON.stringify(b.source) ||
          n.noteId !== b.noteId ||
          n.noteAt !== b.noteAt ||
          n.runId !== b.runId ||
          JSON.stringify(n.runIds) !== JSON.stringify(b.runIds) ||
          JSON.stringify(n.web) !== JSON.stringify(b.web) ||
          JSON.stringify(n.matrixCell) !== JSON.stringify(b.matrixCell)
        )
      })
    ) {
      d.modified = Date.now()
      if (was) changed?.(was, d)
    } else if (was.memo !== d.memo) d.modified = Date.now()
  }
}

export function draftRunOrigins(d: Draft, live: Map<string, Source | undefined>) {
  if (!d.frozenRuns?.length) return live
  const origins = new Map(live)
  for (const run of d.frozenRuns) origins.set(run.id, run.source)
  return origins
}

export function blockOrigins(b: Block, runs: Map<string, Source | undefined>) {
  const list = blockSources(b)
  const seen = new Set(list.map((s) => JSON.stringify(s)))
  for (const id of b.runId ? [b.runId, ...(b.runIds ?? [])] : (b.runIds ?? [])) {
    const source = runs.get(id)
    if (!source) continue
    const key = JSON.stringify(source)
    if (!seen.has(key)) {
      seen.add(key)
      list.push(source)
    }
  }
  return list
}
function frozenSources(v: Snapshot) {
  const origins = new Map(v.runs?.map((r) => [r.id, r.source]))
  return v.blocks.flatMap((b) => blockOrigins(b, origins))
}

export function timeline(p: Project) {
  const rows: Moment[] = []
  const undated: Moment[] = []
  const origins = new Map(p.runs.map((r) => [r.id, r.source]))
  for (const f of p.papers) {
    for (const row of f.studies ?? []) {
      if (row.paperId !== f.id) continue
      rows.push({
        at: row.created,
        hit: {
          tab: paperTab(f.id),
          studyId: row.id,
          title: f.title,
          category:
            row.task +
            ' · 第 ' +
            row.start +
            (row.count > 1 ? '–' + (row.start + row.count - 1) : '') +
            ' 页',
        },
        detail: row.text.slice(0, 140),
        sources: [],
        paperId: f.id,
      })
    }
    rows.push({
      at: f.added,
      hit: { tab: paperTab(f.id), title: f.title, category: '导入文献' },
      sources: [],
      paperId: f.id,
    })
    for (const k of ['method', 'dataset', 'result'] as const) {
      const checked = f.checks?.[k]
      const source = f.evidence?.[k]
      if (checked && f[k])
        rows.push({
          at: checked.modified,
          hit: {
            tab: 'matrix',
            title: f.title,
            category: '文献对比 · ' + { method: '方法', dataset: '数据集', result: '结果' }[k],
            comparisonId: f.id,
          },
          sources: source ? [source] : [],
          paperId: f.id,
          detail: f[k],
        })
    }
  }
  for (const x of p.plans ?? [])
    for (const [i, v] of x.versions.entries()) {
      const label = v.sources.map((s) => s.kind).join('、')
      rows.push({
        at: v.created,
        hit: {
          tab: 'plan',
          planId: x.id,
          title: v.text,
          category: x.kind + ' · 第 ' + (x.versions.length - i) + ' 版',
        },
        sources: v.sources.map((s) => s.source),
        detail: label,
      })
    }
  for (const n of p.notes)
    rows.push({
      at: n.modified,
      hit: { tab: 'notes', noteId: n.id, title: n.text || '空白笔记', category: '笔记更新' },
      sources: n.source ? [n.source] : [],
    })
  for (const r of p.runs)
    rows.push({
      at: r.created,
      hit: { tab: 'experiments', runId: r.id, title: r.name, category: '记录实验' },
      detail: r.result || r.failure,
      sources: r.source ? [r.source] : [],
    })
  for (const d of p.drafts) {
    const hit = (title: string, category: string): Hit => ({ tab: 'write', draftId: d.id, title, category })
    for (const [i, v] of d.versions.entries())
      rows.push({
        at: v.created,
        hit: hit(v.title, '保存版本 · ' + (v.label || '第 ' + (d.versions.length - i) + ' 版')),
        sources: frozenSources(v),
        references: frozenReferences(v.papers),
        version: v,
      })
    const runs = draftRunOrigins(d, origins)
    const sources = d.blocks.flatMap((b) => blockOrigins(b, runs))
    // A manuscript copy can retain citations without an editing timestamp.
    if (d.modified || sources.length)
      (d.modified ? rows : undated).push({
        at: d.modified,
        hit: hit(d.title, d.modified ? '文稿更新' : '文稿'),
        sources,
        references: frozenReferences(d.frozenPapers),
      })
  }
  for (const s of p.submissions)
    if (s.snapshot) {
      const sources = frozenSources(s.snapshot)
      const hit: Hit = {
        tab: 'submission',
        submitted: true,
        review: { submissionId: s.id },
        title: s.venue + ' · 第 ' + (s.round ?? 1) + ' 轮',
        category: '保存送审稿',
      }
      const references = frozenReferences(s.snapshot.papers)
      rows.push({ at: s.snapshot.created, hit, sources, references, detail: s.snapshot.title })
      if (s.submittedPdf)
        rows.push({
          at: s.submittedPdf.created,
          hit: { ...hit, category: '归档 PDF' },
          sources,
          references,
          detail: s.snapshot.title,
        })
    }
  return rows
    .filter((x) => x.at && x.at > 0 && x.at <= 8640000000000000)
    .sort((a, b) => b.at! - a.at!)
    .concat(undated)
}

export function filterTimeline(rows: Moment[], term: string, id?: string, files?: Map<string, string>) {
  const query = term.trim().toLocaleLowerCase()
  const matches = (s?: string) => s?.toLocaleLowerCase().includes(query)
  return rows.filter((row) => {
    if (id && !momentPapers(row).has(id)) return false
    if (!query || [row.hit.title, row.hit.category, row.detail].some(matches)) return true
    return row.sources.some(
      (s) =>
        (!id || s.paperId === id) &&
        (matches(s.quote) || matches(citationTitle(s, row.references?.get(s.paperId), files))),
    )
  })
}
