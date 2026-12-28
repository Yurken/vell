import type { GlyphRun, Rect, Span, TextMap } from './shared'

// DOM Range boundaries sometimes refer to the layer or a span, not its Text
// node. Resolve the first and last intersected runs instead of matching text.
export function selectedOffsets(map: TextMap, range: Range): Span | null {
  if (range.collapsed || !map.layer.contains(range.commonAncestorContainer)) return null
  let start = -1
  let end = -1
  for (const run of map.runs) {
    if (!range.intersectsNode(run.node)) continue
    const from = range.startContainer === run.node ? range.startOffset : 0
    const to = range.endContainer === run.node ? range.endOffset : run.node.length
    if (to <= from) continue
    if (start < 0) start = run.start + from
    end = run.start + to
  }
  return start < 0 ? null : { start, end }
}

export function marksForRange(runs: GlyphRun[], span: Span, container: DOMRect) {
  const rects: Rect[] = []
  const range = document.createRange()
  for (const run of runs) {
    if (run.start >= span.end) break
    if (run.end <= span.start) continue
    range.setStart(run.node, Math.max(span.start - run.start, 0))
    range.setEnd(run.node, Math.min(span.end, run.end) - run.start)
    for (const r of range.getClientRects()) {
      if (!r.width || !r.height) continue
      rects.push({
        left: r.left - container.left,
        top: r.top - container.top,
        width: r.width,
        height: r.height,
      })
    }
  }
  return rects
}
