import type { MemoryScope, Project } from '../../shared/model'
import type { TaskAliases } from '../actions/aliases'
import { validPath } from '../experiments/snapshotData'
import { noteTitle } from '../notes/markdown'
import { currentContent } from '../writing/shared'
import { texCitationLookup } from '../writing/texLinks'
import { version } from './memoryQuoteKey'

const collections = {
  note: 'notes',
  run: 'runs',
  draft: 'drafts',
  paper: 'papers',
  plan: 'plans',
  submission: 'submissions',
  plot: 'plots',
  mindmap: 'mindMaps',
  candidate: 'candidates',
  venue: 'venues',
  topic: 'topics',
} as const
const paperParts = { annotation: 'annotations', study: 'studies', translation: 'lineTranslations' } as const
type Records = Pick<Project,
  (typeof collections)[keyof typeof collections] | 'id' | 'name' | 'question' | 'savedSearches' | 'codeSnapshots' | 'removedPapers'
>
type RowKind = keyof typeof collections | keyof typeof paperParts | 'project' | 'code'
type Kind = RowKind | 'metrics' | 'bibliography' | 'citationUses'
export type HistoryTarget = { kind: Kind; id: string; draftId?: string }
type RecordRef = HistoryTarget & { stamp: string }
export type HistoryRecords = readonly RecordRef[]
export type HistoryGrant = { scope: MemoryScope; records: HistoryRecords }

// Standalone project tools number their rows within each kind. Translate
// once against the exact snapshot that produced the tool response.
function rowId(p: Records, kind: RowKind, index: number) {
  if (kind === 'project') return index === 0 ? p.id : undefined
  if (kind === 'code') {
    for (const snapshot of p.codeSnapshots ?? [])
      for (const file of snapshot.files)
        if (validPath(file.path) && index-- === 0) return snapshot.id + '/' + file.path
    return
  }
  if (kind === 'annotation' || kind === 'study' || kind === 'translation') {
    for (const paper of p.papers)
      for (const item of paper[paperParts[kind]] ?? []) {
        if ('note' in item && item.source.paperId !== paper.id) continue
        if (index-- === 0) return item.id
      }
    return
  }
  return p[collections[kind]]?.[index]?.id
}

function targetKey({ kind, id, draftId }: HistoryTarget) {
  return JSON.stringify([kind, id, draftId])
}

// Never keep parsed references in the grant. Each comparison needs its own
// index, including when checking a captured snapshot against the live data.
function sourceVersions(p: Records) {
  let citations: ReturnType<typeof texCitationLookup> | undefined
  const tex = () => (citations ??= texCitationLookup(p, true))
  return (target: HistoryTarget) => stamp(p, target, tex)
}

// Keep only a local change detector while this conversation is unlocked.
// Unlike automatic memory, read_project can also expose logs and predictions.
function stamp(p: Records, { kind, id, draftId }: HistoryTarget, tex: () => ReturnType<typeof texCitationLookup>) {
  if (kind === 'project') {
    if (id !== p.id) return
    return version([p.name, p.question, JSON.stringify([
      p.topics?.map((t) => t.name) ?? [], p.savedSearches?.map((s) => s.query) ?? [],
    ])])
  }
  if (kind === 'code') {
    for (const snapshot of p.codeSnapshots ?? []) {
      const file = snapshot.files.find((f) => snapshot.id + '/' + f.path === id)
      if (file && validPath(file.path)) return version([snapshot.name, file.text])
    }
    return
  }
  if (kind === 'metrics') {
    // The input set itself matters. A new run can change a mean even if none
    // of the existing rows was edited. Ignore log, attachment and list order.
    return version(p.runs.map((r) => JSON.stringify([
      r.id, r.status, r.result, r.unit, r.sampleCount, r.group, r.seed, r.config, r.dataVersion, r.revision,
    ])).sort())
  }
  if (kind === 'citationUses') {
    // A previous "no citations" can change too. Only compare the actual
    // matches, including ambiguity introduced by a new library record.
    if (!p.papers.some((f) => f.id === id) || (draftId && !p.drafts.some((d) => d.id === draftId))) return
    return version([JSON.stringify(tex().uses(id, draftId))])
  }
  if (kind === 'draft' || kind === 'bibliography') {
    const draft = p.drafts.find((d) => d.id === id)
    if (!draft) return
    if (kind === 'bibliography') return version([JSON.stringify(tex().bibliography(draft))])
    // Include companion files, bibliography and frozen references. Cursor
    // movement, undo state and window layout do not change the manuscript.
    const content = currentContent(draft, p)
    const states = content.runs.map((r) => draft.frozenRuns?.some((x) => x.id === r.id)
      ? 'frozen'
      : p.runs.find((x) => x.id === r.id)?.status)
    return version([draft.memo ?? '', JSON.stringify(content), JSON.stringify(states)])
  }
  if (kind === 'paper') {
    const f = p.papers.find((paper) => paper.id === id)
    return f && version([JSON.stringify([
      f.title, f.authors, f.year, f.doi, f.venue, f.bibKey, f.bib, f.tags, f.abstract, f.screening,
      f.method, f.dataset, f.result, f.evidence, f.checks,
      p.topics?.filter((t) => t.entryIds.includes(id)).map((t) => t.name) ?? [],
    ])])
  }
  if (kind === 'annotation' || kind === 'study' || kind === 'translation') {
    for (const paper of p.papers) {
      const part = paper[paperParts[kind]]?.find((item) => item.id === id)
      if (!part) continue
      if ('note' in part && part.source.paperId !== paper.id) return
      const body = 'task' in part ? [part.task, part.start, part.count, part.text]
        : 'note' in part ? [part.source, part.note] : [part.source, part.language, part.text, part.hidden]
      return version([paper.id, paper.title, JSON.stringify(body)])
    }
    return
  }
  if (kind === 'submission') {
    const s = p.submissions.find((item) => item.id === id)
    if (!s) return
    const sources = s.comments.map((c) => {
      const run = c.runId && p.runs.find((r) => r.id === c.runId)
      return run && [run.id, run.source]
    })
    const title = p.drafts.find((d) => d.id === s.draftId)?.title
    return version([JSON.stringify(s), JSON.stringify(sources), title ?? ''])
  }
  if (kind === 'mindmap') {
    const map = p.mindMaps?.find((m) => m.id === id)
    // Never traverse the picture/audio payload or use the fold state as a revision.
    if (!map) return
    const nodes = map.nodes.map(({ id, parentId, topic, source, content: c }) => [
      id, parentId, topic, source, c?.tags, c?.note, c?.equation, c?.task, c?.url, c?.attachment,
    ])
    return version([JSON.stringify([map.style, map.layout, nodes])])
  }
  if (kind === 'plot') {
    const plot = p.plots?.find((chart) => chart.id === id)
    if (!plot) return
    // The assistant sees layout, labels and connections, never raw images or strokes.
    return version([JSON.stringify(plot, (key, value) => {
      if (key === 'updated' || key === 'src' || key === 'points' || key === 'contours') return
      return value
    })])
  }
  if (kind === 'plan' || kind === 'candidate' || kind === 'venue' || kind === 'topic') {
    const item = p[collections[kind]]?.find((x) => x.id === id)
    return item && version([JSON.stringify(item)])
  }
  const record = (kind === 'note' ? p.notes : p.runs).find((item) => item.id === id)
  if (!record) return
  const source = record.source
  const anchor = JSON.stringify([source, source && p.papers.some((paper) => paper.id === source.paperId)])
  if ('text' in record)
    return version([
      noteTitle(record),
      record.text,
      anchor,
      JSON.stringify(record.web ?? null),
      ...(record.premises ? [JSON.stringify(record.premises)] : []),
    ])
  const snapshot = p.codeSnapshots?.find((item) => item.id === record.codeSnapshotId)
  return version([
    record.name,
    record.config,
    record.result,
    record.log,
    anchor,
    JSON.stringify([
      record.created, record.status, record.group, record.seed, record.sampleCount, record.unit,
      record.expected, record.reported, record.interpretation, record.failure, record.environment,
      record.dataVersion, record.revision, record.repository, snapshot?.name, record.attachments?.map((a) => a.name),
    ]),
  ])
}

// Track just the rows actually returned, including candidate snippets and
// titles. Never infer a source from the query, model text or a list position
// after a project edit. A task can read two versions before it finishes.
export function historySources(current?: () => Records) {
  const refs = new Map<string, RecordRef>()
  function capture(p: Records, result: unknown, aliases?: TaskAliases, linked: HistoryTarget[] = []) {
    const targets = [...linked]
    const rows = result && typeof result === 'object' && 'items' in result && Array.isArray(result.items)
      ? [result, ...result.items]
      : [result]
    for (const row of rows) {
      const alias = row?.id ?? row?.plotId ?? row?.mindMapId
      if (typeof alias !== 'string') continue
      const match = /^([a-z]+):([1-9]\d*)$/.exec(alias)
      if (!match) continue
      const kind = match[1] as RowKind
      if (kind !== 'project' && kind !== 'code' && !Object.hasOwn(collections, kind) && !Object.hasOwn(paperParts, kind))
        continue
      const id = aliases ? aliases.resolve(alias, [kind]) : rowId(p, kind, Number(match[2]) - 1)
      if (id) targets.push({ kind, id })
    }
    if (!targets.length) return
    const live = current?.()
    const original = sourceVersions(p)
    const latest = live && live !== p ? sourceVersions(live) : undefined
    const page: RecordRef[] = []
    const seen = new Set<string>()
    for (const target of targets) {
      const key = targetKey(target)
      if (seen.has(key)) continue
      seen.add(key)
      const value = original(target)
      if (!value || (latest && latest(target) !== value))
        throw Error('本轮查阅的项目资料已变化，请重新提交问题。')
      page.push({ ...target, stamp: value })
    }
    for (const ref of page) refs.set(targetKey(ref) + ':' + ref.stamp, ref)
  }
  return { capture, records: () => [...refs.values()] }
}

export type CaptureHistory = ReturnType<typeof historySources>['capture']

export function staleReads(p: Records, grants: ReadonlyMap<string, HistoryGrant>) {
  const latest = sourceVersions(p)
  const checked = new Map<string, string | undefined>()
  const stale = new Set<string>()
  for (const [turn, grant] of grants) {
    for (const ref of grant.records) {
      const key = targetKey(ref)
      if (!checked.has(key)) checked.set(key, latest(ref))
      if (ref.stamp !== checked.get(key)) {
        stale.add(turn)
        break
      }
    }
  }
  return stale
}
