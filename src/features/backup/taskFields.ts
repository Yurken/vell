import { type Guard, str, number, page, shape, list, object } from './guards'
import { validMaterialMemoryRefs } from '../assistant/materialMemoryRefs'

const index: Guard = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const taskFields: Record<string, Guard> = {
  memoryRefs: list(shape({ id: str, updated: number })),
  skippedMemories: page,
  conflictingMemories: page,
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
  coverage: (v) => {
    if (!object(v)) return false
    const { total, pages, partial = [], order } = v
    // The request permits up to 256 original locations and 256 text materials.
    if (typeof total !== 'number' || !page(total) || total > 512) return false
    if (!Array.isArray(pages) || !Array.isArray(partial) || pages.length + partial.length > total)
      return false
    const read = [...pages, ...partial]
    if (new Set(read).size !== read.length || !read.every((i) => index(i) && i < total)) return false
    return (
      order === undefined ||
      (Array.isArray(order) && order.length === total && order.every(index) && new Set(order).size === total)
    )
  },
  context: shape(
    { capacity: page, estimated: index, history: index, summarized: index },
    { used: number, pruned: number },
  ),
}
const validFields = shape({}, taskFields)
export const validTaskFields: Guard = (value) => {
  if (!object(value) || !validFields(value) || !validMaterialMemoryRefs(value)) return false
  const { coverage, materialLabels } = value
  if (!object(coverage) || coverage.order === undefined) return true
  return (
    Array.isArray(materialLabels) &&
    Array.isArray(coverage.order) &&
    coverage.order.every((i) => i < materialLabels.length && str(materialLabels[i]))
  )
}
