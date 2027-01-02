import { useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import type { Project, EditProject, SubmissionTarget } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { currentEntry, fieldLabels, replaceMaterial } from './materials'

type Props = {
  project: Project
  edit: EditProject
  target: SubmissionTarget
  answer: string
  pick: (hit: Hit) => void
}
export function MaterialReview({ project, edit, target, answer, pick }: Props) {
  const entry = currentEntry(project, target)
  const [before, start] = useState<string>()
  const [text, set] = useState('')
  const [error, fail] = useState(false)
  const field = target.field
  const current = entry?.materials?.[field] ?? ''
  const label = fieldLabels[field]
  const close = () => start(undefined)
  const open = () => {
    start(current)
    set(answer)
    fail(false)
  }
  const jump = () =>
    pick({
      tab: 'submission',
      title: target.venue,
      category: label,
      review: { submissionId: target.submissionId },
      submissionField: field,
    })
  function apply() {
    if (before === undefined) return
    let ok = false
    edit((p) => {
      ok = replaceMaterial(p, target, before, text)
    })
    if (ok) {
      close()
      jump()
    } else fail(true)
  }
  const stale = current !== before || error
  if (!entry) return <span className="muted">原投稿已归档或变更</span>
  return (
    <>
      <button className="ghost" onClick={answer.trim() === current.trim() ? jump : open}>
        {answer.trim() === current.trim() ? '查看' : '用于'}
        {label}
      </button>
      {before !== undefined && (
        <TaskPanel placement="wide" title={'核对' + label} onClose={close}>
          <strong>
            {entry.venue} · 第 {entry.round ?? 1} 轮
          </strong>
          {current && (
            <details open>
              <summary>当前内容</summary>
              <blockquote className="quote">{current}</blockquote>
            </details>
          )}
          <textarea
            className="field"
            rows={9}
            value={text}
            aria-label={'拟采用的' + label}
            onChange={(e) => set(e.target.value)}
          />
          {stale && (
            <div role="alert">
              当前内容已变化。
              <button
                className="link"
                onClick={() => {
                  start(current)
                  fail(false)
                }}
              >
                已核对新内容
              </button>
            </div>
          )}
          <div className="actions">
            <button className="btn" onClick={close}>
              取消
            </button>
            <button className="btn primary" disabled={stale || !text.trim()} onClick={apply}>
              {current ? '替换' : '写入'}
              {label}
            </button>
          </div>
        </TaskPanel>
      )}
    </>
  )
}
