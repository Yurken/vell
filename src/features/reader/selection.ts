import type { GlyphRun, Rect, Span, TextMap } from './shared'

// Repainting a PDF at a new width replaces its text nodes. Move only the
// endpoints on this page, keeping reversed and multi-page selections intact.
export function selectionAfterRepaint(before: TextMap, after: TextMap) {
  const selection = before.layer.ownerDocument.getSelection()
  if (!selection || selection.isCollapsed || before.text !== after.text) return
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
  if (!anchorNode || !focusNode || (!before.layer.contains(anchorNode) && !before.layer.contains(focusNode)))
    return
  function endpoint(node: Node, offset: number) {
    if (!before.layer.contains(node)) return { node, offset }
    if (node === before.layer && offset <= after.layer.childNodes.length) return { node: after.layer, offset }
    const index = before.runs.findIndex((run) => run.node === node || run.node.parentNode === node)
    const run = after.runs[index]
    if (!run || run.start !== before.runs[index].start || run.end !== before.runs[index].end) return
    const position = node === before.runs[index].node ? offset : offset ? run.node.length : 0
    if (position <= run.node.length) return { node: run.node, offset: position }
  }
  const a = endpoint(anchorNode, anchorOffset)
  const b = endpoint(focusNode, focusOffset)
  return () => {
    if (a?.node.isConnected && b?.node.isConnected)
      selection.setBaseAndExtent(a.node, a.offset, b.node, b.offset)
  }
}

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
