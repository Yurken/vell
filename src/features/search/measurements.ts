// Work in original UTF-16 offsets, including full-width digits in PDF text.
// Keep dotted versions together as well. A final sentence period, a list
// comma or a Markdown bullet separated by a space belongs to neither value.
const measurement =
  /[+＋±−－-]?(?:[\d０-９]+(?:[.．][\d０-９]+)*|[.．][\d０-９]+)(?:[EeＥｅ][+＋−－-]?[\d０-９]+)?(?:[\t \u00a0\u2009\u202f\u3000]*\\?[%％‰‱])?/g

export function* measurementSpans(text: string) {
  for (const match of text.matchAll(measurement)) {
    const start = match.index
    yield { start, end: start + match[0].length }
  }
}

// Preserve the written precision. Normalize typography, never round values,
// convert units or equate a fraction with a percentage.
export function measurementKey(value: string) {
  return value.normalize('NFKC').replaceAll('−', '-').toLowerCase().replace(/[\s\\]/g, '')
}

export function measurementQuery(query: string) {
  const value = query.trim()
  const first = measurementSpans(value).next().value
  return first?.start === 0 && first.end === value.length ? measurementKey(value) : undefined
}

const unit = /[\d０-９.．EeＥｅ+＋±−－-]/
const gap = /[\t \u00a0\u2009\u202f\u3000]/
const percent = /[%％‰‱]/

// Only inspect the token touching the proposed cut. Do not rescan a whole
// table for every snippet, or group separate numbers with spaces between.
export function measurementAt(text: string, at: number) {
  if (!Number.isInteger(at) || at <= 0 || at >= text.length) return
  let from = at
  let to = at
  if (text[from - 1] === '\\') from--
  while (from && gap.test(text[from - 1])) from--
  while (from && unit.test(text[from - 1])) from--
  if (from === at) return
  while (to < text.length && unit.test(text[to])) to++
  while (to < text.length && gap.test(text[to])) to++
  if (text[to] === '\\') to++
  if (to < text.length && percent.test(text[to])) to++
  if (to === at) return
  for (const { start, end } of measurementSpans(text.slice(from, to))) {
    if (from + start < at && at < from + end) return { start: from + start, end: from + end }
  }
}
