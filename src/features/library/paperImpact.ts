import { blockSources, type Block, type Project, type Snapshot } from '../../shared/model'
import { mindMapReferences } from '../mindmap/references'
import { noteTitle } from '../notes/markdown'
import { rangeLabel } from '../reader/studyRecords'

const summary = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 90)
type Impact = { label: string; items: string[] }

export function paperImpact(project: Project, id: string) {
  const groups: Impact[] = []
  function add(label: string, items: string[]) {
    if (items.length) groups.push({ label, items })
  }
  const studies = project.papers.find((f) => f.id === id)?.studies ?? []
  add(
    '研读记录',
    studies.map((s) => (s.figure ? '架构图解' : s.task) + ' · ' + rangeLabel(s)),
  )
  const notes = project.notes.filter((n) => n.source?.paperId === id)
  const removed = (project.deletedNotes ?? []).flatMap((row) =>
    row.note.source?.paperId === id ? [row.note] : [],
  )
  const noteIds = new Set([...notes, ...removed].map((n) => n.id))
  add(
    '笔记',
    notes.map((n) => summary(noteTitle(n)) + ' · 第 ' + n.source!.page + ' 页'),
  )
  add(
    '已删除笔记',
    removed.map((n) => summary(noteTitle(n))),
  )
  add(
    '思维导图',
    Array.from(mindMapReferences(project, id), ({ hit, source }) => hit.title + ' · 第 ' + source.page + ' 页'),
  )
  const currentRuns = new Map(project.runs.map((r) => [r.id, r.source?.paperId]))

  // Historic records use the run references frozen at that point in time.
  // A later correction to a live experiment must not change a sent draft.
  function references(label: string, blocks: Block[], runs: Map<string, string | undefined>, live = false) {
    const hits: number[] = []
    for (const [i, b] of blocks.entries()) {
      if (
        blockSources(b).some((s) => s.paperId === id) ||
        b.matrixCell?.paperId === id ||
        (live && !b.source && b.noteId && noteIds.has(b.noteId)) ||
        (b.runId && runs.get(b.runId) === id) ||
        b.runIds?.some((key) => runs.get(key) === id)
      )
        hits.push(i + 1)
    }
    return hits.length ? label + ' · 第 ' + hits.join('、') + ' 段' : ''
  }
  function snapshot(label: string, v: Snapshot) {
    const runs = new Map(v.runs?.map((r) => [r.id, r.source?.paperId]))
    return references(label, v.blocks, runs) || (v.papers?.some((f) => !f.url && f.id === id) ? label : '')
  }
  const drafts: string[] = [],
    history: string[] = [],
    submitted: string[] = []
  for (const d of project.drafts) {
    const runs = d.frozenRuns ? new Map(currentRuns) : currentRuns
    for (const r of d.frozenRuns ?? []) runs.set(r.id, r.source?.paperId)
    const row = references(d.title, d.blocks, runs, true)
    if (row) drafts.push(row)
    for (const version of d.versions) {
      const old = snapshot(
        d.title + ' · ' + (version.label || new Date(version.created).toLocaleString('zh-CN')),
        version,
      )
      if (old) history.push(old)
    }
  }
  for (const s of project.submissions)
    if (s.snapshot) {
      const row = snapshot(s.venue + (s.round ? ' · 第 ' + s.round + ' 轮' : ''), s.snapshot)
      if (row) submitted.push(row)
    }
  add('文稿', drafts)
  add('文稿版本', history)
  add('送审稿', submitted)
  const plans: string[] = [],
    prior: string[] = []
  for (const item of project.plans ?? []) {
    for (const [i, v] of item.versions.entries()) {
      if (!v.sources.some((s) => s.source.paperId === id)) continue
      const label = item.kind + ' · ' + summary(v.text)
      if (!i) plans.push(label)
      else prior.push(label + ' · ' + new Date(v.created).toLocaleDateString('zh-CN'))
    }
  }
  add('研究计划', plans)
  add('计划版本', prior)
  add(
    '实验',
    project.runs
      .filter((r) => r.source?.paperId === id)
      .map((r) => r.name + ' · 第 ' + r.source!.page + ' 页'),
  )
  add(
    '对话',
    project.messages
      .filter(
        (m) =>
          m.source?.paperId === id ||
          m.proposal?.source?.paperId === id ||
          m.materialSources?.some((s) => s.paperId === id) ||
          m.matrixRetry?.some((s) => s.paperId === id),
      )
      .map((m) => summary(m.question) || '对话材料'),
  )
  return groups
}
