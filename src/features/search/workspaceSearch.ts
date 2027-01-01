import { projectNames } from '../workspace/projectNames'
import type { Project } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { literalPattern } from './annotationSearch'
import { workspaceRecords } from './workspaceRecords'

export type WorkspaceResult = { key: string; projectId: string; projectName: string; hit: Hit }
export type WorkspacePage = { items: WorkspaceResult[]; limited: boolean }
export type WorkspaceQuery = { query: string; current?: string; top: number }
export const resultLimit = 80
const maxProjects = 1024,
  maxRecords = 30000,
  maxText = 16 * 1024 * 1024,
  maxField = 65536

function excerpt(text: string, index: number, length: number) {
  const start = Math.max(0, index - 20)
  const end = index + length + 65
  return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
}

// Visit projects in turn, including small projects after a very large one.
// Yield regularly so the UI can cancel a query between bounded slices.
export function* workspaceSearch(projects: Project[], query: string): Generator<void, WorkspacePage> {
  const clean = query.trim().slice(0, 500)
  const match = literalPattern(clean)
  const items: WorkspaceResult[] = []
  let limited = projects.length > maxProjects
  let records = 0,
    chars = 0
  const subset = projects.slice(0, maxProjects)
  const names = projectNames(subset)
  const queue = subset.map((p) => ({ p, iterator: workspaceRecords(p, !clean) }))
  while (queue.length) {
    for (let i = 0; i < queue.length; ) {
      const { p, iterator } = queue[i]
      const next = iterator.next()
      if (next.done) {
        queue.splice(i, 1)
        continue
      }
      i++
      if (records++ >= maxRecords) return { items, limited: true }
      const { id, fields, hit, excerpt: showMatch } = next.value
      const projectName = names.get(p.id) ?? p.name
      const title = id === 'project' ? projectName : next.value.title
      for (const field of [title, ...(fields ?? [])]) {
        if (field === undefined) continue
        if (field.length > maxField) limited = true
        const text = field.slice(0, maxField)
        chars += text.length
        if (chars > maxText) return { items, limited: true }
        const found = match.exec(text)
        if (!found) continue
        if (items.length === resultLimit) return { items, limited: true }
        const { index } = found,
          length = found[0].length
        const label = showMatch ? excerpt(text, index, length) : title.slice(0, 160)
        items.push({
          key: JSON.stringify([p.id, id]),
          projectId: p.id,
          projectName,
          hit: {
            ...hit,
            title: label,
            passage: hit.passage && { ...hit.passage, offset: index, length },
            ...(hit.texMatch && field !== title && { texMatch: { ...hit.texMatch, offset: index, length } }),
          },
        })
        break
      }
      if (records % 64 === 0) yield
    }
  }
  return { items, limited }
}
