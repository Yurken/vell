import { blockSources, type AssistantMaterial, type Project, type Source } from '../../shared/model'
import { matchesRunMaterial } from './runEvidence'

export type Material = AssistantMaterial & {
  id: string
  memoryId?: string
  external?: boolean
  oneTurn?: boolean
  // Set only on records selected from the current project's material picker.
  recordProjectId?: string
}

export function requestOnly(project: Project, materials: Material[]) {
  return (
    !!project.assistantDraftOnly ||
    materials.some((item) => item.study || item.matrix || item.captureOrigin || item.oneTurn)
  )
}

function matchesSelection(selected: Material, current: Material) {
  return (
    selected.recordProjectId === current.recordProjectId &&
    selected.label === current.label &&
    selected.text === current.text &&
    JSON.stringify([selected.source, selected.extraSources, selected.web]) ===
      JSON.stringify([current.source, current.extraSources, current.web])
  )
}

export function materialConflicts(project: Project, selected: Material[], records: Material[]) {
  const issues = new Map<string, string>()
  const current = new Map(records.map((item) => [item.id, item]))
  const runs = new Map(project.runs.map((run) => [run.id, run]))
  for (const item of selected) {
    const runId = item.originRunId ?? item.runId
    if (runId) {
      const run = runs.get(runId)
      if (!run || !matchesRunMaterial(item, run))
        issues.set(item.id, '实验记录已变化或移除，请从「本次资料」移除后重新选择。')
    }
    if (item.external && item.source && !project.papers.some((paper) => paper.id === item.source?.paperId))
      issues.set(item.id, '项目文献已移除，请从「本次资料」移除该页。')
    if (!item.recordProjectId) continue
    const record = current.get(item.id)
    if (!record || record.recordProjectId !== item.recordProjectId)
      issues.set(item.id, '原记录已移除或清空，请从「本次资料」移除。')
    else if (!matchesSelection(item, record))
      issues.set(item.id, '原记录已变更，请在「项目资料」重新勾选或移除。')
  }
  return issues
}

export function toggleMaterial(selected: Material[], item: Material) {
  const existing = selected.find((s) => s.id === item.id)
  if (!existing) return [...selected, structuredClone(item)]
  // A changed record is displayed unchecked. Selecting it renews only this entry.
  if (item.recordProjectId && !matchesSelection(existing, item))
    return selected.map((s) => (s.id === item.id ? structuredClone(item) : s))
  return selected.filter((s) => s.id !== item.id)
}

export function materialAnchors(project: Project, items: AssistantMaterial[]): (Source | undefined)[] {
  const papers = new Set(project.papers.map((paper) => paper.id))
  return items.flatMap((item) => {
    const anchors = blockSources(item).map((source) => (papers.has(source.paperId) ? source : undefined))
    // Missing or web-only sources keep a lone remaining PDF from becoming an automatic citation.
    if (!anchors.length || item.web) anchors.push(undefined)
    return anchors
  })
}
