import { availableTools, finishTool, requestTool, type ToolRequest } from '../mcp/session'
import { interruptReceipts, resumeContext } from './checkpoints'
import { validateSettings } from './profiles'
import { CredentialError, credentialRequest } from './credentials'
import type { ScopedRequest } from './corpus'
import { applyEvent, type Event } from './taskEvents'
import { drawDiagram } from '../plots/drawing'
import type { Diagram } from '../plots/diagram'
import { currentLocation, navigate, remember } from '../workspace/shared'
import { streamingReply } from '../workspace/edits'
import { saveRunChoices } from './runEvidence'
import { saveReplyTarget } from '../submission/replyOrigin'
import { memoryContext, memoryRevision } from './memories'
import { memoryModule, moduleOnly } from './memoryScope'
import { eligibleMessages, conversationPlan, contextWindow } from './conversation'
import { materialAnchors, materialIssue, sourceScope, webScope } from './shared'
import { keepStudy } from './studyScope'
import { availableForComparison } from '../library/matrixRequest'
import { Channel, invoke } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'
import { useLatest } from '../../shared/useLatest'
import { agentReads, type ReadEvent } from './agentReads'
import type { Material } from './materialScope'
import type { PaperLocation } from './paperLocations'
import type { ProjectAccess } from './useAgentWorkspace'
import type { ChatImage } from './useImagePaste'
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
  resume?: Message
  // Keep the user's full selection local even when the transport uses only
  // PDF locators or the native experiment inspector instead of M slots.
  selection?: {
    items: Material[]
    materials: Material[]
    locations: PaperLocation[]
    order?: number[]
    grant?: ScopedRequest
    authorize: 'temporary' | ((signal: AbortSignal, count: number) => Promise<boolean>)
  }
  replyOrigin?: import('../../shared/model').AssistantMaterial['replyOrigin']
  webSources: Message['web'][]
  submissionTarget?: import('../../shared/model').SubmissionTarget
  question: string
  prompt: string
  images?: ChatImage[]
  access?: ProjectAccess
  standalone?: boolean
  requireReads?: boolean
  source?: Source
  selectedRuns: Parameters<typeof saveRunChoices>[0]
  anchors: (Source | undefined)[]
  passage?: PassageEdit
  study?: Message['study']
  readerTaskId?: string
  file?: { paper: number; start: number; count: number }
  authorizeFile?: (signal: AbortSignal) => Promise<boolean>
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
  const pending = useRef<{ id: string; stopping: boolean; controller: AbortController } | undefined>(
    undefined,
  )
  const [progress, setProgress] = useState('')
  const live = useLatest(project)
  const [draft, preview] = useState<{
    id: string
    part?: number
    interval?: number
    diagram: Diagram
    before?: Diagram
    background?: boolean
  }>()
  const owner = draft && project.messages.find((m) => m.id === draft.id && m.sessionId === project.sessionId)
  const proposal = owner?.visuals?.find((v) => v.kind === 'diagram')
  const drawingPreview =
    owner && !owner.error && (owner.busy || (proposal && !proposal.savedId)) ? draft : undefined
  const announced = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!drawingPreview || owner?.busy || announced.current === drawingPreview.id) return
    announced.current = drawingPreview.id
    if (drawingPreview.background || project.view !== 'plots') notify('草图已完成，可在 Vell 对话中查看。')
  }, [drawingPreview, owner?.busy, project.view, notify])
  function backgroundDrawing(background: boolean) {
    if (!drawingPreview) return
    preview((d) => d && { ...d, background, before: d.diagram })
    if (!background && project.view !== 'plots') {
      edit((p) => {
        const from = currentLocation(p)
        if (navigate(p, { tab: 'plots' })) remember(p, from)
      })
    }
  }
  const ready = !!settings.baseUrl && !!settings.model && !validateSettings(settings, [apiKey])
  const running = project.messages.find((m) => m.busy)
  const stop = async () => {
    const task = pending.current
    if (!task || task.stopping) return
    task.stopping = true
    preview(undefined)
    task.controller.abort()
    finishTool(task.id)
    try {
      await invoke('stop_assistant', { taskId: task.id })
    } catch {
      task.stopping = false
      notify('未能停止任务，请重试')
    }
  }

  const cancel = useLatest(stop)
  useEffect(() => {
    const end = () => void cancel.current()
    window.addEventListener('vell-cover', end)
    return () => {
      window.removeEventListener('vell-cover', end)
      end()
    }
  }, [cancel, project.id, project.sessionId])

  async function run({
    resume,
    selection,
    question,
    prompt,
    images = [],
    access,
    standalone,
    requireReads,
    source,
    anchors: selectedSources,
    selectedRuns,
    webSources,
    submissionTarget,
    replyOrigin,
    passage,
    study,
    readerTaskId,
    file,
    authorizeFile,
    isolated,
    matrix,
  }: Submission) {
    if (!ready || pending.current || running || settings.tools === false) return
    const { items = [], materials = [], locations = [], order: materialOrder, grant } = selection ?? {}
    const materialLabels = selection?.authorize === 'temporary' ? [] : items.map((item) => item.label)
    const selectedCount = items.filter((item) => !item.image).length
    function selectionIssue() {
      const current = live.current
      if (current.id !== project.id || current.sessionId !== project.sessionId)
        return '项目或会话已切换，请重新选择资料。'
      if (locations.some(({ source }) => source && !current.papers.some((paper) => paper.id === source.paperId)))
        return '项目文献已移除，请重新选择资料。'
      if (matrix && items.some((item) => !item.source || !availableForComparison(current, item.source.paperId)))
        return '文献已移除或退出对比，请重新选择资料。'
      return materialIssue(current, items)
    }
    const id = readerTaskId ?? uid()
    const session = project.sessionId
    let authorizedFile = false
    const canReadFile = () =>
      authorizedFile &&
      pending.current === task &&
      !task.controller.signal.aborted &&
      !document.documentElement.dataset.vellLocked &&
      live.current.id === project.id &&
      live.current.sessionId === session &&
      live.current.papers.some((paper) => paper.id === study?.paperId)
    const totalItems = locations.length + materials.length
    const total = study?.count || grant?.corpus?.pages.length || totalItems
    const order = !study && !grant?.corpus && materialOrder?.length === totalItems ? materialOrder : undefined
    const visualTools = !matrix && !readerTaskId && !requireReads
    const actionTools = !!access && !isolated && !matrix && !grant && !totalItems
    const d = currentDraft(project)
    const target = d.blocks.find((b) => b.id === d.cursor?.blockId) ?? d.blocks.at(-1)!
    const task = { id, stopping: false, controller: new AbortController() }
    const inherited =
      !!access?.history.size &&
      eligibleMessages(project, access.history).some((m) => access.history.has(m.id))
    pending.current = task
    preview(undefined)
    if (items.some((item) => item.captureOrigin === 'external')) {
      const revoke = () => void stop()
      window.addEventListener('vell-revoke-selection', revoke, { once: true, signal: task.controller.signal })
    }
    const reply = replyOrigin && saveReplyTarget(replyOrigin)
    const choices = saveRunChoices(selectedRuns)
    // A local link back to an experiment or a web capture is not an attribution
    // to the single PDF attached alongside it.
    const anchors =
      selectedRuns.length || (locations.length && selectedSources.length && !matrix)
        ? [...selectedSources, undefined]
        : selectedSources
    // A selection grants access, not attribution. Text is sent only when the
    // corresponding read has succeeded. Images are part of the initial request.
    const deferSource = materials.some((item) => !item.memoryId) || (matrix && locations.length > 0)
    const webAttribution = webScope(webSources, !!locations.length || anchors.some(Boolean) || !!selectedRuns.length)
    edit((p) => {
      if (!readerTaskId && !standalone) {
        delete p.assistantDraft
        delete p.assistantDraftOnly
      }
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
        coverage: total ? { total, pages: [], order } : undefined,
        materialLabels: materialLabels.length ? materialLabels : undefined,
        excludeFromHistory: !!resume || isolated || inherited || materialLabels.length > 0 || undefined,
        answer: '',
        busy: true,
        ...(deferSource ? {} : { ...webAttribution, ...sourceScope(anchors) }),
      })
    })
    const change = (fn: (message: Message) => void) => {
      if (pending.current !== task) return
      edit(streamingReply(session, id, fn))
    }
    const read = agentReads({
      actionTools,
      project,
      currentProject: () => live.current,
      access,
      study,
      canReadFile,
      materials,
      validSelection: () =>
        pending.current === task &&
        !task.controller.signal.aborted &&
        !document.documentElement.dataset.vellLocked &&
        !selectionIssue(),
      locations,
      anchors,
      matrix,
      change,
      stop,
      signal: task.controller.signal,
      progress: setProgress,
    })
    const channel = new Channel<
      | Event
      | ToolRequest
      | ReadEvent
      | (Pick<ToolRequest, 'id' | 'sessionId' | 'projectId' | 'taskId'> & { type: 'mcp_result'; ok: boolean })
    >()
    let external: { id: string; start: number; tool: string } | undefined
    let finish!: () => void
    const terminal = new Promise<void>((resolve) => {
      finish = resolve
    })
    let received = false
    let inspected = !grant?.corpus
    let drawingPart = 0
    let arrived = performance.now()
    const lineIds: string[] = []
    let before: Diagram | undefined
    channel.onmessage = (e) => {
      if (received || e.taskId !== id || e.projectId !== project.id || e.sessionId !== session) return
      if (e.type === 'workspace_call' || e.type === 'workspace_result') {
        if (pending.current === task && !task.stopping) void read.process(e)
        return
      }
      if (e.type === 'mcp_result') {
        const entry = external
        if (!entry || e.id !== entry.id) return
        external = undefined
        change((m) => {
          ;(m.toolDetails ??= []).push({
            index: m.tools?.length ?? 0,
            name: entry.tool,
            ms: Math.round(performance.now() - entry.start),
            status: e.ok ? 'complete' : 'failed',
          })
          ;(m.tools ??= []).push(e.ok ? '调用 MCP 工具' : 'MCP 工具未完成')
        })
        return
      }
      if (e.type === 'mcp_approval') {
        external = { id: e.id, start: performance.now(), tool: e.tool.slice(0, 100) }
        change((m) => {
          m.excludeFromHistory = true
        })
        read.isolate()
        if (pending.current === task && !task.stopping) requestTool(e)
        return
      }
      if (e.type === 'tool' && e.name === 'inspect_selected_runs') inspected = true
      // Incomplete model plans belong to the active request only. Never
      // serialize them into the conversation or offer a partial save.
      if (e.type === 'tool' && e.name === 'propose_drawing' && visualTools) {
        const part = e.drawingPart
        if (part !== undefined && (part !== drawingPart + 1 || part >= 8)) return
        if (!task.stopping && pending.current === task) {
          try {
            // The provider can take several more seconds to compose the final
            // answer. Keep the full picture on screen until it is ready.
            const diagram = drawDiagram(e.visual, new Map(), undefined, lineIds)
            if (!before && images.length && project.view !== 'plots') {
              // Show the first batch in the workspace, but don't pull someone back
              // if they have moved to a different tab while the model was thinking.
              edit((p) => {
                if (p.view !== project.view || p.sessionId !== session) return
                const from = currentLocation(p)
                if (navigate(p, { tab: 'plots' })) remember(p, from)
              })
            }
            drawingPart = part ?? 0
            const now = performance.now()
            const frame = { id, part, diagram, before, interval: part ? now - arrived : undefined }
            preview((d) => ({ ...frame, background: d?.id === id && d.background }))
            arrived = now
            before = diagram
          } catch {
            // applyEvent reports an invalid final proposal to the user.
            if (part === undefined) preview(undefined)
          }
        }
        if (part !== undefined) return
      }
      const last = ['done', 'error', 'cancelled'].includes(e.type)
      if (!task.stopping || e.type === 'usage')
        change((m) =>
          applyEvent(m, e, { source, anchors, passage, draftId: d.id, target, grant, visualTools }),
        )
      if (last) {
        received = true
        finish()
      }
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let scope = access
    let usedMemory = false
    let scopedMemory = false
    let matrixRetry: Source[] | undefined
    try {
      if (
        selection && selection.authorize !== 'temporary' && selectedCount &&
        !(await selection.authorize(task.controller.signal, selectedCount))
      ) {
        change((m) => {
          m.error = '未授权查阅本次资料，任务已取消。'
        })
        return
      }
      if (file) {
        authorizedFile = !!(await authorizeFile?.(task.controller.signal))
        if (!canReadFile()) {
          change((m) => {
            m.error = '研读已取消'
          })
          return
        }
      }
      const credentials = await credentialRequest(settings, apiKey)
      const recall =
        actionTools &&
        !standalone &&
        !requireReads &&
        !file &&
        !readerTaskId &&
        !images.length &&
        !project.assistantDraftOnly
          ? memoryContext(project, question, prompt, contextWindow(settings))
          : undefined
      // Project-derived answers can be sent before the first tool call on a follow-up.
      if ((inherited || resume || recall?.selected.length) && !(await read.authorize())) {
        if (resume) {
          change((m) => {
            m.error = '未授权恢复任务，未执行操作。'
          })
          return
        }
        scope = undefined
        change((m) => {
          m.excludeFromHistory = isolated || !!materialLabels.length || undefined
        })
      }
      if (resume) {
        // Progress receipts omit private reads. Permission to resume a task
        // does not authorize its original question for later turns.
        read.isolate()
        prompt += '\n\n' + resumeContext(project, resume)
        change((m) => {
          m.receipts = structuredClone(resume.receipts)
        })
      }
      if (task.stopping || task.controller.signal.aborted) return
      const stale = selectionIssue()
      if (stale) {
        change((m) => {
          m.error = stale
        })
        return
      }
      if (scope && inherited && !scope.historyCurrent(live.current)) {
        change((m) => {
          m.error = '历史问答引用的项目资料已变化，请重新提交问题。'
        })
        return
      }
      if (scope && (inherited || recall) && memoryRevision(project) !== memoryRevision(live.current)) {
        change((m) => {
          m.error = '项目记忆已更改，请重新提交问题。'
        })
        return
      }
      scopedMemory = !!recall?.selected.some(moduleOnly)
      if (
        scope &&
        (inherited || recall?.selected.length || recall?.conflicts || scope.scopedHistory) &&
        memoryModule(project.view) !== memoryModule(live.current.view)
      ) {
        change((m) => {
          m.error = '当前模块已切换，请重新提交问题。'
        })
        return
      }
      if (scope && recall) {
        prompt += recall.suffix
        usedMemory = !!recall.selected.length
      }
      const imageTokens = images.reduce((sum, item) => sum + item.imageTokens, 0)
      const plan = conversationPlan(project, settings, scope?.history, prompt, isolated, imageTokens)
      change((m) => {
        m.context = plan.stats
        if (scope && recall) {
          if (usedMemory) {
            m.memoryRefs = recall.selected.map(({ id, updated }) => ({ id, updated }))
            m.excludeFromHistory = true
          }
          if (recall.skipped) m.skippedMemories = recall.skipped
          if (recall.conflicts) m.conflictingMemories = recall.conflicts
        }
      })
      // Keep the approved selection separate from evidence acknowledged by the model.
      if (matrix && deferSource) matrixRetry = items.flatMap((item) => item.source ?? [])
      await invoke('start_assistant', {
        request: {
          v: 1,
          type: 'start',
          baseUrl: settings.baseUrl,
          provider: settings.provider,
          model: settings.model,
          offline: settings.offline,
          tools: true,
          ...(visualTools ? { visualTools: true } : {}),
          ...(scope && actionTools ? { actionTools: true } : {}),
          ...(scope ? { workspace: { folderToken: scope.folder?.token, focus: scope.focus } } : {}),
          ...(file ? { workspace: { study: file } } : {}),
          ...(materials.length ? { materialCount: materials.length } : {}),
          ...(locations.length ? { locationCount: locations.length } : {}),
          ...((matrix && !grant) || readerTaskId || (requireReads && !standalone) ? { readOnly: true } : {}),
          ...(!isolated && !grant && !matrix && !totalItems && availableTools(settings.offline)
            ? { mcpEnabled: true, tools: true }
            : {}),
          corpus: grant?.corpus,
          matrix: grant?.matrix,
          ...credentials,
          prompt,
          ...(images.length ? { images: images.map((item) => item.image) } : {}),
          projectId: project.id,
          sessionId: session,
          taskId: id,
          attempt: 1,
          ...plan.request,
          contextWindow: contextWindow(settings),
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
        m.error =
          e instanceof CredentialError ? e.message : typeof e === 'string' ? e : '连接中断，请检查模型设置'
      })
    } finally {
      const cancelled = task.controller.signal.aborted
      task.controller.abort()
      setProgress('')
      // A finished draft stays on the canvas for review. Only the explicit
      // save action can create a project plot.
      if (!received || cancelled || task.stopping || drawingPart) preview(undefined)
      if (read.remember(inherited || usedMemory) && !cancelled && !task.stopping)
        scope?.remember(id, scopedMemory, read.historyRecords())
      finishTool(id)
      clearTimeout(timer)
      const [replyTarget, runChoices] = await Promise.all([reply, choices])
      const finalize = (m: Message) => {
        interruptReceipts(m)
        m.busy = false
        if (replyTarget) m.replyTarget = replyTarget
        if (drawingPart && !m.error) m.error = '绘图未完成，尚未收到最后一批组件。'
        if (cancelled || task.stopping) m.error = '任务已停止'
        if (study && !m.error && (!received || !read.complete()))
          m.error = '模型未读完指定原文，无法保留为研读记录。'
        if (requireReads && !m.error && (!received || !read.complete())) {
          m.error = '任务未读完指定资料，结果未核实。'
          delete m.proposal
          delete m.runChoices
        }
        if (readerTaskId && !m.answer.trim() && !m.error) m.error = '没有收到研读结果'
        if (m.error && m.usage) m.usage.partial = true
        if (!m.answer && !m.proposal && !m.visuals?.length && !m.error) m.error = '没有收到模型回复'
        if (m.error) {
          if (matrixRetry && !selectionIssue()) m.matrixRetry = matrixRetry
          return
        }
        const completed = read.readMaterials()
        const allRead = !deferSource || read.evidenceComplete()
        if (inspected && runChoices) {
          const allowed = allRead ? runChoices : runChoices.filter((r) => completed.some((x) => x.runId === r.id))
          if (allowed.length) m.runChoices = allowed
        }
        if (deferSource && (allRead || (!matrix && completed.length))) {
          // read_location has already attached the pages actually read.
          // If some items were skipped, only offer completed ones as choices.
          const pages = m.source ? [m.source] : (m.materialSources ?? [])
          const selected = allRead ? anchors : [undefined, ...materialAnchors(project, completed)]
          const web = allRead ? webAttribution : webScope(completed.map((item) => item.web), true)
          Object.assign(m, web, sourceScope([...selected, ...pages]))
          if (m.proposal) m.proposal.source = m.source
        }
      }
      if (readerTaskId && pending.current === task) {
        // Publish the completed message and its paper record in one edit.
        edit((p) => {
          const m = p.messages.find((row) => row.id === id && row.sessionId === session)
          if (p.sessionId !== session || !m?.busy) return
          finalize(m)
          if (!m.error && !p.papers.some((paper) => paper.id === study?.paperId))
            m.error = '原文献已移除，未保存研读。'
          if (!m.error) {
            try {
              keepStudy(p, id)
            } catch (error) {
              m.error = error instanceof Error ? error.message : '无法保存研读。'
            }
          }
        })
      } else change(finalize)
      if (pending.current === task) pending.current = undefined
    }
  }
  return {
    run,
    running,
    stop,
    ready,
    progress,
    drawingPreview,
    backgroundDrawing,
    dismissDrawing: () => preview(undefined),
  }
}
