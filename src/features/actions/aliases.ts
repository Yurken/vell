import type { Project } from '../../shared/model'
import { type Args, object } from '../mcp/access'
import { checklist } from '../submission/revisions'
import { validPath } from '../experiments/snapshotData'
import { screened, type RecordAlias } from '../assistant/projectRecords'

type Item = {
  id: string
  nodes?: { topic?: string; id: string }[]
  title?: string
  name?: string
  topic?: string
  text?: string
  venue?: string
  label?: string
}
const kindFor: Record<string, string[]> = {
  noteId: ['note'],
  paperId: ['paper', 'candidate'],
  planId: ['plan'],
  topicId: ['topic'],
  parentId: ['topic'],
  templateId: ['template'],
  memoryId: ['memory'],
  versionId: ['version'],
  draftId: ['draft'],
  runId: ['run'],
  blockId: ['block'],
  afterId: ['block'],
  venueId: ['venue'],
  submissionId: ['submission'],
  checkId: ['check'],
  commentId: ['comment'],
  codeSnapshotId: ['snapshot'],
  plotId: ['plot'],
  mindMapId: ['mindmap'],
  studyId: ['study'],
  annotationId: ['annotation'],
  translationId: ['translation'],
  snapshotId: ['frozen'],
  previousId: ['submission', 'run'],
}

// Aliases are assigned once per turn. Inserting a note at the head of the list
// does not retarget any outstanding references, even after a successful save.
export class TaskAliases {
  private refs = new Map<string, Map<string, string>>()
  private entries = new Map<string, { kind: string; item: Item }>()
  private aliases = new Map<string, string[]>()
  constructor(p: Project) {
    this.sync(p)
  }
  sync(p: Project) {
    this.entries.clear()
    const rows: Record<string, Item[]> = {
      project: [p],
      plan: p.plans ?? [],
      paper: p.papers,
      candidate: p.candidates ?? [],
      note: p.notes,
      mindmap: p.mindMaps ?? [],
      plot: p.plots ?? [],
      draft: p.drafts,
      run: p.runs,
      venue: p.venues ?? [],
      submission: p.submissions,
      annotation: p.papers.flatMap((f) => f.annotations?.filter((a) => a.source.paperId === f.id) ?? []),
      study: p.papers.flatMap((f) => f.studies ?? []),
      translation: p.papers.flatMap((f) => f.lineTranslations ?? []),
      topic: p.topics ?? [],
      memory: p.assistantMemories ?? [],
      template: p.promptTemplates ?? [],
      block: p.drafts.flatMap((d) => d.blocks),
      version: [...p.drafts.flatMap((d) => d.versions), ...p.notes.flatMap((n) => n.versions ?? [])],
      comment: p.submissions.flatMap((s) => s.comments),
      check: p.submissions.flatMap(checklist),
      snapshot: p.codeSnapshots ?? [],
      frozen: p.submissions.flatMap((s) => (s.snapshot ? [s.snapshot] : [])),
      code: (p.codeSnapshots ?? []).flatMap((s) =>
        s.files.filter((f) => validPath(f.path)).map((f) => ({ id: s.id + '/' + f.path })),
      ),
    }
    for (const [kind, items] of Object.entries(rows)) {
      const keys = items.map((item) => this.assign(kind, item))
      this.aliases.set(kind, keys)
    }
    for (const { note } of p.deletedNotes ?? []) this.assign('note', note)
    for (const { paper } of p.removedPapers ?? []) this.assign('paper', paper)
  }
  private assign(kind: string, item: Item) {
    let m = this.refs.get(kind)
    if (!m) this.refs.set(kind, (m = new Map()))
    const alias = m.get(item.id) ?? kind + ':' + (m.size + 1)
    m.set(item.id, alias)
    this.entries.set(alias, { kind, item })
    return alias
  }
  alias: RecordAlias = (kind, i) => this.aliases.get(kind)![i]
  ref(kind: string, id: string) {
    return this.refs.get(kind)?.get(id)
  }
  describe(alias: string) {
    const item = this.entries.get(alias)?.item
    const name =
      item?.title || item?.name || item?.venue || item?.text || item?.label || item?.nodes?.[0]?.topic
    return name ? alias + ' · ' + name.slice(0, 100) : alias
  }
  verify(input: Args, live: Project) {
    const targets = Object.entries(input).filter(([k, v]) => v && (k === 'id' || k.endsWith('Id')))
    if (object(input.source)) targets.push(['paperId', input.source.paperId])
    if (Array.isArray(input.sources)) {
      for (const source of input.sources) {
        if (object(source)) targets.push(...Object.entries(source).filter(([key]) => key.endsWith('Id')))
      }
    }
    if (!targets.length) return
    const now = new TaskAliases(live)
    for (const [, alias] of targets) {
      const before = this.entries.get(String(alias))
      const after = before && now.entries.get(now.ref(before.kind, before.item.id) ?? '')
      if (!before || !after || JSON.stringify(before.item) !== JSON.stringify(after.item))
        throw Error('目标记录已变化，请重新查阅后再操作。')
    }
  }
  resolve(alias: unknown, kinds?: string[]) {
    const ref = typeof alias === 'string' ? this.entries.get(alias) : undefined
    if (!ref || (kinds && !kinds.includes(ref.kind)))
      throw Error('记录编号无效或类型不符，请重新查阅本轮编号。')
    return ref.item.id
  }
  arguments(input: Args): Args {
    return Object.fromEntries(
      Object.entries(input).map(([key, v]) => {
        if (key === 'source' && object(v)) return [key, this.arguments(v)]
        if (key === 'sources' && Array.isArray(v)) return [key, v.map((entry) => this.arguments(entry))]
        if (key === 'id') return [key, this.resolve(v)]
        if (key === 'parentId' && v === '') return [key, '']
        if (key.endsWith('Id')) {
          if (!Object.hasOwn(kindFor, key)) throw Error('此操作不支持该编号。')
          return [key, this.resolve(v, kindFor[key])]
        }
        return [key, v]
      }),
    )
  }
  result(output: unknown): unknown {
    if (Array.isArray(output)) return output.map((item) => this.result(item))
    if (!object(output)) return typeof output === 'string' ? safe(output) : output
    const result: Args = {}
    for (const [key, value] of Object.entries(output)) {
      if (key === 'projectId' || key === 'id' || key === '__proto__') continue
      if (key.endsWith('Id')) {
        if (typeof value === 'string' && Object.hasOwn(kindFor, key))
          result[key] = kindFor[key].map((k) => this.ref(k, value)).find(Boolean)
      } else result[key] = this.result(value)
    }
    return result
  }
}

export function safe(text: string) {
  return screened(text).replace(
    /(?:file:\/\/|\b[A-Za-z]:[\\/]|\/(?:Users|home|private|var|tmp)\/)[^\r\n\t]+/g,
    '[本地路径]',
  )
}
