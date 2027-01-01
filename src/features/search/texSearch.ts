import type { Draft } from '../../shared/model'
import type { Hit } from '../workspace/find'
import { lexical } from './ranking'

// Paragraphs already have anchors. Search only the user-supplied source around them and
// the other files. Generated LaTeX commands and internal citation keys are not project text.
export type TexMatch = { name: string; offset: number; length: number; tail?: boolean }

// Rank the passage as a whole, but show and select the line containing
// the match. Keep the original passage intact for revalidation on return.
export function texResultLine(hit: Hit, query: string): Hit {
  if (!hit.texMatch?.length || !hit.title.includes('\n')) return hit
  const lines = Array.from(hit.title.matchAll(/[^\r\n]+/g), (line) => ({
    material: { text: line[0] },
    start: line.index,
  }))
  const best = lexical(query, lines).words[0]
  if (best === undefined) return hit
  const { material: { text: title }, start } = lines[best]
  const texMatch = { ...hit.texMatch, offset: hit.texMatch.offset + start, length: title.length }
  return { ...hit, title, texMatch }
}

export function* texSources(draft: Draft) {
  if (!draft.tex && !draft.texProject) return
  const name = draft.texProject?.main ?? 'main.tex'
  yield { name, text: draft.tex?.head ?? '', tail: false }
  if (draft.tex?.tail) yield { name, text: draft.tex.tail, tail: true }
  for (const file of draft.texProject?.files ?? []) yield { name: file.name, text: file.text, tail: false }
}

export function* texRecords(d: Draft) {
  for (const { name, text, tail } of texSources(d)) {
    yield {
      id: 'tex:' + JSON.stringify([d.id, name, tail]),
      title: tail ? '' : name,
      fields: [text],
      excerpt: true,
      hit: {
        tab: 'write' as const,
        draftId: d.id,
        category: d.title.slice(0, 70) + ' · ' + name,
        texMatch: { name, offset: 0, length: 0, tail },
      },
    }
  }
}
