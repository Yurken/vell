import type { AssistantMemory, MemoryScope, Tab } from '../../shared/model'
import { pages } from '../preferences/navigation'

// Match the active workspace, including the reader and comparison views that
// share the library's navigation icon. Never store or send a PDF identifier.
const names = new Map<MemoryScope, string>([
  ['project', '整个项目'],
  ...pages,
  ['matrix', '文献对比'],
  ['pdf', 'PDF 阅读'],
])
export const memoryScopes = [...names.keys()]

export function isMemoryScope(value: unknown): value is MemoryScope {
  return typeof value === 'string' && names.has(value as MemoryScope)
}

export function scopeName(scope: MemoryScope = 'project') {
  return names.get(scope) ?? '未知范围'
}

export function memoryModule(view: Tab): MemoryScope {
  return view.startsWith('pdf:') ? 'pdf' : (view as MemoryScope)
}

export function moduleOnly(memory: AssistantMemory) {
  return memory.scope !== undefined && memory.scope !== 'project'
}
