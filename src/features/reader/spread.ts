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

export function selectionSources(
  paperId: string,
  first: number,
  left: TextMap,
  range: Range,
  right?: TextMap,
) {
  if (range.collapsed) return []
  const sources: Source[] = []
  function append(map: TextMap, page: number, r: Range) {
    const span = selectedOffsets(map, r)
    const source = span && sourceAt(paperId, page, map.text, span)
    if (source) sources.push(source)
  }
  // A Range is always in document order, even for a backwards mouse drag.
  // Intersect just the two text layers; never include controls or neighboring panels.
  if (left.layer.contains(range.commonAncestorContainer)) append(left, first, range)
  else if (right?.layer.contains(range.commonAncestorContainer)) append(right, first + 1, range)
  else if (right && left.layer.contains(range.startContainer) && right.layer.contains(range.endContainer)) {
    const a = range.cloneRange(),
      b = range.cloneRange()
    a.setEnd(left.layer, left.layer.childNodes.length)
    b.setStart(right.layer, 0)
    append(left, first, a)
    append(right, first + 1, b)
  }
  return sources
}
