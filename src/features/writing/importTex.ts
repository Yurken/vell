import type { ImportPreview } from './importText'
import { texTokens } from './texTokens'
import { splitSource } from './sourceDocument'

// Preserve complete source as text. No paths or project references are resolved on import.
export function texManuscript(raw: string): ImportPreview {
  if (raw.includes('\0') || raw.includes('\ufffd')) throw Error('请使用 UTF-8 编码的 TeX 文件。')
  const source = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const tokens = texTokens(source)
  if (!tokens) throw Error('文稿结构过于复杂，请拆分后再导入。')
  const starts = tokens.filter((t) => t.type === 'start')
  const ends = tokens.filter((t) => t.type === 'end')
  let pos = starts[0]?.end ?? 0
  const end = ends[0]?.start ?? source.length
  const incomplete = starts.length !== ends.length || starts.length > 1 || end < pos
  const title = tokens.find((t) => t.type === 'documentTitle')?.value.trim()
  const data: ImportPreview = { title, blocks: [], warnings: [] }
  if (/\\documentclass\b/.test(source.slice(0, pos || source.length))) {
    const parts = splitSource(source)
    if (incomplete || !starts.length) data.warnings.push('文档结构不完整，已保留源码，可在编辑区补全。')
    if (parts.blocks.length > 3000) throw Error('段落超过 3000 个，请拆分后再导入。')
    if (/\\(?:input|include|includegraphics|bibliography|write|openin|openout)\b/.test(source))
      data.warnings.push('原稿包含外部命令或资源。保留源码，本机排版不会读取外部文件。')
    return { ...parts, warnings: data.warnings }
  }
  if (incomplete) throw Error('请核对文档的开始和结束标记。')
  if (starts.length) data.warnings.push('仅导入标题和正文。编译使用 Vell 的导言区，整行注释不导入。')
  if (/\\(?:cite|includegraphics|input|include|bibliography|bibitem)\b/.test(source.slice(pos, end)))
    data.warnings.push('外部文件、插图和引文命令保留为文字。请在文稿中重新关联来源。')
  function add(text: string, section = false) {
    if (!text.trim()) return
    if (data.blocks.length >= 3000) throw Error('段落超过 3000 个，请拆分后再导入。')
    data.blocks.push(section ? { text: text.trim(), section } : { text: text.trim() })
  }
  function append(chunk: string) {
    let paragraph: string[] = []
    function flush() {
      add(paragraph.join('\n'))
      paragraph = []
    }
    for (const row of chunk.split('\n')) {
      const line = row.trim()
      if (line.startsWith('%')) continue
      if (!line) {
        flush()
        continue
      }
      if (
        /^\\(?:\[|begin\{(?:equation|center)\})/.test(line) ||
        (line.startsWith('\\begin{tabular}') && paragraph.at(-1)?.trim() !== '\\begin{center}')
      )
        flush()
      paragraph.push(row)
      if (
        /\\(?:\]|end\{(?:equation|center)\})$/.test(line) ||
        (line.endsWith('\\end{tabular}') && paragraph[0].trim() !== '\\begin{center}')
      )
        flush()
    }
    flush()
  }
  for (const t of tokens) {
    if (t.start < pos || t.start >= end || t.type === 'cite') continue
    append(source.slice(pos, t.start))
    if (t.type === 'title') add(t.value, true)
    pos = t.end
  }
  append(source.slice(pos, end))
  if (!data.blocks.length) throw Error('未找到可导入的正文。')
  return data
}
