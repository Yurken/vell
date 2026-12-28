import type { Source } from '../../shared/model'

// Only text layers mounted by an active reader can provide a verifiable citation.
// Re-read the range on demand, so the popup's last selection cannot leak to a new page.
type Extractor = (range: Range) => Source[]
const layers = new WeakMap<Element, Extractor>()
export function registerSelection(first: Element, second: Element | undefined, extract: Extractor) {
  const pages = second ? [first, second] : [first]
  pages.forEach((el) => layers.set(el, extract))
  return () => {
    for (const el of pages) if (layers.get(el) === extract) layers.delete(el)
  }
}
export function readerSelection(selection: Selection | null) {
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return []
  const range = selection.getRangeAt(0)
  const node = range.startContainer
  let el: Element | null = node instanceof Element ? node : node.parentElement
  while (el?.isConnected) {
    const extract = layers.get(el)
    if (extract) return extract(range)
    el = el.parentElement
  }
  return []
}
