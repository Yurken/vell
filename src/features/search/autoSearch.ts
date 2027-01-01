import { containsIdentifier } from './identifiers'
import { measurementQuery } from './measurements'

const pairs = ['""', "''", '“”', '‘’', '「」', '『』', '\x60\x60']

// Quoting is an explicit request to find the inner phrase literally. Keep
// quotes that belong to code or to an otherwise unquoted sentence intact.
export function searchText(input: string) {
  const text = input.trim()
  if (text.length > 2 && pairs.includes(text[0] + text.at(-1))) {
    const phrase = text.slice(1, -1).trim()
    if (phrase && !phrase.includes(text.at(-1)!)) return phrase
  }
  return text
}

export type SearchRoute = 'exact' | 'keywords' | 'hybrid'

// A route is a recommendation, never a grant to pass data to embeddings.
// Prefer a local lookup for source code, filenames, citations and equations.
export function searchRoute(input: string): SearchRoute {
  const text = input.trim()
  if (!text || searchText(text) !== text) return 'exact'
  if (measurementQuery(text)) return 'keywords'
  if (
    /[\\{}\x60]|https?:\/\/|(?:^|\s)10\.\d{4,9}\/|::|=>|(?:^|\s)[\w.$]+\s*\(|[a-z_]\w*\s*={1,2}\s*\S/i.test(text) ||
    /^(?:[@#]\S+|[\w./-]+\.[a-z][\w-]*|\S+[/\\]\S+|[a-z][\w.-]*:\S+)$/i.test(text)
  ) return 'exact'
  // Ranking verifies full identifiers and measurement boundaries. Embeddings
  // alone cannot distinguish related runs or a value with a missing digit.
  if (containsIdentifier(text)) return 'keywords'
  if (/\s|[?？]|(?:怎么|如何|为何|为什么|多少|哪些|哪里|何时|是否|什么)/u.test(text)) return 'hybrid'
  if (/^[a-z\d_.-]+$/i.test(text)) return 'exact'
  return (text.match(/\p{Script=Han}/gu)?.length ?? 0) >= 7 ? 'hybrid' : 'exact'
}

export function automaticQuery(input: string, kind?: unknown) {
  const query = searchText(input)
  const route = searchRoute(input)
  // Code snapshots, plots and venue records aren't part of the projection
  // that Vell can send to the loopback vector service.
  const local = kind === 'code' || kind === 'plot' || kind === 'venue'
  return { query, mode: route === 'hybrid' && local ? 'keywords' as const : route }
}

export const keywordFallback = '未使用本机向量服务，已按关键词检索。请核对原文，候选可能与问题无关。'

// Start a natural-language lookup with a short page. An explicit page size
// still wins and nextOffset lets the caller continue in the same ranking.
export const questionPageSize = 3
