import { useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import { currentDraft, type Block, type EditProject, type Project, type Source } from '../../shared/model'
import { attachExcerpt, relatedExcerpts, savedExcerpts } from './excerptSuggestions'
import { blockPreview } from './figureRules'
import { CitationKinds, RunCitationPicker } from './RunCitationPicker'
import { resolveRunLinks, type RunChoice } from './runCitations'
import { replaceCitations } from './citationEdit'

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
  const canPick = !target.block.metricSummary && !!project.runs.length
  const [experiments, toggle] = useState(!options.length)
  const [runs, change] = useState<RunChoice[]>([])
  const fromRun = canPick && experiments
  const links = { add: runs, remove: [] }
  const issue =
    fromRun && runs.length
      ? resolveRunLinks(project, currentDraft(project), target.block, links).issue
      : undefined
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
    let done = false
    edit((p) => {
      if (fromRun) {
        if (p.id !== target.projectId || p.draftId !== target.draftId || !runs.length) return
        done = replaceCitations(p, currentDraft(p), target.block, target.block.extraSources ?? [], links)
      } else if (chosen) done = attachExcerpt(p, target, chosen)
    })
    if (!done) return fail('段落或来源已变更，请重新选择。')
    saved()
  }
  return (
    <TaskPanel title="补充引用" onClose={close}>
      <p className="quote">{blockPreview(target.block)}</p>
      {canPick && (
        <CitationKinds
          experiments={experiments}
          select={(value) => {
            toggle(value)
            fail('')
          }}
        />
      )}
      {fromRun ? (
        <RunCitationPicker project={project} block={target.block} selection={runs} change={change} />
      ) : (
        <>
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
        </>
      )}
      {(issue || error) && (
        <div role="alert" className="red">
          {issue || error}
        </div>
      )}
      <div className="actions">
        {fromRun && runs.length > 0 && <span className="muted fill">已选 {runs.length} 条</span>}
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={fromRun ? !runs.length || !!issue : !chosen} onClick={add}>
          确认添加
        </button>
      </div>
    </TaskPanel>
  )
}
