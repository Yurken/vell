import type { Project } from '../../shared/model'
import { uid } from '../../shared/model'
import { publicAddress } from '../web/address'
import type { Venue } from './types'

export const kindLabels = { journal: '期刊', conference: '会议' }
export const venueKey = (name: string) => name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()

export function dateValue(raw?: string) {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/u.test(raw) || raw.startsWith('0000')) return ''
  const parsed = new Date(raw + 'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === raw ? raw : ''
}

// Preserve the publisher's query and anchor for copying. The directory never
// follows a link, even when a record was restored from an external backup.
export function venueAddress(raw?: string) {
  if (!raw || !publicAddress(raw)) return ''
  return new URL(raw.trim()).href
}

export function cleanVenue(value: Venue): Venue {
  const name = value.name.trim().replace(/\s+/gu, ' ')
  const next: Venue = { id: value.id, name }
  if (value.kind === 'journal' || value.kind === 'conference') next.kind = value.kind
  if (value.followed) next.followed = true
  if (value.note?.trim()) next.note = value.note.trim()
  const url = venueAddress(value.url)
  if (url) next.url = url
  const deadline = dateValue(value.deadline)
  if (deadline) next.deadline = deadline
  return next
}

export function forSubmission(value: Venue, today: string) {
  const venue = cleanVenue(value)
  if (venue.deadline && venue.deadline < today) delete venue.deadline
  return venue
}

export function venueError(value: Venue) {
  if (!value.name.trim()) return '请填写刊会名称。'
  if (value.url?.trim() && !venueAddress(value.url)) return '请填写不含账号和密码的公开 HTTPS 网址。'
  if (value.deadline && !dateValue(value.deadline)) return '请核对截止日期。'
  return ''
}

export type VenueChange = { venue: Venue; error?: never } | { error: string; venue?: never }

// Generated entries have no stored identity. Saving one creates a separate,
// editable record and leaves paper metadata and past submissions untouched.
export function saveVenue(project: Pick<Project, 'venues'>, value: Venue, previous?: Venue): VenueChange {
  const error = venueError(value)
  if (error) return { error }
  const venues = project.venues ?? []
  const existing = previous ? venues.findIndex((v) => v.id === previous.id) : -1
  if (previous && (existing < 0 || JSON.stringify(venues[existing]) !== JSON.stringify(previous)))
    return { error: '刊会记录已更新，请重新打开。' }
  const venue = cleanVenue(value)
  if (venues.some((v, i) => i !== existing && venueKey(v.name) === venueKey(venue.name)))
    return { error: '已有同名刊会，请编辑原记录。' }
  venue.id = previous?.id ?? uid()
  if (existing < 0) project.venues = [venue, ...venues]
  else venues[existing] = venue
  return { venue }
}

export function removeVenue(project: Pick<Project, 'venues'>, previous: Venue) {
  const entries = project.venues
  const index = entries?.findIndex((v) => v.id === previous.id) ?? -1
  if (!entries || index < 0 || JSON.stringify(entries[index]) !== JSON.stringify(previous)) return false
  entries.splice(index, 1)
  return true
}
