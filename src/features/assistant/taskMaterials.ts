import type { AssistantMaterial } from '../../shared/model'
import { chunk } from './projectTools'
import { screened } from './projectRecords'

export type TaskMaterial = AssistantMaterial & { image?: string; memoryId?: string }

// A note title may be its first sentence. Only expose the task-local index up
// front. The fields behind it are exactly those selected for this operation.
export function materialSlots<T extends TaskMaterial>(items: T[]) {
  return items.filter((item) => !item.image).map((item, i) => ({ id: 'M' + (i + 1), item }))
}

export function readMaterial(items: TaskMaterial[], args: Record<string, unknown>) {
  const { id, offset = 0 } = args
  if (
    typeof id !== 'string' ||
    !/^M[1-9]\d{0,2}$/.test(id) ||
    Object.keys(args).some((k) => k !== 'id' && k !== 'offset')
  )
    throw Error('请使用本次任务的材料编号。')
  const index = Number(id.slice(1)) - 1
  const item = materialSlots(items)[index]?.item
  if (!item) throw Error('材料不在本次任务范围内。')
  const text = screened(item.text)
  if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || offset >= text.length)
    throw Error('请从头读取或使用上次返回的 nextOffset。')
  const part = chunk(text, offset)
  return {
    result: {
      id,
      label: screened(item.label).slice(0, 256),
      ...(item.memoryId && { kind: 'memory' }),
      ...part,
    },
    label: (item.memoryId ? '查阅记忆 · ' : '查阅资料 · ') + id,
    coverage: { id, offset, length: part.text.length, size: text.length },
  }
}
