import { WebCitation } from '../web/WebCitation'
import { lazy, Suspense, useState } from 'react'
import { Cite, TaskPanel } from '../../shared/ui'
import type { Message, Project, Source, WebExcerpt } from '../../shared/model'

const AnswerRuns = lazy(() => import('./AnswerRuns'))
type Props = {
  openRun: (id: string) => void
  project: Project
  message: Message
  openSource: (source: Source) => void
}
export function AnswerSources({ project, message, openSource, openRun }: Props) {
  const [expanded, expand] = useState(false)
  if (message.web) return <WebCitation source={message.web} />
  const source = message.source
  if (source)
    return (
      <>
        <Cite project={project} source={source} onOpen={openSource} />
        {source.quote && (
          <details>
            <summary>查看原句</summary>
            <p className="quote">{source.quote}</p>
          </details>
        )}
      </>
    )
  const choices = message.materialSources ?? []
  const pages = message.webChoices ?? []
  const runs = message.runChoices ?? []
  if (!choices.length && !pages.length && !runs.length) return null
  return (
    <details onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>可选出处 · {choices.length + pages.length + runs.length}</summary>
      {!!runs.length && expanded && (
        <Suspense fallback={null}>
          <AnswerRuns project={project} message={message} openRun={openRun} />
        </Suspense>
      )}
      {pages.map((page) => (
        <WebCitation key={page.id} source={page} />
      ))}
      {choices.map((item, i) => (
        <div key={i}>
          <Cite project={project} source={item} onOpen={openSource} />
          {item.quote && <p className="quote">{item.quote}</p>}
        </div>
      ))}
    </details>
  )
}

type ChoiceProps = {
  project: Project
  pages?: WebExcerpt[]
  choices: Source[]
  onClose: () => void
  onChoose: (source?: Source, web?: WebExcerpt) => void
}

export function SourceChoice({ project, choices, pages = [], onClose, onChoose }: ChoiceProps) {
  const [selected, setSelected] = useState<number>()
  return (
    <TaskPanel title="选择出处" onClose={onClose}>
      <div className="scroller results stack">
        <label className="row">
          <input
            type="radio"
            name="citation"
            checked={selected === undefined}
            onChange={() => setSelected(undefined)}
          />
          不附引用
        </label>
        {pages.map((page, i) => (
          <label key={page.id} className="row">
            <input
              type="radio"
              name="citation"
              checked={selected === choices.length + i}
              onChange={() => setSelected(choices.length + i)}
            />
            <span className="fill scope-label">
              网页 · {page.title}
              <span className="quote citation-quote">{page.quote}</span>
            </span>
          </label>
        ))}
        {choices.map((source, i) => {
          const paper = project.papers.find((item) => item.id === source.paperId)
          return (
            <label key={i} className="row">
              <input
                type="radio"
                name="citation"
                disabled={!paper}
                checked={selected === i}
                onChange={() => setSelected(i)}
              />
              <span className="fill scope-label">
                {paper?.title ?? '缺少文献'} · 第 {source.page} 页
                {source.quote && <span className="quote citation-quote">{source.quote}</span>}
              </span>
            </label>
          )
        })}
      </div>
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button
          className="btn primary"
          onClick={() =>
            onChoose(
              selected === undefined ? undefined : choices[selected],
              selected === undefined ? undefined : pages[selected - choices.length],
            )
          }
        >
          确认选择
        </button>
      </div>
    </TaskPanel>
  )
}
