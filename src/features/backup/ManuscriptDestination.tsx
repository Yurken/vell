import { useMemo, useState } from 'react'
import { currentDraft, type Project, type Workspace } from '../../shared/model'
import { projectNames } from '../workspace/projectNames'
import { receivePlan } from './receiveManuscript'
import { missingOriginals } from '../library/originals'
import { size } from './backupSummary'
import { inventory } from './shared'

type Props = {
  base: Workspace
  manuscript: Project
  projectName: string
  busy: boolean
  disabled: boolean
  back: () => void
  apply: (id?: string) => void
}

export function ManuscriptDestination({ base, manuscript, projectName, busy, disabled, back, apply }: Props) {
  const [id, select] = useState('')
  const names = useMemo(() => projectNames(base.projects), [base.projects])
  const target = id ? base.projects.find((p) => p.id === id) : undefined
  const draft = currentDraft(manuscript)
  const plan = useMemo(() => (target ? receivePlan(target, manuscript) : undefined), [target, manuscript])
  const bytes = useMemo(() => inventory([manuscript]).reduce((n, f) => n + f.size, 0), [manuscript])
  const figures = draft.blocks.filter((b) => b.figure).length
  const count = draft.frozenPapers?.length ?? 0
  const missing = useMemo(() => missingOriginals(manuscript, draft).length, [manuscript, draft])
  const elements = [
    draft.blocks.length + ' 段',
    count && count + ' 条书目',
    figures && figures + ' 幅插图',
    manuscript.papers.length && manuscript.papers.length + ' 份 PDF',
    manuscript.runs.length && manuscript.runs.length + ' 条实验结果',
    bytes && size(bytes),
    !target && missing && missing + ' 份原件待补',
  ]
  const summary =
    plan &&
    [
      plan.addedPdfs && '加入 ' + plan.addedPdfs + ' 份原件',
      plan.sharedPdfs && '复用 ' + plan.sharedPdfs + ' 份原件',
      plan.missingPdfs && plan.missingPdfs + ' 份原件待补',
    ]
      .filter(Boolean)
      .join(' · ')
  return (
    <>
      <div className="stack receive-details">
        <strong>{draft.title || '未命名文稿'}</strong>
        <span className="muted">{elements.filter(Boolean).join(' · ')}</span>
      </div>
      <DraftExcerpt draft={draft} />
      <label>
        导入到
        <select className="field" value={id} disabled={busy} onChange={(event) => select(event.target.value)}>
          <option value="">新建项目 · {projectName}</option>
          <optgroup label="已有项目">
            {base.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {names.get(p.id)}
                {p.id === base.active ? '（当前项目）' : ''}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      {plan && (
        <div className="stack receive-details">
          {plan.error ? (
            <span role="alert">{plan.error}</span>
          ) : (
            <>
              <span>新文稿 · {plan.draftTitle}</span>
              {summary && <span className="muted">{summary}</span>}
            </>
          )}
        </div>
      )}
      <div className="actions">
        <button type="button" className="btn" disabled={busy} onClick={back}>
          返回
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={busy || disabled || !!plan?.error || (!!id && !target)}
          onClick={() => apply(target?.id)}
        >
          {target ? '导入为新文稿' : '新建项目并导入'}
        </button>
      </div>
    </>
  )
}

function DraftExcerpt({ draft }: { draft: ReturnType<typeof currentDraft> }) {
  const [view, show] = useState(false)
  const [limit, more] = useState(12)
  return (
    <details className="receive-excerpt" onToggle={(event) => show(event.currentTarget.open)}>
      <summary>查看正文</summary>
      {view && (
        <div className="scroller stack" tabIndex={0}>
          {draft.blocks.slice(0, limit).map((b) =>
            b.section ? (
              <strong key={b.id}>{b.text}</strong>
            ) : (
              <p key={b.id}>
                {b.figure && <span className="muted">〔插图〕</span>}
                {b.text}
              </p>
            ),
          )}
          {draft.blocks.length > limit && (
            <button className="ghost" type="button" onClick={() => more(limit + 24)}>
              继续查看
            </button>
          )}
        </div>
      )}
    </details>
  )
}
