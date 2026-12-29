type Span = { offset: number; length: number }

// A textarea has no text nodes for Range. Only measure an oversized paragraph,
// and keep the measuring node out of both layout and the accessibility tree.
function linePosition(field: HTMLTextAreaElement, offset: number) {
  const style = getComputedStyle(field)
  const mirror = document.createElement('div')
  mirror.setAttribute('aria-hidden', 'true')
  mirror.style.cssText =
    'position:fixed;left:0;top:0;pointer-events:none;visibility:hidden;box-sizing:border-box;overflow:hidden'
  for (const key of [
    'font-family',
    'font-size',
    'font-weight',
    'font-style',
    'line-height',
    'letter-spacing',
    'word-spacing',
    'tab-size',
    'word-break',
    'direction',
    'text-indent',
    'padding',
  ])
    mirror.style.setProperty(key, style.getPropertyValue(key))
  // The native textarea editor preserves line breaks even when its outer
  // computed style reports normal whitespace.
  mirror.style.whiteSpace = field.wrap === 'off' ? 'pre' : 'pre-wrap'
  mirror.style.overflowWrap = 'break-word'
  mirror.style.width = field.clientWidth + 'px'
  const content = document.createTextNode(field.value)
  mirror.append(content)
  document.body.append(mirror)
  try {
    const range = document.createRange()
    range.setStart(content, offset)
    range.setEnd(content, Math.min(content.length, offset + 1))
    const line = range.getBoundingClientRect()
    return line.top - mirror.getBoundingClientRect().top + line.height / 2
  } finally {
    mirror.remove()
  }
}

export function focusPassage(id: string | undefined, span?: Span, baseline?: string) {
  if (!id) return
  requestAnimationFrame(() => {
    if (document.querySelector('dialog[open]')) return
    const field = document.getElementById(id)?.querySelector('textarea')
    if (!field || !field.closest('.manuscript')) return
    const match =
      span &&
      (baseline === undefined || baseline === field.value) &&
      span.offset >= 0 &&
      span.length >= 0 &&
      span.offset + span.length <= field.value.length
    field.focus({ preventScroll: true })
    if (match) field.setSelectionRange(span.offset, span.offset + span.length)
    const pane = field.closest<HTMLElement>('.scroller')
    if (!pane || field.clientHeight < pane.clientHeight * 0.7) {
      field.scrollIntoView({ block: 'center' })
      return
    }
    const offset = match ? span.offset : field.selectionStart
    const middle = offset ? linePosition(field, offset) : 0
    const bar = pane.querySelector<HTMLElement>('.writebar')?.offsetHeight ?? 0
    const top = field.getBoundingClientRect().top - pane.getBoundingClientRect().top
    pane.scrollTop += top + middle - (pane.clientHeight + bar) / 2
  })
}
