import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Project } from '../../shared/model'
import { useLatest } from '../../shared/useLatest'
import type { LocalDirectory } from '../experiments/useExperimentDirectory'
import { askOnce } from '../actions/approval'
import { workspaceStore } from '../workspace/useWorkspace'
import { canvasTools, canvasTurn, type CanvasCall } from './canvas'
import { chatPrompt, useImagePaste, type ChatImage } from '../assistant/useImagePaste'
import { attach, detach, panelState, registerThreads, type ChatPort } from './session'
import {
  chat,
  control,
  merge,
  message,
  type Approval,
  type Frame,
  type History,
  type Item,
  type Thread,
} from './chat'

const empty: History = { models: [], threads: [], cursor: null }
const emptyDraft = { prompt: '', images: [] as ChatImage[] }

export function useChat(p: Project, dir?: LocalDirectory) {
  const [history, setHistory] = useState(empty)
  const [all, setAll] = useState(false)
  const [thread, setThread] = useState<Thread>()
  const [context, setContext] = useState<Extract<Frame, { type: 'context' }> & { model: string }>()
  const [rows, setRows] = useState<Item[]>([])
  const [draft, setDraft] = useState(emptyDraft)
  const { prompt, images } = draft
  const [model, setModel] = useState('')
  const [effort, setEffort] = useState('')
  const [readOnly, setReadOnly] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [approval, setApproval] = useState<Approval>()
  const [currentModel, setCurrentModel] = useState('')
  const log = useRef<HTMLDivElement>(null)
  const task = useRef('')
  const canvas = useRef<AbortController | undefined>(undefined)
  const version = useRef(0)
  const port = useRef<ChatPort | undefined>(undefined)
  const last = useLatest(rows)
  const busy = loading || sending
  const paste = useImagePaste(
    images,
    (items) => {
      if (dir) connect()
      setDraft((current) => ({ ...current, images: [...current.images, ...items] }))
    },
    setError,
    false,
    { project: p.id, mode: 'codex', scope: dir?.binding + '/' + thread?.id },
  )
  const cancelPaste = paste.cancel
  const question = chatPrompt(prompt, images)

  const refresh = useCallback(
    async (cursor?: string) => {
      if (!dir || task.current || document.documentElement.dataset.vellLocked) return
      const id = ++version.current
      setLoading(true)
      setError('')
      try {
        const result = await chat<History>(dir, { type: 'list', cursor })
        if (id !== version.current) return
        setHistory((old) =>
          cursor
            ? {
                ...old,
                threads: [
                  ...old.threads,
                  ...result.threads.filter((t) => !old.threads.some((h) => h.id === t.id)),
                ],
                cursor: result.cursor,
              }
            : result,
        )
      } catch (e) {
        if (id === version.current) setError(message(e))
      } finally {
        if (id === version.current) setLoading(false)
      }
    },
    [dir],
  )
  const reset = useCallback(() => {
    version.current++
    canvas.current?.abort()
    if (port.current) detach(port.current)
    port.current = undefined
    task.current = ''
    setThread(undefined)
    setContext(undefined)
    setCurrentModel('')
    setRows([])
    cancelPaste()
    setDraft(emptyDraft)
    setApproval(undefined)
    setSending(false)
    setLoading(false)
    setAll(false)
    setError('')
  }, [cancelPaste])

  useLayoutEffect(() => {
    function clear() {
      setHistory(empty)
      if (dir && task.current) void control(dir, task.current, { type: 'stop' }).catch(() => {})
      reset()
    }
    window.addEventListener('vell-cover', clear)
    return () => {
      window.removeEventListener('vell-cover', clear)
      // A first directory selection must preserve the draft already in the composer.
      if (dir) clear()
    }
  }, [dir, reset])
  useEffect(() => {
    // Do not spawn twice on a StrictMode mount.
    const timer = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(timer)
  }, [refresh])

  function connect() {
    if (!dir || port.current) return
    const link: ChatPort = {
      project: dir.projectId,
      binding: dir.binding,
      selection: () => {
        const node = log.current
        const selection = node?.ownerDocument.getSelection()
        if (
          !node ||
          !selection ||
          !node.contains(selection.anchorNode) ||
          !node.contains(selection.focusNode)
        )
          return ''
        return selection.toString()
      },
      result: () => {
        if (task.current) return ''
        for (let i = last.current.length - 1; i >= 0; i--) {
          const row = last.current[i]
          if (row.kind === 'user') break
          if (row.kind === 'answer' && row.done && !row.commentary) return row.text ?? ''
        }
        return ''
      },
      stop: async () => {
        if (port.current !== link) return
        const id = task.current
        reset()
        if (id) await control(dir, id, { type: 'stop' })
      },
    }
    attach(link)
    port.current = link
  }

  async function open(t: Thread) {
    if (!dir || busy) return false
    const id = ++version.current
    setLoading(true)
    setError('')
    try {
      const data = await chat<{ items: Item[] }>(dir, { type: 'read', thread: t.id })
      if (version.current !== id) return false
      connect()
      cancelPaste()
      setDraft((current) => ({ ...current, images: [] }))
      setRows(data.items)
      setCurrentModel('')
      setThread(t)
      setContext(undefined)
      setAll(false)
      return true
    } catch (e) {
      if (id === version.current) setError(message(e))
      return false
    } finally {
      if (id === version.current) setLoading(false)
    }
  }
  async function archive(t: Thread, approved = false) {
    if (!dir || busy) return false
    const id = version.current
    const ok =
      approved ||
      (await askOnce(
        {
          projectId: p.id,
          project: p.name,
          origin: 'Codex',
          title: '归档对话',
          description: '归档后，这条对话将从 Codex 的近期会话中移除。',
          fields: [['对话', t.title]],
          button: '归档',
        },
        new AbortController().signal,
      ))
    if (!ok || version.current !== id) return false
    setLoading(true)
    try {
      await chat(dir, { type: 'archive', thread: t.id })
      if (version.current !== id) return false
      if (thread?.id === t.id) reset()
      setHistory((old) => ({ ...old, threads: old.threads.filter((h) => h.id !== t.id) }))
      return true
    } catch (e) {
      if (version.current === id) setError(message(e))
      return false
    } finally {
      if (version.current === id) setLoading(false)
    }
  }
  // The tool has its own per-call approval. Expose only the loaded directory
  // and its current thread list, without a way to supply an arbitrary path.
  const actions = useLatest({ open, archive })
  useLayoutEffect(() => {
    if (!dir || busy || document.documentElement.dataset.vellLocked) return
    return registerThreads({
      project: p.id,
      threads: history.threads,
      open: (t) => actions.current.open(t),
      archive: (t) => actions.current.archive(t, true),
    })
  }, [dir, busy, p.id, history.threads, actions])
  async function send() {
    const text = question
    if (!dir || busy || !text || task.current || paste.reading) return
    const id = ++version.current
    const token = crypto.randomUUID()
    const offset = rows.length + 1
    const controller = new AbortController()
    const enabled = !readOnly && workspaceStore.get().data?.settings.tools !== false
    const draw = enabled ? canvasTurn(workspaceStore, p, controller.signal) : undefined
    try {
      connect()
      const active = port.current
      if (!active || panelState(p.id).port !== active) return
      task.current = token
      canvas.current = controller
      setSending(true)
      setAll(false)
      setError('')
      setDraft(emptyDraft)
      setRows((old) => [...old, { id: token, kind: 'user', text, imageCount: images.length, done: true }])
      const handleCanvas = async (frame: CanvasCall) => {
        const row = token + '-canvas'
        const update = (label: string, done: boolean) => {
          if (controller.signal.aborted) return
          setRows((old) =>
            merge(old, { type: 'item', item: { id: row, kind: 'canvas', label, done } }, offset),
          )
        }
        let ok = false
        let result: Record<string, unknown>
        try {
          if (!draw) throw Error('未授权当前画布。')
          if (frame.args.part === 1 || frame.name !== 'vell_stream_diagram')
            update(frame.name === 'vell_current_diagram' ? '查看当前画布' : '正在绘制', false)
          result = await draw(frame)
          ok = true
          const live = result.status === 'drawing'
          update(
            live
              ? '正在绘制 · 已收到 ' + (Number(result.nodeCount) + Number(result.edgeCount)) + ' 个图元'
              : result.status === 'cancelled'
                ? '绘图已取消'
                : result.status === 'saved'
                  ? '画布已保存'
                  : '已查看当前画布',
            !live,
          )
        } catch (e) {
          result = { error: message(e) }
          update('画布操作未完成', true)
        }
        if (controller.signal.aborted || version.current !== id || port.current !== active) return
        await control(dir, token, { type: 'canvas', key: frame.key, ok, result })
      }
      const result = await chat<{ cancelled: boolean }>(
        dir,
        {
          type: 'send',
          task: token,
          prompt: text,
          ...(images.length ? { images: images.map((item) => item.image) } : {}),
          thread: thread?.id,
          model: model || undefined,
          effort: effort || undefined,
          readOnly,
          ...(enabled && { canvasTools }),
        },
        (frame) => {
          if (version.current !== id || port.current !== active) return
          if (frame.type === 'canvas') {
            void handleCanvas(frame).catch(() => {
              if (version.current !== id) return
              controller.abort()
              void control(dir, token, { type: 'stop' }).catch(() => {})
            })
          } else if (frame.type === 'thread') {
            setThread({
              id: frame.id,
              title: thread?.title || text.slice(0, 120),
              updated: Date.now() / 1000,
            })
            setCurrentModel(frame.model)
          } else if (frame.type === 'context') setContext({ ...frame, model })
          else if (frame.type === 'approval') setApproval(frame)
          else setRows((old) => merge(old, frame, offset))
        },
      )
      if (version.current === id && result.cancelled) setError('已停止。已写入的文件和 Git 更改会保留。')
    } catch (e) {
      if (version.current === id) {
        setError(message(e))
        if (!paste.isPending()) setDraft((current) => (current === emptyDraft ? draft : current))
      }
    } finally {
      controller.abort()
      if (version.current === id) {
        task.current = ''
        setApproval(undefined)
        setSending(false)
        setRows((list) =>
          list.map((r, i) =>
            i >= offset && r.done === false ? { ...r, done: true, status: 'interrupted' } : r,
          ),
        )
        window.dispatchEvent(new Event('vell-code-change'))
      }
    }
  }
  async function respond(allow?: boolean, answers?: string[]) {
    const token = task.current
    if (!dir || !token) return
    try {
      if (allow === undefined) {
        canvas.current?.abort()
        await control(dir, token, { type: 'stop' })
      } else if (approval) await control(dir, token, { type: 'decide', key: approval.key, allow, answers })
      setApproval((old) => (old === approval ? undefined : old))
    } catch (e) {
      if (task.current === token) setError(message(e))
    }
  }
  function edit(value: string) {
    if (dir && value) connect()
    setDraft((current) => ({ ...current, prompt: value }))
  }
  function removeImage(id: string) {
    setDraft((current) => ({ ...current, images: current.images.filter((item) => item.id !== id) }))
  }
  function newChat() {
    if (busy) return
    reset()
    void refresh()
  }
  return {
    log,
    history,
    thread,
    context: context?.model === model ? context : undefined,
    rows,
    model,
    effort,
    readOnly,
    error,
    all,
    prompt,
    images,
    paste,
    removeImage,
    canSend: !!question && !busy && !paste.reading,
    loading,
    sending,
    approval,
    currentModel,
    busy,
    setAll,
    setError,
    setReadOnly,
    setEffort,
    setModel,
    refresh,
    open,
    archive,
    send,
    respond,
    edit,
    newChat,
  }
}
export type Chat = ReturnType<typeof useChat>
