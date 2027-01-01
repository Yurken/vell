import type { Message } from '../../shared/model'

type Turn = Pick<Message, 'materialLabels' | 'coverage' | 'materialMemoryRefs' | 'excludeFromHistory'>

// Bind references to completed tool reads in this turn. The memory bank may
// have changed since then, so its current contents cannot validate old turns.
export function validMaterialMemoryRefs({
  materialLabels,
  coverage,
  materialMemoryRefs: refs,
  excludeFromHistory,
}: Turn) {
  if (refs === undefined) return true
  const order = coverage?.order
  if (
    excludeFromHistory !== true ||
    !Array.isArray(materialLabels) ||
    !Array.isArray(order) ||
    !Array.isArray(coverage?.pages) ||
    !Array.isArray(refs) ||
    !refs.length ||
    refs.length > 256
  )
    return false
  const completed = new Set(coverage.pages.map((slot) => order[slot]))
  const ids = new Set<string>()
  for (const ref of refs) {
    if (!ref || typeof ref !== 'object' || Array.isArray(ref) || Object.keys(ref).length !== 3) return false
    const { id, updated, index } = ref
    if (
      typeof id !== 'string' ||
      !id.trim() ||
      id.length > 256 ||
      ids.has(id) ||
      !Number.isSafeInteger(updated) ||
      updated < 0 ||
      !Number.isSafeInteger(index) ||
      index < 0 ||
      typeof materialLabels[index] !== 'string' ||
      !completed.delete(index)
    )
      return false
    ids.add(id)
  }
  return true
}
