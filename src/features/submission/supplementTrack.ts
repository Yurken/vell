import type { Project, Run } from '../../shared/model'

function validId(id: unknown): id is string {
  return typeof id === 'string' && !!id.trim()
}

function pending(run: Run) {
  return run.status === '计划中' || run.status === '失败'
}

function validRun(run: Run) {
  return (
    typeof run.name === 'string' &&
    Number.isFinite(run.created) &&
    (pending(run) || run.status === undefined || run.status === '已记录') &&
    (run.retry === undefined || typeof run.retry === 'boolean') &&
    (run.outcome === undefined || typeof run.outcome === 'boolean') &&
    !(run.retry && run.outcome)
  )
}

// A copy also has a previousId. Only an explicit result or retry moves the task forward.
function follows(parent: Run, child: Run) {
  if (child.outcome === true) return parent.status === '计划中' && child.status !== '计划中'
  return child.retry === true && parent.status === '失败'
}

// An explicit starting point can itself be a retry. Reject forged ancestry, including a
// root that points back into its own descendants. Never infer a root from a research plan.
function validRoot(index: Map<string, Run | null>, root: Run) {
  if (!pending(root)) return false
  const seen = new Set<string>()
  let current = root
  while (validRun(current) && !seen.has(current.id)) {
    seen.add(current.id)
    if (current.previousId === undefined) return !current.outcome && !current.retry
    const parent = index.get(current.previousId)
    if (!parent || ((current.retry || current.outcome) && !follows(parent, current))) return false
    current = parent
  }
  return false
}

export function trackRuns(p: Project, rootId: string): Run[] {
  if (!validId(rootId)) return []
  const index = new Map<string, Run | null>()
  for (const r of p.runs) {
    if (!validId(r.id)) continue
    // An ambiguous id disqualifies every occurrence and any chain through it.
    index.set(r.id, index.has(r.id) ? null : r)
  }
  const root = index.get(rootId)
  if (!root || !validRoot(index, root)) return []
  const children = new Map<string, Run[]>()
  for (const child of index.values()) {
    if (!child?.previousId || !validRun(child)) continue
    const parent = index.get(child.previousId)
    if (!parent || !follows(parent, child)) continue
    const list = children.get(parent.id)
    if (list) list.push(child)
    else children.set(parent.id, [child])
  }
  // Set iteration visits newly added children without recursion or repeated array scans.
  const reachable = new Set([root])
  for (const parent of reachable) {
    for (const child of children.get(parent.id) ?? []) reachable.add(child)
  }
  return p.runs.filter((run) => reachable.has(run))
}

export function trackedRuns(p: Project): Run[] | undefined {
  const rootId = p.supplement?.planRunId
  return rootId === undefined ? undefined : trackRuns(p, rootId)
}

export function trackKey(p: Project, runId: string): string | undefined {
  const runs = trackedRuns(p)
  if (!runs) return ''
  const index = new Map(runs.map((run) => [run.id, run]))
  const path = []
  let node = index.get(runId)
  while (node) {
    const { id, name, created, status, previousId, outcome, retry } = node
    path.push({ id, name, created, status, previousId, outcome, retry })
    if (id === p.supplement?.planRunId) return JSON.stringify(path.reverse())
    node = previousId === undefined ? undefined : index.get(previousId)
  }
}

// Keep this check below the submission UI and experiment editing layers. It mirrors
// the round and comment checks without importing either layer's orchestration.
export function pendingSupplementRun(p: Project, runId: string) {
  const task = p.supplement
  if (!task || task.planRunId === undefined) return false
  if (p.submissions.some((s) => s.previousId === task.submissionId)) return false
  const entry = p.submissions.find(
    (s) => s.id === task.submissionId && s.draftId === task.draftId && (s.round ?? 1) === task.round,
  )
  if (!entry?.comments.some((c) => c.id === task.commentId && !c.resolved)) return false
  return trackRuns(p, task.planRunId).some((r) => r.id === runId && pending(r))
}
