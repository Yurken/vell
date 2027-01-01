import type { Passage } from './corpus'
import { identifiers, identifierSpans, matchingIdentifiers, normalizeIdentifiers, onlyIdentifiers } from './identifiers'
import { measurementKey, measurementQuery, measurementSpans } from './measurements'

function containsNumber(text: string, key: string) {
  const normalized = normalizeIdentifiers(text)
  const spans = identifierSpans(normalized)
  let id = spans.next().value
  for (const { start, end } of measurementSpans(normalized)) {
    while (id && id.end <= start) id = spans.next().value
    if (id && id.start < end) continue
    if (measurementKey(normalized.slice(start, end)) === key) return true
  }
  return false
}

// Word units for Latin text, overlapping pairs for Chinese terms. Keep identifiers and decimals.
export function terms(text: string) {
  const parts =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{Script=Han}]+|(?:(?!\p{Script=Han})[\p{L}\p{N}_.+-])+/gu) ?? []
  return parts.flatMap((item) => {
    if (!/^\p{Script=Han}/u.test(item)) {
      const term = item.endsWith('.') ? item.slice(0, -1) : item
      return /[\p{L}\p{N}]/u.test(term) ? [term] : []
    }
    const chars = Array.from(item)
    return chars.length === 1 ? chars : chars.slice(1).map((c, i) => chars[i] + c)
  })
}

// A shared question word alone is not a useful keyword hit. Keep it when
// explicitly requested on its own, and keep literal phrase matching intact.
const filler = new Set([
  '如何', '怎么', '怎样', '为何', '为什', '什么', '是否', '哪些', '哪个', '哪里', '多少',
  '请问', '一下', '这个', '那个', '我们', '可以', '应该', '需要', '的是', '是什',
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'of', 'for', 'to', 'in', 'on', 'by', 'at',
  'what', 'when', 'where', 'which', 'how', 'why', 'who', 'did', 'do', 'does', 'our', 'we',
])

export function queryTerms(text: string) {
  const all = new Set(terms(text))
  const keys = new Set([...all].filter((word) => !filler.has(word)))
  return keys.size ? keys : all
}

// Collect frequency counts once. Only matching passages need to survive the scan.
export function keywordRanker<T>(query: string) {
  const needle = query.trim().toLowerCase()
  const keys = queryTerms(needle)
  const normalized = normalizeIdentifiers(needle)
  const requested = identifiers(normalized)
  const number = measurementQuery(query)
  const numbered = requested.size > 0
  const idsOnly = numbered && onlyIdentifiers(normalized)
  const df = new Map<string, number>()
  const matches: { value: T; tf: Map<string, number>; exact: boolean; size: number; priority: number }[] = []
  let lastTitle: string | undefined
  let heading: ReturnType<typeof identifiers> | undefined
  let length = 0
  let count = 0

  function add(body: string, value: T, title?: string, identifierTitle = title) {
    // A query consisting solely of a number has no other semantic terms.
    // Reject partial values before keyword scoring or local vectorization.
    if (number) {
      if (!containsNumber(body, number) && !(title && containsNumber(title, number))) return -1
      matches.push({ value, tf: new Map(), exact: true, size: 0, priority: 1 })
      return 1
    }
    let priority = 0
    let direct = false
    if (numbered) {
      const normalizedBody = normalizeIdentifiers(body)
      const ids = identifiers(normalizedBody)
      if (lastTitle !== identifierTitle) {
        lastTitle = identifierTitle
        heading = identifierTitle ? identifiers(normalizeIdentifiers(identifierTitle)) : undefined
      }
      priority = matchingIdentifiers(requested, ids, heading, normalizedBody)
      if (priority < 0) return -1
      // Only the first excerpt can match on its title alone. Subsequent
      // excerpts inherit identifier context without duplicating title hits.
      direct = priority > 0 && (!!title || matchingIdentifiers(requested, ids) > 0)
      if (idsOnly && !direct) return -1
    }
    const text = title ? title + '\n' + body : body
    const tokens = terms(text)
    const tf = new Map<string, number>()
    for (const word of tokens) if (keys.has(word)) tf.set(word, (tf.get(word) ?? 0) + 1)
    for (const word of tf.keys()) df.set(word, (df.get(word) ?? 0) + 1)
    length += tokens.length
    count++
    const exact = !!needle && text.toLowerCase().includes(needle)
    if (tf.size || exact || direct) matches.push({ value, tf, exact, size: tokens.length, priority })
    return priority
  }

  function rank() {
    const avg = length / count || 1
    return matches
      .map(({ value, tf, size, exact, priority }) => {
        let score = exact ? 2 : 0
        for (const [word, n] of tf) {
          const frequency = df.get(word)!
          const idf = Math.log(1 + (count - frequency + 0.5) / (frequency + 0.5))
          score += (idf * n * 2.2) / (n + 1.2 * (0.25 + (0.75 * size) / avg))
        }
        // A short heading with a single common term can otherwise outrank a
        // paragraph that answers several parts of the question.
        if (tf.size > 1) score *= 1 + Math.log(tf.size)
        return { value, score, priority, exact }
      })
      .sort((a, b) => b.priority - a.priority || b.score - a.score)
  }
  return { add, rank, restricted: numbered || !!number }
}

type SearchPassage = Pick<Passage, 'searchTitle' | 'identifierTitle'> & { material: { text: string } }

export function lexical(query: string, items: SearchPassage[]) {
  const ranker = keywordRanker<number>(query)
  const priorities = ranker.restricted ? new Int16Array(items.length) : undefined
  items.forEach(({ searchTitle, identifierTitle, material }, index) => {
    const priority = ranker.add(material.text, index, searchTitle, identifierTitle)
    if (priorities) priorities[index] = priority
  })
  const ranked = ranker.rank()
  return {
    words: ranked.map(({ value }) => value),
    hasExact: ranked.some(({ exact }) => exact),
    priorities,
    eligible: (index: number) => !priorities || priorities[index] > 0,
  }
}

export function cosine(a: Float32Array, b: Float32Array) {
  if (a.length !== b.length || !a.length) throw Error('模型向量维度不同，请重建索引。')
  let dot = 0,
    aa = 0,
    bb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    aa += a[i] * a[i]
    bb += b[i] * b[i]
  }
  if (!(aa > 0 && bb > 0 && Number.isFinite(dot))) throw Error('向量无效，请检查模型。')
  return dot / Math.sqrt(aa * bb)
}

export type Ranked = Passage & { match: '关键词' | '语义' | '混合' }
export function combine(
  items: Passage[],
  ranking: ReturnType<typeof lexical>,
  semantic: { index: number; score: number }[],
): Ranked[] {
  return fuse(ranking, semantic).slice(0, 100).map(({ index, match }) => ({ ...items[index], match }))
}

export function fuse(
  { words, priorities, eligible, hasExact }: ReturnType<typeof lexical>,
  semantic: { index: number; score: number }[],
  passages?: readonly { record: unknown }[],
) {
  const scores = new Map<number, { score: number; match: Ranked['match'] }>()
  const add = (index: number, rank: number, kind: Ranked['match']) => {
    const last = scores.get(index)
    scores.set(index, { score: (last?.score ?? 0) + 1 / (50 + rank), match: last ? '混合' : kind })
  }
  // Tools page by record after resolving excerpt anchors. A display limit on
  // raw passages here would hide later records in long or repetitive projects.
  const candidates = passages ? words : words.slice(0, 160)
  candidates.forEach((index, rank) => add(index, rank, '关键词'))
  // Vector similarity alone cannot establish that a passage refers to
  // a requested run. General keyword matches can still supply context.
  const ordered = semantic
    // Don't count a score reported as zero as a second vote.
    .filter((x) => Number.isFinite(x.score) && x.score >= 0.0005 && eligible(x.index))
    .sort((a, b) => b.score - a.score)
  const vectors = []
  const records = new Set<unknown>()
  for (const row of ordered) {
    const key = passages ? passages[row.index].record : row.index
    if (vectors.length >= 30 && records.has(key)) continue
    records.add(key)
    vectors.push(row)
    if (records.size === 30) break
  }
  vectors.forEach(({ index }, rank) => add(index, rank, '语义'))
  const ranked = [...scores].sort(
    (a, b) => (priorities && priorities[b[0]] - priorities[a[0]]) || b[1].score - a[1].score,
  )
  // Even a weak word overlap earns a second vote in reciprocal rank fusion.
  // Keep a distinct semantic lead in the first three for paraphrases, without
  // displacing the top two, literal queries or identifier-based ordering.
  const [lead, next] = vectors
  if (
    !priorities &&
    !hasExact &&
    lead &&
    lead.score > (next?.score ?? 0) &&
    scores.get(lead.index)?.match === '语义'
  ) {
    const at = ranked.findIndex(([index]) => index === lead.index)
    if (at > 2) ranked.splice(2, 0, ...ranked.splice(at, 1))
  }
  return ranked.map(([index, row]) => ({ index, match: row.match }))
}
