import { useLayoutEffect, useRef, useState } from 'react'
import type { Passage } from './corpus'

export function useSearchSelection(picked: Passage[], select: (items: Passage[]) => void) {
  const [items, setItems] = useState<Passage[]>()
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const next = useRef<{ index: number; action: 'up' | 'down' | 'remove' } | undefined>(undefined)

  useLayoutEffect(() => {
    const focus = next.current
    if (!focus) return
    next.current = undefined
    const row = list.current?.children[focus.index]
    const target =
      row?.querySelector<HTMLButtonElement>('[data-move="' + focus.action + '"]:enabled') ??
      row?.querySelector<HTMLButtonElement>('button:enabled')
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  }, [items])

  function move(index: number, step: 1 | -1) {
    const to = index + step
    if (!items || to < 0 || to >= items.length) return
    const order = items.slice()
    const [item] = order.splice(index, 1)
    order.splice(to, 0, item)
    next.current = { index: to, action: step === -1 ? 'up' : 'down' }
    setItems(order)
  }
  function remove(index: number) {
    if (!items) return
    if (items.length > 1) next.current = { index: Math.min(index, items.length - 2), action: 'remove' }
    setItems(items.filter((_, i) => i !== index))
  }
  function close(confirm: boolean) {
    // The counter is removed when all passages are cleared. Keep the search
    // dialog mounted and restore its input without scrolling its results.
    const parent = trigger.current?.closest('.task-panel')
    const field = parent?.querySelector<HTMLInputElement>('.search-controls input[type=search]')
    setItems(undefined)
    if (confirm && items) select(items)
    queueMicrotask(() => {
      if (parent?.isConnected && !parent.querySelector('dialog[open]')) field?.focus({ preventScroll: true })
    })
  }
  return { items, trigger, list, open: () => setItems(picked), move, remove, close }
}
