export const validBibKey = (key?: string) =>
  key && /^[A-Za-z0-9][A-Za-z0-9.:\-_]{0,79}$/.test(key) ? key : undefined
type Entry = { id: string; bibKey?: string }

export function citeKey(id: string) {
  return 'ref' + id.replace(/[^A-Za-z0-9]/g, '').slice(0, 16)
}

// Resolve duplicate keys independently of paragraph order. Preserve explicit keys before derived ones.
export function citationKeys(papers: Entry[]) {
  const result = new Map<string, string>()
  const sorted = [...papers].sort(
    (a, b) =>
      Number(!!validBibKey(b.bibKey)) - Number(!!validBibKey(a.bibKey)) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )
  const bases = new Set(sorted.map((f) => (validBibKey(f.bibKey) ?? citeKey(f.id)).toLowerCase()))
  const used = new Set<string>()
  const suffixes = new Map<string, number>()
  for (const f of sorted) {
    const base = validBibKey(f.bibKey) ?? citeKey(f.id)
    const lower = base.toLowerCase()
    let key = base
    if (used.has(lower)) {
      let count = suffixes.get(lower) ?? 1
      do {
        const suffix = '-' + ++count
        key = base.slice(0, 80 - suffix.length) + suffix
      } while (used.has(key.toLowerCase()) || bases.has(key.toLowerCase()))
      suffixes.set(lower, count)
    }
    used.add(key.toLowerCase())
    result.set(f.id, key)
  }
  return result
}
