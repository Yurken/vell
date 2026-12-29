import { copyCitation } from './citationIdentity'
import type { Citation } from './types'

export type ResultsPosition = { picked: string[]; page: number; top: number; key: string }
export type DiscoveryResume = ResultsPosition & {
  query: string
  tab: 'online' | 'file'
  records?: Citation[]
  previous?: Set<string>
}

export function discoveryResume(
  query: string,
  file: boolean,
  records: Citation[],
  position: ResultsPosition,
  following: boolean,
  previous?: Set<string>,
): DiscoveryResume {
  return {
    query,
    tab: file ? 'file' : 'online',
    // A followed query already owns a checked feed, use its live selection.
    records: following ? undefined : records.map(copyCitation),
    previous: previous && new Set(previous),
    ...position,
    picked: position.picked.filter((id) => id !== position.key),
  }
}
