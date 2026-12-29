import { availableTools, finishTool, requestTool, type ToolRequest } from '../mcp/session'
import { validateSettings } from './profiles'
import { credentialRequest } from './credentials'
import type { ScopedRequest } from './corpus'
import { applyEvent, type Event } from './taskEvents'
import { streamingReply } from '../workspace/edits'
import { saveRunChoices } from './runEvidence'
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

type Submission = {
  grant?: ScopedRequest
  replyOrigin?: import('../../shared/model').AssistantMaterial['replyOrigin']
  webSources: Message['web'][]
  submissionTarget?: import('../../shared/model').SubmissionTarget
  question: string
  prompt: string
  page?: { number: number; title: string; text: string }
  source?: Source
  materialLabels: string[]
  selectedRuns: Parameters<typeof saveRunChoices>[0]
  anchors: (Source | undefined)[]
  passage?: PassageEdit
  study?: Message['study']
  isolated: boolean
  matrix?: boolean
}

export function useTask(
  project: Project,
  edit: EditProject,
  settings: Workspace['settings'],
  apiKey: string,
  notify: (text: string) => void,
) {
  const pending = useRef<{ id: string; stopping: boolean } | undefined>(undefined)
  const ready = !!settings.baseUrl && !!settings.model && !validateSettings(settings, [apiKey])
  const running = project.messages.find((m) => m.busy)
  const stop = async () => {
    const task = pending.current
    if (!task || task.stopping) return
    task.stopping = true
    finishTool(task.id)
    try {
      await invoke('stop_assistant', { taskId: task.id })
    } catch {
      task.stopping = false
      notify('未能停止任务，请重试')
    }
  }

  async function run({
    grant,
    question,
    prompt,
    page,
    source,
    materialLabels,
    anchors: selectedSources,
    selectedRuns,
    webSources,
    submissionTarget,
    replyOrigin,
    passage,
    study,
    isolated,
    matrix,
  }: Submission) {
    if (!ready || pending.current || running) return
    const id = uid()
    const session = project.sessionId
    const d = currentDraft(project)
    const target = d.blocks.find((b) => b.id === d.cursor?.blockId) ?? d.blocks.at(-1)!
    const task = { id, stopping: false }
    pending.current = task
    const reply = replyOrigin && saveReplyTarget(replyOrigin)
    const choices = saveRunChoices(selectedRuns)
    // A local link back to an experiment or a web capture is not an attribution
    // to the single PDF attached alongside it.
    const anchors = selectedRuns.length ? [...selectedSources, undefined] : selectedSources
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
          isolated || project.assistantHistory === false || materialLabels.length > 0 || undefined,
        answer: '',
        busy: true,
        ...webScope(webSources, !!page || anchors.some(Boolean) || !!selectedRuns.length),
        ...sourceScope(anchors, settings.tools === false ? source : undefined),
      })
    })
    const change = (fn: (message: Message) => void) => {
      if (pending.current !== task) return
      edit(streamingReply(session, id, fn))
    }
    const channel = new Channel<Event | ToolRequest>()
    let finish!: () => void
    const terminal = new Promise<void>((resolve) => {
      finish = resolve
    })
    let received = false
    let inspected = !grant?.corpus
    channel.onmessage = (e) => {
      if (received || e.taskId !== id || e.projectId !== project.id || e.sessionId !== session) return
      if (e.type === 'mcp_approval') {
        if (pending.current === task && !task.stopping) requestTool(e)
        return
      }
      if (e.type === 'tool' && e.name === 'inspect_selected_runs') inspected = true
      const last = ['done', 'error', 'cancelled'].includes(e.type)
      if (!task.stopping || e.type === 'usage')
        change((m) => applyEvent(m, e, { source, anchors, passage, draftId: d.id, target, grant }))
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
          tools: grant ? true : matrix ? false : settings.tools,
          ...(!isolated && !grant && !matrix && settings.tools !== false && availableTools(settings.offline)
            ? { mcpEnabled: true, tools: true }
            : {}),
          corpus: grant?.corpus,
          matrix: grant?.matrix,
          ...credentialRequest(settings, apiKey),
          prompt,
          projectId: project.id,
          sessionId: session,
          taskId: id,
          attempt: 1,
          page: settings.tools === false ? undefined : page,
          history: isolated ? [] : historyFor(project),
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
      finishTool(id)
      clearTimeout(timer)
      const [replyTarget, runChoices] = await Promise.all([reply, choices])
      change((m) => {
        m.busy = false
        if (replyTarget) m.replyTarget = replyTarget
        if (inspected && runChoices && !task.stopping && !m.error) m.runChoices = runChoices
        if (task.stopping) m.error = '任务已停止'
        if (m.error && m.usage) m.usage.partial = true
        if (!m.answer && !m.proposal && !m.error) m.error = '没有收到模型回复'
      })
      if (pending.current === task) pending.current = undefined
    }
  }
  return { run, running, stop, ready }
}
