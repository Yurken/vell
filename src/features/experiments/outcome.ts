import type { Project, Run } from '../../shared/model'
import { selectSupplement } from '../submission/supplement'
import { hasResult } from './comparisonData'
import { saveRecords } from './recordChanges'
import type { RunInput } from './shared'

// Copy prescribed conditions only. Planned observations, sample counts, run
// logs and interpretations are never measurements of the new run.
export function outcomeDraft(p: Project, run: Run): RunInput | undefined {
  if (run.status !== '计划中') return
  const index = p.runs.filter((r) => r.outcome && r.previousId === run.id).length + 1
  return {
    name: run.name + ' · 第 ' + index + ' 次',
    outcome: true,
    previousId: run.id,
    status: '已记录',
    config: run.config,
    group: run.group,
    seed: run.seed,
    unit: run.unit,
    repository: run.repository,
    revision: run.revision,
    environment: run.environment,
    dataVersion: run.dataVersion,
    codeSnapshotId: run.codeSnapshotId,
    reported: run.reported,
    expected: run.result.trim() || undefined,
    fromStudy: run.fromStudy,
    source: run.source,
    planId: run.planId,
    result: '',
    log: '',
  }
}

export function outcomeIssue(draft: RunInput) {
  if (draft.status === '失败') return draft.failure?.trim() ? '' : '请记录失败原因。'
  if (draft.status !== '已记录' || !hasResult(draft)) return '请填写实测结果，或选择失败并记录原因。'
  return ''
}

type Saved = { id: string; error?: never } | { error: string; id?: never }

export function saveOutcome(p: Project, base: Run, draft: RunInput, taskId?: string): Saved {
  const parent = p.runs.find((r) => r.id === base.id)
  if (!parent || parent.status !== '计划中' || JSON.stringify(base) !== JSON.stringify(parent))
    return { error: '实验计划已变化，请重新打开。' }
  const issue = outcomeIssue(draft)
  if (issue) return { error: issue }
  if (parent.planId && !p.plans?.some((plan) => plan.id === parent.planId))
    return { error: '关联研究计划已移除，请先核对原实验计划。' }
  const row: RunInput = {
    ...draft,
    name: draft.name.trim(),
    result: draft.result.trim(),
    previousId: parent.id,
    outcome: true,
    expected: parent.result.trim() || undefined,
    source: parent.source,
    fromStudy: parent.fromStudy,
    planId: parent.planId,
  }
  delete row.retry
  delete row.attachments
  if (row.status !== '失败') delete row.failure
  const error = saveRecords(p, [row])
  if (error) return { error }
  const id = p.runs[0].id
  if (taskId && p.supplement?.id === taskId && !p.supplement.candidateId) selectSupplement(p, taskId, id)
  return { id }
}

const imported = ['result', 'seed', 'sampleCount', 'unit'] as const
export function mergeReadings(current: RunInput, patch: Partial<RunInput>) {
  const next = { ...current }
  const changes: { label: string; before: string; after: string }[] = []
  const labels = { result: '结果', seed: '随机种子', sampleCount: '样本数', unit: '默认单位' }
  for (const key of imported) {
    const value = patch[key]
    if (value === undefined || value === '' || value === current[key]) continue
    changes.push({ label: labels[key], before: String(current[key] ?? ''), after: String(value) })
    Object.assign(next, { [key]: value })
  }
  const replaced = changes.filter(({ before }) => before !== '').map(({ label }) => label)
  return { next, replaced, changes }
}
