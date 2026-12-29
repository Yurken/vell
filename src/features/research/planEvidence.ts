import type { PlanVersion, Project, Source } from '../../shared/model'
import { sameSource, savePlan } from './shared'

export type Relation = PlanVersion['sources'][number]['kind']
export type EvidenceTarget = { projectId: string; planId: string; version: PlanVersion }

export function activePlanTarget(project: Project, target: EvidenceTarget) {
  if (project.id !== target.projectId) return false
  const active = project.plans?.find((plan) => plan.id === project.planId) ?? project.plans?.[0]
  return active?.id === target.planId && JSON.stringify(active.versions[0]) === JSON.stringify(target.version)
}

export function relationOf(version: PlanVersion, source: Source) {
  return version.sources.find((entry) => sameSource(entry.source, source))?.kind
}

export function evidenceProblem(p: Project, target: EvidenceTarget | undefined, source: Source) {
  if (!target || p.id !== target.projectId) return '计划已移除，请重新选择。'
  const current = p.plans?.find((item) => item.id === target.planId)?.versions[0]
  if (!current) return '计划已移除，请重新选择。'
  if (
    !p.papers.some((paper) => paper.id === source.paperId) ||
    !Number.isSafeInteger(source.page) ||
    source.page < 1 ||
    !source.quote.trim()
  )
    return '原文不可用，请重新选择。'
  if (JSON.stringify(current) !== JSON.stringify(target.version)) return '计划已修订，请重新核对。'
}

// Only the evidence changes. Preserve the current wording, schedule, completion
// state and every old version, including a previous classification of this quote.
export function linkPlanEvidence(p: Project, target: EvidenceTarget, source: Source, kind: Relation) {
  const problem = evidenceProblem(p, target, source)
  if (problem) return problem
  const item = p.plans!.find((item) => item.id === target.planId)!
  const current = item.versions[0]
  const existing = relationOf(current, source)
  if (existing === kind) return '该原文已关联。'
  const sources = existing
    ? current.sources.map((entry) => (sameSource(entry.source, source) ? { ...entry, kind } : entry))
    : [...current.sources, { kind, source }]
  savePlan(
    p,
    { kind: item.kind, date: item.date },
    { text: current.text, created: Date.now(), sources },
    item.id,
  )
  p.planId = item.id
}
