import type { Project, Draft } from '../../shared/model'
import type { Hit } from './find'

// Install the complete range when the editor mounts. The later animation
// frame is for centering the match, and may run after the user's first edit.
export function passageTarget(project: Project, { draftId, passage }: Hit) {
  if (!passage) return
  const draft = project.drafts.find((d) => d.id === (draftId ?? project.draftId))
  const { blockId, offset, length } = passage
  const text = draft?.blocks.find((b) => b.id === blockId)?.text
  const end = offset + length
  const cursor: Draft['cursor'] = { blockId, offset }
  if (
    text !== undefined &&
    Number.isSafeInteger(offset) &&
    Number.isSafeInteger(end) &&
    offset >= 0 &&
    end > offset &&
    end <= text.length
  ) {
    cursor.end = end
    cursor.selectionAt = draft?.modified ?? 0
  }
  return { cursor, text }
}
