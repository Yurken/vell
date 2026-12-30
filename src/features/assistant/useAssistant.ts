import { resumable } from './checkpoints'
import { eligibleScope, scopedRequest } from './corpus'
import { availableForComparison, matrixScope } from '../library/matrixRequest'
import { useQuestionTransfer } from './useQuestionTransfer'
import { isTauri } from '@tauri-apps/api/core'
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { uid, type EditProject, type Prepare, type Message, type Project } from '../../shared/model'
import { activeMaterials, compose, materialIssue, materialAnchors, type Material } from './shared'
import { additionalSearchItems, requestOnly } from './materialScope'
import { useSelectionRevocation } from '../../shared/useSelectionRevocation'
import { runSelection } from './runEvidence'
import { studyRequest } from './studyScope'
import { modelDestination } from './profiles'
import { useTask } from './useTask'
import { chatPrompt, type ChatImage } from './useImagePaste'
import { locatePapers } from './paperLocations'
import { useAgentWorkspace, type AssistantPreferences } from './useAgentWorkspace'
import { panelTabs, type Mode } from './panelTabs'

type Selection = {
  session: string
  items: Material[]
  query?: 'matrix' | 'corpus'
}

export function useAssistant(
  project: Project,
  edit: EditProject,
  preferences: AssistantPreferences,
  apiKey: string,
  config: () => void,
  notify: (s: string) => void,
) {
  const { settings } = preferences
  // Focus when the handoff commits. A deferred frame can steal the next edit from the manuscript.
  const [focusRequest, focusInput] = useReducer((n: number) => n + 1, 0)
  const questionInput = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    if (focusRequest && !document.documentElement.dataset.vellLocked) {
      questionInput.current?.focus({ preventScroll: true })
    }
  }, [focusRequest])
  const session = project.sessionId
  const prompt = project.assistantDraft ?? ''
  const [readerTaskId, setReaderTaskId] = useState<string>()
  const [selection, setSelection] = useState<Selection>()
  useLayoutEffect(() => {
    function clearImages() {
      setSelection((current) => {
        if (!current?.items.some((item) => item.image)) return current
        const items = current.items.filter((item) => !item.image)
        return items.length ? { ...current, items } : undefined
      })
    }
    window.addEventListener('vell-cover', clearImages)
    return () => window.removeEventListener('vell-cover', clearImages)
  }, [])
  useSelectionRevocation(() => {
    setSelection((current) => {
      if (!current?.items.some((m) => m.captureOrigin === 'external')) return current
      const items = current.items.filter((m) => m.captureOrigin !== 'external')
      return items.length ? { items, session: current.session } : undefined
    })
  })
  const [archive, setArchive] = useState<string>()
  const [selectedMode, setMode] = useState<Mode>('assist')
  const tabs = panelTabs(project.view)
  const mode = tabs.includes(selectedMode) ? selectedMode : 'assist'
  useEffect(() => {
    if (selectedMode !== mode) setMode(mode)
  }, [selectedMode, mode])
  const { run, running, stop, ready, progress, drawingPreview, backgroundDrawing, dismissDrawing } = useTask(
    project,
    edit,
    settings,
    apiKey,
    notify,
  )

  useEffect(() => {
    if (selection && selection.session !== session) {
      setSelection(undefined)
      notify('会话已切换，请重新选择本次资料')
    }
  }, [selection, session, notify])

  // Only the question survives a project change or restart. Permissions are per request.
  const materials = selection?.session === session ? activeMaterials(project, selection.items) : []
  const images = materials.filter((item): item is Material & ChatImage => !!item.image)
  const question = chatPrompt(prompt, images)
  const isolated = requestOnly(project, materials)
  const agent = useAgentWorkspace(project, preferences, isolated, notify)
  const hasComparison = materials.some((item) => item.matrix)
  const matrix = hasComparison && matrixScope(prompt, materials, false)
  function setMaterials(items: Material[]) {
    const unchanged =
      materials.length === items.length && items.every((item, i) => item.id === materials[i].id)
    setSelection(
      items.length ? { session, items, query: unchanged ? selection?.query : undefined } : undefined,
    )
  }
  const questions = useQuestionTransfer(
    project,
    edit,
    materials.length > 0,
    () => {
      setMode('assist')
      setArchive(undefined)
      setMaterials([])
      focusInput()
    },
    notify,
  )
  function removeConversation(id?: string) {
    if (running) return
    const all = id === undefined
    if (id === archive || all) setArchive(undefined)
    if (all || id === session) {
      setMaterials([])
    }
    edit((p) => {
      if (p.messages.some((m) => m.busy)) return
      p.messages = all ? [] : p.messages.filter((m) => (m.sessionId ?? 'legacy') !== id)
      if (all || id === p.sessionId) p.sessionId = uid()
    })
  }

  function newConversation() {
    if (running) return
    setArchive(undefined)
    setMaterials([])
    edit((p) => {
      p.sessionId = uid()
    })
    if (prompt.trim()) notify('已保留任务草稿，请重新选择资料')
    focusInput()
  }

  // Project PDF pages always stay behind a live file grant. The optional
  // native inspector is for structured experiment records only.
  const canQuery =
    settings.tools !== false &&
    !matrix &&
    materials.every((m) => !!m.originRunId) &&
    eligibleScope(materials, false, false)
  const modeForSelection = matrix ? 'matrix' : 'corpus'
  const onDemand = canQuery && selection?.query === modeForSelection
  function setOnDemand(enabled: boolean) {
    if (!canQuery || !selection) return
    setSelection({ ...selection, query: enabled ? modeForSelection : undefined })
  }
  const studyRunner = {
    destination: ready ? modelDestination(settings) : '',
    configure: config,
    stop,
    blocked: !!running || !!questions.transfer.pending,
    issue: !ready ? '尚未连接模型' : settings.tools === false ? '研读需要启用模型工具' : '',
    latest: readerTaskId
      ? project.messages.find((m) => m.id === readerTaskId && m.sessionId === session)
      : undefined,
    start(target: Parameters<typeof studyRequest>[1]) {
      if (!isTauri()) throw Error('请在 Vell 桌面端连接模型。')
      if (!ready || settings.tools === false) throw Error('请先连接模型并启用模型工具。')
      if (running || questions.transfer.pending) throw Error('请先结束当前任务。')
      if (document.documentElement.dataset.vellLocked) throw Error('请先解锁工作区。')
      const request = studyRequest(project, target)
      const fileLabel = project.papers[request.file.paper - 1].title + ' · ' + request.question
      const id = uid()
      setReaderTaskId(id)
      void run({
        ...request,
        readerTaskId: id,
        authorizeFile: (signal) => agent.authorizeFile(signal, fileLabel),
      })
      return id
    },
  }
  // A command from another module is a complete task. It has its own scope,
  // and can run while an unrelated draft and attachments stay in the editor.
  const prepare: Prepare = (input) => {
    if (running || questions.transfer.pending) return notify('请先结束当前任务。')
    if (document.documentElement.dataset.vellLocked) return
    if (input.attachReferences) {
      const added = additionalSearchItems(project.id, materials, input.materials)
      if (!added) return notify('当前任务无法合并这些资料。')
      const items = [...added.keep, ...added.incoming.map((item) => ({ ...item, id: uid(), oneTurn: true }))]
      const issue = materialIssue(project, items)
      if (issue) return notify(issue)
      setMaterials(items)
      setMode('assist')
      setArchive(undefined)
      input.onAccepted?.()
      focusInput()
      return
    }
    if (!ready || settings.tools === false) {
      notify(settings.tools === false ? '需要允许模型使用工具才能执行此任务。' : '请先连接模型。')
      return config()
    }
    if (!isTauri()) return notify('请在 Vell 桌面端执行任务。')
    const selected = input.materials
      .filter((m) => m.text.trim())
      .map((m) => ({ ...m, id: uid(), oneTurn: true }))
    const task = input.prompt.trim()
    if (!selected.length || !task) return notify('没有可用的任务或资料。')
    const comparison = matrixScope(task, selected, false)
    if (
      selected.some(
        (item) =>
          item.matrix &&
          (!comparison || !item.source || !availableForComparison(project, item.source.paperId)),
      )
    )
      return notify('对比范围已变化，请重新选择。')
    const issue = materialIssue(project, selected)
    if (issue) return notify(issue)
    const selectedRuns = runSelection(project, selected)
    if (!selectedRuns) return notify('实验记录已变化，请重新选择。')
    const { direct, locations } = locatePapers(project, selected)
    const prompt = compose(task, direct, locations)
    if (prompt.length > 64000 || locations.length > 256 || direct.length > 256)
      return notify('任务范围过大，请减少资料数量。')
    setMode('assist')
    setArchive(undefined)
    input.onAccepted?.()
    void run({
      question: task,
      prompt,
      materials: direct,
      locations,
      standalone: true,
      requireReads: true,
      authorizeSelection: (signal) => agent.authorizeSelection(signal, selected.length),
      isolated: true,
      matrix: comparison,
      materialLabels: selected.map((item) => item.label),
      selectedRuns,
      anchors: materialAnchors(project, comparison ? selected : direct),
      webSources: selected.map((item) => item.web),
      submissionTarget: selected.find((item) => item.submissionTarget)?.submissionTarget,
      replyOrigin: selected.find((item) => item.replyOrigin)?.replyOrigin,
      passage: selected.find((item) => item.passage)?.passage,
    })
  }

  function retry(message: Message) {
    if (!resumable(project, message)) return questions.retry(message)
    if (running || questions.transfer.pending) return notify('请先结束当前任务。')
    if (!ready || settings.tools === false) return config()
    if (!isTauri()) return notify('请在 Vell 桌面端执行任务。')
    if (!agent.access || agent.busy) return notify('继续此任务需要允许 Vell 使用项目工具。')
    setMode('assist')
    setArchive(undefined)
    void run({
      resume: message,
      question: message.question,
      prompt: message.question,
      standalone: true,
      isolated: false,
      access: agent.access,
      selectedRuns: [],
      webSources: [],
      anchors: [],
      materialLabels: [],
    })
  }

  function send(instruction?: string) {
    const question = chatPrompt(instruction ?? prompt, images)
    if (!question || running || archive || questions.transfer.pending) return
    if (!isTauri()) return notify('请在 Vell 桌面端连接模型')
    if (!ready || settings.tools === false) {
      if (settings.tools === false) notify('请先启用 Vell 工具。')
      return config()
    }
    if (agent.access && agent.busy) return notify('正在关联项目文件夹，请稍后再试。')
    if (hasComparison && !matrix) return notify('对比范围已变化，请重新选择文献。')
    if (
      materials.some(
        (item) => item.matrix && (!item.source || !availableForComparison(project, item.source.paperId)),
      )
    )
      return notify('文献已移除或退出对比，请重新选择资料')
    const issue = materialIssue(project, materials)
    if (issue) return notify(issue)
    const selectedRuns = runSelection(project, materials)
    if (!selectedRuns) return notify('实验记录已变化，请移除相关资料或重新选择。')
    const grant = onDemand && canQuery ? scopedRequest(materials, matrix) : undefined
    if (onDemand && !grant) return notify('一次最多查阅 24 条实验，请缩小范围。')
    const { direct, locations } = locatePapers(project, grant?.corpus ? [] : materials)
    const references = direct.filter((item) => !item.image)
    if (locations.length > 256 || references.length > 256) return notify('任务范围过大，请减少页数或资料。')
    const fullPrompt = compose(question, direct, locations, settings.tools)
    if (fullPrompt.length > 64000) return notify('问题与所选材料超过 64,000 字符，请缩小范围')
    const materialLabels = materials.map((item) => item.label)
    setMaterials([])
    return run({
      question,
      isolated: isolated || !!grant,
      grant,
      matrix,
      prompt: fullPrompt,
      materials: references,
      authorizeSelection:
        references.length || locations.length
          ? (signal) => agent.authorizeSelection(signal, references.length + locations.length)
          : undefined,
      images,
      access: agent.access,
      locations,
      materialLabels,
      webSources: materials.map((item) => item.web),
      submissionTarget: materials.find((item) => item.submissionTarget)?.submissionTarget,
      replyOrigin: materials.find((item) => item.replyOrigin)?.replyOrigin,
      passage: materials.find((item) => item.passage)?.passage,
      selectedRuns,
      anchors: grant?.corpus ? [undefined] : materialAnchors(project, matrix ? materials : direct),
    })
  }

  return {
    ...questions,
    retry,
    prepare,
    questionInput,
    focusInput,
    newConversation,
    removeConversation,
    archive,
    setArchive,
    send,
    studyRunner,
    canQuery,
    onDemand,
    setOnDemand,
    agent,
    progress,
    drawingPreview,
    backgroundDrawing,
    dismissDrawing,
    stop,
    ready,
    running,
    prompt,
    question,
    images,
    matrix,
    hasComparison,
    isolated,
    tabs,
    mode,
    setMode,
    materials,
    setMaterials,
  }
}
export type Assistant = ReturnType<typeof useAssistant>
