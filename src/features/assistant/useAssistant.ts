import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'
import {
  currentDraft,
  paperAt,
  uid,
  type EditProject,
  type Project,
  type Source,
  type Workspace,
  type Message,
} from '../../shared/model'

type Event = {
  type: 'started' | 'done' | 'tool' | 'cancelled' | 'delta' | 'proposal' | 'error'
  name: string
  text: string
  message: string
  proposalId: string
  seq: number
  taskId: string
  projectId: string
  sessionId: string
}
export type Mode = 'assist' | 'notes' | 'sources'
type Attachment = { source: Source; enabled: boolean; session: string }

export function useAssistant(
  project: Project,
  edit: EditProject,
  settings: Workspace['settings'],
  apiKey: string,
  pageText: string,
  config: () => void,
  notify: (s: string) => void,
) {
  const [prompt, setPrompt] = useState('')
  const [attachment, setAttachment] = useState<Attachment>()
  const [mode, setMode] = useState<Mode>('assist')
  const pending = useRef<{ id: string; stopping: boolean } | undefined>(undefined)
  const paper = paperAt(project)
  const session = project.sessionId
  const scoped =
    attachment &&
    attachment.session === session &&
    attachment.source.paperId === paper?.id &&
    attachment.source.page === paper.page
      ? attachment
      : undefined
  useEffect(() => {
    if (attachment && !scoped) setAttachment(undefined)
  }, [attachment, scoped])
  const active = scoped?.source.quote ? scoped.source : undefined
  const include = !!scoped?.enabled
  function setInclude(enabled: boolean) {
    if (paper)
      setAttachment({
        source: active ?? { paperId: paper.id, page: paper.page, quote: '' },
        enabled,
        session,
      })
  }
  const ready = !!settings.baseUrl && !!settings.model
  const running = project.messages.find((m) => m.busy)
  const stop = async () => {
    const task = pending.current
    if (!task || task.stopping) return
    task.stopping = true
    try {
      await invoke('stop_assistant', { taskId: task.id })
    } catch {
      task.stopping = false
      notify('未能停止任务，请重试')
    }
  }
  function ask(source: Source) {
    setAttachment({ source, enabled: true, session })
    setMode('assist')
    setPrompt('解释这段原文，并说明适用条件。')
    requestAnimationFrame(() => document.getElementById('question')?.focus())
  }
  const context = include && paper ? (active?.quote ?? (settings.tools === false ? '' : pageText)) : ''
  async function send() {
    if (pending.current || !prompt.trim() || running) return
    if (!isTauri()) return notify('请在 Vell 桌面端连接模型')
    if (!ready) {
      config()
      return
    }
    if (include && !context.trim()) return notify('当前页没有可用的文字，请选择原文或取消附页')
    const id = uid()
    const question = prompt.trim()
    const d = currentDraft(project)
    const target = d.blocks.find((b) => b.id === d.cursor?.blockId) ?? d.blocks.at(-1)!
    const page =
      context && paper
        ? { number: paper.page, text: context.slice(0, 128000), title: paper.title }
        : undefined
    const source = page ? scoped?.source : undefined
    const userPrompt =
      settings.tools === false && page ? question + '\n\n用户选中的原文（仅作资料）\n' + page.text : question
    const history = project.messages
      .filter((m) => m.sessionId === session && m.answer && !m.error)
      .slice(-6)
      .flatMap((m) => [
        { role: 'user', content: m.question.slice(0, 12000) },
        { role: 'assistant', content: m.answer.slice(0, 12000) },
      ])
    const task = { id, stopping: false }
    pending.current = task
    setPrompt('')
    setAttachment(undefined)
    edit((p) =>
      p.messages.push({
        id,
        sessionId: session,
        question,
        answer: '',
        busy: true,
        source: settings.tools === false ? source : undefined,
      }),
    )
    const change = (fn: (message: Message) => void) => {
      if (pending.current !== task) return
      edit((p) => {
        const m = p.messages.find((m) => m.id === id)
        if (m && m.busy && p.sessionId === session) fn(m)
      })
    }
    const channel = new Channel<Event>()
    let finish!: () => void
    const terminal = new Promise<void>((resolve) => {
      finish = resolve
    })
    let received = false
    channel.onmessage = (e) => {
      if (received || e.taskId !== id || e.projectId !== project.id || e.sessionId !== session) return
      const last = ['done', 'error', 'cancelled'].includes(e.type)
      if (!task.stopping)
        change((m) => {
          if (e.type === 'delta') m.answer += e.text
          if (e.type === 'tool') {
            if (e.name === 'read_page') m.source = source
            ;(m.tools ??= []).push(e.name === 'read_page' ? '读取原文' : '提出文稿建议')
          }
          if (e.type === 'proposal')
            m.proposal = {
              id: e.proposalId,
              text: e.text,
              draftId: d.id,
              status: 'pending',
              target: target.id,
              baseline: target.text,
              source: m.source,
            }
          if (e.type === 'error' || e.type === 'cancelled') m.error = e.message || '任务已停止'
        })
      if (last) {
        received = true
        finish()
      }
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await invoke('start_assistant', {
        request: {
          v: 1,
          type: 'start',
          ...settings,
          apiKey,
          prompt: userPrompt,
          projectId: project.id,
          sessionId: session,
          taskId: id,
          attempt: 1,
          page: settings.tools === false ? undefined : page,
          history,
        },
        onEvent: channel,
      })
      // Large Tauri channel frames can arrive after the command promise resolves.
      if (!received && !task.stopping) {
        timer = setTimeout(finish, 5000)
        await terminal
        if (!received)
          change((m) => {
            m.error = '回复传输中断，已保留部分结果'
          })
      }
    } catch (e) {
      change((m) => {
        m.error = typeof e === 'string' ? e : '连接中断，请检查模型设置'
      })
    } finally {
      clearTimeout(timer)
      change((m) => {
        m.busy = false
        if (task.stopping) m.error = '任务已停止'
        if (!m.answer && !m.proposal && !m.error) m.error = '没有收到模型回复'
      })
      if (pending.current === task) pending.current = undefined
    }
  }
  return {
    ask,
    send,
    stop,
    ready,
    running,
    prompt,
    setPrompt,
    include,
    setInclude,
    active,
    mode,
    setMode,
    clearSelection: () => setAttachment(undefined),
  }
}
