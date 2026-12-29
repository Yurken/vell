import { modelLabel } from './profiles'
import type { Message, Project, StudyTarget } from '../../shared/model'
import { maxStudyPages, readingMaterial, studyPrompt, tasks } from '../reader/study'
import type { Material } from './shared'

function targetOf({ paperId, task, language, start, count }: StudyTarget): StudyTarget | undefined {
  if (
    !paperId ||
    !tasks.includes(task) ||
    !Number.isSafeInteger(start) ||
    start < 1 ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > maxStudyPages ||
    !Number.isSafeInteger(start + count - 1)
  )
    return
  if (task === '翻译' ? !language?.trim() : language !== undefined) return
  return { paperId, task, start, count, ...(language && { language }) }
}

// The reader assigns one shared target per handoff. Keep the preview in memory only,
// separate from the editable selection. Even identical page numbers from another run don't qualify.
export function studyPreview(prompt: string, items: Material[]) {
  const batch = items[0]?.study
  if (!batch || items.length !== batch.count || items.some((item) => item.study !== batch)) return
  const target = targetOf(batch)
  if (!target || prompt !== studyPrompt(target.task, target.language ?? '')) return
  return { target, prompt, pages: items.map(({ id, text, label }) => ({ id, text, label })) }
}

export function studyForRequest(
  project: Project,
  preview: ReturnType<typeof studyPreview>,
  prompt: string,
  items: Material[],
  includePage: boolean,
): StudyTarget | undefined {
  if (!preview || includePage || preview.prompt !== prompt || items.length !== preview.pages.length) return
  const { target } = preview
  const paper = project.papers.find((p) => p.id === target.paperId)
  if (!paper) return
  for (const [i, item] of items.entries()) {
    const { study, source, text, id, label } = item
    const page = preview.pages[i]
    if (
      !study ||
      study.paperId !== target.paperId ||
      study.start !== target.start ||
      study.count !== target.count ||
      study.task !== target.task ||
      study.language !== target.language ||
      !source ||
      source.paperId !== paper.id ||
      source.page !== target.start + i ||
      source.quote !== '' ||
      source.start !== undefined ||
      source.end !== undefined ||
      source.rect ||
      source.textRegion ||
      item.memoryId ||
      item.external ||
      item.passage ||
      item.submissionTarget ||
      item.replyOrigin ||
      item.web ||
      id !== page.id ||
      label !== page.label ||
      text !== page.text ||
      !text.trim() ||
      label !== readingMaterial(paper.title, source).label
    )
      return
  }
  return target
}

export function completedStudy(message: Message) {
  if (!message.study || message.busy || message.error || !message.answer.trim()) return
  return targetOf(message.study)
}

export function keepStudy(project: Project, messageId: string) {
  const message = project.messages.find((m) => m.id === messageId)
  if (!message) return
  const target = completedStudy(message)
  if (!target) return
  const paper = project.papers.find((p) => p.id === target.paperId)
  if (!paper || paper.studies?.some((s) => s.id === messageId)) return
  ;(paper.studies ??= []).unshift({
    ...target,
    id: message.id,
    created: message.created ?? Date.now(),
    model: modelLabel(message),
    text: message.answer,
  })
}
