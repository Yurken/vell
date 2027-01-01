import { paperTab, type Project } from '../../shared/model'
import type { Hit } from '../workspace/find'
import { screened, type kinds, type ReadField } from '../assistant/projectRecords'
import { workspaceRecords } from './workspaceRecords'
import { contentBoundary } from './sections'
import { markdownTitle } from '../notes/markdown'

// Use public workspace fields plus the same comparison cells and study text
// as exact search. Do not pass the assistant's broader records to MCP.
function* sharedRows(project: Project): ReturnType<typeof workspaceRecords> {
  const papers = project.papers.map((p) => ({ ...p, fileName: '' }))
  yield* workspaceRecords({ ...project, papers, plots: undefined }, false)
  for (const paper of papers) {
    for (const field of ['method', 'dataset', 'result'] as const) {
      if (!paper[field]) continue
      yield {
        id: 'matrix:' + paper.id + ':' + field,
        title: paper[field],
        excerpt: true,
        hit: {
          tab: 'matrix',
          category: '文献对比',
          comparisonId: paper.id,
          matrixCell: { paperId: paper.id, field },
        },
      }
    }
    for (const study of paper.studies ?? []) {
      if (study.paperId !== paper.id) continue
      yield {
        id: 'study:' + study.id,
        title: study.text,
        excerpt: true,
        hit: { tab: paperTab(paper.id), category: study.task, studyId: study.id },
      }
    }
  }
}

// One locator per searchable row. Local ids are never returned to the
// assistant, which addresses a record by its per-task alias.
function locator(hit: Target['hit']): [keyof typeof kinds, string] {
  if (hit.annotationId) return ['annotation', hit.annotationId]
  if (hit.studyId) return ['study', hit.studyId]
  if (hit.comparisonId) return ['paper', hit.comparisonId]
  if (hit.paperId) return ['paper', hit.paperId]
  if (hit.candidateId) return ['candidate', hit.candidateId]
  if (hit.noteId) return ['note', hit.noteId]
  if (hit.draftId) return ['draft', hit.draftId]
  if (hit.mindMapId) return ['mindmap', hit.mindMapId]
  if (hit.planId) return ['plan', hit.planId]
  if (hit.runId) return ['run', hit.runId]
  if (hit.review) return ['submission', hit.review.submissionId]
  return ['project', hit.projectId]
}

// Match workspaceRecords' inline title and field slots before filtering
// empty values. A note's text can be inline or in its first body field.
function readFields(hit: Omit<Hit, 'title'>): (ReadField | undefined)[] {
  if (hit.runId) return [undefined, 'result', 'interpretation']
  if (hit.noteId) return ['text', 'text', 'webTitle', 'web', 'pdf']
  if (hit.annotationField === 'quote') return ['pdf']
  return []
}

export function* searchable(projects: Project[], splitFields = false) {
  for (const project of projects) {
    for (const row of sharedRows(project)) {
      const { source, category, ...target } = row.hit
      const inline = row.excerpt && !target.texMatch
      const title = inline ? '' : screened(row.title)
      const slots = readFields(row.hit)
      const values = [inline ? row.title : '', ...(row.fields ?? [])].flatMap((value, i) =>
        value ? [{ value, field: slots[i] }] : [],
      )
      const raw = values.map((v) => v.value).join('\n')
      const text = screened(raw)
      const hit = {
        ...target,
        projectId: project.id,
        category: screened(category),
        ...(target.tab.startsWith('pdf:') && { paperId: target.tab.slice(4) }),
        ...(source && { page: source.page }),
      }
      const [kind, localId] = locator(hit)
      const record = {
        hit,
        kind,
        localId,
        title: title.slice(0, contentBoundary(title, 0, 120)).replace(/[\uD800-\uDBFF]$/u, ''),
        anchored: raw === text,
      }
      const identifierTitle = inline && target.noteId ? markdownTitle(text).title : title
      // Like the project search dialog, keep TeX source and bibliography files
      // searchable locally without embedding their names or contents.
      const keywordOnly = !!target.texMatch
      // Never split a redaction covering multiple fields (e.g. a private
      // key). The projection as a whole governs what can be embedded.
      if (splitFields && values.length > 1) {
        const parts = values.map(({ value }) =>
          raw === text ? value : screened(value).replace(/\r\n?/g, '\n'),
        )
        if (raw === text || parts.join('\n') === text) {
          for (const [index, part] of parts.entries())
            yield { record, title: index ? '' : title, identifierTitle, text: part, field: values[index].field, keywordOnly }
          continue
        }
      }
      yield { record, title, identifierTitle, text, field: values.length === 1 ? values[0].field : undefined, keywordOnly }
    }
  }
}

export type Target = {
  hit: Omit<Hit, 'title' | 'source'> & { projectId: string; paperId?: string; page?: number }
  kind: keyof typeof kinds
  localId: string
  title: string
  anchored: boolean
}

// Sending a chat message can clone a project without changing its searchable
// content. Check the actual research fields before granting a new service access.
export function sameSearchRecords(original: Project, current: Project) {
  const live = searchable([current], true)
  for (const row of searchable([original], true)) {
    const next = live.next()
    if (
      next.done ||
      row.text !== next.value.text ||
      row.title !== next.value.title ||
      row.field !== next.value.field ||
      JSON.stringify(row.record.hit) !== JSON.stringify(next.value.record.hit)
    )
      return false
  }
  return !!live.next().done
}
