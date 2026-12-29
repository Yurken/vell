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

  // The recovery button disappears on success. Focus the next surviving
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
    const source = item.passage?.citation
    const recovery =
      item.category === '原文缺失' && source
        ? {
            project,
            source,
            reference: frozen.get(source.paperId),
            onRecovered: () => remember(markCheck(project, item, items, submissionId)),
          }
        : undefined
    return { item, current, recovery }
  }
  return { root, rowProps }
}
