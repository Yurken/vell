import { uid, type Project } from '../../shared/model'
import { restorePaper } from '../library/removal'
import { clearFilters } from '../library/organization'
import { createPaper } from '../workspace/shared'

export type Entry = { id: string; relative: string; size: number; file?: File }
export type Folder = { token?: string; name: string; entries: Entry[]; skipped: number; truncated: boolean }
export type Imported = { id: string; name: string; size: number; relative: string }
export type Layout = { target: string; subfolders: boolean; root?: string }

export function localListing(files: File[]): Folder {
  const name = files[0]?.webkitRelativePath.split('/')[0] ?? ''
  const listing: Folder = { name, entries: [], skipped: 0, truncated: false }
  for (const [i, file] of files.entries()) {
    if (i >= 10000 || listing.entries.length >= 500) {
      listing.truncated = true
      break
    }
    if (!/\.pdf$/i.test(file.name)) continue
    const [root, ...parts] = file.webkitRelativePath.split('/')
    if (
      root !== name ||
      parts.at(-1) !== file.name ||
      !file.size ||
      file.size > 128 * 1024 ** 2 ||
      parts.length > 9 ||
      parts.some(
        (s) =>
          !s.trim() ||
          s.startsWith('.') ||
          s.includes('\\') ||
          /\.(app|bundle|framework|pkg|photoslibrary)$/i.test(s),
      )
    ) {
      listing.skipped++
      continue
    }
    listing.entries.push({ id: String(i), relative: parts.join('/'), size: file.size, file })
  }
  listing.entries.sort((a, b) => a.relative.localeCompare(b.relative, 'zh-Hans', { numeric: true }))
  return listing
}

const key = (parent: string | undefined, name: string) =>
  JSON.stringify([parent, name.normalize('NFKC').trim().toLowerCase()])
export function fileBatch(p: Project, batch: Imported[], layout: Layout) {
  const count = { added: 0, restored: 0, existing: 0 }
  if (!batch.length) return count
  const ids = new Set(p.papers.map((f) => f.id))
  const topics = p.topics ?? []
  const byName = new Map(topics.map((t) => [key(t.parentId, t.name), t]))
  const byId = new Map(topics.map((t) => [t.id, t]))
  const target = byId.get(layout.target)
  function child(parentId: string | undefined, value: string) {
    const name = value.trim()
    if (!name) return parentId
    const k = key(parentId, name)
    let t = byName.get(k)
    if (!t) {
      t = { id: uid(), name, parentId, entryIds: [] }
      topics.push(t)
      byName.set(k, t)
      byId.set(t.id, t)
    }
    return t.id
  }
  const top = layout.root ? child(target?.id, layout.root) : target?.id
  const expanded = new Set<string>()
  for (let node = target; node && !expanded.has(node.id); node = byId.get(node.parentId ?? ''))
    expanded.add(node.id)
  for (const f of batch) {
    if (ids.has(f.id)) count.existing++
    else {
      if (restorePaper(p, f.id)) count.restored++
      else {
        const name = f.relative.split('/').at(-1) || f.name
        p.papers.unshift(createPaper(f.id, name, f.size))
        count.added++
      }
      ids.add(f.id)
    }
    let dest = top
    if (layout.subfolders) {
      for (const part of f.relative.split('/').slice(0, -1)) {
        if (dest) expanded.add(dest)
        dest = child(dest, part)
      }
    }
    const topic = byId.get(dest ?? '')
    if (topic && !topic.entryIds.includes(f.id)) topic.entryIds.push(f.id)
  }
  if (topics.length) p.topics = topics
  clearFilters(p)
  if (top) p.libraryTopic = top
  if (expanded.size && p.libraryCollapsed)
    p.libraryCollapsed = p.libraryCollapsed.filter((id) => !expanded.has(id))
  return count
}

export function selectedEntries(folder: Folder, retry?: { name: string; paths: Set<string> }) {
  return new Set(
    folder.entries
      .filter((row) => !retry || (folder.name === retry.name && retry.paths.has(row.relative)))
      .map((row) => row.id),
  )
}

export function bytes(value: number) {
  return value >= 1024 ** 3
    ? (value / 1024 ** 3).toFixed(2) + ' GiB'
    : value >= 1024 ** 2
      ? (value / 1024 ** 2).toFixed(1) + ' MiB'
      : Math.ceil(value / 1024) + ' KiB'
}
