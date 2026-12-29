import type { KeyboardEvent } from 'react'

// Some WebKit builds leave the focus edge fixed after the first Shift+Arrow
// in a read-only field. Extend from the active end without splitting a grapheme.
export function beginQuoteSelection(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (
    event.defaultPrevented ||
    event.nativeEvent.isComposing ||
    !event.shiftKey ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
  )
    return
  const el = event.currentTarget
  if (typeof Intl.Segmenter !== 'function') return
  const { selectionStart: start, selectionEnd: end } = el
  const backward = el.selectionDirection === 'backward'
  const anchor = backward ? end : start
  const focus = backward ? start : end
  const previous = event.key === 'ArrowLeft'
  const at = previous ? focus - 1 : focus
  const glyph = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(el.value).containing(at)
  if (!glyph) return
  event.preventDefault()
  if (start === end) {
    el.setSelectionRange(glyph.index, glyph.index + glyph.segment.length, previous ? 'backward' : 'forward')
    return
  }
  const next = previous ? glyph.index : glyph.index + glyph.segment.length
  el.setSelectionRange(Math.min(anchor, next), Math.max(anchor, next), next < anchor ? 'backward' : 'forward')
}
