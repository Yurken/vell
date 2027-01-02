import {
  uid,
  type WebExcerpt,
  type Project,
  type Reference,
  type Source,
  type PlanItem,
  type PlanVersion,
} from '../../shared/model'
import { blockOrigins, draftRunOrigins } from './timeline'
import { frozenReferences } from './evidenceReferences'
import type { Hit } from '../workspace/shared'

export function setPlanDone(item: PlanItem, done: boolean) {
  if (item.done === done) return
  item.done = done
  if (done) item.completedAt = Date.now()
  else delete item.completedAt
}

export function savePlan(
  p: Project,
  fields: Pick<PlanItem, 'kind' | 'date'>,
  version: PlanVersion,
  id?: string,
) {
  const plans = (p.plans ??= [])
  const old = plans.find((x) => x.id === id)
  const value = structuredClone(version)
  if (old) {
    const current = old.versions[0]
    if (current.text !== value.text || JSON.stringify(current.sources) !== JSON.stringify(value.sources))
      old.versions.unshift(value)
    Object.assign(old, fields)
  } else {
    const entry = { id: uid(), ...fields, versions: [value], done: false }
    plans.unshift(entry)
    p.planId = entry.id
  }
}
export type Link = {
  label: string
  detail: string
  hit: Hit
  source?: Source
  reference?: Reference
  web?: WebExcerpt
  frozen?: boolean
}
export function links(p: Project): Link[] {
  const rows: Link[] = []
  function add(
    label: string,
    detail: string,
    hit: Omit<Hit, 'title' | 'category'>,
    source?: Source,
    frozen = false,
    web?: WebExcerpt,
    reference?: Reference,
  ) {
    rows.push({
      web,
      label,
      detail,
      source,
      reference,
      hit: { ...hit, title: detail, category: label },
      frozen,
    })
  }
  for (const plan of p.plans ?? [])
    for (const entry of plan.versions[0].sources)
      add(
        plan.kind + ' · ' + entry.kind,
        plan.versions[0].text,
        { tab: 'home', planId: plan.id },
        entry.source,
      )
  for (const note of p.notes) {
    if (note.source || note.web)
      add(
        ['笔记', note.title?.trim(), note.premises?.length && '主张原文'].filter(Boolean).join(' · '),
        note.text,
        { tab: 'notes', noteId: note.id },
        note.source,
        false,
        note.web,
      )
    for (const [i, { source, scope }] of (note.premises ?? []).entries())
      add(
        ['笔记', note.title?.trim(), '前提 ' + (i + 1)].filter(Boolean).join(' · '),
        [note.text, scope && '适用范围（笔记） · ' + scope].filter(Boolean).join('\n'),
        { tab: 'notes', noteId: note.id },
        source,
      )
  }
  for (const paper of p.papers)
    for (const k of ['method', 'dataset', 'result'] as const) {
      const source = paper.evidence?.[k]
      if (source)
        add(
          '文献对比',
          paper[k],
          { tab: 'matrix', comparisonId: paper.id, matrixCell: { paperId: paper.id, field: k }, source },
          source,
        )
    }
  for (const run of p.runs)
    if (run.source) add('实验', run.name, { tab: 'experiments', runId: run.id }, run.source)
  const live = new Map(p.runs.map((r) => [r.id, r.source]))
  for (const draft of p.drafts) {
    const runs = draftRunOrigins(draft, live)
    const refs = frozenReferences(draft.frozenPapers)
    for (const b of draft.blocks) {
      const sources = blockOrigins(b, runs)
      if (!b.web && !sources.length && !b.runId && !b.runIds?.length) continue
      for (const source of b.web ? [undefined, ...sources] : sources.length ? sources : [undefined])
        add(
          '文稿 · ' + draft.title,
          b.text,
          { tab: 'write', draftId: draft.id, passage: { blockId: b.id, offset: 0, length: 0 } },
          source,
          false,
          source ? undefined : b.web,
          source && refs?.get(source.paperId),
        )
    }
  }
  for (const s of p.submissions) {
    const frozen = new Map(s.snapshot?.runs?.map((r) => [r.id, r.source]))
    const refs = frozenReferences(s.snapshot?.papers)
    for (const b of s.snapshot?.blocks ?? []) {
      const sources = blockOrigins(b, frozen)
      if (!b.web && !sources.length && !b.runId && !b.runIds?.length) continue
      for (const source of b.web ? [undefined, ...sources] : sources.length ? sources : [undefined])
        add(
          '送审稿 · ' + s.venue,
          b.text,
          { tab: 'submission', review: { submissionId: s.id }, submitted: true, submittedBlockId: b.id },
          source,
          true,
          source ? undefined : b.web,
          source && refs?.get(source.paperId),
        )
    }
    for (const c of s.comments) {
      const run = p.runs.find((r) => r.id === c.runId)
      if (run)
        add(
          '审稿回复 · ' + s.venue,
          c.text,
          { tab: 'submission', review: { submissionId: s.id, commentId: c.id } },
          run.source,
        )
    }
  }
  return rows
}
export function sameSource(a: Source, b: Source) {
  return (
    a.paperId === b.paperId &&
    a.page === b.page &&
    a.quote === b.quote &&
    a.start === b.start &&
    a.end === b.end &&
    a.rect?.x === b.rect?.x &&
    a.rect?.y === b.rect?.y &&
    a.rect?.w === b.rect?.w &&
    a.rect?.h === b.rect?.h
  )
}
export function due(p: Project) {
  const prior = new Set(p.submissions.map((s) => s.previousId))
  return [
    ...(p.plans ?? [])
      .filter((x) => !x.done && x.date)
      .map((x) => ({ date: x.date, text: x.versions[0].text, planId: x.id, submissionId: '' })),
    ...p.submissions
      .filter((s) => !prior.has(s.id) && s.deadline && ['准备中', '返修'].includes(s.status))
      .map((s) => ({ date: s.deadline, text: s.venue, planId: '', submissionId: s.id })),
  ].sort((a, b) => a.date.localeCompare(b.date))
}
