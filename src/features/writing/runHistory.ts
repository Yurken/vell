import type { Block, Draft, Project, Run } from '../../shared/model'
import { runImage } from './figureRules'

type Check = { id: string; state?: string; imageId?: string }
type Fallback = { rewrite?: Check[]; replaced?: Check[] }
export type RunChecks = Fallback & { linked?: Check[] }

// A step can reintroduce a result after the last live link was removed. Never
// retain a Run, its log, its repository path or unrelated attachments in history.
function state(run: Run, imageId?: string) {
  const image = imageId && run.attachments?.find((item) => item.id === imageId)
  if (imageId && !image) return
  return JSON.stringify([
    run.created,
    run.name,
    run.status ?? '已记录',
    run.result,
    run.unit,
    run.sampleCount,
    run.seed,
    run.group,
    run.config,
    run.reported,
    run.interpretation,
    run.failure,
    run.revision,
    run.dataVersion,
    run.environment,
    run.codeSnapshotId,
    run.source,
    image && [image.id, image.kind, image.size],
  ])
}

function live(blocks: Block[], pins: Draft['frozenRuns']) {
  const frozen = new Set(pins?.map((run) => run.id))
  const links = new Map<string, Pick<Check, 'id' | 'imageId'>>()
  for (const block of blocks) {
    const id = block.runId
    if (id && !frozen.has(id)) {
      const imageId = runImage(block)?.id
      links.set(JSON.stringify(imageId ? [id, imageId] : [id]), { id, imageId })
    }
    for (const related of block.runIds ?? [])
      if (!frozen.has(related)) links.set(JSON.stringify([related]), { id: related })
  }
  return links
}

// Shallow typing edits share the immutable runs array. Reuse its index while
// checking a pending undo, without retaining run records inside history frames.
const indexes = new WeakMap<Run[], Map<string, number>>()
function lookup(project: Project) {
  const { runs } = project
  return ({ id, imageId }: Pick<Check, 'id' | 'imageId'>) => {
    let index = indexes.get(runs)
    if (!index || (index.has(id) && runs[index.get(id)!]?.id !== id)) {
      index = new Map(runs.map((r, i) => [r.id, i]))
      indexes.set(runs, index)
    }
    const run = runs[index.get(id) ?? -1]
    return run && state(run, imageId)
  }
}
type Lookup = ReturnType<typeof lookup>

function restored(read: Lookup, target: ReturnType<typeof live>, from: ReturnType<typeof live>) {
  const checks: Check[] = []
  for (const [key, link] of target) if (!from.has(key)) checks.push({ ...link, state: read(link) })
  return checks.length ? checks : undefined
}

function fallback(read: Lookup, d: Draft): Fallback {
  const { lastRewrite: rewrite, lastInsert, frozenRuns } = d
  const replaced = lastInsert?.replaced
  return {
    rewrite: rewrite && restored(read, live([rewrite.before], frozenRuns), live([rewrite.after], frozenRuns)),
    replaced: replaced && restored(read, live([replaced], frozenRuns), new Map()),
  }
}

export function runChecks(project: Project, target: Draft, from: Draft, typing: boolean): RunChecks {
  const read = lookup(project)
  const checks: RunChecks = fallback(read, target)
  if (!typing && (target.blocks !== from.blocks || target.frozenRuns !== from.frozenRuns))
    checks.linked = restored(read, live(target.blocks, target.frozenRuns), live(from.blocks, from.frozenRuns))
  return checks
}

function valid(read: Lookup, checks?: Check[]) {
  return !checks || checks.every((check) => !!check.state && read(check) === check.state)
}

export function canRestoreRuns(project: Project, checks: RunChecks) {
  return valid(lookup(project), checks.linked)
}

function clean(read: Lookup, d: Draft, checks: Fallback) {
  if (!valid(read, checks.rewrite)) delete d.lastRewrite
  if (!valid(read, checks.replaced)) delete d.lastInsert
}

// A harmless text edit can carry an older lastRewrite inside its page. Keep the
// text undoable while dropping only an unsafe fallback restored alongside it.
export function cleanRestoredFallback(project: Project, d: Draft, checks: RunChecks) {
  clean(lookup(project), d, checks)
}

// The one-step fallbacks survive a restart. Invalidate them in the same edit as
// the result change, even when no draft was edited and no history step was made.
export function reconcileRuns(previous: Project, next: Project) {
  if (previous.runs === next.runs) return
  const before = lookup(previous)
  const after = lookup(next)
  for (const d of next.drafts) {
    if (!d.lastRewrite && !d.lastInsert?.replaced) continue
    clean(after, d, fallback(before, d))
  }
}
