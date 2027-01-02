import { useState } from 'react'
import { CancelEdit, TaskPanel } from '../../shared/ui'
import type { Prepare, Workspace } from '../../shared/model'
import { AnswerMarkdown } from '../assistant/AnswerMarkdown'
import { modelDestination } from '../assistant/profiles'
import { useTemporaryTask } from './useTemporaryTask'
import './temporary.css'

type Input = Parameters<Prepare>[0]
type Capture = { workspace: Workspace; prepare: Prepare; temporaryKey?: string; blocked: boolean }

// A first capture can be reviewed without creating a conversation or a project.
// Only return the result to the calling editor. It owns the final save.
export function useCaptureQuestion({ workspace, prepare, temporaryKey, blocked }: Capture) {
  const [draft, setDraft] = useState<Input>()
  const ask: Prepare = (input) => {
    if (temporaryKey === undefined) prepare(input)
    else setDraft(input)
  }
  const question =
    draft && temporaryKey !== undefined
      ? {
          input: draft,
          apiKey: temporaryKey,
          blocked,
          settings: workspace.settings,
          close: () => setDraft(undefined),
        }
      : undefined
  return { ask, question }
}

type Props = {
  input: Input
  apiKey: string
  settings: Workspace['settings']
  blocked: boolean
  append: (value: string) => void
  close: () => void
}

export function TemporaryQuestion({ input, settings, apiKey, blocked, append, close }: Props) {
  const [question, edit] = useState(input.prompt)
  const { running, reply, send, stop, text, error, issue, showEndpoint } = useTemporaryTask({
    settings,
    apiKey,
    blocked,
  })
  const warning = issue || (question.length > 64000 ? '内容超过 64,000 字符，请缩小摘录范围。' : '')
  return (
    <TaskPanel
      title="临时任务"
      onClose={() => {
        if (running) void stop()
        else close()
      }}
      draft={running ? undefined : { question, text }}
      baseline={{ question: input.prompt, text: '' }}
    >
      <textarea
        className="field"
        rows={2}
        aria-label="任务说明"
        data-focus
        value={question}
        disabled={!!running || !!text}
        onChange={(e) => edit(e.target.value)}
      />
      <div className="scroller temp-result">
        {input.materials.map((m, i) => (
          <blockquote key={i} className="quote temp-readable">
            {m.text}
          </blockquote>
        ))}
      </div>
      {showEndpoint && !running && !text && (
        <div className="stack temp-scope">
          <strong>{modelDestination(settings)}</strong>
          <span className="hint">Vell 仅能按需读取以上摘录。结果不会自动写入项目。</span>
        </div>
      )}
      {reply?.answer && !error && (
        <div className="scroller temp-result temp-readable">
          <AnswerMarkdown text={reply.answer} />
        </div>
      )}
      {(warning || error) && <span role="alert">{warning || error}</span>}
      <div className="actions">
        {running ? (
          <>
            <span className="fill muted" role="status">
              正在处理…
            </span>
            <button className="btn" onClick={() => void stop()}>
              停止
            </button>
          </>
        ) : (
          <>
            <CancelEdit />
            {text ? (
              <button
                className="btn primary"
                onClick={() => {
                  append('Vell\n' + text)
                  close()
                }}
              >
                追加到摘录
              </button>
            ) : (
              <button
                className="btn primary"
                disabled={!!warning || !question.trim()}
                onClick={() => send(question.trim(), question.trim(), input.materials)}
              >
                开始执行
              </button>
            )}
          </>
        )}
      </div>
    </TaskPanel>
  )
}
