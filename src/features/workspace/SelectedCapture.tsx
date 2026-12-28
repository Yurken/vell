import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import type { EditProject, Go, Prepare, Project } from '../../shared/model'
import type { Insert } from '../writing/shared'
import { newNote } from './shared'
import type { QuickSelection } from './quickSelection'

export function SelectedCapture({
  seed,
  project,
  edit,
  go,
  prepare,
  onInsert,
  onClose,
  clear,
}: {
  seed: QuickSelection
  project: Project
  edit: EditProject
  go: Go
  prepare: Prepare
  onInsert: (item: Insert) => void
  onClose: () => void
  clear: () => void
}) {
  const [values, write] = useState(() => seed.items.map((m) => m.text))
  const source = seed.items[0]?.source
  const paper = project.papers.find((p) => p.id === source?.paperId)
  const items = seed.items.map(({ source, label }, i) => ({
    source,
    label: paper ? paper.title + ' · ' + label : label,
    text: values[i].trim(),
  }))
  const valid = (!source || !!paper) && items.every((i) => i.text)
  function save() {
    if (!valid) return
    const notes = items.map(({ text, source }) => newNote(text, source))
    edit((p) => {
      p.notes.unshift(...notes)
      p.noteId = notes[0].id
      p.noteFilter = ''
    })
    onClose()
    go('notes')
  }
  function draft() {
    if (!valid) return
    onClose()
    onInsert(items.length === 1 ? items[0] : { text: '', items })
  }
  function ask(translate: boolean) {
    if (!valid) return
    onClose()
    prepare({
      prompt: translate ? '翻译以下学术文本，保留引文、术语和数值。' : '请解释摘录中的关键观点。',
      materials: items,
    })
  }
  return (
    <Dialog title="快速摘录" onClose={onClose}>
      <div className="row">
        <span className="fill cut" title={paper?.title}>
          {project.name} · {paper?.title ?? seed.items[0].label}
        </span>
        <button className="btn" onClick={clear}>
          清空选区
        </button>
      </div>
      {seed.items.map((m, i) => (
        <div className="stack" key={i}>
          {m.source && <span className="muted">{m.label}</span>}
          <textarea
            className="field"
            rows={seed.items.length === 1 ? 6 : 3}
            aria-label={seed.items.length === 1 ? '摘录内容' : m.label + '摘录内容'}
            data-focus={i === 0 ? '' : undefined}
            value={values[i]}
            onChange={(e) => write(values.map((v, j) => (i === j ? e.target.value : v)))}
          />
          {m.source && values[i].trim() !== m.source.quote.trim() && (
            <details>
              <summary>查看原文</summary>
              <blockquote className="quote">{m.source.quote}</blockquote>
            </details>
          )}
        </div>
      ))}
      {source && !paper && <div role="alert">原文已移除，请先恢复文献。</div>}
      <div className="actions wrap">
        <button className="btn" disabled={!valid} onClick={() => ask(true)}>
          翻译
        </button>
        <button className="btn" disabled={!valid} onClick={() => ask(false)}>
          询问 Vell
        </button>
        <button className="btn" disabled={!valid} onClick={draft}>
          用于文稿
        </button>
        <button className="btn primary" disabled={!valid} onClick={save}>
          {items.length > 1 ? '按页存为笔记' : '存为笔记'}
        </button>
      </div>
    </Dialog>
  )
}
