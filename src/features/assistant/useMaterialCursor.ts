import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { activeResult, resultKeyDown } from '../../shared/resultNavigation'
import type { Material } from './materialScope'
import type { PickerRow } from './materialPickerRows'

const key = (row: PickerRow) => row.item.id
const disabled = (row: PickerRow) => row.disabled
type Position = { id: string; offset: number; top: number }

export function useMaterialCursor(shown: boolean, rows: PickerRow[], toggle: (item: Material) => void) {
  const listId = useId()
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [current, select] = useState<string>()
  const position = useRef<Position | undefined>(undefined)
  const focus = useRef<'input' | 'box'>('input')
  const active = current === undefined ? undefined : activeResult(rows, current, key, disabled)
  const activeIndex = active ? rows.indexOf(active) : -1
  const optionId = (i: number) => listId + '-' + i

  function remember() {
    const el = list.current
    if (!el || !rows.length) return
    const edge = el.getBoundingClientRect().top
    let left = 0,
      right = rows.length - 1
    while (left < right) {
      const mid = (left + right) >>> 1
      if (el.children[mid].getBoundingClientRect().bottom <= edge) left = mid + 1
      else right = mid
    }
    position.current = {
      id: key(rows[left]),
      offset: el.children[left].getBoundingClientRect().top - edge,
      top: el.scrollTop,
    }
  }
  const restored = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const el = list.current
    if (!shown || !el || restored.current === el) return
    restored.current = el
    const saved = position.current
    if (saved) {
      const idx = rows.findIndex((row) => key(row) === saved.id)
      el.scrollTop =
        idx < 0
          ? saved.top
          : el.scrollTop +
            el.children[idx].getBoundingClientRect().top -
            el.getBoundingClientRect().top -
            saved.offset
    }
    const check =
      focus.current === 'box' && activeIndex >= 0 ? el.children[activeIndex].querySelector('input') : null
    ;(check ?? search.current)?.focus({ preventScroll: true })
  }, [shown, rows, activeIndex])

  function move(row: PickerRow, index: number) {
    select(key(row))
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
    remember()
  }
  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    resultKeyDown(
      e,
      rows,
      current,
      key,
      move,
      (row) => {
        move(row, rows.indexOf(row))
        toggle(row.toggle)
      },
      disabled,
    )
  }
  function point(row: PickerRow) {
    focus.current = 'box'
    select(key(row))
    remember()
  }
  function reset() {
    select(undefined)
    position.current = undefined
    focus.current = 'input'
    if (list.current) list.current.scrollTop = 0
  }
  return {
    listId,
    optionId,
    list,
    search,
    keyDown,
    remember,
    point,
    reset,
    activeIndex,
    typing: () => {
      focus.current = 'input'
    },
  }
}
