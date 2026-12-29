import { eligibleScope, scopedRequest } from './corpus'
import { availableForComparison, matrixScope } from '../library/matrixRequest'
import { useQuestionTransfer, type Preparation } from './useQuestionTransfer'
import { isTauri } from '@tauri-apps/api/core'
import { useEffect, useLayoutEffect, useReducer, useState } from 'react'
import { paperAt, uid, type EditProject, type Project, type Source, type Workspace } from '../../shared/model'
import { activeMaterials, compose, materialIssue, materialAnchors, type Material } from './shared'
import { requestOnly } from './materialScope'
import { useSelectionRevocation } from '../../shared/useSelectionRevocation'
import { runSelection } from './runEvidence'
import { studyForRequest, studyPreview } from './studyScope'
import { useTask } from './useTask'

export type Mode = 'assist' | 'notes' | 'sources'
type Selection = { session: string; items: Material[]; preview?: ReturnType<typeof studyPreview> }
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
  // Focus when the handoff commits. A deferred frame can steal the next edit from the manuscript.
  const [focusRequest, focusInput] = useReducer((n: number) => n + 1, 0)
  useLayoutEffect(() => {
    if (focusRequest && !document.documentElement.dataset.vellLocked) {
      document.getElementById('question')?.focus({ preventScroll: true })
    }
  }, [focusRequest])
  const session = project.sessionId
  const prompt = project.assistantDraft ?? ''
  const [attachment, setAttachment] = useState<Attachment>()
  const [selection, setSelection] = useState<Selection>()
  useSelectionRevocation(() => {
    setSelection((current) => {
      if (!current?.items.some((m) => m.captureOrigin === 'external')) return current
      const items = current.items.filter((m) => m.captureOrigin !== 'external')
      return items.length ? { items, session: current.session } : undefined
    })
  })
  const [archive, setArchive] = useState<string>()
  const [mode, setMode] = useState<Mode>('assist')
  const { run, running, stop, ready } = useTask(project, edit, settings, apiKey, notify)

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
      notify('模型设置已更改，请重新选择本次资料')
    }
  }, [attachment, scoped, selection, session, notify])

  // Only the question survives a project change or restart. Permissions are per request.
  const materials = selection?.session === session ? activeMaterials(project, selection.items) : []
  const active = scoped?.source.quote ? scoped.source : undefined
  const include = !!scoped?.enabled
  const isolated = requestOnly(project, materials)
  const hasStudyPages = materials.some((item) => !!item.study)
  const hasComparison = materials.some((item) => item.matrix)
  const matrix = hasComparison && matrixScope(prompt, materials, include)
  const study = studyForRequest(project, selection?.preview, prompt, materials, include)
  const context = include && paper ? (active?.quote ?? (settings.tools === false ? '' : pageText)) : ''
  const pageLabel =
    paper && (active ? '选区' : '当前页') + ' · ' + paper.title + ' · 第 ' + paper.page + ' 页'

  function setInclude(enabled: boolean) {
    if (paper)
      setAttachment({
        source: active ?? { paperId: paper.id, page: paper.page, quote: '' },
        enabled,
        session,
      })
  }
  function setMaterials(items: Material[]) {
    setSelection(items.length ? { session, items, preview: selection?.preview } : undefined)
  }
  function receive(input: Preparation) {
    setAttachment(input.source ? { source: input.source, enabled: true, session } : undefined)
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
    include || !!active,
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
  function send(onDemand = false) {
    const question = prompt.trim()
    if (!question || running || archive || questions.transfer.pending) return
    if (!isTauri()) return notify('请在 Vell 桌面端连接模型')
    if (!ready) return config()
    if (
      materials.some(
        (item) => item.matrix && (!item.source || !availableForComparison(project, item.source.paperId)),
      )
    )
      return notify('文献已移除或退出对比，请重新选择资料')
    if (materials.some((item) => item.study && !project.papers.some((p) => p.id === item.study?.paperId)))
      return notify('研读文献已移除，请恢复文献或移除对应资料')
    if (include && !context.trim()) return notify('当前页没有可用的文字，请选择原文或取消附页')
    if (context.length > 128000) return notify('本页文字超过 128,000 字符，请缩小选区')
    const page = context && paper ? { number: paper.page, text: context, title: paper.title } : undefined
    const issue = materialIssue(project, materials)
    if (issue) return notify(issue)
    const selectedRuns = runSelection(project, materials)
    if (!selectedRuns) return notify('实验记录已变化，请移除相关资料或重新选择。')
    const grant = onDemand && canQuery ? scopedRequest(materials, matrix) : undefined
    if (onDemand && !grant) return notify('请重新选择资料，最多 64 页和 24 条实验。文字过长时请缩小范围。')
    const fullPrompt = compose(
      question,
      grant?.corpus ? [] : materials,
      settings.tools === false ? page?.text : undefined,
    )
    if (fullPrompt.length > 64000) return notify('问题与所选材料超过 64,000 字符，请缩小范围')
    const materialLabels = materials.map((item) => item.label)
    if (page && pageLabel) materialLabels.push(pageLabel)
    setAttachment(undefined)
    setMaterials([])
    return run({
      question,
      study,
      isolated: isolated || !!grant,
      grant,
      matrix,
      prompt: fullPrompt,
      page,
      source: page ? scoped?.source : undefined,
      materialLabels,
      webSources: materials.map((item) => item.web),
      submissionTarget: materials.find((item) => item.submissionTarget)?.submissionTarget,
      replyOrigin: materials.find((item) => item.replyOrigin)?.replyOrigin,
      passage: materials.find((item) => item.passage)?.passage,
      selectedRuns,
      anchors: grant?.corpus ? [undefined] : materialAnchors(project, materials),
    })
  }

  return {
    ...questions,
    focusInput,
    newConversation,
    removeConversation,
    archive,
    setArchive,
    send,
    canQuery,
    stop,
    ready,
    running,
    prompt,
    include,
    setInclude,
    study,
    hasStudyPages,
    matrix,
    hasComparison,
    isolated,
    active,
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
