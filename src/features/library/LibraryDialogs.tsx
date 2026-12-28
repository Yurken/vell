import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import { hasPdf, type Entry } from './records'
import { Recognition } from './RecognitionDialog'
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
  const { title, authors, year, doi, tags } = paper
  const initial = {
    title,
    authors,
    year,
    doi,
    tags,
    venue: paper.venue ?? '',
    bibKey: paper.bibKey ?? '',
    abstract: paper.abstract ?? '',
  }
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
