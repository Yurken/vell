import type { Message, Paper, Project, Source } from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { matrixScope } from './matrixRequest'
import { validEvidence } from './reviewHistory'
import { effectiveSelection } from './shared'

export type CaptureDraft = {
  paperId: string
  byPage: boolean
  pages: Map<string, number>
  items: Source[]
}

// Unsent selections are a short-lived local draft. They are never assistant
// attachments and never part of the workspace, backups or project exports.
type Scope = Pick<Project, 'id' | 'sessionId'>
const drafts = new Map<string, { sessionId: string; draft: CaptureDraft }>()
export function previousCapture({ id, sessionId }: Scope) {
  const saved = drafts.get(id)
  return saved?.sessionId === sessionId ? saved.draft : undefined
}
export function rememberCapture({ id, sessionId }: Scope, draft?: CaptureDraft) {
  drafts.delete(id)
  if (!draft) return
  if (drafts.size >= 4) drafts.delete(drafts.keys().next().value!)
  drafts.set(id, { sessionId, draft })
}

export function inBounds(items: Source[]) {
  return items.length <= 24 && items.reduce((count, item) => count + item.quote.length, 0) <= 52000
}

function selectable(source: Source) {
  return (
    validEvidence(source.paperId, source) && !!source.quote.trim() && (!source.rect || !!source.textRegion)
  )
}

export function messageEvidence(message: Message) {
  const { materialLabels: labels, materialSources, source, matrix, question, busy, unsent } = message
  if (!matrix || busy || unsent || !labels || (materialSources && source)) return
  if (message.matrixRetry && (!message.error || materialSources || source)) return
  const items = message.matrixRetry ?? materialSources ?? (source ? [source] : [])
  if (labels.length !== items.length || !inBounds(items) || !items.every(selectable)) return
  const materials = items.map((s, i) => ({ matrix: true, label: labels[i], text: s.quote, source: s }))
  if (!matrixScope(question, materials, false)) return
  const byId = new Map<string, string>(),
    byNumber = new Map<string, string>()
  for (const [i, s] of items.entries()) {
    const number = labels[i].split(' · ')[1]
    if (
      !labels[i].endsWith(' · 第 ' + s.page + ' 页') ||
      (byId.has(s.paperId) && byId.get(s.paperId) !== number) ||
      (byNumber.has(number) && byNumber.get(number) !== s.paperId)
    )
      return
    byId.set(s.paperId, number)
    byNumber.set(number, s.paperId)
  }
  return items
}

export function comparisonPapers(project: Project) {
  const chosen = effectiveSelection(project)
  const accepts = (p: Pick<Paper, 'id' | 'screening'>) =>
    p.screening?.status !== 'excluded' && (!chosen.size || chosen.has(p.id))
  return { papers: project.papers.filter(accepts), missing: project.candidates?.filter(accepts).length ?? 0 }
}

export function restoreCapture(papers: Paper[], items: Source[], saved?: CaptureDraft) {
  const ids = new Set(papers.filter((p) => p.screening?.status !== 'excluded').map((p) => p.id))
  const pages = new Map<string, number>()
  const seen = new Set<string>()
  const valid = items.filter((source) => {
    if (!ids.has(source.paperId) || !selectable(source)) return false
    const key = anchorKey(source)
    if (seen.has(key)) return false
    seen.add(key)
    pages.set(source.paperId, source.page)
    return true
  })
  if (saved) for (const [id, n] of saved.pages) if (ids.has(id)) pages.set(id, n)
  const preferred = saved && ids.has(saved.paperId) ? saved.paperId : valid[0]?.paperId
  return {
    paperId: preferred ?? papers[0]?.id ?? '',
    pages,
    items: valid,
    byPage: saved?.byPage ?? false,
  }
}
