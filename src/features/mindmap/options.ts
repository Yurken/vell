import type { MindLayout, MindMap, MindNode, MindStyleId } from '../../shared/model'
import { mindLayouts, mindStyleIds } from '../../shared/model'
import type { BranchLine } from './branches'

export type LineOptions = {
  line?: BranchLine
  dash?: 'solid' | 'dashed' | 'dotted'
  end?: 'plain' | 'arrow' | 'dot' | 'diamond'
  weight?: number
  color?: string
}
export type BranchOptions = LineOptions & {
  region?: boolean
  summary?: string
  ties?: { target: string; label: string }[]
  floating?: boolean
  position?: { x: number; y: number }
}
export type SheetOptions = LineOptions & {
  palette?: string[]
  rainbow?: boolean
  background?: string
  pattern?: 'none' | 'dots' | 'grid' | 'ruled'
  font?: 'sans' | 'serif' | 'mono' | 'hand'
  cjk?: 'sans' | 'song' | 'kai' | 'hei'
  compact?: boolean
  align?: boolean
  showNotes?: boolean
  order?: 'balanced' | 'clockwise' | 'counter'
  free?: boolean
  lift?: boolean
}
export type SavedTheme = { name: string; style: MindStyleId; layout: MindLayout; canvas?: SheetOptions }
export type NodeDetails = Pick<MindNode, 'format' | 'content' | 'branch'>
export type MapSettings = Pick<MindMap, 'style' | 'layout' | 'canvas' | 'presentation'>

export const hex = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
type Check = (value: unknown) => boolean
const bool: Check = (v) => typeof v === 'boolean'
const among =
  (...choices: string[]): Check =>
  (v) =>
    typeof v === 'string' && choices.includes(v)
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const fields =
  (checks: Record<string, Check>): Check =>
  (v) =>
    record(v) && Object.entries(v).every(([key, value]) => Object.hasOwn(checks, key) && checks[key](value))
const lineFields = {
  line: among('curve', 'straight', 'round', 'elbow'),
  dash: among('solid', 'dashed', 'dotted'),
  end: among('plain', 'arrow', 'dot', 'diamond'),
  weight: (v: unknown) => typeof v === 'number' && v >= 1 && v <= 8,
  color: hex,
}
export const validSheet = fields({
  ...lineFields,
  background: hex,
  rainbow: bool,
  compact: bool,
  align: bool,
  showNotes: bool,
  free: bool,
  lift: bool,
  palette: (v) => Array.isArray(v) && v.length > 0 && v.length <= 12 && v.every(hex),
  pattern: among('none', 'dots', 'grid', 'ruled'),
  font: among('sans', 'serif', 'mono', 'hand'),
  cjk: among('sans', 'song', 'kai', 'hei'),
  order: among('balanced', 'clockwise', 'counter'),
})
export const maxOffset = 3000
const offset = (n: unknown) => typeof n === 'number' && Math.abs(n) <= maxOffset
export const validBranch = fields({
  ...lineFields,
  region: bool,
  floating: bool,
  summary: (v) => typeof v === 'string' && v.length <= 180,
  position: (v) => record(v) && offset(v.x) && offset(v.y),
  ties: (v) =>
    Array.isArray(v) &&
    v.length <= 30 &&
    v.every(
      (item) =>
        record(item) &&
        typeof item.target === 'string' &&
        /^[a-zA-Z0-9_-]+$/.test(item.target) &&
        typeof item.label === 'string' &&
        item.label.length <= 80,
    ),
})
export const validThemes: Check = (v) =>
  Array.isArray(v) &&
  v.every(
    (t) =>
      record(t) &&
      typeof t.name === 'string' &&
      !!t.name.trim() &&
      t.name.length <= 40 &&
      mindStyleIds.some((id) => id === t.style) &&
      mindLayouts.some((layout) => layout === t.layout) &&
      (t.canvas === undefined || validSheet(t.canvas)),
  )

// Keep optional fields absent so a reset round-trips through the backup validator.
export function change<T extends object>(current: T | undefined, patch: Partial<T>): T | undefined {
  const value = { ...current, ...patch }
  for (const key of Object.keys(value) as (keyof T)[]) if (value[key] === undefined) delete value[key]
  return Object.keys(value).length ? (value as T) : undefined
}
export function detailsOf(map: MindMap) {
  const data = new Map<string, NodeDetails>()
  for (const { id, format, content, branch } of map.nodes) {
    const details = change<NodeDetails>(undefined, { format, content, branch })
    if (details) data.set(id, details)
  }
  return data
}
