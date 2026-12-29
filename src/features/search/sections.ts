// Keep all offsets in the PDF text layer's original UTF-16 coordinate space.
export function sections(text: string, max = 460) {
  const out: { start: number; end: number }[] = []
  for (let from = 0; from < text.length; ) {
    let end = Math.min(text.length, from + max)
    if (end < text.length) {
      if (/[\uDC00-\uDFFF]/u.test(text[end])) end--
      const cut = text.slice(from, end).search(/[。！？.\n][^。！？.\n]{0,136}$/u)
      if (cut >= max / 2) end = from + cut + 1
    }
    const chunk = text.slice(from, end)
    if (chunk.trim())
      out.push({ start: from + chunk.length - chunk.trimStart().length, end: from + chunk.trimEnd().length })
    from = end
  }
  return out
}
