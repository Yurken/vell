import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import type { Paper, Source } from '../../shared/model'
import { columns, tagsOf, type EditCell, type Extract, type Metadata } from './shared'

export function MetadataDialog({
  paper,
  onClose,
  save,
}: {
  paper: Paper
  onClose: () => void
  save: (metadata: Metadata) => void
}) {
  const { title, authors, year, doi, tags } = paper
  const [form, setForm] = useState({ title, authors, year, doi, tags })
  const bind = (key: keyof Metadata) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }),
    className: 'field',
  })
  return (
    <Dialog title="编辑文献信息" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!form.title.trim()) return
          save({
            title: form.title.trim(),
            authors: form.authors.trim(),
            year: form.year.trim(),
            doi: form.doi.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, ''),
            tags: tagsOf(form.tags).join('，'),
          })
        }}
      >
        <label>
          标题
          <input {...bind('title')} data-focus required />
        </label>
        <label>
          作者
          <input {...bind('authors')} />
        </label>
        <div className="row">
          <label className="lib-year">
            年份
            <input {...bind('year')} inputMode="numeric" />
          </label>
          <label className="fill">
            DOI
            <input {...bind('doi')} spellCheck={false} />
          </label>
        </div>
        <label>
          标签
          <input {...bind('tags')} placeholder="用逗号分隔" />
        </label>
        <div className="actions">
          <button className="btn" type="button" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" type="submit" disabled={!form.title.trim()}>
            保存
          </button>
        </div>
      </form>
    </Dialog>
  )
}

export function ComparisonDialog({
  cell,
  excerpts,
  save,
  onClose,
}: {
  cell: EditCell
  excerpts: Extract[]
  save: (text: string, source?: Source) => void
  onClose: () => void
}) {
  const { field, paper } = cell
  const existing = paper.evidence?.[field]
  const [value, setValue] = useState(paper[field])
  const [chosen, setChosen] = useState(existing ? 'stored' : '')
  const source = chosen === 'stored' ? existing : excerpts.find((note) => note.id === chosen)?.source
  return (
    <Dialog title={'编辑' + columns[field]} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          save(value.trim(), source)
        }}
      >
        <div className="cut" title={paper.title}>
          {paper.title}
        </div>
        <label>
          {columns[field]}
          <textarea
            className="field"
            data-focus
            rows={4}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        {excerpts.length || existing ? (
          <>
            <label>
              关联摘录
              <select
                className="field"
                value={chosen}
                onChange={(event) => {
                  const id = event.target.value
                  setChosen(id)
                  const note = excerpts.find((n) => n.id === id)
                  if (note && !value.trim()) setValue(note.source.quote)
                }}
              >
                <option value="">无</option>
                {existing && <option value="stored">原有出处 · 第 {existing.page} 页</option>}
                {excerpts.map((note) => (
                  <option value={note.id} key={note.id}>
                    第 {note.source.page} 页 · {note.text.slice(0, 55)}
                  </option>
                ))}
              </select>
            </label>
            {source && <blockquote className="lib-quote">{source.quote}</blockquote>}
          </>
        ) : (
          <span className="muted">阅读时摘录原文，即可在此关联出处。</span>
        )}
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn primary" disabled={!!source && !value.trim()}>
            保存
          </button>
        </div>
      </form>
    </Dialog>
  )
}
