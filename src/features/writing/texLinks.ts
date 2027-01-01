import type { Draft, Project } from '../../shared/model'
import { referenceIndexForTex, texPaperIndex, type TexUse } from './texReferences'
import { sourceView } from './texWriter'

export type TexPaperUse = {
  draftId: string
  draftTitle: string
  fileName: string
  citationKey: string
  occurrence: number
  offset: number
  length: number
  excerpt: string
  matchedBy: 'doi' | 'title-year'
}

// Keep the actual command visible even on a long line. Avoid taking text
// from the previous or next line, which may be a comment or a new paragraph.
function citationExcerpt(text: string, { offset, length }: TexUse) {
  const end = offset + length
  const before = text
    .slice(Math.max(0, offset - 96), offset)
    .split('\n')
    .at(-1)!
    .trimStart()
  const rest = text.slice(end, end + 96).split('\n')[0]
  const after = (rest.match(/^(?:\\.|[^\\%])*/)?.[0] ?? '').trimEnd()
  const left = Array.from(before)
  const right = Array.from(after)
  const command = text.slice(offset, Math.min(end, offset + 96))
  return [
    left.length > 42 ? '…' + left.slice(-42).join('') : before,
    length > 96 ? Array.from(command).slice(0, 46).join('') + '…}' : command,
    right.length > 42 ? right.slice(0, 42).join('') + '…' : after,
  ].join('')
}

type Manuscripts = Pick<Project, 'papers' | 'removedPapers' | 'drafts'>

// Use for one synchronous pass over a project snapshot. Keep the portable
// citation keys and the library used for disambiguation tied to that pass.
export function texCitationLookup(p: Manuscripts, portable = false) {
  const library = texPaperIndex(p.papers)
  const indices = new Map<Draft, ReturnType<typeof referenceIndexForTex>>()
  const mainFiles = new Map<Draft, string>()
  function bibliography(draft: Draft) {
    let index = indices.get(draft)
    if (!index) {
      index = referenceIndexForTex(p, draft, portable, library)
      indices.set(draft, index)
    }
    return index
  }

  function mainText(draft: Draft) {
    let text = mainFiles.get(draft)
    if (text === undefined) {
      text = sourceView(p, draft, undefined, portable).text
      mainFiles.set(draft, text)
    }
    return text
  }

  // These are document-level links. An optional argument to \cite may refer to
  // the printed edition and must never be treated as a page in the local PDF.
  function inDraft(draft: Draft, paperId: string) {
    if (!draft.texProject?.files.some((file) => /\.bib$/i.test(file.name))) return []
    const { entries } = bibliography(draft)
    const uses: TexPaperUse[] = []
    const files = new Map(draft.texProject.files.map((f) => [f.name, f.text]))
    for (const entry of entries) {
      if (entry.paperId !== paperId || !entry.matchedBy || entry.matchedBy === 'source') continue
      for (const use of entry.uses) {
        const text = files.get(use.file) ?? mainText(draft)
        uses.push({
          draftId: draft.id,
          draftTitle: draft.title || '未命名文稿',
          fileName: use.file,
          citationKey: entry.key,
          occurrence: use.occurrence,
          offset: use.offset,
          length: use.length,
          matchedBy: entry.matchedBy,
          excerpt: citationExcerpt(text, use),
        })
      }
    }
    const order = new Map([draft.texProject.main, ...files.keys()].map((name, i) => [name, i]))
    return uses.sort((a, b) => order.get(a.fileName)! - order.get(b.fileName)! || a.offset - b.offset)
  }

  function uses(paperId: string, draftId?: string) {
    if (!library.ids.has(paperId)) throw Error('项目中没有该原文。')
    const drafts = draftId === undefined ? p.drafts : p.drafts.filter((d) => d.id === draftId)
    if (draftId !== undefined && !drafts.length) throw Error('文稿不存在。')
    return drafts.flatMap((draft) => inDraft(draft, paperId))
  }
  return { bibliography, uses }
}

export function texPaperUses(p: Manuscripts, paperId: string, draftId?: string, portable = false) {
  return texCitationLookup(p, portable).uses(paperId, draftId)
}
