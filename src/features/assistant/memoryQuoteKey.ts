// A synchronous change detector for the local preview, never an authorization token.
// Markdown files can change outside Vell without a change to note.modified.
export function version(fields: string[]) {
  let a = 2166136261
  let b = 5381
  for (const text of fields) {
    a = Math.imul(a ^ text.length, 16777619)
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i)
      a = Math.imul(a ^ code, 16777619)
      b = Math.imul(b, 33) ^ code
    }
  }
  return [a, b].map((value) => (value >>> 0).toString(16).padStart(8, '0')).join('')
}

const normalized = (text: string) => text.replace(/\r\n?/g, '\n')

// Record a location hint on this device, never another copy of the quote.
// The rolling value only filters windows. Verify each candidate separately,
// then validate uniqueness, field and boundaries in the normal selection path.
function rolling(text: string) {
  let sum = 0
  for (let i = 0; i < text.length; i++) sum = (Math.imul(sum, 31) + text.charCodeAt(i)) >>> 0
  return sum
}

export function quoteKey(quote: string) {
  const text = normalized(quote)
  return text.length.toString(16).padStart(4, '0') + rolling(text).toString(16).padStart(8, '0') + version([text])
}

export function quoteWidth(key: unknown, maxLength: number) {
  if (typeof key !== 'string' || !/^[0-9a-f]{28}$/.test(key)) return
  const width = Number.parseInt(key.slice(0, 4), 16)
  if (width > 0 && width <= maxLength) return width
}

export function findQuote(raw: string, key: string, maxLength: number) {
  const width = quoteWidth(key, maxLength)
  if (!width || width > raw.length) return
  const text = normalized(raw)
  const target = Number.parseInt(key.slice(4, 12), 16)
  let factor = 1
  for (let i = 0; i < width; i++) factor = Math.imul(factor, 31)
  let sum = rolling(text.slice(0, width))
  let checks = 0
  for (let end = width; end <= text.length; end++) {
    if (sum === target) {
      // A pathological number of false hits should fall back to manual review.
      if (++checks > 16) return
      const match = text.slice(end - width, end)
      if (version([match]) === key.slice(12)) return match
    }
    if (end === text.length) break
    sum = (Math.imul(sum, 31) + text.charCodeAt(end) - Math.imul(text.charCodeAt(end - width), factor)) >>> 0
  }
}
