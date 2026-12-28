import { useState } from 'react'
import { Cite, Dialog } from '../../shared/ui'
import type { Message, Project, Source } from '../../shared/model'

type Props = { project: Project; message: Message; openSource: (source: Source) => void }
export function AnswerSources({ project, message, openSource }: Props) {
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
  const choices = message.materialSources
  if (!choices?.length) return null
  return (
    <details>
      <summary>可选出处 · {choices.length}</summary>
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
  choices: Source[]
  onClose: () => void
  onChoose: (source?: Source) => void
}

export function SourceChoice({ project, choices, onClose, onChoose }: ChoiceProps) {
  const [selected, setSelected] = useState<number>()
  return (
    <Dialog title="选择出处" onClose={onClose}>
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
          onClick={() => onChoose(selected === undefined ? undefined : choices[selected])}
        >
          确认选择
        </button>
      </div>
    </Dialog>
  )
}
