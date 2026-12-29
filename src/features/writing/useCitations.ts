import { useMemo } from 'react'
import type { Project, Draft, Reference } from '../../shared/model'
import { orderedReferences, referenceIndex } from './shared'

// Distinguish equal titles with the bibliography's actual numbers, including
// any intervening web references. Neither metadata nor export labels change.
export function duplicateTitles(refs: Reference[]) {
  const titles = new Map<string, { id: string; order: number }>()
  const duplicates = new Map<string, number>()
  refs.forEach(({ title, id }, i) => {
    const key = title.trim().normalize('NFKC').toLowerCase()
    const existing = titles.get(key)
    if (existing) {
      duplicates.set(existing.id, existing.order)
      duplicates.set(id, i + 1)
    } else titles.set(key, { id, order: i + 1 })
  })
  return duplicates
}
export function useCitations({ papers, removedPapers }: Project, { frozenPapers, blocks }: Draft) {
  const index = useMemo(
    () => referenceIndex({ papers, removedPapers }, frozenPapers),
    [papers, removedPapers, frozenPapers],
  )
  const duplicates = useMemo(() => duplicateTitles(orderedReferences(blocks, index)), [blocks, index])
  return { frozen: index.frozen, files: index.files, duplicates }
}
