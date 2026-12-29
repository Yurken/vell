// A leading single # may be a Vell tag. Never turn it into a heading.
// Fenced and indented code, display math and YAML stay byte-for-byte intact.
export function cleanMarkdown(text: string) {
  const metadata = /^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text)?.[0] ?? ''
  let fence = '',
    math = ''
  const body = text.slice(metadata.length).replace(/[^\r\n]+/g, (line) => {
    const trimmed = line.trim()
    if (math) {
      if (trimmed.endsWith(math)) math = ''
      return line
    }
    if (fence) {
      if (trimmed.startsWith(fence) && !trimmed.slice(fence.length).replaceAll(fence[0], '')) fence = ''
      return line
    }
    if (/^(?: {4}|\t)/.test(line)) return line
    const begin = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1]
    if (begin) {
      fence = begin
      return line
    }
    if (trimmed.startsWith('$$') || trimmed.startsWith('\\[')) {
      const end = trimmed.startsWith('$$') ? '$$' : '\\]'
      if (!trimmed.slice(2).endsWith(end)) math = end
      return line
    }
    const head = line.replace(/^(#{2,6})(?=[^#\s])/u, '$1 ')
    const end = head.trimEnd().length
    const trailing = head.slice(end)
    if (!/^[ \t]+$/.test(trailing)) return head
    return head.slice(0, end) + (end && / {2,}/.test(trailing) ? '  ' : '')
  })
  return metadata + body
}
