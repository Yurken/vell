import {
  blockSources,
  paperTab,
  type Block,
  type Project,
  type Draft,
  type Source,
  type Snapshot,
} from '../../shared/model'
import { rangeLabel } from '../reader/studyRecords'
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
  planRevision?: number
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
      was.tex?.head !== d.tex?.head ||
      was.tex?.tail !== d.tex?.tail ||
      (was.texProject !== d.texProject && JSON.stringify(was.texProject) !== JSON.stringify(d.texProject)) ||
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
          n.tex?.before !== b.tex?.before ||
          n.tex?.after !== b.tex?.after ||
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

export function timeline(
  p: Pick<
    Project,
    | 'papers'
    | 'notes'
    | 'plans'
    | 'runs'
    | 'drafts'
    | 'submissions'
    | 'mindMaps'
    | 'mindMapId'
    | 'mindNodeId'
    | 'plots'
  >,
) {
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
          category: (row.figure ? '架构图解' : row.task) + ' · ' + rangeLabel(row),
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
  for (const x of p.plans ?? []) {
    if (x.done && x.completedAt) {
      const version = x.versions.find((v) => v.created <= x.completedAt!)
      if (version)
        rows.push({
          at: x.completedAt,
          hit: { tab: 'home', planId: x.id, category: '完成计划', title: version.text },
          sources: version.sources.map((s) => s.source),
        })
    }
    for (const [i, v] of x.versions.entries()) {
      const label = v.sources.map((s) => s.kind).join('、')
      rows.push({
        at: v.created,
        planRevision: i ? x.versions.length - i : undefined,
        hit: {
          tab: 'home',
          planId: x.id,
          title: v.text,
          category: x.kind + ' · 第 ' + (x.versions.length - i) + ' 版',
        },
        sources: v.sources.map((s) => s.source),
        detail: label,
      })
    }
  }
  for (const n of p.notes)
    rows.push({
      at: n.modified,
      hit: {
        tab: 'notes',
        noteId: n.id,
        title: n.title?.trim() || n.text || '空白笔记',
        category: '笔记更新',
      },
      detail: n.title?.trim() ? n.text : undefined,
      sources: n.source ? [n.source, ...(n.premises ?? []).map((r) => r.source)] : [],
    })
  // Maps and figures each store only their most recent update time.
  for (const map of p.mindMaps ?? []) {
    const root = map.nodes[0]
    if (!root) continue
    let mindNodeId = root.id
    const sources: Source[] = []
    for (const node of map.nodes) {
      if (node.source) sources.push(node.source)
      if (map.id === p.mindMapId && node.id === p.mindNodeId) mindNodeId = node.id
    }
    rows.push({
      at: map.updated,
      hit: {
        tab: 'mindmap',
        mindMapId: map.id,
        mindNodeId,
        title: root.topic.trim().replace(/\s+/g, ' ') || '未命名导图',
        category: '思维导图更新',
      },
      sources,
    })
  }
  for (const plot of p.plots ?? [])
    rows.push({
      at: plot.updated,
      hit: {
        tab: 'plots',
        plotId: plot.id,
        title: plot.name.trim() || (plot.kind === 'diagram' ? '未命名画布' : '未命名图'),
        category: '绘图更新',
      },
      sources: [],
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
