import { useMemo, useState } from 'react'
import type { Project, EditProject } from '../../shared/model'
import { venueDirectory, filterVenues, type VenueRow, type VenueView, type VenueScope } from './directory'
import { saveVenue, removeVenue, forSubmission, venueKey, type VenueChange } from './shared'
import type { Venue } from './types'

export type DirectoryProps = {
  project: Project
  edit: EditProject
  onClose: () => void
  choose: (venue: Venue) => void
}
type Overlay = { type: 'compare' } | { type: 'editor'; row?: VenueRow }
export function useVenueDirectory({ project, edit, choose }: DirectoryProps) {
  const [view, setView] = useState<VenueView>('all')
  const [scope, setScope] = useState<VenueScope>('all')
  const [query, setQuery] = useState('')
  const [picks, setPicks] = useState<string[]>([])
  const [overlay, setOverlay] = useState<Overlay>()
  const [error, setError] = useState('')
  const today = new Date().toLocaleDateString('sv-SE')
  const rows = useMemo(() => venueDirectory(project), [project])
  const shown = filterVenues(rows, query, view, scope, today)
  const index = new Map(rows.map((row) => [row.key, row]))
  const selected = picks.map((key) => index.get(key)).filter((r) => !!r)
  function toggle(row: VenueRow) {
    setPicks((keys) => (keys.includes(row.key) ? keys.filter((key) => key !== row.key) : [...keys, row.key]))
  }
  function clear() {
    setQuery('')
    setView('all')
    setScope('all')
  }
  function select(venue: Venue) {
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
