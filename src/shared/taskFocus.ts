// A clicked button may disappear (e.g. detaching a folder). In that case Esc
// still belongs to the most recently opened visible task in this document.
const tasks = new Map<HTMLElement, () => void>()

export function registerTask(element: HTMLElement, close: () => void) {
  tasks.set(element, close)
  return () => tasks.delete(element)
}

export function dismissTask(doc: Document) {
  for (const [element, close] of Array.from(tasks).reverse()) {
    if (element.ownerDocument !== doc || !element.getClientRects().length) continue
    close()
    return true
  }
  return false
}
