import { maxNoteTitle, type MemoryOrigin, type NotePremise, type Source } from '../../shared/model'
import { premiseIssue, validScope } from '../notes/premises'
import { isMemoryScope } from '../assistant/memoryScope'
import { distinctOrigins, maxMemorySources, maxSourceQuote } from '../assistant/memoryOrigin'
import { quoteWidth } from '../assistant/memoryQuoteKey'
import { isStoredTriggers } from '../assistant/memoryTriggers'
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
function validOrigin(value: unknown): value is MemoryOrigin {
  if (!object(value)) return false
  const { kind, id, version, range, quoteKey } = value
  if (
    (kind !== 'note' && kind !== 'run') ||
    typeof id !== 'string' ||
    !id.trim() ||
    id.length > 256 ||
    typeof version !== 'string' ||
    !/^[0-9a-f]{16}$/.test(version)
  )
    return false
  if (range === undefined) return quoteKey === undefined
  if (!object(range)) return false
  const { field, start, end } = range
  return (
    (kind === 'run' ? field === 'result' : field === 'text' || field === 'pdf' || field === 'web') &&
    typeof start === 'number' &&
    Number.isSafeInteger(start) &&
    start >= 0 &&
    typeof end === 'number' &&
    Number.isSafeInteger(end) &&
    end > start &&
    end - start <= maxSourceQuote &&
    (quoteKey === undefined || quoteWidth(quoteKey, end - start) !== undefined)
  )
}
const memory = shape(
  { id: str, text: str, updated: number },
  {
    recall: (v) => v === 'always' || v === 'relevant',
    scope: isMemoryScope,
    paused: (v) => v === true,
    origin: validOrigin,
  },
)
export const assistantMemories = list((m) => {
  if (!object(m) || !memory(m)) return false
  if (m.triggers !== undefined && (m.recall !== 'relevant' || !isStoredTriggers(m.triggers))) return false
  const more = m.additionalOrigins
  return (
    more === undefined ||
    (validOrigin(m.origin) &&
      Array.isArray(more) &&
      more.length > 0 &&
      more.length < maxMemorySources &&
      more.every(validOrigin) &&
      distinctOrigins([m.origin, ...more]))
  )
})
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
const premise = shape({ source: anchor }, { scope: validScope })
// A restored version must refer to the same immutable PDF excerpt as the live note.
export function validNotePremises(value: unknown) {
  if (!object(value)) return false
  const valid = (rows: unknown) => {
    if (rows === undefined) return true
    if (!Array.isArray(rows) || !rows.length || value.web || !anchor(value.source)) return false
    const prior: NotePremise[] = []
    for (const row of rows) {
      if (!premise(row) || premiseIssue({ source: value.source as Source, premises: prior }, row.source))
        return false
      prior.push(row)
    }
    return true
  }
  return (
    valid(value.premises) &&
    (value.versions === undefined ||
      (Array.isArray(value.versions) && value.versions.every((v) => object(v) && valid(v.premises))))
  )
}
const offset: Guard = (x) => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0
const texPosition = shape({ name: str, offset }, { end: offset, backward: bool })
export const cursor = shape(
  { blockId: str, offset: number },
  { end: number, backward: bool, selectionAt: number, tex: texPosition },
)
