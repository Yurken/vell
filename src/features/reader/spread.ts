import type { Source } from '../../shared/model'
import { selectedOffsets } from './selection'
import { sourceAt, type TextMap } from './shared'

export const gutter = 14
export function pageLayout(page: number, count: number, width: number, requested = false) {
  const available = count > 1 && width >= 540
  const paired = available && requested
  const first = paired ? page - ((page - 1) % 2) : page
  const second = paired && first < count ? first + 1 : 0
  return {
    paired,
    available,
    first,
    second,
    width: paired ? Math.floor((width - gutter) / 2) : width,
    previous: first > 1 ? Math.max(1, first - (paired ? 2 : 1)) : undefined,
    next: first + (paired ? 2 : 1) <= count ? first + (paired ? 2 : 1) : undefined,
  }
}

export function selectionSources(paperId: string, maps: Map<number, TextMap>, range: Range) {
  if (range.collapsed) return []
  // Both endpoints must be in this reader. Walk in document order even if
  // the user dragged backwards or a later page finished rendering first.
  const entries = [...maps]
  const first = entries.find(([, map]) => map.layer.contains(range.startContainer))?.[0]
  const last = entries.find(([, map]) => map.layer.contains(range.endContainer))?.[0]
  if (!first || !last || first > last) return []
  const sources: Source[] = []
  for (let page = first; page <= last; page++) {
    const map = maps.get(page)
    if (!map) return []
    const part = range.cloneRange()
    if (page !== first) part.setStart(map.layer, 0)
    if (page !== last) part.setEnd(map.layer, map.layer.childNodes.length)
    const span = selectedOffsets(map, part)
    const source = span && sourceAt(paperId, page, map.text, span)
    if (source) sources.push(source)
  }
  return sources
}
