import { useLayoutEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react'
import { splitFraction } from './splitState'
import type { EditProject } from '../../shared/model'
import type { SidebarMode } from '../preferences/sidebarMode'

type Props = { preferred: number; sidebar: SidebarMode; edit: EditProject }
type Size = { end: number; available: number }
export function SplitDivider({ preferred, sidebar, edit }: Props) {
  const handle = useRef<HTMLDivElement>(null)
  const [size, resize] = useState<Size>({ end: 0, available: 0 })
  const [dragging, drag] = useState<number>()
  const percent = splitFraction(dragging ?? preferred, size.available)
  const minimum = splitFraction(0, size.available)
  useLayoutEffect(() => {
    const root = handle.current?.closest<HTMLElement>('#shell')
    const editor = root?.querySelector<HTMLElement>('#middle')
    if (!root || !editor) return
    function measure() {
      const end = root!.getBoundingClientRect().right
      const available = end - editor!.getBoundingClientRect().left
      resize((last) => (last.available === available && last.end === end ? last : { end, available }))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    observer.observe(editor)
    measure()
    return () => observer.disconnect()
  }, [sidebar])
  useLayoutEffect(() => {
    const root = handle.current?.closest<HTMLElement>('#shell')
    if (!root || !size.available) return
    root.style.setProperty('--split-pdf', Math.round((size.available * percent) / 100) + 'px')
    return () => {
      root.style.removeProperty('--split-pdf')
    }
  }, [size, percent])
  function commit(value: number) {
    const next = splitFraction(value, size.available)
    drag(undefined)
    if (next !== preferred)
      edit((p) => {
        p.splitPercent = next
      })
  }
  function point(e: PointerEvent<HTMLDivElement>) {
    return splitFraction((100 * (size.end - e.clientX)) / size.available, size.available)
  }
  function key(e: KeyboardEvent) {
    const step = e.shiftKey ? 10 : 2
    const target: { [key: string]: number } = {
      Home: 100 - minimum,
      End: minimum,
      Enter: 50,
      ArrowLeft: percent + step,
      ArrowRight: percent - step,
    }
    if (!Object.hasOwn(target, e.key)) return
    e.preventDefault()
    commit(target[e.key])
  }
  return (
    <div
      ref={handle}
      className={'split-handle' + (dragging !== undefined ? ' active' : '')}
      tabIndex={0}
      role="separator"
      aria-orientation="vertical"
      aria-label="调整写作区宽度"
      aria-valuemin={minimum}
      aria-valuemax={100 - minimum}
      aria-valuenow={100 - percent}
      title="拖动调整宽度，双击等分"
      onKeyDown={key}
      onDoubleClick={() => commit(50)}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag(percent)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(point(e))
      }}
      onPointerUp={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        e.currentTarget.releasePointerCapture(e.pointerId)
        commit(point(e))
      }}
      onLostPointerCapture={() => drag(undefined)}
      onPointerCancel={() => drag(undefined)}
    />
  )
}
