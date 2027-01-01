import { useEffect, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { createProject, type AssistantMaterial, type EditProject, type Workspace } from '../../shared/model'
import { useLatest } from '../../shared/useLatest'
import { validateSettings } from '../assistant/profiles'
import { compose } from '../assistant/shared'
import { locatePapers } from '../assistant/paperLocations'
import { useTask } from '../assistant/useTask'

type Options = {
  settings: Workspace['settings']
  apiKey: string
  blocked: boolean
}

// Message events and usage counters stay in a private project until this dialog
// is dismissed. Only an explicit note or excerpt save can cross into a project.
export function useTemporaryTask({ settings, apiKey, blocked }: Options) {
  const [session, change] = useState(() => createProject('临时任务'))
  const [error, report] = useState('')
  const edit: EditProject = (apply) =>
    change((current) => {
      const draft = structuredClone(current)
      apply(draft)
      return draft
    })
  const { run, stop, running, ready } = useTask(session, edit, settings, apiKey, report)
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
    (settings.tools === false
      ? '临时任务需要启用模型工具。'
      : !ready
        ? '尚未连接模型。可直接摘录原文。'
        : !isTauri()
          ? '请在桌面端使用 Vell。'
          : blocked
            ? '请等待当前任务结束。'
            : '')
  function send(question: string, instruction: string, selected: AssistantMaterial[], retry = false) {
    if (issue || running || (text && !retry) || !question.trim() || !instruction.trim()) return
    const items = selected.filter((m) => m.text.trim()).map((m, i) => ({ ...m, id: String(i) }))
    const { locations, direct } = locatePapers(session, items)
    const prompt = compose(instruction, direct, locations)
    if (!items.length || prompt.length > 64000 || items.length > 256) return report('请调整任务范围。')
    report('')
    void run({
      question,
      prompt,
      // The temporary dialog shows the exact content and destination before
      // the user starts this isolated task. It has no access to a project.
      selection: { items, materials: direct, locations, authorize: 'temporary' },
      requireReads: true,
      selectedRuns: [],
      anchors: [],
      webSources: [],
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
