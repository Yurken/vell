import { maxNoteTitle } from '../../shared/model'
import { tabs } from '../workspace/shared'
// Validate known fields used by renderers. Deliberately ignore unknown extension fields.
export type Guard = (value: unknown) => boolean
export const str: Guard = (x) => typeof x === 'string'
export const bool: Guard = (x) => typeof x === 'boolean'
export const noteFields = {
  title: (x: unknown) => typeof x === 'string' && x.length <= maxNoteTitle,
  pinned: bool,
}
export const number: Guard = (x) => typeof x === 'number' && Number.isFinite(x)
export const page: Guard = (x) => typeof x === 'number' && Number.isSafeInteger(x) && x > 0
export const object = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x)
export const list =
  (accept: Guard): Guard =>
  (x) =>
    Array.isArray(x) && x.every(accept)
export const shape =
  (fields: Record<string, Guard>, optional: Record<string, Guard> = {}): Guard =>
  (x) =>
    object(x) &&
    Object.entries(fields).every(([k, test]) => test(x[k])) &&
    Object.entries(optional).every(([k, test]) => !(k in x) || test(x[k]))
export const strList = list(str)
export const tab: Guard = (x) =>
  typeof x === 'string' && (tabs.some((t) => t === x) || /^pdf:[a-f0-9]{64}$/.test(x))
export const rect: Guard = (x) =>
  object(x) &&
  [x.x, x.y, x.w, x.h].every(number) &&
  Number(x.x) >= 0 &&
  Number(x.y) >= 0 &&
  Number(x.w) > 0 &&
  Number(x.h) > 0 &&
  Number(x.x) + Number(x.w) <= 1.000001 &&
  Number(x.y) + Number(x.h) <= 1.000001
export const anchor = shape(
  { paperId: (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x), page, quote: str },
  { start: number, end: number, rect, textRegion: bool },
)
export const cursor = shape(
  { blockId: str, offset: number },
  { end: number, backward: bool, selectionAt: number },
)
