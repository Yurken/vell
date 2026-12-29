import { availableForComparison, matrixScope } from '../library/matrixRequest'
import { editQuestion } from '../workspace/edits'
import { isTauri } from '@tauri-apps/api/core'
import { useEffect, useLayoutEffect, useReducer, useState } from 'react'
import {
  paperAt,
  uid,
  type EditProject,
  type Message,
  type Prepare,
  type Project,
  type Source,
  type Workspace,
} from '../../shared/model'
import { activeMaterials, compose, type Material } from './shared'
import { studyForRequest, studyPreview } from './studyScope'
import { useTask } from './useTask'

export type Mode = 'assist' | 'notes' | 'sources'
type Selection = { session: string; items: Material[]; preview?: ReturnType<typeof studyPreview> }
type Attachment = { source: Source; enabled: boolean; session: string }
type Preparation = Parameters<Prepare>[0] & { source?: Source; reminder?: string }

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
  const [incoming, setIncoming] = useState<Preparation>()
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
  function setPrompt(text: string) {
    edit(editQuestion(text))
  }

  function accept(input: Preparation) {
    setIncoming(undefined)
    setAttachment(input.source ? { source: input.source, enabled: true, session } : undefined)
    const items = input.materials.filter((item) => item.text.trim()).map((item) => ({ ...item, id: uid() }))
    const preview = items.length === input.materials.length ? studyPreview(input.prompt, items) : undefined
    setSelection(items.length ? { session, items, preview } : undefined)
    setPrompt(input.prompt)
    if (input.reminder) notify(input.reminder)
    focusInput()
  }
  function request(input: Preparation) {
    setMode('assist')
    setArchive(undefined)
    if ((prompt.trim() && prompt !== input.prompt) || materials.length) setIncoming(input)
    else accept(input)
  }
  const prepare: Prepare = ({ prompt, materials }) => request({ prompt, materials })
  function ask(source: Source) {
    request({ prompt: '解释这段原文，并说明适用条件。', source, materials: [] })
  }
  function retry(message: Message) {
    request({
      prompt: message.question,
      materials: [],
      reminder:
        message.materialLabels?.length || message.source
          ? '已填回问题，请重新选择本次资料'
          : '已填回问题，可修改后发送',
    })
  }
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

  function send() {
    const question = prompt.trim()
    if (!question || running || archive || incoming) return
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
    const fullPrompt = compose(question, materials, settings.tools === false ? page?.text : undefined)
    if (fullPrompt.length > 64000) return notify('问题与所选材料超过 64,000 字符，请缩小范围')
    const materialLabels = materials.map((item) => item.label)
    if (page && pageLabel) materialLabels.push(pageLabel)
    setAttachment(undefined)
    setMaterials([])
    return run({
      question,
      study,
      hasStudyPages,
      matrix,
      hasComparison,
      prompt: fullPrompt,
      page,
      source: page ? scoped?.source : undefined,
      materialLabels,
      webSources: materials.map((item) => item.web),
      submissionTarget: materials.find((item) => item.submissionTarget)?.submissionTarget,
      replyOrigin: materials.find((item) => item.replyOrigin)?.replyOrigin,
      passage: materials.find((item) => item.passage)?.passage,
      anchors: materials.map((item) =>
        project.papers.some((paper) => paper.id === item.source?.paperId) ? item.source : undefined,
      ),
    })
  }

  return {
    ask,
    focusInput,
    prepare,
    retry,
    newConversation,
    removeConversation,
    archive,
    setArchive,
    send,
    stop,
    ready,
    running,
    prompt,
    setPrompt,
    include,
    setInclude,
    study,
    hasStudyPages,
    matrix,
    hasComparison,
    isolated: hasStudyPages || hasComparison,
    active,
    mode,
    setMode,
    materials,
    setMaterials,
    context,
    pageLabel,
    incoming,
    clearSelection: () => setAttachment(undefined),
    declineIncoming: () => setIncoming(undefined),
    acceptIncoming: () => {
      if (incoming) accept(incoming)
    },
  }
}
export type Assistant = ReturnType<typeof useAssistant>
