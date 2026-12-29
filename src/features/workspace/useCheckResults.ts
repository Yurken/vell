import { useLayoutEffect, useRef, useState } from 'react'
import type { Draft, Project } from '../../shared/model'
import { markCheck, resumeCheck, type CheckTrail } from './checkTrail'
import type { Hit } from './shared'

export function useCheckResults(
  project: Project,
  draft: Draft | undefined,
  items: Hit[],
  resume?: CheckTrail,
  submissionId?: string,
) {
  const root = useRef<HTMLDivElement>(null)
  const [repair, remember] = useState<CheckTrail>()
  const active =
    repair && repair.draftId === draft?.id && repair.review?.submissionId === submissionId ? repair : resume
  const current =
    active?.review?.submissionId === submissionId ? resumeCheck(items, active, project.id) : undefined
  const frozen = new Map(draft?.frozenPapers?.map((ref) => [ref.id, ref]))

  // The action button can disappear on success. Focus the next surviving
  // finding, or the result summary when nothing remains to check.
  useLayoutEffect(() => {
    if (!repair || !root.current) return
    const row = root.current.querySelector<HTMLButtonElement>('.check-item[aria-current="true"]')
    const group = row?.closest('details')
    if (group) group.open = true
    const target = row ?? root.current
    target.focus()
  }, [repair])

  function rowProps(item: Hit) {
    const passage = item.passage
    const source = passage?.citation
    const row = { item, current }
    if (!draft || item.draftId !== draft.id || !passage || !source) return row
    const original = item.category === '原文缺失'
    const metadata = item.category === '书目信息不全'
    const excerpt = item.category === '仅有页码'
    if (!original && !metadata && !excerpt) return row
    return {
      ...row,
      actions: {
        project,
        draft,
        blockId: passage.blockId,
        source,
        original,
        metadata,
        excerpt,
        frozen: frozen.get(source.paperId),
        onSaved: () => remember(markCheck(project, item, items, submissionId)),
      },
    }
  }
  return { root, rowProps }
}
