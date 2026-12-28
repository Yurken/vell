import { useState, type Ref } from 'react'
import type { Note } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { boundId, description, keyOf, needsChoice, type NoteIndex } from './links'
import { inline, noteTitle, previewBlocks } from './markdown'

type Handlers = { follow: (title: string) => void; tag: (tag: string) => void }
export function Preview({
  text,
  follow,
  tag,
  viewport,
  scroll,
}: Handlers & { text: string; viewport?: Ref<HTMLDivElement>; scroll?: (top: number) => void }) {
  return (
    <div className="nt-preview" ref={viewport} onScroll={(e) => scroll?.(e.currentTarget.scrollTop)}>
      {previewBlocks(text).map(({ kind, level, text }, i) => {
        if (kind === 'code')
          return (
            <pre key={i}>
              <code>{text}</code>
            </pre>
          )
        const body = inline(text).map((token, n) => {
          if (token.kind === 'link' && token.title)
            return (
              <button className="nt-ref" title={token.title} key={n} onClick={() => follow(token.title!)}>
                {token.value}
              </button>
            )
          if (token.kind === 'tag')
            return (
              <button className="nt-ref" key={n} onClick={() => tag(token.value)}>
                #{token.value}
              </button>
            )
          if (token.kind === 'code') return <code key={n}>{token.value}</code>
          return token.value
        })
        switch (kind) {
          case 'heading':
            return (
              <div key={i} role="heading" aria-level={level}>
                {body}
              </div>
            )
          case 'list':
            return (
              <div className="nt-bullet" key={i}>
                {body}
              </div>
            )
          case 'quote':
            return <blockquote key={i}>{body}</blockquote>
          default:
            return <p key={i}>{body}</p>
        }
      })}
      {!text.trim() && <span className="muted">空白笔记</span>}
    </div>
  )
}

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
    <Dialog title={title ? '选择同名笔记' : '插入笔记链接'} onClose={close}>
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
    </Dialog>
  )
}
