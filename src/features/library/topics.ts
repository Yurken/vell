import { uid, type Project } from '../../shared/model'

export type Topic = NonNullable<Project['topics']>[number]
export type TopicRow = {
  topic: Topic
  depth: number
  path: string
  entries: Set<string>
  ancestors: string[]
  hasChildren: boolean
}
export const unfiled = 'unfiled'
const normalize = (value: string) => value.normalize('NFKC').trim().toLowerCase()

// The entry may belong to several children, including children of the same parent.
export function topicIndex(topics: Topic[] = [], items: { id: string }[] = []) {
  const byId = new Map(topics.map((t) => [t.id, t]))
  const children = new Map<string | undefined, Topic[]>()
  const byEntry = new Map<string, TopicRow[]>()
  const unassigned = new Set(items.map((item) => item.id))
  const ids = new Set(unassigned)
  for (const t of topics) {
    const parent = t.parentId && byId.has(t.parentId) ? t.parentId : undefined
    const family = children.get(parent) ?? []
    family.push(t)
    children.set(parent, family)
  }
  const rows: TopicRow[] = []
  const byTopic = new Map<string, TopicRow>()
  function walk(root: Topic) {
    const stack: { topic: Topic; parent?: TopicRow }[] = [{ topic: root }]
    while (stack.length) {
      const { topic, parent } = stack.pop()!
      if (byTopic.has(topic.id)) continue
      const family = children.get(topic.id) ?? []
      const row: TopicRow = {
        topic,
        depth: parent ? parent.depth + 1 : 0,
        path: parent ? parent.path + ' / ' + topic.name : topic.name,
        ancestors: parent ? [...parent.ancestors, parent.topic.id] : [],
        hasChildren: false,
        entries: new Set(topic.entryIds.filter((id) => ids.has(id))),
      }
      rows.push(row)
      byTopic.set(topic.id, row)
      if (parent) parent.hasChildren = true
      for (const id of row.entries) {
        unassigned.delete(id)
        const list = byEntry.get(id) ?? []
        list.push(row)
        byEntry.set(id, list)
      }
      for (const child of family.slice().reverse()) stack.push({ topic: child, parent: row })
    }
  }
  for (const root of children.get(undefined) ?? []) walk(root)
  // An older or manually edited archive can have missing parents or cycles.
  for (const topic of topics) if (!byTopic.has(topic.id)) walk(topic)
  for (const row of rows.slice().reverse()) {
    const parent = byTopic.get(row.ancestors.at(-1) ?? '')
    if (parent) for (const id of row.entries) parent.entries.add(id)
  }
  return { rows, byTopic, byEntry, unassigned, total: ids.size }
}
export type TopicIndex = ReturnType<typeof topicIndex>

export function scopedEntries(index: TopicIndex, id?: string) {
  if (id === unfiled) return index.unassigned
  return id ? index.byTopic.get(id)?.entries : undefined
}
export function saveTopic(p: Project, name: string, parentId?: string, id?: string) {
  const topics = p.topics ?? []
  const existing = topics.find((t) => t.id === id)
  const trimmed = name.trim()
  if (!trimmed) return { error: '请输入主题名称。' }
  if (id && !existing) return { error: '主题已被删除。' }
  const parent = parentId ? topicIndex(topics).byTopic.get(parentId) : undefined
  if (parentId && !parent) return { error: '请选择有效的上级主题。' }
  if (id && (id === parentId || parent?.ancestors.includes(id)))
    return { error: '无法移到当前主题或它的子主题下。' }
  if (topics.some((t) => t.id !== id && t.parentId === parentId && normalize(t.name) === normalize(trimmed)))
    return { error: '同级主题已使用此名称。' }
  const topic = existing ?? { id: uid(), name: trimmed, entryIds: [] }
  topic.name = trimmed
  topic.parentId = parentId
  if (!existing) p.topics = [...topics, topic]
  if (parent)
    p.libraryCollapsed = p.libraryCollapsed?.filter(
      (key) => key !== parentId && !parent.ancestors.includes(key),
    )
  return { id: topic.id }
}

export function removeTopic(p: Project, id: string) {
  const rows = topicIndex(p.topics).rows
  const removed = new Set(
    rows.filter((r) => r.topic.id === id || r.ancestors.includes(id)).map((r) => r.topic.id),
  )
  p.topics = p.topics?.filter((t) => !removed.has(t.id))
  p.libraryCollapsed = p.libraryCollapsed?.filter((key) => !removed.has(key))
  if (p.libraryTopic && removed.has(p.libraryTopic)) delete p.libraryTopic
}

export function pairTopicEntry(p: Project, oldId: string, id: string) {
  for (const topic of p.topics ?? []) {
    if (topic.entryIds.includes(oldId))
      topic.entryIds = [...new Set(topic.entryIds.map((key) => (key === oldId ? id : key)))]
  }
}
