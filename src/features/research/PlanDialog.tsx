import { lazy, Suspense, useState, type ReactNode } from 'react'
import { CancelEdit, TaskPanel } from '../../shared/ui'
import type { Project, EditProject, Source, PlanItem, PlanVersion } from '../../shared/model'
import { sameSource, savePlan } from './shared'
import { noteTitle } from '../notes/markdown'

const PlanEvidencePanel = lazy(() => import('./PlanEvidencePanel'))

type Prefill = {
  text: string
  original: string
  kind: PlanItem['kind']
  picker: (selected: Source[], add: (source: Source) => void) => ReactNode
  create: (fields: Pick<PlanItem, 'kind' | 'date'>, version: PlanVersion) => boolean
}
type Props = {
  project: Project
  edit: EditProject
  initial?: PlanItem
  source?: Source
  targetPlanId?: string
  onLinked?: (returnToPlan: boolean) => void
  prefill?: Prefill
  onClose: () => void
}
export function PlanDialog({
  project: p,
  edit,
  initial,
  source,
  targetPlanId,
  onLinked,
  prefill,
  onClose,
}: Props) {
  const [target, choose] = useState(targetPlanId ?? '')
  const version = initial?.versions[0]
  const [kind, setKind] = useState<PlanItem['kind']>(initial?.kind ?? prefill?.kind ?? '假设')
  const [text, setText] = useState(version?.text ?? prefill?.text ?? '')
  const [selection, select] = useState('')
  const [stale, setStale] = useState(false)
  const [date, setDate] = useState(initial?.date ?? '')
  const [sources, set] = useState<PlanVersion['sources']>(
    version?.sources ?? (source ? [{ kind: '参考', source }] : []),
  )
  const [baseline] = useState({ kind, date, text, sources })
  const selected = sources.map((e) => e.source)
  const has = (s: Source) => selected.some((item) => sameSource(item, s))
  const notes = p.notes.filter(
    ({ source: s }) =>
      s && !has(s) && (!prefill || (s.quote.trim() && p.papers.some((paper) => paper.id === s.paperId))),
  )
  function add(s: Source) {
    if (!has(s)) set([...sources, { kind: '参考', source: s }])
  }
  function update(value: string) {
    setText(value)
    select('')
  }
  function save() {
    if (!text.trim()) return
    const next = { text: text.trim(), created: Date.now(), sources }
    if (prefill) {
      if (!prefill.create({ kind, date }, next)) return setStale(true)
    } else edit((d) => savePlan(d, { kind, date }, next, initial?.id))
    onClose()
  }
  const plans = p.plans ?? []
  const picker =
    source && onLinked && (plans.length > 0 || target) ? (
      <label>
        目标计划
        <select className="field" value={target} onChange={(e) => choose(e.target.value)}>
          <option value="">新建计划</option>
          {target && !plans.some((item) => item.id === target) && (
            <option value={target} disabled>
              已移除
            </option>
          )}
          {plans.map((item) => (
            <option key={item.id} value={item.id}>
              {item.kind} · {item.versions[0].text.slice(0, 80)}
            </option>
          ))}
        </select>
      </label>
    ) : null
  if (target && source && onLinked)
    return (
      <TaskPanel title="关联研究计划" onClose={onClose}>
        {picker}
        <Suspense fallback={null}>
          <PlanEvidencePanel
            key={target}
            project={p}
            edit={edit}
            source={source}
            planId={target}
            returnToPlan={target === targetPlanId}
            onLinked={onLinked}
            onClose={onClose}
          />
        </Suspense>
      </TaskPanel>
    )
  return (
    <TaskPanel
      key="plan"
      baseline={baseline}
      draft={{ kind, date, text, sources }}
      title={initial ? '修订计划' : '添加计划'}
      onClose={onClose}
    >
      {picker}
      <div className="row">
        <label className="fill">
          类型
          <select
            className="field"
            value={kind}
            onChange={(e) => setKind(e.target.value as PlanItem['kind'])}
          >
            {['假设', '开放问题', '任务', '学习路线'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label className="fill">
          截止日期
          <input type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <label>
        计划内容
        <textarea
          data-focus
          rows={prefill ? 6 : 3}
          className="field"
          value={text}
          onChange={(e) => update(e.target.value)}
          onSelect={
            prefill
              ? (e) => {
                  const field = e.currentTarget
                  select(field.value.slice(field.selectionStart, field.selectionEnd).trim())
                }
              : undefined
          }
        />
      </label>
      {prefill && (
        <div className="row wrap">
          <button className="ghost" disabled={!selection} onClick={() => update(selection)}>
            仅保留选中内容
          </button>
          {text !== prefill.original && (
            <button className="ghost" onClick={() => update(prefill.original)}>
              恢复全文
            </button>
          )}
          <span className="fill" />
          {prefill.picker(selected, add)}
        </div>
      )}
      {sources.map((s, i) => (
        <div className="row" key={i}>
          <select
            className="field"
            style={{ width: 94 }}
            aria-label="证据关系"
            value={s.kind}
            onChange={(e) =>
              set(sources.map((x, j) => (i === j ? { ...x, kind: e.target.value as typeof s.kind } : x)))
            }
          >
            {['参考', '支持', '反例'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <span className="fill">
            <span className="row">
              <span className="cut">
                {p.papers.find((paper) => paper.id === s.source.paperId)?.title ?? '缺少文献'}
              </span>
              <span>第 {s.source.page} 页</span>
            </span>
            {s.source.quote && (
              <span className="muted cut" style={{ display: 'block' }} title={s.source.quote}>
                {s.source.quote}
              </span>
            )}
          </span>
          <button className="ghost" onClick={() => set(sources.filter((_, j) => i !== j))}>
            移除
          </button>
        </div>
      ))}
      {!!notes.length && (
        <select
          className="field"
          value=""
          aria-label="关联证据"
          onChange={(e) => {
            const n = notes.find((n) => n.id === e.target.value)
            if (n?.source) add(n.source)
          }}
        >
          <option value="">关联摘录…</option>
          {notes.map((n) => (
            <option key={n.id} value={n.id}>
              {(prefill ? n.source!.quote : noteTitle(n)).slice(0, 60)} · 第 {n.source!.page} 页
            </option>
          ))}
        </select>
      )}
      {stale && (
        <span className="red" role="alert">
          回复或原文已变更，请重新核对。
        </span>
      )}
      <div className="actions">
        <CancelEdit />
        <button className="btn primary" disabled={!text.trim()} onClick={save}>
          {initial ? '保存修订' : '保存计划'}
        </button>
      </div>
    </TaskPanel>
  )
}
