import { useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { CancelEdit, TaskPanel } from '../../shared/ui'
import type { Paper, Project, Source } from '../../shared/model'
import { noteTitle } from '../notes/markdown'
import { columns, type Extract } from './shared'
import { CellHistory } from './CellHistory'
import { validNoteLink } from './sourceNotes'
import { CellReview } from './CellReview'
import { mustConfirm, prepareVersion, sameAnchor, validLocation } from './reviewHistory'
import type { CellVersion } from './types'
import type { CellSession, CellState } from './useComparison'

type Props = {
  project: Project
  paper: Paper
  session: CellSession
  excerpts: Extract[]
  open: (source: Source, state: CellState) => void
  save: (version: CellVersion, origin: CellVersion) => boolean
  continueReview?: () => void
  close: () => void
}

export function ComparisonDialog({
  project,
  paper,
  session,
  excerpts,
  open,
  save,
  close,
  continueReview,
}: Props) {
  const { field, base, focus } = session
  const [state, setState] = useState(session.state)
  const [confirm, setConfirm] = useState(false)
  const [issue, setIssue] = useState('')
  const history = paper.checks?.[field]?.history ?? []
  const { form, restored } = state
  const origin = restored !== undefined ? (history[restored] ?? base) : base
  const next = prepareVersion(paper, origin, form, form.selected)
  const selected = form.source
  const chosen = !selected
    ? ''
    : sameAnchor(base.source, selected) && base.noteId === form.noteId
      ? 'stored'
      : (excerpts.find((n) => n.id === form.noteId && sameAnchor(n.source, selected))?.id ?? 'restored')
  const needsReview = mustConfirm(base, next) || restored !== undefined
  const missingNote = !validNoteLink(project.notes, next, base, origin)
  const disabled =
    missingNote ||
    (!!selected && (!form.text.trim() || !validLocation(paper.id, selected))) ||
    (needsReview && !confirm) ||
    paper.screening?.status === 'excluded'
  const locate = (s: Source) => open(s, state)

  function commit(after?: () => void) {
    if (disabled) return
    if (!save(next, origin)) setIssue('表格内容已变更，请重新打开该项。')
    else after?.()
  }
  function patch(fields: Partial<CellVersion>) {
    setConfirm(false)
    setState({
      ...state,
      form: {
        ...form,
        ...fields,
        selected: fields.checked === false ? false : (fields.selected ?? form.selected),
      },
    })
  }
  function load(index: number) {
    setConfirm(false)
    setState({ restored: index, form: history[index] })
  }
  function choose(id: string) {
    const excerpt = excerpts.find((n) => n.id === id)
    const original = id === 'stored' ? base : id === 'restored' ? origin : undefined
    const source = original?.source ?? excerpt?.source
    const text =
      source && !form.text.trim()
        ? (((source.rect && !source.textRegion) || !source.quote.trim()) && excerpt?.text) || source.quote
        : form.text
    patch({ source, text, noteId: original?.noteId ?? excerpt?.id, checked: false })
  }
  return (
    <TaskPanel draft={form} baseline={base} title={'编辑' + columns[field]} onClose={close}>
      <div className="cut" title={paper.title}>
        {paper.title}
      </div>
      {!!history.length && (
        <div className="row wrap lib-history-bar">
          <div className="segments">
            <button
              type="button"
              aria-pressed={!state.history}
              onClick={() => setState({ ...state, history: false })}
            >
              当前内容
            </button>
            <button
              type="button"
              aria-pressed={!!state.history}
              onClick={() => setState({ ...state, history: true })}
            >
              修改记录 · {history.length}
            </button>
          </div>
          <div className="fill" />
          <button type="button" className="ghost" onClick={() => load(0)}>
            <RotateCcw />
            撤回上次修改
          </button>
        </div>
      )}
      {paper.screening?.status === 'excluded' && <span className="hint">该文献已排除，仅供查阅。</span>}
      {state.history ? (
        <CellHistory
          project={project}
          paper={paper}
          base={base}
          focus={focus}
          scope={state.scope ?? (focus ? 'match' : 'all')}
          query={state.query ?? ''}
          filter={(filters) => setState({ ...state, ...filters })}
          history={history}
          open={locate}
          restore={load}
        />
      ) : (
        <form
          className="stack lib-cell-edit"
          onSubmit={(e) => {
            e.preventDefault()
            commit()
          }}
        >
          {restored !== undefined && (
            <div className="row">
              <span className="fill muted">{restored === 0 ? '撤回上次修改' : '恢复历史记录'}</span>
              <button
                className="link"
                type="button"
                onClick={() => {
                  setState({ form: base })
                  setConfirm(false)
                }}
              >
                放弃恢复
              </button>
            </div>
          )}
          <label>
            {columns[field]}
            <textarea
              className="field"
              data-focus
              rows={3}
              value={form.text}
              onChange={(e) => patch({ text: e.target.value, checked: false })}
            />
          </label>
          {!!(excerpts.length || base.source || selected) && (
            <label>
              关联摘录
              <select className="field" value={chosen} onChange={(e) => choose(e.target.value)}>
                <option value="">无</option>
                {base.source && <option value="stored">原有出处 · 第 {base.source.page} 页</option>}
                {chosen === 'restored' && <option value="restored">历史出处 · 第 {selected!.page} 页</option>}
                {excerpts.map((note) => (
                  <option value={note.id} key={note.id}>
                    第 {note.source.page} 页 · {noteTitle(note).slice(0, 55)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!selected && !excerpts.length && <span className="hint">阅读时摘录原文，即可在此关联出处。</span>}
          <CellReview
            {...{ project, paper, field, base, form, next, needsReview, confirm, setConfirm, patch }}
            open={locate}
          />
          {missingNote && <span role="alert">关联笔记已变更，请重新选择摘录。</span>}
          {issue && (
            <span className="red" role="alert">
              {issue}
            </span>
          )}
          <div className="actions wrap">
            <CancelEdit />
            {continueReview && next.checked && restored === undefined && (
              <button
                type="button"
                className="btn"
                disabled={disabled}
                onClick={() => commit(continueReview)}
              >
                保存并核对下一项
              </button>
            )}
            <button type="submit" className="btn primary" disabled={disabled}>
              {restored !== undefined ? '恢复此版本' : '保存'}
            </button>
          </div>
        </form>
      )}
    </TaskPanel>
  )
}
