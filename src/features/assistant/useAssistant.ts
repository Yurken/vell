import { eligibleScope, scopedRequest } from './corpus'
import { availableForComparison, matrixScope } from '../library/matrixRequest'
import { useQuestionTransfer, type Preparation } from './useQuestionTransfer'
import { isTauri } from '@tauri-apps/api/core'
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { paperAt, uid, type EditProject, type Project, type Source } from '../../shared/model'
import { activeMaterials, compose, materialIssue, materialAnchors, type Material } from './shared'
import { requestOnly } from './materialScope'
import { useSelectionRevocation } from '../../shared/useSelectionRevocation'
import { runSelection } from './runEvidence'
import { studyForRequest, studyPreview } from './studyScope'
import { useTask } from './useTask'
import { chatPrompt, type ChatImage } from './useImagePaste'
import { locatePapers } from './paperLocations'
import { useAgentWorkspace, type AssistantPreferences } from './useAgentWorkspace'
import { panelTabs, type Mode } from './panelTabs'

type Selection = {
  session: string
  items: Material[]
  query?: 'matrix' | 'corpus'
  preview?: ReturnType<typeof studyPreview>
}
type Attachment = { source: Source; session: string }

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
  const [resumeId, setResumeId] = useState<string>()
  const [attachment, setAttachment] = useState<Attachment>()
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

  const paper = paperAt(project)
  const scoped =
    attachment?.session === session &&
    attachment.source.paperId === paper?.id &&
    attachment.source.page === paper.page
      ? attachment
      : undefined
  useEffect(() => {
    if (attachment && !scoped) setAttachment(undefined)
    if ((attachment && attachment.session !== session) || (selection && selection.session !== session)) {
      setSelection(undefined)
      notify('对话已切换，请重新选择本次资料')
    }
  }, [attachment, scoped, selection, session, notify])

  // Only the question survives a project change or restart. Permissions are per request.
  const materials = selection?.session === session ? activeMaterials(project, selection.items) : []
  const images = materials.filter((item): item is Material & ChatImage => !!item.image)
  const question = chatPrompt(prompt, images)
  const active = scoped?.source
  const include = !!active
  const isolated = requestOnly(project, materials)
  const agent = useAgentWorkspace(project, preferences, isolated || include || !!materials.length, notify)
  const hasStudyPages = materials.some((item) => !!item.study)
  const hasComparison = materials.some((item) => item.matrix)
  const matrix = hasComparison && matrixScope(prompt, materials, include)
  const study = studyForRequest(project, selection?.preview, prompt, materials, include)
  const context = active?.quote ?? ''
  const pageLabel = paper && active && '选区 · ' + paper.title + ' · 第 ' + paper.page + ' 页'

  function setMaterials(items: Material[]) {
    const unchanged =
      materials.length === items.length && items.every((item, i) => item.id === materials[i].id)
    setSelection(
      items.length
        ? { session, items, preview: selection?.preview, query: unchanged ? selection?.query : undefined }
        : undefined,
    )
  }
  function receive(input: Preparation) {
    setResumeId(input.resumeId)
    setAttachment(input.source ? { source: input.source, session } : undefined)
    const incoming = input.materials
      .filter((item) => item.text.trim())
      .map((item) => ({ ...item, id: uid(), oneTurn: input.isolated }))
    const items = input.keep ? [...input.keep, ...incoming] : incoming
    const preview =
      !input.keep && items.length === input.materials.length ? studyPreview(input.prompt, items) : undefined
    setSelection(items.length ? { session, items, preview } : undefined)
    if (input.reminder) notify(input.reminder)
    focusInput()
  }
  const questions = useQuestionTransfer(
    project,
    edit,
    include,
    materials,
    () => {
      setMode('assist')
      setArchive(undefined)
    },
    receive,
    notify,
  )
  function removeConversation(id?: string) {
    if (running) return
    const all = id === undefined
    if (id === archive || all) setArchive(undefined)
    if (all || id === session) {
      setAttachment(undefined)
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
    setAttachment(undefined)
    setMaterials([])
    edit((p) => {
      p.sessionId = uid()
    })
    if (prompt.trim()) notify('已保留未发出的问题，请重新选择资料')
    focusInput()
  }

  const canQuery = settings.tools !== false && eligibleScope(materials, matrix, include)
  const modeForSelection = matrix ? 'matrix' : 'corpus'
  const onDemand = canQuery && selection?.query === modeForSelection
  function setOnDemand(enabled: boolean) {
    if (!canQuery || !selection) return
    setSelection({ ...selection, query: enabled ? modeForSelection : undefined })
  }
  function send() {
    if (!question || running || archive || questions.transfer.pending) return
    if (!isTauri()) return notify('请在 Vell 桌面端连接模型')
    if (!ready) return config()
    if (agent.access && agent.busy) return notify('正在关联项目文件夹，请稍后再试。')
    if (study && settings.tools === false) return notify('研读需要启用模型工具，才能按位置查阅原文。')
    if (
      materials.some(
        (item) => item.matrix && (!item.source || !availableForComparison(project, item.source.paperId)),
      )
    )
      return notify('文献已移除或退出对比，请重新选择资料')
    if (materials.some((item) => item.study && !project.papers.some((p) => p.id === item.study?.paperId)))
      return notify('研读文献已移除，请恢复文献或移除对应资料')
    if (include && !context.trim()) return notify('选区没有可用的文字，请重新选择或取消选区')
    if (context.length > 128000) return notify('选区超过 128,000 字符，请缩小选区')
    const page = context && paper ? { number: paper.page, text: context, title: paper.title } : undefined
    const issue = materialIssue(project, materials)
    if (issue) return notify(issue)
    const selectedRuns = runSelection(project, materials)
    if (!selectedRuns) return notify('实验记录已变化，请移除相关资料或重新选择。')
    const grant = onDemand && canQuery ? scopedRequest(materials, matrix) : undefined
    if (onDemand && !grant) return notify('请重新选择资料，最多 64 页和 24 条实验。文字过长时请缩小范围。')
    const { direct, locations } = locatePapers(project, grant?.corpus ? [] : materials, page, active)
    if (locations.length > 256) return notify('本次文献位置过多，请减少页数或选区')
    const resume =
      resumeId && !include && !materials.length && !isolated
        ? project.messages.find(
            (m) =>
              m.id === resumeId &&
              m.sessionId === session &&
              m.question.trim() === question &&
              m.error &&
              m.receipts?.length,
          )
        : undefined
    if (resume && !agent.access) return notify('继续此任务需要允许 Vell 使用项目工具。')
    const fullPrompt = compose(question, direct, locations, settings.tools)
    if (fullPrompt.length > 64000) return notify('问题与所选材料超过 64,000 字符，请缩小范围')
    const materialLabels = materials.map((item) => item.label)
    if (page && pageLabel) materialLabels.push(pageLabel)
    setAttachment(undefined)
    setMaterials([])
    setResumeId(undefined)
    return run({
      resume,
      question,
      study,
      isolated: isolated || !!grant,
      grant,
      matrix,
      prompt: fullPrompt,
      images,
      access: agent.access,
      locations,
      source: active,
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
    questionInput,
    focusInput,
    newConversation,
    removeConversation,
    archive,
    setArchive,
    send,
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
    include,
    study,
    hasStudyPages,
    matrix,
    hasComparison,
    isolated,
    active,
    tabs,
    mode,
    setMode,
    materials,
    setMaterials,
    context,
    pageLabel,
    clearSelection: () => setAttachment(undefined),
  }
}
export type Assistant = ReturnType<typeof useAssistant>
