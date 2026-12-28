import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import type { Source } from '../../shared/model'
import { hasPdf, type Entry } from './records'
import { Recognition } from './RecognitionDialog'
import { columns, tagsOf, type EditCell, type Extract, type Metadata } from './shared'

export function MetadataDialog({
  paper,
  onClose,
  save,
}: {
  paper: Entry
  onClose: () => void
  save: (metadata: Metadata) => void
}) {
  const { title, authors, year, doi, tags } = paper
  const [form, setForm] = useState({
    title,
    authors,
    year,
    doi,
    tags,
    venue: paper.venue ?? '',
    bibKey: paper.bibKey ?? '',
    abstract: paper.abstract ?? '',
  })
  const [reading, setReading] = useState(false)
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
            venue: form.venue.trim() || undefined,
            bibKey: form.bibKey.trim() || undefined,
            year: form.year.trim(),
            doi: form.doi.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, ''),
            tags: tagsOf(form.tags).join('，'),
            abstract: form.abstract.trim(),
          })
        }}
      >
        <label>
          标题
          <input {...bind('title')} data-focus required />
        </label>
        <div className="row">
          <label className="fill">
            作者
            <input {...bind('authors')} />
          </label>
          <label className="fill">
            期刊或会议
            <input {...bind('venue')} />
          </label>
        </div>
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
          引用键
          <input
            {...bind('bibKey')}
            maxLength={80}
            pattern="[A-Za-z0-9][A-Za-z0-9._:\-]{0,79}"
            title="以字母或数字开头，可含句点、连字符、下划线和冒号"
            spellCheck={false}
            placeholder="留空时自动生成"
          />
        </label>
        <label>
          标签
          <input {...bind('tags')} placeholder="用逗号分隔" />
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
        <div className="actions">
          {hasPdf(paper) && (
            <>
              <button type="button" className="btn" onClick={() => setReading(true)}>
                离线识别书目
              </button>
              <div className="fill" />
            </>
          )}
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
  save: (text: string, source?: Source, checked?: boolean) => void
  onClose: () => void
}) {
  const { field, paper } = cell
  const existing = paper.evidence?.[field]
  const [value, setValue] = useState(paper[field])
  const [chosen, setChosen] = useState(existing ? 'stored' : '')
  const review = paper.checks?.[field]
  const [checked, setChecked] = useState(!!review?.checked)
  const [restored, setRestored] = useState<Source>()
  const source =
    chosen === 'stored'
      ? existing
      : chosen === 'restored'
        ? restored
        : excerpts.find((note) => note.id === chosen)?.source
  return (
    <Dialog title={'编辑' + columns[field]} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          save(value.trim(), source, checked)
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
            onChange={(e) => {
              setValue(e.target.value)
              setChecked(false)
            }}
          />
        </label>
        {excerpts.length || existing || restored ? (
          <>
            <label>
              关联摘录
              <select
                className="field"
                value={chosen}
                onChange={(event) => {
                  const id = event.target.value
                  setChosen(id)
                  setChecked(false)
                  const note = excerpts.find((n) => n.id === id)
                  if (note && !value.trim()) setValue(note.source.rect ? note.text : note.source.quote)
                }}
              >
                <option value="">无</option>
                {existing && <option value="stored">原有出处 · 第 {existing.page} 页</option>}
                {restored && <option value="restored">历史出处 · 第 {restored.page} 页</option>}
                {excerpts.map((note) => (
                  <option value={note.id} key={note.id}>
                    第 {note.source.page} 页 · {note.text.slice(0, 55)}
                  </option>
                ))}
              </select>
            </label>
            {source && (
              <blockquote className="lib-quote">{source.rect ? '框选区域' : source.quote}</blockquote>
            )}
            {source && (
              <label className="row">
                <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                已核对原文
              </label>
            )}
          </>
        ) : (
          <span className="muted">阅读时摘录原文，即可在此关联出处。</span>
        )}
        {!!review?.history?.length && (
          <details className="lib-excerpts">
            <summary>修改记录 · {review.history.length}</summary>
            {review.history.map((entry, i) => (
              <div key={i} className="lib-excerpt">
                <span className="lib-meta">
                  {entry.modified
                    ? '手动编辑 · ' + new Date(entry.modified).toLocaleString('zh-CN')
                    : '初始记录'}
                </span>
                <p>{entry.text}</p>
                {entry.paragraph && <p>文稿草稿 · {entry.paragraph}</p>}
                {entry.source && (
                  <blockquote className="lib-quote">
                    第 {entry.source.page} 页 · {entry.source.rect ? '框选区域' : entry.source.quote}
                  </blockquote>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setValue(entry.text)
                    setRestored(entry.source)
                    setChosen(entry.source ? 'restored' : '')
                    setChecked(false)
                  }}
                >
                  载入此版本
                </button>
              </div>
            ))}
          </details>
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
