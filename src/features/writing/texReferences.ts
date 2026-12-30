import type { Draft, Project, TexFile } from '../../shared/model'
import { bibtex } from '../library/bibtex'
import { citationKeys } from '../library/keys'
import { mainFile } from './texFiles'
import { references } from './shared'
import { sourceView } from './texWriter'

export type TexLocation = { file: string; offset: number }
export type TexReference = TexLocation & {
  key: string
  title: string
  authors: string
  year: string
  doi: string
  venue?: string
  uses: TexLocation[]
  missing?: boolean
  duplicate?: boolean
}
type Command = { name: string; value: string; start: number; end: number }

// Find literal commands without evaluating macros or interpreting filenames.
export function texCommands(text: string) {
  const pattern = /%[^\r\n]*|\\([a-zA-Z]+|.)/g
  const argument = /\*?\s*(?:\[[^\]\r\n]*\]\s*){0,2}\{([^{}%\\\r\n]+)\}/y
  const commands: Command[] = []
  let match
  while ((match = pattern.exec(text))) {
    const name = match[1]
    if (!name) continue
    if (name === 'verb') {
      const at = pattern.lastIndex + Number(text[pattern.lastIndex] === '*')
      const end = text.indexOf(text[at], at + 1)
      if (end > at) pattern.lastIndex = end + 1
      continue
    }
    if (
      !/^(?:begin|end|bibitem|cite|citet|citep|parencite|textcite|autocite|nocite|input|include|bibliography|bibliographystyle|addbibresource)$/.test(
        name,
      )
    )
      continue
    argument.lastIndex = pattern.lastIndex
    const arg = argument.exec(text)
    if (!arg) continue
    pattern.lastIndex = argument.lastIndex
    const value = arg[1].trim()
    if (name === 'begin' && /^(?:verbatim\*?|lstlisting|comment|minted|Verbatim)$/.test(value)) {
      const stop = '\\end{' + value + '}'
      const end = text.indexOf(stop, pattern.lastIndex)
      if (end < 0) break
      pattern.lastIndex = end + stop.length
    } else {
      commands.push({ name, value, start: match.index, end: argument.lastIndex })
    }
  }
  return commands
}

export function bibEntries(file: TexFile): TexReference[] {
  const locations: { offset: number; key: string }[] = []
  const rows = bibtex(file.text, (offset, key) => locations.push({ offset, key }))
  return rows.map(({ authors, year, title, doi, venue }, i) => ({
    ...locations[i],
    file: file.name,
    authors,
    year,
    title,
    doi,
    venue,
    uses: [],
  }))
}

export function referenceIndexForTex(
  p: Pick<Project, 'papers' | 'removedPapers'>,
  d: Draft,
  portable = false,
) {
  const view = sourceView(p, d, undefined, portable)
  const entries: TexReference[] = []
  const uses = new Map<string, TexLocation[]>()
  const warnings: string[] = []
  const refs = references(p, d)
  const keys = citationKeys(refs)
  const generated = new Map(refs.map((ref, i) => [portable ? 'ref' + (i + 1) : keys.get(ref.id), ref]))
  const files = [{ name: mainFile(d), text: view.text }, ...(d.texProject?.files ?? [])]
  for (const { name: file, text } of files) {
    if (/\.bib$/i.test(file)) {
      try {
        for (const row of bibEntries({ name: file, text })) entries.push(row)
      } catch (e) {
        warnings.push(file + ' · ' + (e instanceof Error ? e.message : '请检查书目格式'))
      }
      continue
    }
    if (!/\.(?:tex|bbl)$/i.test(file)) continue
    const commands = texCommands(text)
    for (const [i, command] of commands.entries()) {
      const { name, value, start: offset, end } = command
      if (name === 'bibitem') {
        const linked =
          file === files[0].name && offset >= text.length - view.tail.length - view.bibliography.length
            ? generated.get(value)
            : undefined
        const raw = text
          .slice(end, Math.min(commands[i + 1]?.start ?? text.length, end + 1000))
          .trim()
          .replace(/\s+/g, ' ')
        entries.push({
          file,
          offset,
          key: value,
          title: linked?.title || raw,
          authors: linked?.authors ?? '',
          year: linked?.year ?? '',
          doi: linked?.doi ?? '',
          venue: linked?.venue,
          uses: [],
        })
      } else if (name.includes('cite')) {
        for (const key of value
          .split(',')
          .map((s) => s.trim())
          .filter((k) => k && k !== '*')) {
          const locations = uses.get(key) ?? []
          locations.push({ file, offset })
          uses.set(key, locations)
        }
      }
    }
  }
  const known = new Map<string, TexReference>()
  for (const row of entries) {
    row.uses = uses.get(row.key) ?? []
    const prior = known.get(row.key)
    if (prior) prior.duplicate = row.duplicate = true
    known.set(row.key, row)
  }
  for (const [key, locations] of uses)
    if (!known.has(key))
      entries.push({
        ...locations[0],
        key,
        title: '未找到书目',
        authors: '',
        doi: '',
        year: '',
        uses: locations,
        missing: true,
      })
  return { entries, warnings }
}
