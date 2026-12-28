import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

type Item = NonNullable<Awaited<ReturnType<PDFDocumentProxy['getOutline']>>>[number]
type Entry = { title: string; depth: number; dest: Item['dest'] }

// Keep document links inside this reader. External URLs and actions embedded
// in the outline are never passed to the browser or the desktop host.
function flatten(nodes: Item[], depth: number, rows: Entry[]) {
  for (const node of nodes) {
    if (node.title && node.dest) rows.push({ title: node.title, depth, dest: node.dest })
    if (node.items?.length) flatten(node.items, depth + 1, rows)
  }
}

export function usePdfOutline(pdf: PDFDocumentProxy, onPage: (page: number) => void) {
  const [entries, setEntries] = useState<Entry[]>([])
  const [open, setOpen] = useState(false)
  const [error, setError] = useState(false)
  const ticket = useRef<symbol | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    void pdf
      .getOutline()
      .then((nodes) => {
        if (cancelled || !nodes) return
        const rows: Entry[] = []
        flatten(nodes, 0, rows)
        setEntries(rows)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
      ticket.current = undefined
    }
  }, [pdf])

  function close() {
    ticket.current = undefined
    setOpen(false)
    setError(false)
  }

  async function choose({ dest }: Entry) {
    const id = Symbol()
    ticket.current = id
    setError(false)
    try {
      const target = typeof dest === 'string' ? await pdf.getDestination(dest) : dest
      const ref = target?.[0]
      const index = typeof ref === 'number' ? ref : await pdf.getPageIndex(ref)
      if (id !== ticket.current) return
      if (!Number.isInteger(index) || index < 0 || index >= pdf.numPages) throw new Error()
      close()
      onPage(index + 1)
    } catch {
      if (id === ticket.current) setError(true)
    }
  }
  return { entries, open, show: () => setOpen(true), close, choose, error }
}
