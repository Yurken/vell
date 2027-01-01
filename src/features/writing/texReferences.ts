import type { Draft, Paper, Project, TexFile } from '../../shared/model'
import { bibtex } from '../library/bibtex'
import { datedTitle, doiKey, indexedMatches } from '../library/citationIdentity'
import { citationKeys } from '../library/keys'
import { mainFile } from './texFiles'
import { references } from './shared'
import { sourceView } from './texWriter'

export type TexLocation = { file: string; offset: number }
export type TexUse = TexLocation & { length: number; occurrence: number }
export type TexReference = TexLocation & {
  key: string
  title: string
  authors: string
  year: string
  doi: string
  venue?: string
  uses: TexUse[]
  paperId?: string
  matchedBy?: 'doi' | 'title-year' | 'source'
  missing?: boolean
  duplicate?: boolean
  generated?: boolean
}

// Resolve only live originals. A citation key belongs to a manuscript, so two
// unrelated papers can legitimately have the same key in different documents.
export function texPaperIndex(papers: Paper[]) {
  const ids = new Set(papers.map((p) => p.id))
  const matches = indexedMatches(papers)
  return {
    ids,
    match(row: TexReference) {
      const candidates = matches(row)
      if (candidates.length !== 1) return
      const [paper] = candidates
      const doi = doiKey(row)
      if (doi && doiKey(paper)) {
        if (doi === doiKey(paper) && /^10\.\d{4,9}\/\S+$/.test(doi))
          return { paperId: paper.id, matchedBy: 'doi' as const }
        return
      }
      const title = datedTitle(row)
      if (title && title === datedTitle(paper)) return { paperId: paper.id, matchedBy: 'title-year' as const }
    },
  }
}
type Command = { name: string; value: string; start: number; end: number }

// Find literal commands without evaluating macros or interpreting filenames.
export function texCommands(text: string) {
  const pattern = /%[^\r\n]*|\\([a-zA-Z]+|.)/g
  const argument = /\*?\s*(?:\[[^\]\r\n]*\]\s*){0,2}\{([^{}%\\\r\n]*)\}/y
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
    if (!value && !name.includes('cite')) continue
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
  library = texPaperIndex(p.papers),
) {
  const view = sourceView(p, d, undefined, portable)
  const entries: TexReference[] = []
  const uses = new Map<string, TexUse[]>()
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
          ...(linked && { generated: true }),
          ...(linked && library.ids.has(linked.id) && { paperId: linked.id, matchedBy: 'source' }),
          title: linked?.title || raw,
          authors: linked?.authors ?? '',
          year: linked?.year ?? '',
          doi: linked?.doi ?? '',
          venue: linked?.venue,
          uses: [],
        })
      } else if (name.includes('cite') && name !== 'nocite') {
        for (const key of new Set(value.split(',').map((s) => s.trim()))) {
          if (!key || key === '*') continue
          const locations = uses.get(key) ?? []
          const last = locations.at(-1)
          const occurrence = last?.file === file ? last.occurrence + 1 : 1
          locations.push({ file, offset, length: end - offset, occurrence })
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
  for (const row of entries) {
    if (row.duplicate) {
      delete row.paperId
      delete row.matchedBy
    } else if (/\.bib$/i.test(row.file)) {
      Object.assign(row, library.match(row))
    }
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
