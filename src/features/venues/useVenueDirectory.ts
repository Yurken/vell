import { useEffect, useMemo, useRef, useState } from 'react'
import type { Project, EditProject } from '../../shared/model'
import { venueDirectory, filterVenues, type VenueRow, type VenueView, type VenueScope } from './directory'
import { saveVenue, removeVenue, forSubmission, venueKey, type VenueChange } from './shared'
import type { Venue } from './types'
import {
  forgetVenue,
  priorVisit,
  rememberVenue,
  venueHit,
  type Handoff,
  type Navigation,
} from './venueHandoff'

export type DirectoryProps = {
  handoff?: Handoff
  initialQuery?: string
  project: Project
  edit: EditProject
  onClose: () => void
  choose: (venue: Venue) => void
}
type Overlay = { type: 'compare' } | { type: 'editor'; row?: VenueRow }

// Restore focus only on opening the directory, never when a row reappears while typing.
function useReturnFocus() {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const button = ref.current
    const details = button?.closest('details')
    if (!button || !details) return
    details.open = true
    button.focus({ preventScroll: true })
    button.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [])
  return ref
}

export function useVenueDirectory({
  project,
  edit,
  choose,
  onClose,
  handoff,
  initialQuery = '',
}: DirectoryProps) {
  const [visit] = useState(() => handoff && priorVisit(project.id, handoff.origin, initialQuery))
  const [view, setView] = useState<VenueView>(visit?.view ?? 'all')
  const [scope, setScope] = useState<VenueScope>(visit?.scope ?? 'all')
  const [query, setQuery] = useState(visit?.query ?? initialQuery)
  const [error, setError] = useState('')
  const today = new Date().toLocaleDateString('sv-SE')
  const rows = useMemo(() => venueDirectory(project), [project])
  const shown = filterVenues(rows, query, view, scope, today)
  const index = new Map(rows.map((row) => [row.key, row]))
  const [picks, setPicks] = useState<string[]>(() => visit?.picks.filter((key) => index.has(key)) ?? [])
  const selected = picks.map((key) => index.get(key)).filter((r) => !!r)
  const [overlay, setOverlay] = useState<Overlay | undefined>(() =>
    visit?.compare && selected.length >= 2 ? { type: 'compare' } : undefined,
  )
  const restored = useReturnFocus()
  const navigation: Navigation | undefined = handoff && {
    restored,
    focus: visit?.target,
    open(target) {
      const hit = venueHit(project, target, index.get(target.venue))
      if (!hit) return setError('原记录已变化，请重新打开目录。')
      rememberVenue(project.id, handoff.origin, {
        initialQuery,
        query,
        view,
        scope,
        picks: selected.map((row) => row.key),
        compare: overlay?.type === 'compare',
        target,
      })
      handoff.open(hit)
    },
  }
  function forget() {
    if (handoff) forgetVenue(project.id, handoff.origin)
  }
  function toggle(row: VenueRow) {
    setPicks((keys) => (keys.includes(row.key) ? keys.filter((key) => key !== row.key) : [...keys, row.key]))
  }
  function clear() {
    setQuery('')
    setView('all')
    setScope('all')
  }
  function select(venue: Venue) {
    forget()
    choose(forSubmission(venue, today))
  }
  function persist(value: Venue, previous?: Venue): VenueChange {
    const result: { change?: VenueChange } = {}
    edit((project) => {
      result.change = saveVenue(project, value, previous)
    })
    return result.change ?? { error: '项目已关闭，无法保存。' }
  }
  function follow(row: VenueRow) {
    const result = persist({ ...row.venue, followed: !row.venue.followed }, row.saved)
    setError(result.error ?? '')
  }
  function save(value: Venue, pick: boolean) {
    const row = overlay?.type === 'editor' ? overlay.row : undefined
    const result = persist(value, row?.saved)
    if (!result.venue) return result.error
    const key = venueKey(result.venue.name)
    if (row && row.key !== key) setPicks((keys) => [...new Set(keys.map((k) => (k === row.key ? key : k)))])
    setError('')
    setOverlay(undefined)
    if (pick) select(result.venue)
    else if (!row) clear()
    return ''
  }
  function remove(previous: Venue) {
    let removed = false
    edit((p) => {
      removed = removeVenue(p, previous)
    })
    if (!removed) return '记录已更新，请重新打开。'
    setPicks((keys) => keys.filter((key) => key !== venueKey(previous.name)))
    setOverlay(undefined)
    setError('')
    return ''
  }
  return {
    navigation,
    dismiss: () => {
      forget()
      onClose()
    },
    view,
    setView,
    scope,
    setScope,
    query,
    setQuery,
    shown,
    selected,
    clear,
    toggle,
    save,
    remove,
    today,
    overlay,
    setOverlay,
    follow,
    select,
    error,
    hasEntries: !!rows.length,
    clearPicks: () => setPicks([]),
  }
}
