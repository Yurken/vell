import { streamingReply } from '../workspace/edits'
import { saveReplyTarget } from '../submission/replyOrigin'
import { historyFor, sourceScope, webScope } from './shared'
import { Channel, invoke } from '@tauri-apps/api/core'
import { useRef } from 'react'
import {
  currentDraft,
  uid,
  type EditProject,
  type Project,
  type Source,
  type Workspace,
  type Message,
  type PassageEdit,
} from '../../shared/model'

type Event = {
  type: 'started' | 'done' | 'tool' | 'cancelled' | 'delta' | 'proposal' | 'usage' | 'error'
  usage?: Message['usage']
  name: string
  text: string
  message: string
  proposalId: string
  seq: number
  taskId: string
  projectId: string
  sessionId: string
}
type Submission = {
  replyOrigin?: import('../../shared/model').AssistantMaterial['replyOrigin']
  webSources: Message['web'][]
  submissionTarget?: import('../../shared/model').SubmissionTarget
  question: string
  prompt: string
  page?: { number: number; title: string; text: string }
  source?: Source
  materialLabels: string[]
  anchors: (Source | undefined)[]
  passage?: PassageEdit
  study?: Message['study']
  hasStudyPages: boolean
  matrix?: boolean
  hasComparison?: boolean
}

export function useTask(
  project: Project,
  edit: EditProject,
  settings: Workspace['settings'],
  apiKey: string,
  notify: (text: string) => void,
) {
  const pending = useRef<{ id: string; stopping: boolean } | undefined>(undefined)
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

  async function run({
    question,
    prompt,
    page,
    source,
    materialLabels,
    anchors,
    webSources,
    submissionTarget,
    replyOrigin,
    passage,
    study,
    hasStudyPages,
    matrix,
    hasComparison,
  }: Submission) {
    if (pending.current || running) return
    const id = uid()
    const session = project.sessionId
    const d = currentDraft(project)
    const target = d.blocks.find((b) => b.id === d.cursor?.blockId) ?? d.blocks.at(-1)!
    const task = { id, stopping: false }
    pending.current = task
    const reply = replyOrigin && saveReplyTarget(replyOrigin)
    edit((p) => {
      delete p.assistantDraft
      delete p.assistantDraftOnly
      p.messages.push({
        id,
        sessionId: session,
        created: Date.now(),
        model: settings.model,
        provider: settings.provider,
        question,
        submissionTarget,
        matrix: matrix || undefined,
        passage,
        study,
        materialLabels: materialLabels.length ? materialLabels : undefined,
        excludeFromHistory:
          project.assistantDraftOnly ||
          project.assistantHistory === false ||
          materialLabels.length > 0 ||
          undefined,
        answer: '',
        busy: true,
        ...webScope(webSources, !!page),
        ...sourceScope(anchors, settings.tools === false ? source : undefined),
      })
    })
    const change = (fn: (message: Message) => void) => {
      if (pending.current !== task) return
      edit(streamingReply(session, id, fn))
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
      if (!task.stopping || e.type === 'usage')
        change((m) => {
          // Each usage event replaces the previous cumulative total, including late stream frames.
          if (e.type === 'usage' && e.usage) m.usage = e.usage
          if (e.type === 'delta') m.answer += e.text
          if (e.type === 'tool') {
            if (e.name === 'read_page' && source) Object.assign(m, sourceScope(anchors, source))
            ;(m.tools ??= []).push(e.name === 'read_page' ? '读取原文' : '提出文稿建议')
          }
          if (e.type === 'proposal')
            m.proposal = {
              id: e.proposalId,
              text: e.text,
              draftId: passage?.draftId ?? d.id,
              status: 'pending',
              target: passage?.blockId ?? target.id,
              baseline: passage?.baseline ?? target.text,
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
          baseUrl: settings.baseUrl,
          provider: settings.provider,
          model: settings.model,
          offline: settings.offline,
          tools: matrix ? false : settings.tools,
          apiKey,
          prompt,
          projectId: project.id,
          sessionId: session,
          taskId: id,
          attempt: 1,
          page: settings.tools === false ? undefined : page,
          history: hasStudyPages || hasComparison ? [] : historyFor(project),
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
      const replyTarget = reply && (await reply)
      change((m) => {
        m.busy = false
        if (replyTarget) m.replyTarget = replyTarget
        if (task.stopping) m.error = '任务已停止'
        if (m.error && m.usage) m.usage.partial = true
        if (!m.answer && !m.proposal && !m.error) m.error = '没有收到模型回复'
      })
      if (pending.current === task) pending.current = undefined
    }
  }
  return { run, running, stop, ready }
}
