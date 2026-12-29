import { useEffect, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { createProject, type EditProject, type Workspace } from '../../shared/model'
import { useLatest } from '../../shared/useLatest'
import { validateSettings } from '../assistant/profiles'
import { useTask } from '../assistant/useTask'

type Options = {
  settings: Workspace['settings']
  apiKey: string
  blocked: boolean
}

// Message events and usage counters stay in a private project until this dialog
// is dismissed. Only an explicit note or excerpt save can cross into a project.
export function useTemporaryTask({ settings, apiKey, blocked }: Options) {
  const [session, change] = useState(() => ({ ...createProject('临时提问'), assistantHistory: false }))
  const [error, report] = useState('')
  const edit: EditProject = (apply) =>
    change((current) => {
      const draft = structuredClone(current)
      apply(draft)
      return draft
    })
  const { run, stop, running, ready } = useTask(session, edit, { ...settings, tools: false }, apiKey, report)
  const cancel = useLatest(stop)
  useEffect(
    () => () => {
      void cancel.current()
    },
    [cancel],
  )
  const reply = session.messages.at(-1)
  const text = reply && !reply.busy && !reply.error ? reply.answer.trim() : ''
  const invalid = validateSettings(settings, [apiKey])
  const issue =
    invalid ||
    (!ready
      ? '尚未连接模型。可直接摘录原文。'
      : !isTauri()
        ? '请在桌面端使用 Vell。'
        : blocked
          ? '请等待当前任务结束。'
          : '')
  function send(question: string, prompt: string) {
    if (issue || running || text || !question.trim() || !prompt.trim() || prompt.length > 64000) return
    report('')
    void run({
      question,
      prompt,
      selectedRuns: [],
      anchors: [],
      webSources: [],
      materialLabels: [],
      isolated: true,
    })
  }
  return {
    send,
    stop,
    running,
    issue,
    text,
    reply,
    error: error || reply?.error,
    showEndpoint: ready && !invalid,
  }
}
