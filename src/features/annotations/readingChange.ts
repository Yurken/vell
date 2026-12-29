import { numericOccurrences } from '../writing/citationNumbers'

type Reading = { raw: string; unit: string; at: number; key: string }

function readings(text: string) {
  const result: Reading[] = []
  for (const { offset, length, key } of numericOccurrences(text)) {
    const raw = text.slice(offset, offset + length)
    const tail = text.slice(offset + length, offset + length + 36)
    const unit = /[%‰％]$/u.test(raw)
      ? raw.slice(-1)
      : (tail.match(/^[ \t]*([A-Za-zµμ°℃Ω²³·/^][-A-Za-zµμ°℃Ω²³·/^0-9]*)/u)?.[1] ?? '')
    result.push({ raw, unit, key, at: offset })
  }
  return result
}

// A proposed edit is always a literal substitution in the editable preview.
// Do not guess a conversion, a second occurrence or a citation number.
export function readingChange(adopted: string, latest: string, original: string) {
  if (
    !adopted ||
    original === adopted ||
    original === latest ||
    Math.max(adopted.length, latest.length, original.length) > 64000
  )
    return
  const old = readings(adopted)
  const next = readings(latest)
  if (old.length !== next.length) return
  const i = old.findIndex(({ raw }, i) => raw !== next[i].raw)
  if (i < 0) return
  const a = old[i],
    b = next[i]
  if (
    a.unit !== b.unit ||
    Math.max(a.raw.length, b.raw.length, a.unit.length) > 18 ||
    a.raw.includes('\n') ||
    b.raw.includes('\n') ||
    old.filter((x) => x.key === a.key).length !== 1 ||
    adopted.slice(0, a.at) !== latest.slice(0, b.at) ||
    adopted.slice(a.at + a.raw.length) !== latest.slice(b.at + b.raw.length)
  )
    return

  const candidates = readings(original).filter((x) => x.key === a.key)
  if (candidates.length !== 1) return
  const found = candidates[0]
  if (found.raw !== a.raw || found.unit !== a.unit) return
  const fullPhrase =
    adopted.trim() !== a.raw.trim() &&
    original.slice(found.at - a.at, found.at - a.at + adopted.length) === adopted
  if (!fullPhrase && !a.unit) return
  return {
    from: a.raw,
    to: b.raw,
    preview: original.slice(0, found.at) + b.raw + original.slice(found.at + a.raw.length),
  }
}
