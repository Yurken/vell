import { measurementQuery } from './measurements'

// Preserve leading zeroes, decimal versions and suffixes. TKG42, TKG-42 and
// TKG_42 are alternate spellings, whereas TKG-042 and TKG-420 are distinct.
// Keep sub-runs (R28-1) and variants (TKG-42_A) intact. A separator
// followed by another complete identifier starts a new match (R27–R28).
const pattern = /(?:^|[^a-z0-9])([a-z]+)([-_]?)(\d+(?:\.\d+)*[a-z0-9]*(?:[-_](?![a-z]+[-_]?\d)[a-z0-9]+)*)/gi
type Identifiers = Map<string, Set<string>>

function standardize(text: string) {
  return text.normalize('NFKC').replace(/[‐-―−]/g, '-')
}

export function normalizeIdentifiers(text: string) {
  return standardize(text).toLowerCase()
}

export function identifiers(normalized: string) {
  const ids: Identifiers = new Map()
  for (const [, prefix, , number] of normalized.matchAll(pattern)) {
    const values = ids.get(prefix) ?? new Set<string>()
    values.add(number.replaceAll('_', '-'))
    ids.set(prefix, values)
  }
  return ids
}

export function onlyIdentifiers(normalized: string) {
  return !/[\p{L}\p{N}]/u.test(normalized.replace(pattern, ''))
}

export type IdentifierMatches = { snippet: string[]; title: string[] }

// Describe only the returned page, after authorization, deduplication and
// paging. Report spellings from the query, never other identifiers in a record.
export function identifyPage<T extends { snippet: string; identifierTitle?: string }>(
  query: string,
  rows: T[],
) {
  const names = new Map<string, { prefix: string; value: string; name: string }>()
  for (const [, prefix, separator, number] of standardize(query).matchAll(pattern)) {
    const value = number.toLowerCase().replaceAll('_', '-')
    const key = prefix.toLowerCase() + ':' + value
    if (!names.has(key))
      names.set(key, { prefix: prefix.toLowerCase(), value, name: prefix + separator + number })
  }
  const missing = new Set([...names.values()].map(({ name }) => name))
  const items = rows.map(({ identifierTitle, ...row }) => {
    let identifierMatches: IdentifierMatches | undefined
    if (names.size) {
      const body = identifiers(normalizeIdentifiers(row.snippet))
      const title = identifierTitle ? identifiers(normalizeIdentifiers(identifierTitle)) : undefined
      identifierMatches = { snippet: [], title: [] }
      for (const { prefix, value, name } of names.values()) {
        const direct = body.get(prefix)
        if (!(direct ?? title?.get(prefix))?.has(value)) continue
        identifierMatches[direct ? 'snippet' : 'title'].push(name)
        missing.delete(name)
      }
    }
    return { ...row, ...(identifierMatches && { identifierMatches }) }
  })
  return {
    items,
    ...(names.size && { unmatchedIdentifiers: [...missing], candidateOnly: true as const }),
  }
}

export function containsIdentifier(query: string) {
  return standardize(query).search(pattern) >= 0
}

export function literalIdentifierHint(query: string) {
  if (measurementQuery(query))
    return {
      candidateOnly: true,
      message: '逐字查找可能只命中数值的一部分。用 mode=keywords 查找完整数值，再核对原文和单位。',
    }
  if (!containsIdentifier(query)) return {}
  return {
    candidateOnly: true,
    message: '逐字查找也会命中更长的编号。请用 mode=keywords 区分编号，读回原文核对。',
  }
}

// Work in the original UTF-16 coordinates. Normalization can change the
// length of a string, so only normalize after finding the candidate span.
const part = /[a-zA-Z0-9Ａ-Ｚａ-ｚ０-９_.＿．－‐-―−-]/

// A quote has exact UTF-16 offsets. Expand only the run touching that
// edge, then measure the edge again after Unicode normalization. Keep
// surrogate pairs together for mathematical letters and digits.
function tokenUnit(unit: string) {
  return part.test(unit) || /[\uD800-\uDFFF]/.test(unit) || (unit > '\x7f' && part.test(standardize(unit)))
}

// The regex may consume a leading separator. R27–R28 still has two
// independently selectable IDs, whereas R27-2 is one sub-run.
export function* identifierSpans(normalized: string) {
  for (const match of normalized.matchAll(pattern)) {
    const end = match.index + match[0].length
    yield { start: end - match[1].length - match[2].length - match[3].length, end }
  }
}

export function splitsIdentifier(text: string, at: number) {
  if (at <= 0 || at >= text.length || !tokenUnit(text[at - 1]) || !tokenUnit(text[at])) return false
  let from = at - 1
  let to = at + 1
  while (from > 0 && tokenUnit(text[from - 1])) from--
  while (to < text.length && tokenUnit(text[to])) to++
  const left = standardize(text.slice(from, at))
  const normalized = left + standardize(text.slice(at, to))
  for (const { start, end } of identifierSpans(normalized)) {
    if (start < left.length && left.length < end) return true
  }
  return false
}

export function identifierBoundary(text: string, start: number, end: number) {
  if (end >= text.length || !part.test(text[end - 1]) || !part.test(text[end])) return end
  let left = end
  let right = end
  while (left > start && left > end - 64 && part.test(text[left - 1])) left--
  if (left === start || left === end - 64) return end
  while (right < text.length && right < end + 64 && part.test(text[right])) right++
  return identifiers(normalizeIdentifiers(text.slice(left, right))).size ? left : end
}

// In tables and lists, two or more rows can each name a run and its variant.
// Keep those associations. A title and a continuation on the following line
// may legitimately name different families, so leave unpaired prose alone.
export function identifierRows(normalized: string, all: Identifiers) {
  if (all.size < 2 || !/[\r\n;。！？]/.test(normalized)) return [all]
  const rows = normalized.split(/[\r\n;。！？]+/).map(identifiers).filter((row) => row.size)
  return rows.filter((row) => row.size > 1).length > 1 ? rows : [all]
}

// A passage may compare runs. Require overlap for every family mentioned by
// both sides. A title fills gaps only when the passage omits that family.
export function matchingIdentifiers(
  requested: Identifiers,
  body: Identifiers,
  title?: Identifiers,
  normalized?: string,
) {
  let matches = 0
  for (const [prefix, values] of requested) {
    const present = body.get(prefix) ?? title?.get(prefix)
    if (!present) continue
    if (![...values].some((value) => present.has(value))) return -1
    matches++
  }
  if (matches > 1 && normalized) {
    const rows = identifierRows(normalized, body)
    if (rows.length > 1) {
      const families = [...requested.keys()].filter((family) => body.has(family))
      const paired = rows.filter((row) => families.every((family) => row.has(family)))
      if (
        families.length > 1 &&
        paired.length > 1 &&
        paired.every((row) => matchingIdentifiers(requested, row) < 0)
      )
        return -1
    }
  }
  return matches
}
