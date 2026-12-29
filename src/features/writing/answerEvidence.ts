import type { Block, Draft, Project, Run, Source, WebExcerpt } from '../../shared/model'
import { runEvidenceState } from '../assistant/runEvidence'
import { hasResult } from '../experiments/comparisonData'
import { anchorKey } from '../reader/annotations'
import type { Insert } from './insert'
import { referenceKey, runKey } from './versionEvidence'

// These values are local to one open preview. Never store state strings in the draft.
export type AnswerEvidence = {
  projectId: string
  messageId: string
  sources: Source[]
  web?: WebExcerpt
  runs: { id: string; baseline: string; state: string }[]
}

export type SelectedEvidence = {
  sources: Source[]
  web?: WebExcerpt
  runs: Pick<Run, 'id' | 'name' | 'result'>[]
}
type Resolution = { selected: SelectedEvidence; issue?: never } | { issue: string; selected?: never }

const unavailable = '本轮资料已变化，请重新选择。'
const frozen = '所选资料与文稿保留的版本不同，请先核对版本或选择其他文稿。'

// Resolve against the message again at confirmation. Never trust a label, an
// array index or a newer project record to identify the selected evidence.
export function checkAnswerEvidence(project: Project, draft: Draft, insert: Insert): Resolution | undefined {
  const input = insert.answerEvidence
  if (!input) return
  if (
    insert.source ||
    insert.extraSources?.length ||
    insert.web ||
    insert.run ||
    insert.items ||
    insert.attachTo ||
    insert.image ||
    insert.noteId ||
    insert.figure
  )
    return { issue: unavailable }
  const message = project.messages.find((m) => m.id === input.messageId)
  if (
    project.id !== input.projectId ||
    !message ||
    message.unsent ||
    message.busy ||
    message.error ||
    (insert.proposalId
      ? message.proposal?.id !== insert.proposalId || message.proposal.status !== 'pending'
      : !message.answer.trim())
  )
    return { issue: '回答或建议已不可用，请返回对话。' }

  const selected: SelectedEvidence = { sources: [], runs: [] }
  const papers = new Map(project.papers.map((paper) => [paper.id, paper]))
  const pinned = new Map(draft.frozenPapers?.map((paper) => [paper.id, paper]))
  const anchors = new Map((message.materialSources ?? []).map((s) => [anchorKey(s), s]))
  if (message.source) anchors.set(anchorKey(message.source), message.source)
  const seen = new Set<string>()
  for (const source of input.sources) {
    const key = anchorKey(source)
    const anchor = anchors.get(key)
    if (
      !anchor ||
      !!source.textRegion !== !!anchor.textRegion ||
      !Number.isSafeInteger(anchor.page) ||
      anchor.page < 1
    )
      return { issue: unavailable }
    const paper = papers.get(anchor.paperId)
    if (!paper) return { issue: '文献已移除，请恢复文献或重新选择。' }
    const saved = pinned.get(paper.id)
    if (saved && referenceKey(saved) !== referenceKey(paper)) return { issue: frozen }
    if (!seen.has(key)) selected.sources.push(anchor)
    seen.add(key)
  }

  const web = input.web
  if (web) {
    const original = [message.web, ...(message.webChoices ?? [])].find(
      (w) => w?.id === web.id && referenceKey(w) === referenceKey(web) && w.quote === web.quote,
    )
    if (!original || papers.has(web.id)) return { issue: unavailable }
    const saved = pinned.get(web.id)
    if (saved && referenceKey(saved) !== referenceKey(original)) return { issue: frozen }
    selected.web = original
  }

  const runs = new Map<string, Pick<Run, 'id' | 'name' | 'result'>>()
  for (const { id, baseline, state } of input.runs) {
    if (!baseline || !message.runChoices?.some((choice) => choice.id === id && choice.baseline === baseline))
      return { issue: unavailable }
    const run = project.runs.find((r) => r.id === id)
    if (!run || !hasResult(run) || runEvidenceState(run) !== state)
      return { issue: '实验记录已变化，请重新选择。' }
    const saved = draft.frozenRuns?.find((r) => r.id === id)
    if (saved && runKey(saved) !== runKey(run)) return { issue: frozen }
    runs.set(id, { id, name: run.name, result: run.result })
  }
  selected.runs = [...runs.values()]
  return { selected }
}

export function answerLinks({ sources, web, runs }: SelectedEvidence): Partial<Block> {
  const links: Partial<Block> = {}
  if (web) links.web = structuredClone(web)
  // No single PDF is the primary source of a mixed paragraph.
  if (sources.length === 1 && !web && !runs.length) links.source = structuredClone(sources[0])
  else if (sources.length) links.extraSources = structuredClone(sources)
  if (runs.length === 1) links.runId = runs[0].id
  else if (runs.length) links.runIds = runs.map((run) => run.id)
  return links
}
