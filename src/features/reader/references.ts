import type { Project, Source } from '../../shared/model'
import { columns, keys } from '../library/shared'
import { mindMapReferences } from '../mindmap/references'
import { noteTitle } from '../notes/markdown'
import { blockOrigins } from '../research/timeline'
import { texPaperUses } from '../writing/texLinks'
import type { Hit } from '../workspace/shared'

export type ReaderReference = { key: string; page?: number; hit: Hit; excerpt?: string }

export function readerReferences(project: Project, paperId: string, pageCount: number) {
  const paper = project.papers.find((item) => item.id === paperId)
  if (!paper) return []
  const results: ReaderReference[] = []
  const seen = new Set<string>()
  // Several observations may cite the same page for one paragraph. A reader
  // visits that paragraph once per page, even when its quotes are different.
  function add(source: Source | undefined, target: string, hit: Hit) {
    if (
      source?.paperId !== paperId ||
      !Number.isInteger(source.page) ||
      source.page < 1 ||
      source.page > pageCount
    )
      return
    const key = source.page + '|' + hit.tab + '|' + target
    if (seen.has(key)) return
    seen.add(key)
    results.push({ key, page: source.page, hit })
  }
  const notes = new Map<string, Source>()
  for (const note of project.notes) {
    if (note.source?.paperId !== paperId) continue
    notes.set(note.id, note.source)
    add(note.source, note.id, { tab: 'notes', category: '笔记', title: noteTitle(note), noteId: note.id })
    for (const { source } of note.premises ?? [])
      add(source, note.id, { tab: 'notes', category: '笔记前提', title: noteTitle(note), noteId: note.id })
  }
  for (const { source, key, hit } of mindMapReferences(project, paperId)) add(source, key, hit)
  const live = new Map(project.runs.map((run) => [run.id, run.source]))
  for (const draft of project.drafts) {
    const runs = draft.frozenRuns?.length ? new Map(live) : live
    for (const run of draft.frozenRuns ?? []) runs.set(run.id, run.source)
    for (const [i, block] of draft.blocks.entries()) {
      const sources = blockOrigins(block, runs)
      if (!block.source && !block.extraSources?.length && block.noteId) {
        const viaNote = notes.get(block.noteId)
        if (viaNote) sources.push(viaNote)
      }
      for (const source of sources)
        add(source, draft.id + '/' + block.id, {
          tab: 'write',
          category: '文稿',
          title: draft.title + ' · 第 ' + (i + 1) + ' 段' + excerpt(block.text),
          draftId: draft.id,
          passage: { blockId: block.id, offset: 0, length: 0 },
        })
    }
  }
  // A submission can outlive a draft or an experiment. Never follow a
  // current note or a corrected experiment on behalf of a frozen submission.
  for (const entry of project.submissions) {
    const copy = entry.snapshot
    if (!copy) continue
    const runs = new Map(copy.runs?.map((run) => [run.id, run.source]))
    for (const [i, block] of copy.blocks.entries()) {
      for (const source of blockOrigins(block, runs))
        add(source, entry.id + '/' + block.id, {
          tab: 'submission',
          category: '送审稿',
          title:
            entry.venue + ' · 第 ' + (entry.round ?? 1) + ' 轮 · 第 ' + (i + 1) + ' 段' + excerpt(block.text),
          review: { submissionId: entry.id },
          submitted: true,
          submittedBlockId: block.id,
        })
    }
  }
  for (const run of project.runs)
    add(run.source, run.id, { tab: 'experiments', category: '实验', title: run.name, runId: run.id })
  for (const plan of project.plans ?? []) {
    const latest = plan.versions[0]
    if (latest)
      for (const { source } of latest.sources)
        add(source, plan.id, {
          tab: 'home',
          category: '研究计划',
          title: plan.kind + excerpt(latest.text),
          planId: plan.id,
        })
  }
  for (const field of keys) {
    const source = paper.evidence?.[field]
    if (paper[field]?.trim() && source)
      add(source, field, {
        tab: 'matrix',
        category: '文献对比',
        title: columns[field] + excerpt(paper[field]),
        matrixCell: { paperId, field },
        source,
      })
  }
  results.sort((a, b) => a.page! - b.page!)
  for (const use of texPaperUses(project, paperId)) {
    const { draftId, draftTitle, fileName, citationKey, occurrence, offset, length, matchedBy } = use
    results.push({
      key: JSON.stringify([draftId, fileName, citationKey, occurrence]),
      excerpt: use.excerpt,
      hit: {
        tab: 'write',
        category: 'LaTeX',
        draftId,
        title: [
          draftTitle,
          fileName,
          '第 ' + occurrence + ' 处',
          matchedBy === 'doi' ? 'DOI 一致' : '题名和年份一致',
        ].join(' · '),
        texMatch: { name: fileName, offset, length },
      },
    })
  }
  return results
}

function excerpt(text: string) {
  const line = text.trim().replace(/\s+/g, ' ')
  return line ? ' · ' + (line.length > 120 ? line.slice(0, 120) + '…' : line) : ''
}

export function referencePages(list: ReaderReference[]) {
  const groups = new Map<number | undefined, ReaderReference[]>()
  for (const row of list) {
    const group = groups.get(row.page)
    if (group) group.push(row)
    else groups.set(row.page, [row])
  }
  return [...groups]
}
