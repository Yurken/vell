import { SourceNotePicker } from './SourceNotePicker'
import { anchorKey } from '../reader/annotations'
import { notesBySource } from './sourceNotes'
import { lazy, Suspense, useMemo, useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import type { EditProject, Message, Project, Source, Prepare } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { comparisonPapers, messageEvidence } from './matrixSession'
import { keys, columns, groupExcerpts, type Column } from './shared'
import { suggestions, issue, conflicting, applySuggestions, type Suggestion } from './matrixSuggestions'
import './matrixCapture.css'

type Props = {
  project: Project
  edit: EditProject
  close: () => void
  finish: () => void
  initial: Suggestion[]
  skipped?: number
}
export function MatrixReview({ project, edit, close, finish, initial, skipped }: Props) {
  const notes = useMemo(() => notesBySource(project.notes), [project.notes])
  const [rows, set] = useState(initial)
  const [stale, fail] = useState(false)
  const duplicate = conflicting(rows)
  const picked = rows.filter((r) => r.selected)
  const valid = picked.length > 0 && !duplicate && !picked.some((r) => issue(project, r))
  function change(i: number, patch: Partial<Suggestion>) {
    set(rows.map((r, index) => (index === i ? { ...r, ...patch } : r)))
    fail(false)
  }
  function save() {
    let accepted = false
    edit((p) => {
      accepted = applySuggestions(p, rows)
    })
    if (!accepted) {
      fail(true)
      return
    }
    finish()
  }
  return (
    <TaskPanel title="填入对比表" onClose={close}>
      <div className="scroller results capture-rows">
        {rows.map((row, i) => {
          const paper = project.papers.find((p) => p.id === row.source.paperId)
          const warning = issue(project, row)
          return (
            <section className="stack" key={i}>
              <div className="row">
                <label className="row fill">
                  <input
                    type="checkbox"
                    aria-label={'选用第 ' + (i + 1) + ' 项'}
                    checked={!!row.selected}
                    disabled={!!warning && !row.selected}
                    onChange={(e) => change(i, { selected: e.target.checked })}
                  />
                  <span className="cut" title={paper?.title}>
                    {paper?.title ?? '原件缺失'} · 第 {row.source.page} 页
                  </span>
                </label>
                <select
                  className="field"
                  aria-label={'第 ' + (i + 1) + ' 项列名'}
                  value={row.field}
                  onChange={(e) => change(i, { field: e.target.value as Column })}
                >
                  {keys.map((k) => (
                    <option value={k} key={k}>
                      {columns[k]}
                    </option>
                  ))}
                </select>
              </div>
              <blockquote className="quote">{row.source.quote}</blockquote>
              <textarea
                className="field"
                rows={2}
                aria-label={'第 ' + (i + 1) + ' 项内容'}
                value={row.text}
                onChange={(e) => change(i, { text: e.target.value })}
              />
              <SourceNotePicker
                notes={notes.get(anchorKey(row.source))}
                noteId={row.noteId}
                label={'第 ' + (i + 1) + ' 项关联笔记'}
                change={(noteId) => change(i, { noteId })}
              />
              {warning && <span className="muted">{warning}</span>}
            </section>
          )
        })}
        {!!skipped && <span className="hint">已跳过 {skipped} 行未匹配的内容。</span>}
      </div>
      {duplicate && <div role="alert">同一篇文献的同一列只能选用一项。</div>}
      {stale && <div role="alert">对比表已变化，请重新核对。</div>}
      <div className="actions wrap">
        <span className="hint fill">填入后需核对原文</span>
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={!valid} onClick={save}>
          填入空白项 · {picked.length}
        </button>
      </div>
    </TaskPanel>
  )
}

export function LocalMatrixReview({ sources, ...rest }: Omit<Props, 'initial'> & { sources: Source[] }) {
  const rows = sources.map((source) => ({
    source,
    text: source.quote,
    field: keys.find((k) => !rest.project.papers.find((f) => f.id === source.paperId)?.[k]) ?? 'method',
  }))
  return <MatrixReview initial={rows} {...rest} />
}

const MatrixCapture = lazy(() => import('./MatrixCapture'))
function RetryCapture({
  project,
  edit,
  prepare,
  initial,
  close,
}: {
  project: Project
  edit: EditProject
  prepare?: Prepare
  initial: Source[]
  close: () => void
}) {
  const scope = useMemo(() => comparisonPapers(project), [project])
  const excerpts = useMemo(() => groupExcerpts(project.notes), [project.notes])
  return (
    <Suspense fallback={null}>
      <MatrixCapture
        {...scope}
        controls={{ project, edit, prepare }}
        excerpts={excerpts}
        initial={initial}
        close={close}
      />
    </Suspense>
  )
}
export default function MatrixAnswer({
  message,
  project,
  edit,
  pick,
  prepare,
}: {
  prepare?: Prepare
  message: Message
  project: Project
  edit: EditProject
  pick: (h: Hit) => void
}) {
  const [opened, show] = useState(false)
  const [parsed] = useState(() => suggestions(message))
  const [retry, resume] = useState(false)
  const initial = useMemo(() => messageEvidence(message), [message])
  if (message.busy) return null
  return (
    <>
      {!message.error && !parsed.rows.length && (
        <p className="hint">未找到能匹配原句的对比项，可从对比表手动填写。</p>
      )}
      <div className="row wrap">
        {!message.error && !!parsed.rows.length && (
          <button className="btn" onClick={() => show(true)}>
            核对对比项 · {parsed.rows.length}
          </button>
        )}
        {initial && (
          <button className="btn" onClick={() => resume(true)}>
            重新选材
          </button>
        )}
      </div>
      {retry && initial && (
        <RetryCapture {...{ project, edit, prepare, initial }} close={() => resume(false)} />
      )}
      {opened && (
        <MatrixReview
          initial={parsed.rows}
          skipped={parsed.skipped}
          project={project}
          edit={edit}
          close={() => show(false)}
          finish={() => {
            show(false)
            pick({ title: '文献对比', category: '文献对比', tab: 'matrix' })
          }}
        />
      )}
    </>
  )
}
