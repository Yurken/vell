import {
  blockSources,
  currentDraft,
  type AssistantMaterial,
  type Block,
  type Project,
  type Source,
} from '../../shared/model'
import { diagnose } from '../tools/shared'
import { hasResult } from '../experiments/comparisonData'
import { metricEdited, metricMaterial, metricText, observationChanged } from '../experiments/metricEvidence'
import { anchorKey } from '../reader/annotations'
import { hasCaption } from '../reader/captions'
import { references } from './shared'
import { runKey } from './versionEvidence'
import { numberTerms, unmatchedNumbers } from './citationNumbers'

export type Evidence = {
  label: string
  info?: string
  numericBasis?: string
  open?: Source
  material?: AssistantMaterial
}
export type ReviewRow = {
  number: number
  block: Block
  issues: string[]
  missing: string[]
  evidence: Evidence[]
}

export function exactQuote(s: Source) {
  return (
    Number.isSafeInteger(s.page) &&
    s.page > 0 &&
    !!s.quote.trim() &&
    (!s.rect || s.textRegion || hasCaption(s))
  )
}

const reasons = new Set(['数字未关联来源', '仅有页码', '原文已移除', '原文缺失', '实验记录缺失'])

export function reviewRows(p: Project) {
  const draft = currentDraft(p)
  const reports = new Map<string, Set<string>>()
  for (const { category, passage } of diagnose(p, draft)) {
    if (!passage || !reasons.has(category)) continue
    const set = reports.get(passage.blockId) ?? new Set<string>()
    set.add(category)
    reports.set(passage.blockId, set)
  }
  const titles = new Map(references(p, draft).map((f) => [f.id, f.title]))
  const papers = new Set(p.papers.map((f) => f.id))
  const removed = new Set(p.removedPapers?.map((r) => r.paper.id))
  const notes = new Set(p.notes.map((n) => n.id))
  const runs = new Map(p.runs.map((r) => [r.id, r]))
  const frozen = new Map(draft.frozenRuns?.map((r) => [r.id, r]))
  const rows: ReviewRow[] = []
  for (const [i, block] of draft.blocks.entries()) {
    if (block.section || !block.text.trim()) continue
    const evidence: Evidence[] = []
    const issues = reports.get(block.id) ?? new Set<string>()
    const web = block.web
    if (web) {
      const label = '网页摘录 · ' + (titles.get(web.id) || web.title)
      if (web.quote.trim()) evidence.push({ label, material: { label, text: web.quote, web } })
      else {
        evidence.push({ label, info: '未保存原句' })
        issues.add('网页无摘录')
      }
    }
    const anchors = new Map(blockSources(block).map((s) => [anchorKey(s), s]))
    for (const source of anchors.values()) {
      const label = (titles.get(source.paperId) || '文献') + ' · 第 ' + source.page + ' 页'
      const available = papers.has(source.paperId)
      const open = available || removed.has(source.paperId) ? source : undefined
      if (!available) {
        evidence.push({ label, open, info: open ? '原文已移除' : '原文缺失' })
      } else if (!exactQuote(source)) {
        if (source.rect) issues.add('选区无原句')
        else if (source.quote.trim()) issues.add('页码待核对')
        evidence.push({ label, open, info: source.rect ? '仅有框选' : '仅有页码' })
      } else evidence.push({ label, open, material: { label, text: source.quote, source } })
    }
    if (block.noteId && !notes.has(block.noteId)) issues.add('关联笔记已删除')
    if (block.matrixCell && !papers.has(block.matrixCell.paperId)) issues.add('原对比项已移除')
    const ids = new Set([...(block.runId ? [block.runId] : []), ...(block.runIds ?? [])])
    if (!web && !anchors.size && !ids.size) {
      if (numberTerms(block.text).size) issues.add('数字未关联来源')
      else issues.delete('数字未关联来源')
    }
    const report = block.metricSummary
    if (report) {
      const material = metricMaterial(report)
      evidence.push({ label: material.label, material, numericBasis: metricText(report) })
      if (metricEdited(report, block.text)) issues.add('汇总数值或单位待核对')
      for (const row of report.rows) {
        if (row.reason) continue
        const current = runs.get(row.id)
        if (!current) issues.add('实验记录缺失')
        else if (observationChanged(report, row, current)) issues.add('纳入的实验记录已变化')
      }
    }
    for (const id of report ? [] : ids) {
      const run = runs.get(id)
      const saved = frozen.get(id)
      if (!run || !hasResult(run)) {
        const info = !run
          ? '实验记录缺失'
          : run.status === '失败'
            ? '实验失败'
            : run.status === '计划中'
              ? '实验未运行'
              : '未记录结果'
        issues.add(info)
        evidence.push({ label: saved?.name || run?.name || '实验', info })
        continue
      }
      const changed = saved && runKey(saved) !== runKey(run)
      if (changed) issues.add(saved.result !== run.result ? '版本结果有变更' : '版本实验有变更')
      const label = (changed ? '当前实验结果 · ' : '实验结果 · ') + run.name
      evidence.push({ label, material: { label, text: run.result } })
    }
    const missing = unmatchedNumbers(
      block.text,
      evidence.flatMap((v) => (v.material ? [v.numericBasis ?? v.material.text] : [])),
    )
    if (missing.length) issues.add('数值待核对')
    rows.push({ number: i + 1, block, issues: [...issues], missing, evidence })
  }
  return rows
}

// Do not transfer an unselected anchor through the paragraph itself.
export function reviewRequest(row: ReviewRow, checked: number[]) {
  const extra = row.evidence.flatMap((e, i) => (e.material && checked.includes(i) ? [e.material] : []))
  return {
    prompt: extra.length
      ? '逐项对照正文和所附材料，核对数据、单位、适用范围和引文表述。注明对应材料，区分直接依据和推断，无法判断时列出待核实问题。'
      : '仅根据正文，指出需要查证的数字和论断，列出应补充的依据。未附原文，请勿推断出处或给出核实结论。',
    materials: [{ label: '正文 · 第 ' + row.number + ' 段', text: row.block.text }, ...extra],
  }
}
