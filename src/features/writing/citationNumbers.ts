// Compare numeric spellings, not scientific equivalence. A fraction and a percentage,
// for example, need human review. Avoid treating the "1" in F1 as a measurement.
export function numberTerms(text: string) {
  const cleaned = text
    .normalize('NFKC')
    .replaceAll('−', '-')
    .replace(/\[\s*\d+(?:\s*[,\-–]\s*\d+)*\s*\]/g, ' ')
  const found = new Map<string, string>()
  const pattern =
    /(?<![a-zA-Z\d_.])[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?:\s*[%‰])?/g
  for (const [match] of cleaned.matchAll(pattern)) {
    const key = match
      .toLowerCase()
      .replace(/[,\s]/g, '')
      .replace(/^\+/, '')
      .replace(/^(-?)\./, '$10.')
      .replace(/\.(\d+)(?=[e%‰]|$)/, (_, decimal: string) => {
        const value = decimal.replace(/0+$/, '')
        return value ? '.' + value : ''
      })
    if (!found.has(key)) found.set(key, match)
  }
  return found
}

export function unmatchedNumbers(text: string, references: string[]) {
  if (!references.length) return []
  const missing = numberTerms(text)
  for (const reference of references) {
    if (!missing.size) break
    for (const value of numberTerms(reference).keys()) missing.delete(value)
  }
  return [...missing.values()]
}
