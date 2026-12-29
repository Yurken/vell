import { paperAt, paperTab, type Paper, type Project, type Source, type Viewport } from '../../shared/model'

export function rememberSplit(p: Project) {
  if (!p.split) return
  const current = p.split
  p.lastSplit = structuredClone(current)
  p.recentSplits = [
    structuredClone(current),
    ...(p.recentSplits ?? []).filter((s) => s.paperId !== current.paperId),
  ].slice(0, 16)
}

export function parkedSplit(p: Project) {
  if (!p.pausedSplitDraftId || p.pausedSplitDraftId !== p.draftId) return
  const split = p.lastSplit
  if (split && p.papers.some((f) => f.id === split.paperId)) return structuredClone(split)
}

export function readerPosition(paper: Paper, focus?: Source): Viewport {
  return {
    paperId: paper.id,
    page: paper.page,
    zoom: paper.zoom,
    scroll: paper.scroll,
    spread: paper.spread,
    focus,
  }
}

export function previousPosition(p: Project, paper: Paper) {
  return (
    [p.split, p.lastSplit, ...(p.recentSplits ?? [])].find((s) => s?.paperId === paper.id) ??
    readerPosition(paper)
  )
}

export function splitSelection(p: Project, source: Source) {
  const paper = p.papers.find((f) => f.id === source.paperId)
  if (!paper || source.page < 1 || !Number.isSafeInteger(source.page)) return
  const base = previousPosition(p, paper)
  return { ...base, page: source.page, scroll: 0, focus: source }
}

export function defaultPosition(p: Project) {
  const active = paperAt(p)
  if (active) return readerPosition(active, p.focus)
  const recent = p.lastSplit
  if (recent && p.papers.some((r) => r.id === recent.paperId)) return recent
  const tab = p.tabs.filter((t) => t.startsWith('pdf:')).at(-1)
  const fallback = p.papers.find((f) => paperTab(f.id) === tab) ?? p.papers[0]
  return fallback && previousPosition(p, fallback)
}

export function splitFraction(percent: number, available: number) {
  const min = Math.min(50, Math.max(28, Math.ceil(36000 / Math.max(available, 1))))
  return Math.round(Math.max(min, Math.min(100 - min, Number.isFinite(percent) ? percent : 50)))
}
