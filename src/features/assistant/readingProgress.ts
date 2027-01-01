import type { Message } from '../../shared/model'

type Coverage = NonNullable<Message['coverage']>

// Only counts may cross the private task-progress boundary.
export function readingProgress({ total, pages, partial }: Coverage) {
  const complete = pages.length
  const started = partial?.length ?? 0
  return { total, complete, partial: started, unread: total - complete - started }
}

export function materialStates({ order, pages, partial }: Coverage) {
  const complete = new Set(pages)
  const started = new Set(partial)
  return new Map(
    order?.map((label, i) => [label, complete.has(i) ? '已读完' : started.has(i) ? '已读部分' : '未读取']),
  )
}
