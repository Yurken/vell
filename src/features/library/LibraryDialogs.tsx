import { useState } from 'react'
import { CancelEdit, TaskPanel } from '../../shared/ui'
import { BibliographicFields } from './BibliographicFields'
import { bibliographyForm, bibliographyValue } from './bibliographicForm'
import { hasPdf, type Entry } from './records'
import { Recognition } from './RecognizeMetadata'
import { tagsOf, type Metadata, type LibraryProps } from './shared'
import { ConfirmRemoval } from './RemovedPapers'

export function MetadataDialog({
  paper,
  onClose,
  save,
  removal,
}: {
  paper: Entry
  removal?: Pick<LibraryProps, 'project' | 'notify' | 'edit'>
  onClose: () => void
  save: (metadata: Metadata) => void
}) {
  const initial = { ...bibliographyForm(paper), tags: paper.tags, abstract: paper.abstract ?? '' }
  const [form, setForm] = useState(initial)
  const [removing, remove] = useState(false)
  const [reading, setReading] = useState(false)
  if (removing && removal && hasPdf(paper)) {
    return (
      <ConfirmRemoval
        {...removal}
        paper={paper}
        dirty={JSON.stringify(form) !== JSON.stringify(initial)}
        back={() => remove(false)}
        close={onClose}
      />
    )
  }
  if (reading && hasPdf(paper))
    return (
      <Recognition
        form={form}
        paper={paper}
        close={() => setReading(false)}
        apply={(changes) => {
          setForm({ ...form, ...changes })
          setReading(false)
        }}
      />
    )
  return (
    <TaskPanel draft={form} baseline={initial} title="编辑文献信息" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!form.title.trim()) return
          save({
            ...bibliographyValue(form),
            tags: tagsOf(form.tags).join('，'),
            abstract: form.abstract.trim(),
          })
        }}
      >
        <BibliographicFields form={form} change={(patch) => setForm({ ...form, ...patch })} />
        <label>
          标签
          <input
            className="field"
            value={form.tags}
            onChange={(e) => setForm({ ...form, tags: e.target.value })}
            placeholder="用逗号分隔"
          />
        </label>
        <label>
          摘要
          <textarea
            className="field"
            rows={3}
            value={form.abstract}
            onChange={(e) => setForm({ ...form, abstract: e.target.value })}
          />
        </label>
        <div className="actions wrap">
          {hasPdf(paper) && (
            <>
              <button type="button" className="btn" onClick={() => setReading(true)}>
                离线识别书目
              </button>
              {removal && (
                <button className="ghost red" type="button" onClick={() => remove(true)}>
                  从项目移除
                </button>
              )}
              <div className="fill" />
            </>
          )}
          <CancelEdit />
          <button className="btn primary" type="submit" disabled={!form.title.trim()}>
            保存
          </button>
        </div>
      </form>
    </TaskPanel>
  )
}
