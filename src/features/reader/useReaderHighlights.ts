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
  const { pane, page, maps } = spread
  const { paperId } = reader
  const anchor = find.remark?.annotation.source
  const focus = anchor ?? (find.match ? undefined : (reader.focus ?? jump))
  // A frame can also have a caption. When the remark matched, mark just
  // the frame. Keep the caption intact for the annotation editor.
  const point = anchor?.rect ? { paperId, page: anchor.page, rect: anchor.rect, quote: '' } : focus
  const target = find.match?.page ?? point?.page ?? page
  const mark = useReaderMark(
    pane,
    maps.get(target),
    { paperId, page: target, focus: point },
    find.match,
    target === page && find.focusMatch,
    jump,
  )
  const other = find.partner?.page
  const partner = useReaderMark(
    pane,
    other ? maps.get(other) : undefined,
    { paperId, page: other ?? page },
    find.partner,
    false,
  )
  const marks = new Map([[target, mark?.rects]])
  if (other) marks.set(other, partner?.rects)
  return { mark: target === page ? mark : null, marks, focus }
}
