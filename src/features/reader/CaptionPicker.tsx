import { useState } from 'react'
import { Link2, Unlink } from 'lucide-react'
import type { Source } from '../../shared/model'
import { IconButton } from '../../shared/ui'
import { attachCaption, captionsOnPage, hasCaption, removeCaption, selectedText } from './captions'

export function CaptionPicker({
  source,
  text,
  change,
}: {
  source: Source
  text: string
  change: (value: Source) => void
}) {
  const [open, toggle] = useState(false)
  const [query, setQuery] = useState('')
  const linked = hasCaption(source)
  if (!text.trim() && !linked) return null
  const searching = !!query.trim()
  const options = !open
    ? []
    : searching
      ? selectedText(source, text, query)
      : captionsOnPage(source.paperId, source.page, text)
  return (
    <section className="rd-caption-picker">
      {linked && <blockquote className="quote rd-quote">{source.quote}</blockquote>}
      <div className="row">
        <button className="ghost" type="button" aria-expanded={open} onClick={() => toggle(!open)}>
          <Link2 />
          {open ? '收起题注' : linked ? '更换题注' : '关联题注'}
        </button>
        {linked && (
          <IconButton label="解除题注关联" onClick={() => change(removeCaption(source))}>
            <Unlink />
          </IconButton>
        )}
      </div>
      {open && (
        <div className="rd-caption-options">
          <input
            type="search"
            autoFocus
            className="field"
            aria-label="查找本页题注"
            placeholder="输入或粘贴本页原文"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!options.length && (
            <span className="muted">{searching ? '本页未找到原文' : '未识别到带编号的题注'}</span>
          )}
          {options.map((item, i) => {
            const start = item.start!,
              end = item.end!
            return (
              <button
                type="button"
                className="rd-caption-option"
                key={i}
                onClick={() => {
                  change(attachCaption(source, item))
                  toggle(false)
                  setQuery('')
                }}
              >
                {searching && <span className="muted">{text.slice(Math.max(0, start - 22), start)}</span>}
                <strong>{item.quote}</strong>
                {searching && <span className="muted">{text.slice(end, end + 22)}</span>}
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
