import type { Message, PlanItem, PlanVersion, Project, Source } from '../../shared/model'
import { sameSource, savePlan } from '../research/shared'
import { completedStudy } from './studyScope'

export function completeAnswer(message: Message) {
  return !message.unsent && !message.busy && !message.error && !!message.answer.trim()
}

function anchors(message: Message): Source[] {
  const study = completedStudy(message)
  // A study describes a range of pages, never an excerpt authored by the model.
  if (study)
    return Array.from({ length: study.count }, (_, i) => ({
      paperId: study.paperId,
      page: study.start + i,
      quote: '',
    }))
  if (message.study) return []
  const result: Source[] = []
  for (const anchor of [message.source, ...(message.materialSources ?? [])]) {
    if (!anchor || !Number.isSafeInteger(anchor.page) || anchor.page < 1) continue
    if (!result.some((item) => sameSource(item, anchor))) result.push(anchor)
  }
  return result
}

export function planFromAnswer(project: Project, message: Message, selection?: string, rendered?: string) {
  if (!completeAnswer(message) || !project.messages.includes(message)) return
  const { answer, id, sessionId } = message
  // WebKit separates list items with one newline in Selection and two in innerText.
  const excerpt = selection?.trim()
  const matches =
    excerpt &&
    (rendered === undefined
      ? answer.includes(excerpt)
      : rendered.replace(/\n+/g, '\n').includes(excerpt.replace(/\n+/g, '\n')))
  return {
    projectId: project.id,
    id,
    sessionId,
    answer,
    text: matches ? excerpt : answer,
    choices: anchors(message).filter((s) => project.papers.some((p) => p.id === s.paperId)),
  }
}
export type AnswerPlan = NonNullable<ReturnType<typeof planFromAnswer>>

export function saveAnswerPlan(
  project: Project,
  draft: AnswerPlan,
  fields: Pick<PlanItem, 'kind' | 'date'>,
  version: PlanVersion,
) {
  if (project.id !== draft.projectId || !version.text.trim()) return
  const message = project.messages.find((m) => m.id === draft.id)
  if (
    !message ||
    message.sessionId !== draft.sessionId ||
    !completeAnswer(message) ||
    message.answer !== draft.answer
  )
    return
  const live = anchors(message)
  const used: Source[] = []
  for (const { source } of version.sources) {
    if (!project.papers.some((p) => p.id === source.paperId) || used.some((item) => sameSource(item, source)))
      return
    const fromAnswer =
      draft.choices.some((s) => sameSource(s, source)) && live.some((s) => sameSource(s, source))
    const fromNote =
      source.quote.trim() && project.notes.some((n) => n.source && sameSource(n.source, source))
    if (!fromAnswer && !fromNote) return
    used.push(source)
  }
  savePlan(project, fields, version)
  return project.planId
}
