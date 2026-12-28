import type { AssistantMaterial, Source, Project } from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { effectiveSelection } from './shared'

export const matrixQuestion =
  '请从所选原文提取研究方法、数据集和主要结果。每行四列，以「｜」分隔。依次写材料编号（如 E1）、列名（方法、数据集、结果三选一）、概述、支持该项的连续原句。每项只用一条材料，保留数值和条件。无明确依据的项目留空，不补写推测。'
export function matrixRequest(sources: Source[]) {
  const papers = new Map<string, number>()
  return {
    prompt: matrixQuestion,
    materials: sources.map((source, i) => {
      if (!papers.has(source.paperId)) papers.set(source.paperId, papers.size + 1)
      return {
        label: 'E' + (i + 1) + ' · 文献 ' + papers.get(source.paperId) + ' · 第 ' + source.page + ' 页',
        text: source.quote,
        source,
        matrix: true,
      }
    }),
  }
}
export function matrixCode(label: string) {
  return /^(E[1-9]\d?) · 文献 [1-9]\d? · 第 [1-9]\d* 页$/.exec(label)?.[1]
}
export function availableForComparison(project: Project, id: string) {
  const chosen = effectiveSelection(project)
  return (
    (!chosen.size || chosen.has(id)) &&
    project.papers.some((p) => p.id === id && p.screening?.status !== 'excluded')
  )
}
export function matrixScope(prompt: string, items: AssistantMaterial[], page: boolean) {
  if (page || prompt.trim() !== matrixQuestion || !items.length || items.length > 24) return false
  const codes = new Set<string>()
  const seen = new Set<string>()
  for (const { matrix, label, text, source } of items) {
    if (!matrix || !source || !text.trim() || text !== source.quote) return false
    const code = matrixCode(label)
    const key = anchorKey(source)
    if (!code || codes.has(code) || seen.has(key)) return false
    codes.add(code)
    seen.add(key)
  }
  return true
}
