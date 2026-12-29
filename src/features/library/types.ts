import type { Source } from '../../shared/model'

export type Screening = { status: 'included' | 'excluded'; reason: string }
export type BibMetadata = { type: string; fields: Record<string, string> }
export type Citation = {
  bib?: BibMetadata
  venue?: string
  bibKey?: string
  title: string
  authors: string
  year: string
  doi: string
  tags: string
  abstract: string
}
export type Candidate = Citation & {
  id: string
  screening?: Screening
  screeningHistory?: Screening[]
}
export type CellVersion = {
  text: string
  source?: Source
  noteId?: string
  modified?: number
  checked?: boolean
  paragraph?: string
  selected?: boolean
}
export type ReviewCell = {
  noteId?: string
  modified: number
  checked: boolean
  selected?: boolean
  paragraph?: string
  history?: CellVersion[]
}

export type DiscoveryScope = 'all' | 'unread' | 'abstract' | 'metadata' | 'full' | 'new'
export type DiscoveryFeed = {
  query: string
  records: Citation[]
  unread: string[]
  failed?: boolean
  scope?: DiscoveryScope
  page?: number
  picked?: string[]
}
