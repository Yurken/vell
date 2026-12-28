import type { Source } from '../../shared/model'

export type Screening = { status: 'included' | 'excluded'; reason: string }
export type Citation = {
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
}
export type ReviewCell = {
  modified: number
  checked: boolean
  selected?: boolean
  paragraph?: string
  history?: { text: string; source?: Source; modified?: number; checked?: boolean; paragraph?: string }[]
}
