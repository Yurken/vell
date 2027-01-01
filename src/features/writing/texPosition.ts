import type { Draft, TexPosition } from '../../shared/model'

export const mainFile = (draft: Draft) => draft.texProject?.main ?? 'main.tex'

export function texCursor(d: Draft, tex: TexPosition, span?: { id: string; start: number }) {
  const previous = d.blocks.find((b) => b.id === d.cursor?.blockId)
  const blockId = span?.id ?? previous?.id ?? d.blocks[0].id
  const offset = span
    ? tex.offset - span.start
    : previous
      ? Math.min(d.cursor!.offset, previous.text.length)
      : 0
  const selected = tex.end !== undefined && tex.end > tex.offset
  return {
    blockId,
    offset,
    tex,
    ...(selected && { selectionAt: d.modified ?? 0 }),
    ...(selected && span && { end: tex.end! - span.start, backward: tex.backward }),
  }
}

export function hasTexFile(d: Draft, name: string) {
  return name === mainFile(d) || !!d.texProject?.files.some((f) => f.name === name)
}

// Navigation can outlive a chapter. A saved selection is usable only in the
// revision in which it was made, even when the replacement has the same length.
export function cursorAt(draft: Draft, requested: Draft['cursor']): Draft['cursor'] {
  for (const cursor of [requested, draft.cursor]) {
    if (!cursor) continue
    const block = draft.blocks.find((b) => b.id === cursor.blockId)
    if (!block) continue
    const clamp = (n: number) => Math.max(0, Math.min(n, block.text.length))
    const offset = clamp(cursor.offset)
    const { blockId, tex } = cursor
    if (tex && !hasTexFile(draft, tex.name)) return { blockId, offset }
    if (tex && cursor.selectionAt !== (draft.modified ?? 0))
      return { blockId, offset, tex: { name: tex.name, offset: tex.offset } }
    const end = cursor.end === undefined ? undefined : clamp(cursor.end)
    return { ...cursor, offset, ...(end === undefined ? {} : { end }) }
  }
}
