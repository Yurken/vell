import type { Passage } from './corpus'

// Word units for Latin text, overlapping pairs for Chinese terms. Keep identifiers and decimals.
export function terms(text: string) {
  const parts =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{Script=Han}]+|[\p{L}\p{N}_.+-]+/gu) ?? []
  return parts.flatMap((item) => {
    if (!/^\p{Script=Han}/u.test(item)) return /[\p{L}\p{N}]/u.test(item) ? [item] : []
    const chars = Array.from(item)
    return chars.length === 1 ? chars : chars.slice(1).map((c, i) => chars[i] + c)
  })
}
export function lexical(query: string, items: Passage[]) {
  const needle = query.trim().toLowerCase()
  if (!needle || !items.length) return []
  const keys = new Set(terms(query))
  const df = new Map<string, number>()
  let length = 0
  const docs = items.map((item, index) => {
    const text = item.searchTitle ? item.searchTitle + '\n' + item.material.text : item.material.text
    const tokens = terms(text)
    const tf = new Map<string, number>()
    for (const word of tokens) if (keys.has(word)) tf.set(word, (tf.get(word) ?? 0) + 1)
    for (const word of tf.keys()) df.set(word, (df.get(word) ?? 0) + 1)
    length += tokens.length
    return { index, tf, exact: text.toLowerCase().includes(needle), size: tokens.length }
  })
  const avg = length / items.length || 1
  return docs
    .map(({ index, tf, size, exact }) => {
      let score = exact ? 2 : 0
      for (const [word, n] of tf) {
        const count = df.get(word)!
        const idf = Math.log(1 + (items.length - count + 0.5) / (count + 0.5))
        score += (idf * n * 2.2) / (n + 1.2 * (0.25 + (0.75 * size) / avg))
      }
      return { index, score }
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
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
  words: ReturnType<typeof lexical>,
  semantic: { index: number; score: number }[],
): Ranked[] {
  const scores = new Map<number, { score: number; match: Ranked['match'] }>()
  const add = (index: number, rank: number, kind: Ranked['match']) => {
    const last = scores.get(index)
    scores.set(index, { score: (last?.score ?? 0) + 1 / (50 + rank), match: last ? '混合' : kind })
  }
  words.slice(0, 160).forEach(({ index }, rank) => add(index, rank, '关键词'))
  semantic
    .filter((x) => Number.isFinite(x.score) && x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
    .forEach(({ index }, rank) => add(index, rank, '语义'))
  return [...scores]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 100)
    .map(([i, row]) => ({ ...items[i], match: row.match }))
}
