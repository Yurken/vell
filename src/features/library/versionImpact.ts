import {
  blockSources,
  paperTab,
  type Block,
  type Paper,
  type Project,
  type Source,
  type Snapshot,
} from '../../shared/model'
import { noteTitle } from '../notes/markdown'
import { mindMapReferences } from '../mindmap/references'
import { anchorKey } from '../reader/annotations'
import { rangeLabel, taskLabel } from '../reader/studyRecords'
import { blockOrigins } from '../research/timeline'
import type { Hit } from '../workspace/shared'
import { columns, keys } from './shared'

export type ReviewAction = { annotationId: string } | { draftId: string; blockId: string }
export type Use = { category: string; title: string; hit?: Hit; action?: ReviewAction }
export type VersionAnchor = { key: string; source: Source; uses: Use[] }
export const sourceKey = (s: Source) => anchorKey(s) + (s.textRegion ? 'ocr' : '')
const excerpt = (value: string) => value.trim().replace(/\s+/g, ' ').slice(0, 94)

// Reader navigation coalesces multiple selections on the same page. Here each
// exact selection has its own verification, even within a single paragraph.
export function versionImpact(p: Project, paper: Paper) {
  const groups = new Map<string, VersionAnchor>()
  function add(
    source: Source | undefined,
    category: string,
    title: string,
    target?: Omit<Hit, 'category' | 'title'>,
    action?: ReviewAction,
  ) {
    if (source?.paperId !== paper.id) return
    const key = sourceKey(source)
    const row = groups.get(key) ?? { key, source, uses: [] as Use[] }
    row.uses.push({ category, title, action, hit: target && { ...target, title, category } })
    groups.set(key, row)
  }
  for (const mark of paper.annotations ?? [])
    add(mark.source, '标注', excerpt(mark.note) || '原文标注', undefined, { annotationId: mark.id })
  const notes = new Map<string, Source>()
  for (const note of p.notes) {
    if (note.source) notes.set(note.id, note.source)
    add(note.source, '笔记', excerpt(noteTitle(note)), { tab: 'notes', noteId: note.id })
    for (const { source } of note.premises ?? [])
      add(source, '笔记前提', excerpt(noteTitle(note)), { tab: 'notes', noteId: note.id })
  }
  for (const { note } of p.deletedNotes ?? []) {
    add(note.source, '已删除笔记', excerpt(noteTitle(note)))
    for (const { source } of note.premises ?? []) add(source, '已删除笔记前提', excerpt(noteTitle(note)))
  }
  for (const { source, hit } of mindMapReferences(p, paper.id)) add(source, hit.category, hit.title, hit)
  for (const k of keys) {
    const source = paper.evidence?.[k]
    add(source, '文献对比', columns[k] + ' · ' + excerpt(paper[k]), {
      tab: 'matrix',
      matrixCell: { paperId: paper.id, field: k },
      source,
    })
    for (const item of paper.checks?.[k]?.history ?? [])
      add(item.source, '对比历史', columns[k] + ' · ' + excerpt(item.text))
  }
  for (const plan of p.plans ?? [])
    plan.versions.forEach((v, i) => {
      for (const row of v.sources)
        add(
          row.source,
          i ? '计划版本' : '研究计划',
          excerpt(v.text),
          i ? undefined : { tab: 'home', planId: plan.id },
        )
    })
  for (const run of p.runs) add(run.source, '实验', run.name, { tab: 'experiments', runId: run.id })
  const activeRuns = new Map(p.runs.map((r) => [r.id, r.source]))
  function origins(b: Block, runs: typeof activeRuns, live = false) {
    const sources = blockOrigins(b, runs)
    if (live && b.noteId && !blockSources(b).length) {
      const viaNote = notes.get(b.noteId)
      if (viaNote) sources.push(viaNote)
    }
    if (live && b.matrixCell?.paperId === paper.id) {
      const evidence = paper.evidence?.[b.matrixCell.field]
      if (evidence) sources.push(evidence)
    }
    return new Map(sources.map((s) => [sourceKey(s), s]))
  }
  function frozen(copy: Snapshot, label: string, submissionId?: string) {
    const runs = new Map(copy.runs?.map((r) => [r.id, r.source]))
    for (const [i, b] of copy.blocks.entries())
      for (const s of origins(b, runs).values())
        add(
          s,
          submissionId ? '送审稿' : '文稿版本',
          label + ' · 第 ' + (i + 1) + ' 段',
          submissionId
            ? {
                tab: 'submission',
                submitted: true,
                submittedBlockId: b.id,
                review: { submissionId },
              }
            : undefined,
        )
  }
  for (const d of p.drafts) {
    const runs = d.frozenRuns?.length ? new Map(activeRuns) : activeRuns
    for (const run of d.frozenRuns ?? []) runs.set(run.id, run.source)
    for (const [i, b] of d.blocks.entries()) {
      const current = d.id === p.draftId
      const direct = new Set(blockSources(b).map(sourceKey))
      for (const [key, source] of origins(b, runs, true)) {
        const editable = current && direct.has(key) && !b.section && b.text.trim()
        add(
          source,
          current ? '当前文稿' : '其他文稿',
          d.title + ' · 第 ' + (i + 1) + ' 段 · ' + excerpt(b.text),
          { tab: 'write', draftId: d.id, passage: { blockId: b.id, offset: 0, length: 0 } },
          editable ? { draftId: d.id, blockId: b.id } : undefined,
        )
      }
    }
    for (const v of d.versions)
      frozen(v, d.title + ' · ' + (v.label || new Date(v.created).toLocaleString('zh-CN')))
  }
  for (const s of p.submissions)
    if (s.snapshot) frozen(s.snapshot, s.venue + ' · 第 ' + (s.round ?? 1) + ' 轮', s.id)
  for (const s of paper.studies ?? [])
    add({ paperId: s.paperId, page: s.start, quote: '' }, '研读记录', taskLabel(s) + ' · ' + rangeLabel(s), {
      tab: paperTab(s.paperId),
      studyId: s.id,
    })
  return Array.from(groups.values()).sort((a, b) => a.source.page - b.source.page)
}
