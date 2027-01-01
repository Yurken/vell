import type { Source } from '../../shared/model'
import type { Material } from './materialScope'
import { screened } from './projectRecords'
import { matrixCode } from '../library/matrixRequest'

type Text = { label: string; text: string }
export type Corpus = { pages: (Text & { paperId: string; page: number })[]; runs: Text[] }
export type ScopedRequest = {
  corpus?: Corpus
  matrix?: { code: string; text: string }[]
  // UI-only: the model receives P1, P2, ... rather than file hashes or paths.
  origins: Source[]
}

export function eligibleScope(items: Material[], matrix: boolean, page: boolean) {
  return (
    !page &&
    items.length > 0 &&
    (matrix ||
      items.every(
        (m) =>
          !!(
            m.external &&
            m.source &&
            !m.source.quote &&
            !m.source.rect &&
            m.id === m.source.paperId + '-' + m.source.page
          ) || !!(m.recordProjectId && m.originRunId && m.id === 'run-' + m.originRunId),
      ))
  )
}

export function scopedRequest(items: Material[], matrix: boolean): ScopedRequest | undefined {
  if (!eligibleScope(items, matrix, false)) return
  if (matrix) {
    const rows = items.map((m) => ({ code: matrixCode(m.label) ?? '', text: m.text }))
    if (rows.some((r) => !r.code) || rows.length > 24) return
    return { matrix: rows, origins: [] }
  }
  const corpus: Corpus = { pages: [], runs: [] }
  const origins: Source[] = []
  const ids = new Map<string, string>()
  for (const item of items) {
    const { label, text, source } = item
    if (!text.trim() || text.length > 64000 || label.length > 2048) return
    if (item.originRunId) corpus.runs.push({ label: screened(label), text: screened(text) })
    else if (source) {
      const paperId = ids.get(source.paperId) ?? 'P' + (ids.size + 1)
      ids.set(source.paperId, paperId)
      if (corpus.pages.some((p) => p.paperId === paperId && p.page === source.page)) return
      corpus.pages.push({ paperId, page: source.page, label, text })
      origins.push(source)
    } else return
  }
  if (
    corpus.pages.length > 64 ||
    corpus.runs.length > 24 ||
    new TextEncoder().encode(JSON.stringify(corpus)).length > 670000
  )
    return
  return { corpus, origins }
}

export function pageRange(text: string, count: number) {
  const chosen = new Set<number>()
  for (const part of text.trim().split(/[,，、]/)) {
    const m = /^\s*(\d+)\s*(?:[-–]\s*(\d+))?\s*$/.exec(part)
    if (!m) return
    const from = Number(m[1]),
      to = Number(m[2] ?? m[1])
    if (
      !Number.isSafeInteger(from) ||
      !Number.isSafeInteger(to) ||
      from < 1 ||
      to < from ||
      to > count ||
      to - from >= 64
    )
      return
    for (let i = from; i <= to; i++) {
      chosen.add(i)
      if (chosen.size > 64) return
    }
  }
  return [...chosen]
}
