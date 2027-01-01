import type { AssistantMemory, Message, Project } from '../../shared/model'
import { validMaterialMemoryRefs } from './materialMemoryRefs'

// A display number in the picker is local to that selection. Never follow it
// into a reordered memory bank, or show a revised text as the original read.
export function turnMemories(p: Project, m: Message) {
  const resolve = ({ id, updated }: Pick<AssistantMemory, 'id' | 'updated'>) => {
    const matches = p.assistantMemories?.filter((item) => item.id === id)
    return matches?.length === 1 && matches[0].updated === updated ? matches[0] : undefined
  }
  const manual = new Map<number, AssistantMemory | undefined>()
  if (m.materialMemoryRefs && validMaterialMemoryRefs(m)) {
    for (const ref of m.materialMemoryRefs) manual.set(ref.index, resolve(ref))
  }
  return { manual, automatic: m.memoryRefs?.map(resolve) ?? [] }
}
