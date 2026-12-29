import type { AssistantMaterial, Message, Project, Run } from '../../shared/model'
import { measuredFragment } from '../search/runExcerpt'
import { contentKey } from '../../shared/contentKey'
import { analysisRequest, comparisonRows, hasResult } from '../experiments/comparisonData'

type Candidate = NonNullable<Message['runChoices']>[number]
type State = { id: string; state: string }
export type CheckedRun = Candidate & { state: string }

// Track the reported measurement and its conditions. Changes to local paths,
// logs or attachments alone are irrelevant to a quoted result.
export function runEvidenceState(run: Run) {
  return hasResult(run)
    ? JSON.stringify([
        run.id,
        run.created,
        run.name,
        comparisonRows([run]).map(({ label, cells }) => [label, cells[0]]),
      ])
    : ''
}

// Analysis may include failed or planned records, but only an actual measurement is citable.
// A review grant covers the result alone and must never expand to the full analysis.
export function matchesRunMaterial(item: AssistantMaterial, run: Run) {
  if (item.searchOrigin && !item.searchOrigin.literal) {
    return (
      item.searchOrigin.hit.runId === run.id &&
      item.runId === run.id &&
      item.label === '实验 · ' + run.name &&
      measuredFragment(run, item.searchOrigin.id, item.text)
    )
  }
  if (item.originRunId) {
    if (item.originRunId !== run.id) return false
    const current = analysisRequest([run]).materials[0]
    return item.runId === current.runId && item.label === current.label && item.text === current.text
  }
  const separator = item.label.indexOf(' · ')
  return (
    item.runId === run.id &&
    hasResult(run) &&
    separator > 0 &&
    item.label.slice(separator + 3) === run.name &&
    item.text === run.result
  )
}

export function runSelection(p: Project, materials: AssistantMaterial[]): State[] | undefined {
  const tagged = materials.filter((m) => m.originRunId || m.runId)
  if (!tagged.length) return []
  const runs = new Map(p.runs.map((run) => [run.id, run]))
  const selection = new Map<string, State>()
  for (const item of tagged) {
    const run = runs.get(item.originRunId ?? item.runId!)
    if (!run || !matchesRunMaterial(item, run)) return
    if (!item.runId) continue
    if (!selection.has(run.id)) selection.set(run.id, { id: run.id, state: runEvidenceState(run) })
  }
  return [...selection.values()]
}

// Save no duplicate result, configuration, or log in the chat transcript.
export async function saveRunChoices(states: State[]) {
  if (!states.length) return
  const keys = await Promise.all(
    states.map(async ({ id, state }) => ({ id, baseline: await contentKey(state) })),
  )
  const valid = keys.filter((key) => key.baseline)
  return valid.length ? valid : undefined
}

export async function verifyRunChoice(choice: Candidate, run?: Run): Promise<CheckedRun | undefined> {
  if (!run || run.id !== choice.id || !choice.baseline) return
  const state = runEvidenceState(run)
  if (state && (await contentKey(state)) === choice.baseline) return { ...choice, state }
}
