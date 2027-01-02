import { useState } from 'react'
import type { Note } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { boundId, description, keyOf, needsChoice, type NoteIndex } from './links'
import { noteTitle } from './markdown'

type Handlers = { follow: (title: string) => void; tag: (tag: string) => void }

export function Relations({
  note,
  index,
  follow,
  visit,
  tag,
}: Handlers & { note: Note; index: NoteIndex; visit: (note: Note) => void }) {
  const { links, tags } = index.parsed.get(note.id)!
  const incoming = index.backlinks.get(note.id) ?? []
  if (!links.length && !incoming.length && !tags.size) return null
  return (
    <div className="nt-links">
      {tags.size > 0 && (
        <div className="row wrap">
          {[...tags].map((t) => (
            <button className="nt-tag" onClick={() => tag(t)} key={t}>
              #{t}
            </button>
          ))}
        </div>
      )}
      {links.length > 0 && (
        <div className="row wrap" aria-label="链接到">
          <span className="muted">链接到</span>
          {links.map((title) => {
            const targets = index.resolve(note, title)
            const count = targets.length
            const removed = !!boundId(note, title) && !count
            const ambiguous = needsChoice(note, title) && !!index.byTitle.get(keyOf(title))?.length
            return (
              <button
                key={title}
                title={count === 1 ? noteTitle(targets[0]) : undefined}
                className="nt-ref cut"
                onClick={() => follow(title)}
              >
                {title}
                {removed
                  ? ' · 已删除'
                  : count > 1
                    ? ' · ' + count
                    : !count
                      ? ambiguous
                        ? ' · 待选择'
                        : ' · 新建'
                      : ''}
              </button>
            )
          })}
        </div>
      )}
      {incoming.length > 0 && (
        <div className="row wrap" aria-label="反向链接">
          <span className="muted">反向链接</span>
          {incoming.map((n) => (
            <button key={n.id} title={description(n)} className="nt-ref cut" onClick={() => visit(n)}>
              {noteTitle(n)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function ChooseNote({
  title,
  options,
  choose,
  close,
}: {
  title?: string
  options: Note[]
  choose: (note: Note) => void
  close: () => void
}) {
  const [term, setTerm] = useState('')
  const matches = options.filter((n) => keyOf(noteTitle(n) + ' ' + description(n)).includes(keyOf(term)))
  return (
    <TaskPanel placement="inline" title={title ? '选择同名笔记' : '插入笔记链接'} onClose={close}>
      <input
        data-focus
        className="field"
        type="search"
        placeholder="搜索标题或内容"
        aria-label="搜索链接目标"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
      />
      <div className="results">
        {matches.map((note) => (
          <button key={note.id} className="list-row nt-link-option" onClick={() => choose(note)}>
            <span className="cut">{noteTitle(note)}</span>
            <span className="cut muted">{description(note)}</span>
          </button>
        ))}
        {!matches.length && <span className="muted">未找到笔记</span>}
      </div>
    </TaskPanel>
  )
}
