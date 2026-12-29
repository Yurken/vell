import { type Guard, str, number, page, shape, list, object } from './guards'

const index: Guard = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
export const taskFields: Record<string, Guard> = {
  toolDetails: list(
    shape({
      index: number,
      name: str,
      ms: number,
      status: (v) =>
        typeof v === 'string' && ['complete', 'failed', 'cancelled', 'interactive', 'skipped'].includes(v),
    }),
  ),
  receipts: list(
    shape(
      {
        action: (v) => typeof v === 'string' && /^vell_[a-z0-9_]+$/.test(v),
        label: (v) => typeof v === 'string' && v.length <= 160,
        key: (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v),
        time: number,
        status: (v) =>
          typeof v === 'string' &&
          ['pending', 'unknown', 'saved', 'opened', 'cancelled', 'interactive'].includes(v),
      },
      { target: shape({ field: (v) => typeof v === 'string' && /^[a-zA-Z]+Id$/.test(v), id: str }) },
    ),
  ),
  coverage: (v) =>
    object(v) &&
    typeof v.total === 'number' &&
    page(v.total) &&
    v.total <= 256 &&
    Array.isArray(v.pages) &&
    new Set(v.pages).size === v.pages.length &&
    v.pages.every((i) => index(i) && i < Number(v.total)),
  context: shape(
    { capacity: page, estimated: index, history: index, summarized: index },
    { used: number, pruned: number },
  ),
}
export const validTaskFields = shape({}, taskFields)
