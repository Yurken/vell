import { validBranch, validSheet, validThemes } from '../mindmap/options'
import { validFormat } from '../mindmap/format'
import { validContent } from '../mindmap/content'
import { validPresentation } from '../mindmap/presentation'
import { anchor, bool, number, shape, str, type Guard } from './guards'

const id: Guard = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value)
export const mindPosition = { mindMapId: id, mindNodeId: id }

const node = shape(
  { id, topic: str },
  {
    parentId: id,
    content: validContent,
    format: validFormat,
    branch: validBranch,
    direction: (v) => v === 0 || v === 1,
    expanded: bool,
    source: anchor,
    // A linked note may have a legacy ID or have since been deleted.
    noteId: (v) => typeof v === 'string' && v.length > 0,
  },
)

const tree: Guard = (nodes) => {
  if (!Array.isArray(nodes) || !nodes.length) return false
  const ids = new Set<string>()
  const children = new Map<string, string[]>()
  for (const item of nodes) {
    if (!node(item) || ids.has(item.id)) return false
    ids.add(item.id)
    if (item.parentId === undefined) continue
    const siblings = children.get(item.parentId) ?? []
    siblings.push(item.id)
    children.set(item.parentId, siblings)
  }
  if (nodes[0].parentId !== undefined) return false
  // Every non-root has at most one parent. Extra roots, orphans and cycles
  // stay unreachable even when children precede their parents in the array.
  const stack: string[] = [nodes[0].id]
  while (stack.length) {
    const key = stack.pop()!
    ids.delete(key)
    for (const child of children.get(key) ?? []) stack.push(child)
  }
  return !ids.size
}

// Keep IDs from newer versions intact. The canvas falls back for unknown names.
const mindMap = shape(
  { id, nodes: tree, updated: number },
  { style: str, layout: str, canvas: validSheet, presentation: validPresentation },
)
export const mindFields = {
  ...mindPosition,
  mindThemes: validThemes,
  mindMaps: (maps: unknown) =>
    Array.isArray(maps) && maps.every(mindMap) && new Set(maps.map((m) => m.id)).size === maps.length,
}
export const validMindData = shape({}, mindFields)
