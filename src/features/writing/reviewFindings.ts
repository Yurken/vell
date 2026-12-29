import {
  blockSources,
  currentDraft,
  type AssistantMaterial,
  type Block,
  type Draft,
  type Project,
  type Snapshot,
  type Source,
} from '../../shared/model'
import { draftIssues, findingHit } from '../tools/shared'
import type { Hit } from '../workspace/shared'
import { hasResult } from '../experiments/comparisonData'
import { metricEdited, metricMaterial, metricText, observationChanged } from '../experiments/metricEvidence'
import { anchorKey } from '../reader/annotations'
import { exactQuote, type CitationRepair } from '../tools/citationFindings'
import { references } from './shared'
import { runKey } from './versionEvidence'
import { canCite } from './figureRules'
import { numericSpans, unmatchedSpans, type NumericSpan } from './citationNumbers'

export type Evidence = {
  label: string
  info?: string
  numericBasis?: string
  open?: Source
  recover?: Pick<Source, 'paperId' | 'page'>
  repair?: CitationRepair
  material?: AssistantMaterial
}
export type ReviewRow = {
  number: number
  block: Block
  issues: string[]
  missing: string[]
  spans: NumericSpan[]
  evidence: Evidence[]
}

export { exactQuote }

const reasons = new Set([
  '仅有页码',
  '选区无原句',
  '页码待核对',
  '原文已移除',
  '原文缺失',
  '实验记录缺失',
  '缺少图题',
])

export function reviewRows(p: Project, draft = currentDraft(p)) {
  const basic = draftIssues(draft, p)
  const rows = inspectRows(draft, basic, p)
  const incomplete = new Set<string>()
  const pages = new Set<string>()
  const frozen = new Map(draft.frozenPapers?.map((ref) => [ref.id, ref]))
  for (const { category, passage } of basic) {
    if (!passage?.citation) continue
    const { paperId, page } = passage.citation
    if (category === '书目信息不全') incomplete.add(paperId)
    if (category === '仅有页码') pages.add(JSON.stringify([passage.blockId, paperId, page]))
  }
  // A reference applies to the whole manuscript, a quote to one page of one
  // paragraph. Don't repeat controls for several selections on that page.
  for (const row of rows) {
    const seen = new Set<string>()
    for (const e of row.evidence) {
      const source = e.recover ?? e.open
      if (!source) continue
      const { paperId, page } = source
      const metadata = incomplete.has(paperId) && !seen.has(paperId)
      seen.add(paperId)
      const excerpt = e.info === '仅有页码' && pages.delete(JSON.stringify([row.block.id, paperId, page]))
      if (e.recover || metadata || excerpt) {
        e.repair = {
          source: { paperId, page },
          frozen: frozen.get(paperId),
          original: !!e.recover,
          metadata,
          excerpt,
        }
      }
    }
  }
  return rows
}

function inspectRows(draft: Draft, basic: Hit[], p?: Project) {
  const reports = new Map<string, Set<string>>()
  for (const { category, passage } of basic) {
    if (!passage || !reasons.has(category)) continue
    const set = reports.get(passage.blockId) ?? new Set<string>()
    set.add(category)
    reports.set(passage.blockId, set)
  }
  const titles = new Map((p ? references(p, draft) : (draft.frozenPapers ?? [])).map((f) => [f.id, f.title]))
  const papers = new Set(p?.papers.map((f) => f.id))
  const removed = new Set(p?.removedPapers?.map((r) => r.paper.id))
  const notes = new Set(p?.notes.map((n) => n.id))
  const runs = new Map(p?.runs.map((r) => [r.id, r]))
  const frozen = new Map(draft.frozenRuns?.map((r) => [r.id, r]))
  const rows: ReviewRow[] = []
  for (const [i, block] of draft.blocks.entries()) {
    if (!canCite(block)) continue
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
    const pages = new Map<string, number>()
    for (const source of anchors.values()) {
      const name = (titles.get(source.paperId) || '文献') + ' · 第 ' + source.page + ' 页'
      const available = papers.has(source.paperId)
      const open = available || removed.has(source.paperId) ? source : undefined
      const { paperId, page } = source
      const key = paperId + ':' + page
      if (p && !open && pages.has(key)) continue
      if (!pages.has(key)) pages.set(key, pages.size + 1)
      const label = block.extraSources?.length ? '引用 ' + pages.get(key) + ' · ' + name : name
      if (p && !open) {
        evidence.push({ label, recover: { paperId, page }, info: '原文缺失' })
      } else if (p && !available) {
        evidence.push({ label, open, info: '原文已移除' })
      } else if (!exactQuote(source)) {
        evidence.push({ label, open, info: source.rect ? '仅有框选' : '仅有页码' })
      } else evidence.push({ label, open, material: { label: name, text: source.quote, source } })
    }
    if (p && block.noteId && !notes.has(block.noteId)) issues.add('关联笔记已删除')
    if (p && block.matrixCell && !papers.has(block.matrixCell.paperId)) issues.add('原对比项已移除')
    const ids = new Set([...(block.runId ? [block.runId] : []), ...(block.runIds ?? [])])
    const report = block.metricSummary
    if (report) {
      const material = metricMaterial(report)
      evidence.push({ label: material.label, material, numericBasis: metricText(report) })
      if (metricEdited(report, block.text)) issues.add('汇总数值或单位待核对')
      for (const row of p ? report.rows : []) {
        if (row.reason) continue
        const current = runs.get(row.id)
        if (!current) issues.add('实验记录缺失')
        else if (observationChanged(report, row, current)) issues.add('纳入的实验记录已变化')
      }
    }
    for (const id of report ? [] : ids) {
      const run = runs.get(id)
      const saved = frozen.get(id)
      if (!p) {
        // A submission stores result text, but no status or permission to reuse it outside the audit.
        if (saved?.result.trim()) evidence.push({ label: saved.name, numericBasis: saved.result })
        else if (saved) issues.add('未记录结果')
        continue
      }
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
      evidence.push({ label, material: { label, text: run.result, runId: run.id } })
    }
    const unlinked = !web && !anchors.size && !ids.size && !report
    const spans = unlinked
      ? [...numericSpans(block.text).values()]
      : unmatchedSpans(
          block.text,
          evidence.flatMap((v) => v.numericBasis ?? v.material?.text ?? []),
        )
    if (unlinked && spans.length) issues.add('数字未关联来源')
    const missing = unlinked ? [] : spans.map((span) => span.value)
    if (missing.length) issues.add('数值待核对')
    rows.push({ number: i + 1, block, issues: [...issues], missing, spans, evidence })
  }
  return rows
}

// Detailed checks run only when a reviewer asks for them. Preserve separate per-source
// metadata warnings while emitting a precise target for each distinct suspect value.
function findings(draft: Draft, p?: Project) {
  const basic = draftIssues(draft, p)
  const groups = new Map(draft.blocks.map((b) => [b.id, [] as Hit[]]))
  for (const hit of basic) {
    if (hit.passage) groups.get(hit.passage.blockId)?.push(hit)
  }
  for (const row of inspectRows(draft, basic, p)) {
    const hits = groups.get(row.block.id)!
    for (const category of row.issues) {
      if (hits.some((hit) => hit.category === category)) continue
      if (category === '数值待核对' || category === '数字未关联来源') {
        for (const span of row.spans) {
          const label =
            row.spans.length > 1 ? row.block.text.slice(span.offset, span.offset + span.length) + ' · ' : ''
          hits.push(findingHit(draft, row.number - 1, category, span, label))
        }
      } else {
        const range = category === '汇总数值或单位待核对' ? row.spans[0] : undefined
        hits.push(findingHit(draft, row.number - 1, category, range))
      }
    }
  }
  return [...groups.values()].flat()
}

export function reviewIssues(p: Project, draft = currentDraft(p)): Hit[] {
  return findings(draft, p)
}

export function archivedIssues(snapshot: Snapshot) {
  return findings({
    id: snapshot.id,
    title: snapshot.title,
    versions: [],
    blocks: snapshot.blocks,
    frozenPapers: snapshot.papers,
    frozenRuns: snapshot.runs,
  }).map(({ title, category }) => ({ title, category, archived: true as const }))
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
