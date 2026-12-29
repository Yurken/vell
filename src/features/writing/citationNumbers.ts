export type NumericSpan = { value: string; offset: number; length: number }

// The editor uses UTF-16 offsets. Compatibility forms can expand (ﬁ) or shrink (𝟠).
function normalized(text: string, positions: boolean) {
  const normalized = text.normalize('NFKC')
  // ASCII, common CJK and full-width ASCII substitutions preserve each code unit.
  if (
    !positions ||
    normalized === text ||
    !/[^\u0020-\u007e\t\r\n\u4e00-\u9fff\uff01-\uff5e。“”、]/u.test(text)
  )
    return { value: normalized }
  const original: number[] = []
  let value = ''
  let offset = 0
  for (const ch of text) {
    const replacement = ch.normalize('NFKC')
    value += replacement
    for (let i = 0; i < replacement.length; i++) original.push(offset)
    offset += ch.length
  }
  return { value, original }
}

// Compare spellings, not scientific equivalence. Keep reference markers the same
// width so a citation preceding a measurement cannot shift the selection.
export function* numericOccurrences(text: string, positions = true) {
  const { value, original } = normalized(text, positions)
  const cleaned = value
    .replaceAll('−', '-')
    .replace(/\[\s*\d+(?:\s*[,\-–]\s*\d+)*\s*\]/g, (ref) => '#'.repeat(ref.length))
  const pattern =
    /(?<![a-zA-Z\d_.])[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?:\s*[%‰])?/g
  for (const result of cleaned.matchAll(pattern)) {
    const match = result[0]
    const key = match
      .toLowerCase()
      .replace(/[,\s]/g, '')
      .replace(/^\+/, '')
      .replace(/^(-?)\./, '$10.')
      .replace(/\.(\d+)(?=[e%‰]|$)/, (_, decimal: string) => {
        const value = decimal.replace(/0+$/, '')
        return value ? '.' + value : ''
      })
    const start = result.index
    const offset = original?.[start] ?? start
    const last = original?.[start + match.length - 1]
    const end = last === undefined ? start + match.length : last + (text.codePointAt(last)! > 0xffff ? 2 : 1)
    yield { key, value: match, offset, length: end - offset }
  }
}

export function firstNumber(text: string): NumericSpan | undefined {
  return numericOccurrences(text).next().value ?? undefined
}

export function numericSpans(text: string) {
  const found = new Map<string, NumericSpan>()
  for (const { key, ...span } of numericOccurrences(text)) if (!found.has(key)) found.set(key, span)
  return found
}

export function numberTerms(text: string) {
  const found = new Map<string, string>()
  for (const { key, value } of numericOccurrences(text, false)) if (!found.has(key)) found.set(key, value)
  return found
}

export function unmatchedSpans(text: string, references: string[]) {
  if (!references.length) return []
  const missing = numericSpans(text)
  for (const reference of references) {
    if (!missing.size) break
    for (const value of numberTerms(reference).keys()) missing.delete(value)
  }
  return [...missing.values()]
}

export function unmatchedNumbers(text: string, references: string[]) {
  return unmatchedSpans(text, references).map(({ value }) => value)
}
