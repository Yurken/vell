import {
  blockSources,
  type AssistantMaterial,
  type AssistantMemory,
  type Project,
  type Source,
} from '../../shared/model'
import type { TaskMaterial } from './taskMaterials'
import { resolvePassages } from '../search/resolvePassages'
import { matchesRunMaterial } from './runEvidence'
import { needsReview } from './memoryOrigin'

// Clipboard pictures live only in the current composer, never in a Project.
export type Material = TaskMaterial & {
  id: string
  imageTokens?: number
  memoryUpdated?: number
  external?: boolean
  pdfPage?: number
  oneTurn?: boolean
  // Set only on records selected from the current project's material picker.
  recordProjectId?: string
}

export function matchesMemory(item: Material, memory?: AssistantMemory) {
  return (
    !!memory &&
    item.text === memory.text &&
    (item.memoryUpdated === undefined || item.memoryUpdated === memory.updated)
  )
}

export function requestOnly(project: Project, materials: Material[]) {
  return !!project.assistantDraftOnly || materials.length > 0
}

// Preserve existing one-use grants and omit only the same search hit. Two
// experiments with identical text can still refer to different measurements.
export function additionalSearchItems(projectId: string, current: Material[], incoming: AssistantMaterial[]) {
  if (!incoming.length || !incoming.every((item) => item.searchOrigin?.projectId === projectId)) return
  if (
    current.some(
      (item) =>
        (item.searchOrigin && item.searchOrigin.projectId !== projectId) ||
        item.matrix ||
        item.passage ||
        item.replyOrigin ||
        item.submissionTarget,
    )
  )
    return
  const byId = new Map(incoming.map((item) => [item.searchOrigin!.id, item]))
  let updated = 0
  const keep = current.filter((item) => {
    const id = item.searchOrigin?.id
    const next = id && byId.get(id)
    if (!id || !next) return true
    if (matchesSelection(item, next)) {
      byId.delete(id)
      return true
    }
    updated++
    return false
  })
  return { keep, updated, incoming: [...byId.values()] }
}

function matchesSelection(selected: Material, current: AssistantMaterial & { recordProjectId?: string }) {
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
  if (!selected.length) return issues
  const current = new Map(records.map((item) => [item.id, item]))
  let runs: Map<string, Project['runs'][number]> | undefined
  let resolve: ReturnType<typeof resolvePassages> | undefined
  for (const item of selected) {
    if (item.memoryId) {
      const memory = project.assistantMemories?.find((m) => m.id === item.memoryId)
      if (!matchesMemory(item, memory)) {
        issues.set(item.id, '项目记忆已更改或删除，请重新选择。')
        continue
      }
      if (memory && needsReview(project, memory)) {
        issues.set(item.id, '记忆出处已变化或移除，请在长期记忆中核对，或移除这条记忆。')
        continue
      }
    }
    const origin = item.searchOrigin
    if (origin) {
      resolve ??= resolvePassages(project)
      const current =
        origin.projectId === project.id &&
        resolve({
          id: origin.id,
          literal: origin.literal,
          hit: origin.hit,
          material: item,
          extraSources: item.extraSources,
          web: item.web,
        })
      if (!current || current.material.label !== item.label || current.hit.runId !== item.runId) {
        issues.set(item.id, '检索片段或出处已变化，请移除后重新选择。')
        continue
      }
    }
    const runId = item.originRunId ?? item.runId
    if (runId) {
      runs ??= new Map(project.runs.map((run) => [run.id, run]))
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

export function materialAnchors(project: Project, items: TaskMaterial[]): (Source | undefined)[] {
  const papers = new Set(project.papers.map((paper) => paper.id))
  return items.flatMap((item) => {
    if (item.memoryId) return []
    const anchors = blockSources(item).map((source) => (papers.has(source.paperId) ? source : undefined))
    // Missing or web-only sources keep a lone remaining PDF from becoming an automatic citation.
    if (!anchors.length || item.web) anchors.push(undefined)
    return anchors
  })
}
