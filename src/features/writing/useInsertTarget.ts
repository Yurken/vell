import { useState } from 'react'
import { currentDraft, type Block, type Draft, type Project } from '../../shared/model'
import { citationIssue } from './citationEdit'
import { canCite } from './figureRules'
import { canAttach, additionalCitations } from './insertSources'
import type { Insert } from './insert'
import { resolveRunLinks, runChoice } from './runCitations'

const last = (draft: Draft) => draft.cursor?.blockId ?? draft.blocks.at(-1)!.id

export function useInsertTarget(project: Project, insert: Insert) {
  const [projectId] = useState(insert.projectId ?? project.id)
  const [draftId, setDraft] = useState(insert.draftId || project.draftId)
  const chosen = project.drafts.find((d) => d.id === draftId)
  const draft = chosen ?? currentDraft(project)
  const [after, setAfter] = useState(insert.target || last(draft))
  const target = chosen?.blocks.find((b) => b.id === after)
  const [attach, setAttach] = useState(
    () =>
      !!(
        project.split &&
        canAttach(insert) &&
        insert.source &&
        !insert.extraSources?.length &&
        !insert.text &&
        !insert.source.rect &&
        canCite(target)
      ),
  )
  const [baseline, setBaseline] = useState<Block | undefined>(() =>
    attach ? structuredClone(target) : undefined,
  )
  const [reviewedText, setReviewedText] = useState<string>()
  function choose(next: Draft, id = last(next)) {
    setDraft(next.id)
    setAfter(id)
    setBaseline(attach ? structuredClone(next.blocks.find((b) => b.id === id)) : undefined)
    setReviewedText(undefined)
  }
  function attachOnly(value: boolean) {
    setAttach(value)
    setBaseline(value ? structuredClone(target) : undefined)
  }
  function problem() {
    if (project.id !== projectId) return '项目已切换，请重新打开。'
    if (!attach) return ''
    if (!baseline || JSON.stringify(target) !== JSON.stringify(baseline)) return '段落已变化，请重新选择。'
    if (!canAttach(insert)) return '请改为插入新段落。'
    if (insert.run)
      return (
        resolveRunLinks(project, draft, baseline, { add: [runChoice(insert.run)], remove: [] }).issue ?? ''
      )
    const source = additionalCitations(baseline, insert)[0]
    return source ? citationIssue(baseline, source) : '本段已引用这处原文。'
  }
  const stale =
    insert.baseline !== undefined &&
    (draft.id !== insert.draftId || !target || insert.baseline !== target.text || insert.target !== after)
  const reviewed = !!target && reviewedText === target.text
  return {
    projectId,
    chosen,
    draft,
    after,
    target,
    attach,
    attachOnly,
    attachTo: baseline,
    choose,
    issue: problem(),
    stale,
    reviewed,
    reviewedText,
    setReviewedText,
  }
}
