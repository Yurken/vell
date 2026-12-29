import { useEffect, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { createProject, type EditProject, type Source, type Workspace } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { useLatest } from '../../shared/useLatest'
import { validateSettings } from '../assistant/profiles'
import { localEndpoint } from '../assistant/shared'
import { useTask } from '../assistant/useTask'
import { languages, translationPrompt, type Excerpt } from './excerpts'

type Props = {
  source: Source
  settings: Workspace['settings']
  apiKey: string
  blocked: boolean
  add: (e: Excerpt) => void
  close: () => void
}

// The standard task engine receives a private, in-memory project. Neither
// message events nor usage counters pass through the workspace store.
function useTranslation({ source, settings, apiKey, blocked, add }: Props) {
  const [session, change] = useState(() => ({ ...createProject('临时翻译'), assistantHistory: false }))
  const [language, choose] = useState(languages[0])
  const [error, report] = useState('')
  const edit: EditProject = (apply) =>
    change((current) => {
      const draft = structuredClone(current)
      apply(draft)
      return draft
    })
  const { run, stop, running, ready } = useTask(session, edit, { ...settings, tools: false }, apiKey, report)
  const cancel = useLatest(stop)
  const save = useLatest(add)
  useEffect(
    () => () => {
      void cancel.current()
    },
    [cancel],
  )
  const reply = session.messages.at(-1)
  const text = reply && !reply.busy && !reply.error ? reply.answer.trim() : ''
  useEffect(() => {
    if (text) save.current({ source, translation: { language, text } })
  }, [source, language, text, save])
  const prompt = translationPrompt(source.quote, language)
  const invalid = validateSettings(settings, [apiKey])
  const issue =
    invalid ||
    (!ready
      ? '尚未连接模型。可直接摘录原文。'
      : !isTauri()
        ? '请在桌面端使用翻译。'
        : blocked
          ? '请等待当前任务结束。'
          : prompt.length > 64000
            ? '选区过长，请缩小范围。'
            : '')
  function send() {
    if (issue || running || text || !languages.includes(language)) return
    report('')
    void run({
      question: '选区翻译',
      prompt,
      selectedRuns: [],
      anchors: [],
      webSources: [],
      materialLabels: [],
      hasStudyPages: false,
    })
  }
  return {
    language,
    choose,
    send,
    stop,
    running,
    issue,
    error: error || reply?.error,
    text,
    reply,
    showEndpoint: ready && !invalid,
  }
}

export function TemporaryTranslation(props: Props) {
  const { source, settings, close } = props
  const { language, choose, send, stop, running, issue, error, text, reply, showEndpoint } =
    useTranslation(props)
  return (
    <Dialog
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
          <span>
            {localEndpoint(settings.baseUrl) ? '本机模型' : '远程模型'} · {settings.model} ·{' '}
            {settings.baseUrl}
          </span>
          <span className="muted">仅发送选区和翻译要求，不附带文件、历史对话或项目资料。</span>
        </div>
      )}
      {reply?.answer && !error && <div className="scroller temp-result temp-readable">{reply.answer}</div>}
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
    </Dialog>
  )
}
