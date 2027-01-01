import type { Draft } from '../../shared/model'
import { validBibKey } from '../library/keys'
import { referenceText } from '../web/address'
import { escapeTex } from './texSyntax'
import { mainFile } from './texFiles'
import { bibEntries, texCommands, type TexReference } from './texReferences'

// Resolve only virtual project files. The native engine still receives one
// validated source, no user filenames, search paths or executable styles.
export function expandTex(d: Draft, raw: string) {
  const files = new Map(d.texProject?.files.map((f) => [f.name, f]))
  let remaining = 1024 * 1024,
    count = 0
  function lookup(name: string, extension: string, from: string) {
    const plain = name.trim().replace(/^\.\//, '')
    const path = plain.toLowerCase().endsWith(extension) ? plain : plain + extension
    const file = files.get(path) ?? files.get(from.slice(0, from.lastIndexOf('/') + 1) + path)
    if (!file) throw Error('LaTeX 找不到 ' + path + '，请在文件栏添加该文件。')
    return file
  }
  function expand(name: string, text: string, chain: string[]): string {
    if (chain.includes(name)) throw Error('LaTeX 文件循环引用 · ' + [...chain, name].join(' → '))
    remaining -= text.length
    if (remaining < 0 || ++count > 512 || chain.length >= 32) throw Error('LaTeX 展开内容过大或嵌套过深。')
    const out: string[] = []
    let start = 0
    for (const c of texCommands(text)) {
      if (c.name !== 'input' && c.name !== 'include') continue
      const child = lookup(c.value, '.tex', name)
      const page = c.name === 'include' ? '\\clearpage\n' : ''
      out.push(text.slice(start, c.start), page, expand(child.name, child.text, [...chain, name]), '\n', page)
      start = c.end
    }
    out.push(text.slice(start))
    return out.join('')
  }
  const text = expand(mainFile(d), raw, [])
  return { text, commands: texCommands(text), lookup }
}

export function previewSource(d: Draft, raw: string) {
  const { text, commands, lookup } = expandTex(d, raw)
  const bib = commands.filter((c) => c.name === 'bibliography')
  if (!bib.length) return { text }
  if (bib.length > 1) throw Error('LaTeX 预览仅支持一处 \\bibliography，可在花括号内列出多份 .bib。')
  const all = new Map<string, TexReference>()
  for (const name of bib[0].value.split(',')) {
    const file = lookup(name, '.bib', mainFile(d))
    let rows: TexReference[]
    try {
      rows = bibEntries(file)
    } catch (e) {
      throw Error('LaTeX · ' + file.name + ' · ' + (e instanceof Error ? e.message : '请检查书目格式'))
    }
    for (const row of rows) {
      if (all.has(row.key)) throw Error('LaTeX 书目键重复 · ' + row.key)
      all.set(row.key, row)
    }
  }
  const cited = new Set<string>()
  for (const c of commands) {
    if (!c.name.includes('cite')) continue
    for (const key of c.value.split(',').map((s) => s.trim())) {
      if (key === '*') all.forEach((_, k) => cited.add(k))
      else cited.add(key)
    }
  }
  const items: string[] = []
  let size = text.length
  for (const key of cited) {
    const row = all.get(key)
    if (!row) continue
    if (!validBibKey(key)) throw Error('LaTeX 书目键不适用于本机预览 · ' + key)
    const line = '\\bibitem{' + key + '} ' + escapeTex(referenceText({ ...row, id: key }))
    size += line.length
    if (size > 1024 * 1024) throw Error('LaTeX 正文与书目合计超过预览上限。')
    items.push(line)
  }
  const replacement = items.length
    ? ['\\begin{thebibliography}{' + items.length + '}', ...items, '\\end{thebibliography}'].join('\n')
    : ''
  const out: string[] = []
  let start = 0
  for (const c of commands) {
    if (c.name !== 'bibliography' && c.name !== 'bibliographystyle' && c.name !== 'nocite') continue
    out.push(text.slice(start, c.start), c.name === 'bibliography' ? replacement : '')
    start = c.end
  }
  out.push(text.slice(start))
  return { text: out.join(''), notice: '参考文献按引用顺序预览，导出的源文件保留原书目样式。' }
}
