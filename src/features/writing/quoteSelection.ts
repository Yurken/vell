import type { KeyboardEvent } from 'react'

// A read-only textarea may have no visible caret on initial keyboard focus.
// Start a selection at the caret. Once a range exists, leave extension,
// scrolling and direction changes to the platform.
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
  if (el.selectionStart !== el.selectionEnd || typeof Intl.Segmenter !== 'function') return
  const previous = event.key === 'ArrowLeft'
  const at = el.selectionStart - (previous ? 1 : 0)
  const glyph = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(el.value).containing(at)
  if (!glyph) return
  event.preventDefault()
  el.setSelectionRange(glyph.index, glyph.index + glyph.segment.length, previous ? 'backward' : 'forward')
}
