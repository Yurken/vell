import { useEffect, useMemo, useRef, useState } from 'react'
import type { Hit } from '../workspace/shared'
import { download } from '../../shared/files'
import type { Project } from '../../shared/model'
import { agenda, inPeriod, localDay, type Period } from './agenda'
import { agendaCalendar } from './agendaCalendar'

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

function useToday() {
  const [today, setToday] = useState(localDay)
  useEffect(() => {
    let timer: number
    function refresh() {
      window.clearTimeout(timer)
      const now = new Date()
      setToday(localDay(now))
      const midnight = new Date(now)
      midnight.setHours(24, 0, 0, 0)
      timer = window.setTimeout(refresh, midnight.getTime() - now.getTime())
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return today
}

export function useAgenda(project: Project) {
  const [period, select] = useState<Period>('全部')
  const [includeTitles, include] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const today = useToday()
  const all = useMemo(() => agenda(project, today), [project, today])
  const rows = all.filter((row) => inPeriod(row, period))
  async function save() {
    if (!rows.length || busy) return
    setBusy(true)
    setError(false)
    try {
      const text = await agendaCalendar(project.id, rows, includeTitles)
      download('Vell-研究日程.ics', text, 'text/calendar')
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return { rows, period, select, includeTitles, include, busy, error, save }
}
