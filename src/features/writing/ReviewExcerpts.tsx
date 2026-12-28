import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import type { Block, EditProject, Project, Source } from '../../shared/model'
import { attachExcerpt, relatedExcerpts, savedExcerpts } from './excerptSuggestions'

type Props = {
  project: Project
  block: Block
  edit: EditProject
  close: () => void
  saved: () => void
  locate?: (source: Source) => void
}
export function ReviewExcerpts({ project, block, edit, close, saved, locate }: Props) {
  const [target] = useState(() => ({
    projectId: project.id,
    draftId: project.draftId,
    block: structuredClone(block),
  }))
  const [options] = useState(() => relatedExcerpts(block.text, savedExcerpts(project, block)))
  const [query, filter] = useState('')
  const [limit, more] = useState(15)
  const [choice, select] = useState('')
  const [error, fail] = useState('')
  const term = query.trim().toLowerCase()
  const candidates = term
    ? options.filter((row) => (row.title + ' ' + row.source.quote).toLowerCase().includes(term))
    : options
  const chosen = candidates.find((row) => row.key === choice)
  function add() {
    if (!chosen) return
    let done = false
    edit((p) => {
      done = attachExcerpt(p, target, chosen)
    })
    if (!done) return fail('段落或摘录已变更，请重新选择。')
    saved()
  }
  return (
    <Dialog title="补充引用" onClose={close}>
      <p className="quote">{target.block.text}</p>
      <input
        type="search"
        className="field"
        aria-label="筛选摘录"
        placeholder="文献或原句"
        data-focus
        value={query}
        onChange={(e) => {
          filter(e.target.value)
          select('')
          more(15)
        }}
      />
      <div className="scroller results stack">
        {candidates.slice(0, limit).map(({ key, title, source, match }) => (
          <div key={key} className="stack cr-choice">
            <div className="row">
              <label className="row fill">
                <input
                  type="radio"
                  name="review-excerpt"
                  checked={choice === key}
                  onChange={() => select(key)}
                  aria-label={title}
                />
                <span className="fill cut" title={title}>
                  {title}
                </span>
              </label>
              {match && (
                <span className="muted cut cr-match" title={match}>
                  同含 {match}
                </span>
              )}
              {locate && (
                <button className="link" onClick={() => locate(source)}>
                  查看原文
                </button>
              )}
            </div>
            <div className="cr-excerpt">
              <button type="button" className="quote" onClick={() => select(key)}>
                {source.quote}
              </button>
            </div>
          </div>
        ))}
        {candidates.length > limit && (
          <button className="ghost" onClick={() => more(limit + 15)}>
            显示更多
          </button>
        )}
        {!candidates.length && (
          <p className="muted">{options.length ? '没有匹配的摘录' : '当前项目没有可添加的原文摘录'}</p>
        )}
      </div>
      {error && (
        <div role="alert" className="red">
          {error}
        </div>
      )}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={!chosen} onClick={add}>
          确认添加
        </button>
      </div>
    </Dialog>
  )
}
