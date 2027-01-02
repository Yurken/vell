import { useEffect, useState } from 'react'
import { type Source, type Workspace } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { useLatest } from '../../shared/useLatest'
import { AnswerMarkdown } from '../assistant/AnswerMarkdown'
import { modelDestination } from '../assistant/profiles'
import { useTemporaryTask } from './useTemporaryTask'
import { languages, translationPrompt, type Excerpt } from './excerpts'

type Props = {
  source: Source
  settings: Workspace['settings']
  apiKey: string
  blocked: boolean
  add: (e: Excerpt) => void
  close: () => void
}

function useTranslation({ source, settings, apiKey, blocked, add }: Props) {
  const [language, choose] = useState(languages[0])
  const task = useTemporaryTask({ settings, apiKey, blocked })
  const save = useLatest(add)
  const { text } = task
  useEffect(() => {
    if (text) save.current({ source, translation: { language, text } })
  }, [source, language, text, save])
  const prompt = translationPrompt(language)
  return {
    ...task,
    language,
    choose,
    issue: task.issue || (prompt.length > 64000 ? '选区过长，请缩小范围。' : ''),
    send: () => {
      if (languages.includes(language))
        task.send('选区翻译', prompt, [{ source, text: source.quote, label: '选区' }])
    },
  }
}

export function TemporaryTranslation(props: Props) {
  const { source, settings, close } = props
  const { language, choose, send, stop, running, issue, error, text, reply, showEndpoint } =
    useTranslation(props)
  return (
    <TaskPanel
      title="翻译选区"
      onClose={() => {
        if (running) void stop()
        else close()
      }}
    >
      <div className="row">
        <span className="fill">第 {source.page} 页</span>
        <label className="row">
          译为
          <select
            aria-label="目标语言"
            className="field"
            disabled={!!running || !!text}
            value={language}
            onChange={(e) => choose(e.target.value)}
          >
            {languages.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      </div>
      <blockquote className="quote temp-readable">{source.quote}</blockquote>
      {showEndpoint && !text && !running && (
        <div className="stack temp-scope">
          <strong>{modelDestination(settings)}</strong>
          <span className="hint">Vell 仅可查阅此选区，无法访问其他页面和项目资料。</span>
        </div>
      )}
      {reply?.answer && !error && (
        <div className="scroller temp-result temp-readable">
          <AnswerMarkdown text={reply.answer} />
        </div>
      )}
      {(issue || error) && (
        <span role="alert" className="muted">
          {issue || error}
        </span>
      )}
      <div className="actions">
        {running ? (
          <>
            <span role="status" className="fill muted">
              翻译中…
            </span>
            <button className="btn" onClick={() => void stop()}>
              停止翻译
            </button>
          </>
        ) : text ? (
          <>
            <span role="status" className="fill muted">
              译文已加入临时摘录
            </span>
            <button className="btn primary" onClick={close}>
              完成
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={close}>
              取消
            </button>
            {issue ? (
              <button
                className="btn primary"
                onClick={() => {
                  props.add({ source })
                  close()
                }}
              >
                摘录原文
              </button>
            ) : (
              <button className="btn primary" onClick={send}>
                {reply ? '重新翻译' : '确认翻译'}
              </button>
            )}
          </>
        )}
      </div>
    </TaskPanel>
  )
}
