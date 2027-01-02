import { type Project, type Source } from '../../shared/model'
import { projectRecords, type kinds } from '../assistant/projectRecords'
import { chunk, projectTool } from '../assistant/projectTools'
import type { CaptureHistory, HistoryTarget } from '../assistant/historySources'
import { searchHistory, taskProgress } from '../assistant/historySearch'
import { memoryPreview, memoryRecords } from '../assistant/memories'
import { memoryModule } from '../assistant/memoryScope'
import { listActions } from './catalog'
import { recentMessages } from '../assistant/shared'
import { prepareStudyTask } from '../mcp/papers'
import { type Args } from '../mcp/access'
import { links, type Link } from '../research/shared'
import { checklist } from '../submission/revisions'
import { noteTitle } from '../notes/markdown'
import { sharedNoteMarkdown } from '../notes/shared'
import { references } from '../writing/shared'
import { draftFileText } from '../writing/texWriter'
import { texFileList } from '../writing/texFiles'
import { referenceIndexForTex } from '../writing/texReferences'
import { texPaperUses } from '../writing/texLinks'
import { TaskAliases, safe } from './aliases'
import { sourceLocator } from './memoryReads'

// Expose research fields only. MCP's full records include file names, binary
// attachments, editor state and historical metadata which must stay local.
const mapped: Record<string, keyof typeof kinds> = {
  papers: 'paper',
  matrix: 'paper',
  candidates: 'candidate',
  annotations: 'annotation',
  studies: 'study',
  notes: 'note',
  plans: 'plan',
  runs: 'run',
  drafts: 'draft',
  submissions: 'submission',
  venues: 'venue',
  code: 'code',
}

export const protectedCollections = new Set([
  'vell_search_history',
  'vell_task_progress',
  'messages',
  'memories',
  'templates',
  'removed_papers',
  'deleted_notes',
])
export function collection(name: string, args: Args) {
  return name === 'vell_get_record' ? String(args.collection) : name.replace(/^vell_list_/, '')
}
// Evidence can have no public identifier at all. Keep its owner out of both
// the tool schema and JSON, including truncated previews and long records.
const owner = Symbol('history owner')
type RecordRow = { id?: string; title?: string; text?: string; [owner]?: HistoryTarget; [key: string]: unknown }
function evidenceOwner({ hit }: Link): HistoryTarget | undefined {
  if (hit.noteId) return { kind: 'note', id: hit.noteId }
  if (hit.runId) return { kind: 'run', id: hit.runId }
  if (hit.draftId) return { kind: 'draft', id: hit.draftId }
  if (hit.planId) return { kind: 'plan', id: hit.planId }
  if (hit.comparisonId) return { kind: 'paper', id: hit.comparisonId }
  if (hit.review?.submissionId) return { kind: 'submission', id: hit.review.submissionId }
}
function rows(p: Project, ids: TaskAliases, kind: string, args: Args): RecordRow[] {
  const ref = (kind: string, id: string) => ids.ref(kind, id)
  const anchor = (s?: Source) => s && { paper: ref('paper', s.paperId), page: s.page, quote: s.quote }
  if (Object.hasOwn(mapped, kind)) {
    const { entries } = projectRecords(p, ids.alias)
    return entries
      .filter((e) => e.kind === mapped[kind])
      .map(({ id, title, body }, i) => {
        const row: RecordRow = {
          id,
          title,
          get text() {
            return body()
          },
        }
        if (kind === 'submissions') {
          const s = p.submissions[i]
          row.checklist = checklist(s).map((c) => ({ id: ref('check', c.id), label: c.label, done: c.done }))
          row.draftId = ref('draft', s.draftId)
        }
        if (kind === 'code')
          row.codeSnapshotId = ids.ref(
            'snapshot',
            (p.codeSnapshots ?? []).find((s) =>
              s.files.some((f) => ids.ref('code', s.id + '/' + f.path) === id),
            )?.id ?? '',
          )
        if (kind === 'notes' || kind === 'drafts') {
          const versions = kind === 'notes' ? p.notes[i].versions : p.drafts[i].versions
          row.versions = versions?.map((v) => ({
            id: ref('version', v.id),
            label: v.label,
            created: v.created,
          }))
        }
        if (kind === 'notes') {
          const note = p.notes[i]
          const excerpt = (s: Source) => ({
            paperId: ref('paper', s.paperId), page: s.page, quote: s.quote, start: s.start, end: s.end,
          })
          row.modified = note.modified
          if (note.source && p.papers.some((f) => f.id === note.source?.paperId)) {
            row.source = excerpt(note.source)
            row.premises = note.premises?.map(({ source, scope }, i) => ({
              premiseNumber: i + 1, source: excerpt(source), scope,
            }))
          }
        }
        return row
      })
  }
  switch (kind) {
    case 'line_translations':
      return p.papers.flatMap((paper) =>
        (paper.lineTranslations ?? []).map(({ id, source, ...row }) => ({
          ...row,
          id: ref('translation', id),
          source: { ...source, paperId: ref('paper', paper.id) },
        })),
      )
    case 'projects':
      return [{ id: 'project:1', title: p.name, text: p.question }]
    case 'removed_papers':
      return (p.removedPapers ?? []).map(({ paper }) => ({ id: ref('paper', paper.id), title: paper.title }))
    case 'deleted_notes':
      return (p.deletedNotes ?? []).map(({ note }) => ({
        id: ref('note', note.id),
        title: noteTitle(note),
        text: note.text,
      }))
    case 'topics':
      return (p.topics ?? []).map((t) => ({
        id: ref('topic', t.id),
        title: t.name,
        parent: t.parentId && ref('topic', t.parentId),
        entries: t.entryIds.map((id) => ref('paper', id) ?? ref('candidate', id)),
      }))
    case 'paragraphs':
      return p.drafts.flatMap((d) =>
        d.blocks.map((b) => ({
          [owner]: { kind: 'draft', id: d.id } as const,
          id: ref('block', b.id),
          draftId: ref('draft', d.id),
          section: b.section,
          text: b.text,
          source: anchor(b.source),
        })),
      )
    case 'reviews':
      return p.submissions.flatMap((s) =>
        s.comments.map((c) => ({
          [owner]: { kind: 'submission', id: s.id } as const,
          id: ref('comment', c.id),
          submissionId: ref('submission', s.id),
          text: c.text,
          reply: c.reply,
          resolved: c.resolved,
        })),
      )
    case 'evidence':
      return links(p).map((l) => ({
        title: l.label, text: l.detail, source: anchor(l.source), [owner]: evidenceOwner(l),
      }))
    case 'memories': {
      // For get_record, offset slices the JSON response. Locate the same
      // memory on every chunk, even if its index is beyond the first page.
      const index = args.id === undefined
        ? args.index
        : p.assistantMemories?.findIndex((item) => ref('memory', item.id) === args.id)
      return memoryRecords(p, args.forQuestion, ref, args.reviewOnly === true, {
        offset: Number(index ?? args.offset ?? 0),
        limit: index === undefined ? Number(args.limit ?? 10) : 1,
        locate: sourceLocator(p, ids),
      })
    }
    case 'templates':
      return (p.promptTemplates ?? []).map((t) => ({
        id: ref('template', t.id),
        title: t.name,
        text: t.text,
        disabled: t.disabled,
      }))
    case 'messages':
      return recentMessages(p).map((m) => ({ title: m.question, text: m.answer }))
    case 'searches':
      return (p.savedSearches ?? []).map((s) => ({ title: s.query, checked: s.checked }))
    case 'feeds':
      return (p.discoveryFeeds ?? []).map((f) => ({
        title: f.query,
        items: f.records.map((r) => ({ title: r.title, doi: r.doi, year: r.year })),
      }))
    default:
      throw Error('未授权的资料类型。')
  }
}

export function bounded(value: unknown, offset = 0) {
  const text = JSON.stringify(value, (_, v) => (typeof v === 'string' ? safe(v) : v))
  if (!offset && new TextEncoder().encode(text).length <= 42000) return JSON.parse(text)
  return { ...chunk(text, offset), format: 'json' }
}

export async function readAction(
  name: string,
  args: Args,
  p: Project,
  ids: TaskAliases,
  signal: AbortSignal,
  capture?: CaptureHistory,
) {
  const offset = Number(args.offset ?? 0)
  if (name === 'vell_search_history') return searchHistory(p, args)
  if (name === 'vell_task_progress') return taskProgress(p, args)
  if (name === 'vell_find_actions') return listActions(args)
  if (name === 'vell_clean_markdown')
    return { text: (await import('../tools/cleanMarkdown')).cleanMarkdown(String(args.text)) }
  if (name === 'vell_get_project') {
    const { place, counts } = projectRecords(p, ids.alias)
    capture?.(p, { id: 'project:1' }, ids)
    return { name: p.name, question: p.question, place, counts, draftId: ids.ref('draft', p.draftId) }
  }
  if (name === 'vell_search')
    return (
      await projectTool(
        p,
        'search_project',
        { query: args.query, mode: args.mode, offset, limit: args.limit },
        signal,
        ids.alias,
      )
    ).result
  if (name === 'vell_prepare_study') {
    const paperId = ids.resolve(args.paperId, ['paper'])
    const result = await prepareStudyTask(p, { ...args, paperId }, true)
    signal.throwIfAborted()
    return { ...result, paperId: args.paperId }
  }
  if (name === 'vell_read_pdf') {
    const pages = []
    for (let i = 0; i < Number(args.count ?? 1); i++) {
      const item = await projectTool(
        p,
        'read_paper',
        { id: args.paperId, page: Number(args.page) + i },
        signal,
        ids.alias,
      )
      pages.push(item.result)
      if ((item.result as Args).pageCount === Number(args.page) + i) break
    }
    capture?.(p, { id: args.paperId }, ids)
    return { pages }
  }
  if (name === 'vell_export_note') {
    const id = ids.resolve(args.noteId, ['note'])
    const note = p.notes.find((n) => n.id === id)
    if (!note) throw Error('找不到指定的笔记。')
    const text = safe(sharedNoteMarkdown(note, p.papers))
    const paper = p.papers.find((f) => f.id === note.source?.paperId)
    capture?.(p, { id: args.noteId }, ids, paper ? [{ kind: 'paper', id: paper.id }] : [])
    return { noteId: args.noteId, modified: note.modified, ...chunk(text, offset) }
  }
  if (name === 'vell_export_draft') {
    if (args.format === 'citation_uses') {
      if (args.fileName !== undefined || typeof args.paperId !== 'string')
        throw Error('请提供 paperId，可用 draftId 限定文稿。')
      const paperId = ids.resolve(args.paperId, ['paper'])
      const draftId = args.draftId === undefined ? undefined : ids.resolve(args.draftId, ['draft'])
      const uses = texPaperUses(p, paperId, draftId, true)
      capture?.(p, { id: args.paperId }, ids, [{ kind: 'citationUses', id: paperId, draftId }])
      return bounded(ids.result({ uses }), offset)
    }
    if (args.paperId !== undefined) throw Error('paperId 仅用于反查引用位置。')
    const d = p.drafts.find((d) => d.id === (args.draftId ? ids.resolve(args.draftId, ['draft']) : p.draftId))
    if (!d) throw Error('文稿不存在。')
    if (args.fileName !== undefined && args.format !== undefined && args.format !== 'tex')
      throw Error('fileName 仅适用于读取源码。')
    const exported = <T>(result: T) => {
      capture?.(p, null, ids, [{ kind: args.format === 'bibliography' ? 'bibliography' : 'draft', id: d.id }])
      return result
    }
    if (args.format === 'files') return exported(bounded({ files: texFileList(d) }, offset))
    if (args.format === 'bibliography') return exported(bounded(ids.result(referenceIndexForTex(p, d, true)), offset))
    if (args.format === 'check')
      return exported(bounded(
        (await import('../tools/shared')).diagnose(p, d).map((h) => ({
          category: h.category,
          title: h.title,
          blockId: h.passage && ids.ref('block', h.passage.blockId),
        })),
        offset,
      ))
    if (args.format === 'slides')
      return exported(bounded(
        (await import('../tools/outline'))
          .outline(p, d)
          .map(({ heading, lines, refs }) => ({ heading, lines, refs })),
        offset,
      ))
    if (args.format === 'references')
      return exported(bounded(
        references(p, d).map(({ title, authors, year, doi }) => ({ title, authors, year, doi })),
        offset,
      ))
    return exported(chunk(safe(draftFileText(p, d, args.fileName as string | undefined)), offset))
  }
  const kind = collection(name, args)
  const all = rows(p, ids, kind, args)
  function observe(items: RecordRow[]) {
    if (protectedCollections.has(kind)) return
    capture?.(p, { items }, ids, items.flatMap((row) => row[owner] ? [row[owner]] : []))
  }
  if (name === 'vell_get_record') {
    if ((args.id === undefined) === (args.index === undefined)) throw Error('请指定编号 id 或序号 index。')
    const row = args.id ? all.find((r) => r.id === args.id) : all[Number(args.index)]
    if (!row) throw Error('找不到记录。')
    // A large JSON response can be chunked before the record ID is returned.
    observe([row])
    return bounded(row, offset)
  }
  const items = []
  let bytes = 0
  for (const [i, row] of all.slice(offset, offset + Number(args.limit ?? 10)).entries()) {
    const content = JSON.stringify(row)
    const item =
      content.length > 3200
        ? {
            id: row.id,
            ...(args.forQuestion === undefined && !args.reviewOnly && { index: offset + i }),
            ...(kind === 'memories' && memoryPreview(row)),
            title: row.title?.slice(0, 100),
            preview: row.text?.slice(0, 300),
            truncated: true,
          }
        : row
    const size = new TextEncoder().encode(JSON.stringify(item)).length
    if (items.length && bytes + size > 38000) break
    items.push(item)
    bytes += size
  }
  const end = offset + items.length
  observe(all.slice(offset, end))
  return {
    items,
    total: all.length,
    nextOffset: end < all.length ? end : null,
    ...(args.forQuestion !== undefined && { module: memoryModule(p.view) }),
  }
}
