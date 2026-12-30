import { useLayoutEffect, useRef, useState } from 'react'
import type { LineTranslation } from '../../shared/model'
import { useLatest } from '../../shared/useLatest'
import type { RenderedPage } from './usePdfPage'
import type { TranslationChange } from './lineTranslations'
import { fitTranslation, selectionBoxes, type Slot, type Substitution } from './inPlace'

type Props = {
  page: RenderedPage
  entries: LineTranslation[]
  change: (change: TranslationChange) => void
  browse: (first: string) => void
}

type Row = Substitution & { id: string; passage: string; first: boolean; label: string; hidden: boolean }
type Anchored = { entry: LineTranslation; slots: Slot[] }

// Neighbouring selections can continue the same sentence. Flow only
// uninterrupted, aligned lines in one column without merging stored entries.
function continues(a: Anchored, b: Anchored, text: string) {
  if (a.slots.length !== 1 || b.slots.length !== 1 || a.entry.hidden || b.entry.hidden) return false
  const { source, language } = a.entry
  const start = b.entry.source.start
  if (language !== b.entry.language || source.end > start || /[。！？.!?]$/.test(source.quote)) return false
  if (text.slice(source.end, start).trim()) return false
  const [prev] = a.slots,
    [next] = b.slots
  return (
    Math.abs(next.left - prev.left) < prev.fontSize * 0.5 &&
    Math.abs(next.top - prev.top - prev.height) < prev.fontSize * 0.35 &&
    Math.abs(next.fontSize - prev.fontSize) < prev.fontSize * 0.1
  )
}

function place(page: RenderedPage, entries: LineTranslation[], family: string) {
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return []
  // Measure the overlay's typeface, independently of the PDF.js selection layer.
  ctx.font = '100px ' + family
  ctx.fontKerning = 'normal'
  const widths = new Map<string, number>()
  function measure(text: string) {
    const cached = widths.get(text)
    if (cached !== undefined) return cached
    const width = ctx!.measureText(text).width / 100
    widths.set(text, width)
    return width
  }
  const passages: Anchored[][] = []
  for (const entry of entries.sort((a, b) => a.source.start - b.source.start)) {
    try {
      const slots = selectionBoxes(page, entry.source)
      if (!slots.length) continue
      const item = { entry, slots }
      const group = passages.at(-1)
      if (group && continues(group.at(-1)!, item, page.map.text)) group.push(item)
      else passages.push([item])
    } catch {
      // A stale anchor must never cover a different sentence or block its neighbours.
    }
  }
  const rows: Row[] = []
  for (const group of passages) {
    if (group.length > 1) {
      const text = group.map(({ entry }) => entry.text.trim()).join('\n')
      const values = fitTranslation(
        text,
        group.map(({ slots }) => slots[0]),
        measure,
      )
      // Keep each original hit target. A hold reveals the complete passage,
      // and an overflowing selection must retain its own full-text action.
      if (!values.some((v) => v.more)) {
        values.forEach((row, i) => {
          const { id, text } = group[i].entry
          rows.push({ ...row, id, first: true, label: text, hidden: false, passage: group[0].entry.id })
        })
        continue
      }
    }
    for (const {
      entry: { id, text, hidden },
      slots,
    } of group) {
      const values = fitTranslation(text, slots, measure)
      values.forEach((row, i) =>
        rows.push({ ...row, id, first: !i, label: text, hidden: !!hidden, passage: id }),
      )
    }
  }
  return rows
}

// Leave the PDF.js text layer in charge of drag selection, text search and
// copy. A short stationary click switches the saved view. A hold only peeks.
export function InPlaceLayer({ page, entries, change, browse }: Props) {
  const key = JSON.stringify(entries.filter((row) => row.source.page === page.page))
  const overlay = useRef<HTMLDivElement>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [peek, setPeek] = useState('')
  const [hover, setHover] = useState('')
  const [selecting, setSelecting] = useState(false)
  const click = useLatest((row: Row) => {
    change({ action: row.hidden ? 'show' : 'hide', ids: [row.id] })
  })
  useLayoutEffect(() => {
    const next = place(page, JSON.parse(key), getComputedStyle(overlay.current!).fontFamily)
    setRows(next)
    setPeek('')
    setHover('')
    const paper = page.map.layer.parentElement
    if (!next.length || !paper) return
    const view = paper.ownerDocument.defaultView!
    const events = new AbortController()
    const { signal } = events
    // Reveal the original while dragging, so the native text selection
    // remains visible and accurately previews what will be copied or cited.
    function selection() {
      const range = view.getSelection()
      setSelecting(
        !!range?.rangeCount && !range.isCollapsed && range.getRangeAt(0).intersectsNode(page.map.layer),
      )
    }
    paper.ownerDocument.addEventListener('selectionchange', selection, { signal })
    selection()
    let pressed: { row: Row; x: number; y: number; pointer: number; held: boolean } | undefined
    let timer = 0
    function hit(e: PointerEvent) {
      const rect = paper!.getBoundingClientRect()
      const x = ((e.clientX - rect.left) * page.width) / rect.width
      const y = ((e.clientY - rect.top) * page.height) / rect.height
      const matches = next.filter(
        (r) => x >= r.left && x < r.left + r.width && y >= r.top && y < r.top + r.height,
      )
      return matches.find((r) => !r.hidden) ?? matches.at(-1)
    }
    function clear() {
      view.clearTimeout(timer)
      pressed = undefined
      setPeek('')
    }
    paper.addEventListener(
      'pointermove',
      (e) => {
        if (!e.buttons) setHover(hit(e)?.id ?? '')
      },
      { signal },
    )
    paper.addEventListener('pointerleave', () => setHover(''), { signal })
    paper.addEventListener(
      'pointerdown',
      (e) => {
        if (!e.isPrimary || e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return
        const row = hit(e)
        if (!row) return
        clear()
        pressed = { row, x: e.clientX, y: e.clientY, pointer: e.pointerId, held: false }
        timer = view.setTimeout(() => {
          if (!pressed) return
          pressed.held = true
          if (!row.hidden) setPeek(row.passage)
        }, 230)
      },
      { signal },
    )
    view.addEventListener(
      'pointermove',
      (e) => {
        if (pressed && Math.hypot(pressed.x - e.clientX, pressed.y - e.clientY) > 4) clear()
      },
      { signal },
    )
    view.addEventListener(
      'pointerup',
      (e) => {
        if (!pressed || e.pointerId !== pressed.pointer) return
        const { row, held, x, y } = pressed
        clear()
        if (held || Math.hypot(e.clientX - x, e.clientY - y) > 4 || !view.getSelection()?.isCollapsed) return
        if (hit(e)?.id === row.id && paper.contains(e.target as Node)) click.current(row)
      },
      { signal },
    )
    view.addEventListener('pointercancel', clear, { signal })
    view.addEventListener('blur', clear, { signal })
    return () => {
      events.abort()
      view.clearTimeout(timer)
    }
  }, [key, page, click])
  return (
    <div ref={overlay} className="rd-swaps" hidden={selecting}>
      {rows.map(
        ({ left, top, width, height, fontSize, value, more, first, hidden, id, label, passage }, i) => (
          <button
            key={id + '-' + i}
            type="button"
            className="rd-line-text"
            style={{ left, top, width, height, fontSize }}
            data-original={hidden || peek === passage || undefined}
            data-hover={(hover === id && peek !== passage) || undefined}
            tabIndex={first || more ? 0 : -1}
            aria-label={(hidden ? '显示译文' : more ? '查看完整译文' : '显示原文') + ' · ' + label}
            onClick={() => (more && !hidden ? browse(id) : click.current(rows[i]))}
          >
            {!hidden && <span>{more ? value.slice(0, -1) : value}</span>}
            {!hidden && more && (
              <i
                aria-hidden="true"
                onClick={(e) => {
                  e.stopPropagation()
                  browse(id)
                }}
              >
                …
              </i>
            )}
          </button>
        ),
      )}
    </div>
  )
}
