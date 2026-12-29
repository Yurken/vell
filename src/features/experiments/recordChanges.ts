import { uid, type Run, type Project } from '../../shared/model'
import { linkedRun, type RunInput } from './shared'

export function retryPlan(run: Run): RunInput {
  return {
    previousId: run.id,
    retry: true,
    name: run.name + ' · 复跑',
    status: '计划中',
    config: run.config,
    group: run.group,
    seed: run.seed,
    unit: run.unit,
    reported: run.reported,
    source: run.source,
    fromStudy: run.fromStudy,
    revision: run.revision,
    repository: run.repository,
    planId: run.planId,
    codeSnapshotId: run.codeSnapshotId,
    environment: run.environment,
    dataVersion: run.dataVersion,
    result: '',
    log: '',
  }
}

export function saveRecords(project: Project, rows: RunInput[], previous?: RunInput) {
  if (!rows.length || rows.some((r) => !r.name.trim())) return '请填写实验名称。'
  if (rows.some((r) => r.codeSnapshotId && !project.codeSnapshots?.some((s) => s.id === r.codeSnapshotId)))
    return '代码快照已变更，请重新选择。'
  if (previous && 'id' in previous) {
    const found = project.runs.find((r) => r.id === previous.id)
    if (
      !found ||
      rows.length !== 1 ||
      linkedRun(project, found.id) ||
      JSON.stringify(found) !== JSON.stringify(previous)
    )
      return '记录已变更或已被引用，请重新打开并复制。'
    Object.assign(found, rows[0], { id: found.id, created: found.created })
    return ''
  }
  for (const row of rows) {
    if (!row.previousId) continue
    const parent = project.runs.find((r) => r.id === row.previousId)
    if (!parent || (row.retry && parent.status !== '失败')) return '上次运行记录已变更，请重新打开。'
  }
  const items = rows.map((r) => ({ ...r, id: uid(), created: Date.now() }))
  project.runs.unshift(...items)
  if (!project.compareRuns?.length && items.length > 1 && items.length <= 4)
    project.compareRuns = items.map((r) => r.id)
  return ''
}
