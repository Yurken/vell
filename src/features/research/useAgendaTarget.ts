import { useRef } from 'react'
import type { Hit } from '../workspace/shared'

export function useAgendaTarget(pick: (hit: Hit) => void, close: () => void) {
  const detail = useRef<HTMLDivElement>(null)
  function openDeadline(hit: Hit) {
    close()
    pick(hit)
    if (hit.planId)
      requestAnimationFrame(() => {
        const node = detail.current
        if (node && node.dataset.plan === hit.planId) node.scrollIntoView({ block: 'nearest' })
      })
  }
  return { detail, openDeadline }
}
