import type { Source } from '../../shared/model'
import type { ReaderProps } from './shared'
import type { FindState } from './usePdfFind'
import type { useSpread } from './useSpread'
import { useReaderMark } from './useReaderSelection'

export function useReaderHighlights(
  spread: ReturnType<typeof useSpread>,
  reader: Pick<ReaderProps, 'paperId' | 'focus'>,
  find: FindState,
  jump?: Source,
) {
  const { active, pane, settled, layout, left, right } = spread
  const { paperId } = reader
  const page = active.page
  const other = page === layout.first ? right : left
  const anchor = find.remark?.annotation.source
  const focus = anchor ?? (find.match ? undefined : (reader.focus ?? jump))
  // A frame can also have a caption. When the remark matched, mark just
  // the frame. Keep the caption intact for the annotation editor.
  const point = anchor?.rect ? { paperId, page: anchor.page, rect: anchor.rect, quote: '' } : focus
  const mark = useReaderMark(
    pane,
    settled ? active.current?.map : undefined,
    { paperId, page, focus: point },
    find.match,
    true,
    jump,
  )
  const otherMark = useReaderMark(
    pane,
    settled ? other.current?.map : undefined,
    { paperId, page: other.page, focus: anchor && point },
    find.match?.page === page ? find.partner : undefined,
    false,
  )
  return { mark, otherMark, focus }
}
