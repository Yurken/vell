import type { Place, Source } from '../../shared/model'
import type { Hit } from '../workspace/shared'

export type PanelRow = {
  id: string
  title: string
  detail?: string
  group?: string
  target: { hit: Hit } | { source: Source } | { place: Place }
}

export type PanelContent = { empty: string; rows: PanelRow[] }
