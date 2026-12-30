import { Channel, invoke } from '@tauri-apps/api/core'
import type { LocalDirectory } from '../experiments/useExperimentDirectory'
import type { CanvasCall, canvasTools } from './canvas'

export type Thread = { id: string; title: string; updated: number }
export type Model = { id: string; name: string; efforts: string[] }
export type History = { threads: Thread[]; models: Model[]; cursor: string | null }
export type Item = {
  id: string
  kind: 'user' | 'answer' | 'plan' | 'command' | 'file' | 'tool' | 'diff' | 'notice' | 'canvas'
  label?: string
  text?: string | null
  imageCount?: number
  status?: string
  done?: boolean
  commentary?: boolean
  exit?: number | null
}
export type Approval = {
  type: 'approval'
  key: string
  file: boolean
  turn?: boolean
  questions?:
    | { id: string; question: string; options?: { label: string; description: string }[] | null }[]
    | null
  reason?: string
  command?: string
  cwd?: string
  root?: string
  extra?: unknown
  network?: unknown
}
export type Frame =
  | CanvasCall
  | { type: 'thread'; id: string; model: string }
  | { type: 'context'; used: number; capacity: number }
  | { type: 'item'; item: Item }
  | { type: 'delta'; id: string; delta: string }
  | { type: 'diff'; id: string; text: string }
  | { type: 'notice'; text: string }
  | Approval
type Request =
  | { type: 'list'; cursor?: string }
  | { type: 'read' | 'archive'; thread: string }
  | {
      type: 'send'
      task: string
      thread?: string
      prompt: string
      images?: string[]
      readOnly: boolean
      canvasTools?: typeof canvasTools
      model?: string
      effort?: string
    }

export function chat<T>(dir: LocalDirectory, request: Request, receive?: (frame: Frame) => void) {
  const events = new Channel<Frame>()
  if (receive) events.onmessage = receive
  return invoke<T>('codex_chat', { projectId: dir.projectId, binding: dir.binding, request, events })
}
export function control(
  dir: LocalDirectory,
  task: string,
  input:
    | { type: 'stop' }
    | { type: 'decide'; key: string; allow: boolean; answers?: string[] }
    | { type: 'canvas'; key: string; ok: boolean; result: Record<string, unknown> },
) {
  return invoke<void>('codex_control', { projectId: dir.projectId, binding: dir.binding, task, input })
}

export function message(err: unknown) {
  return typeof err === 'string' ? err : err instanceof Error ? err.message : '操作未完成，请重试。'
}

// A turn may complete an item without streaming any deltas, or leave the
// aggregate empty after streaming. Keep order and never duplicate the text.
export function merge(
  rows: Item[],
  frame: Exclude<Frame, Approval | CanvasCall | { type: 'thread' | 'context' }>,
  offset: number,
): Item[] {
  if (frame.type === 'notice')
    return [...rows, { id: 'note-' + rows.length, kind: 'notice', text: frame.text }]
  const id = frame.type === 'item' ? frame.item.id : frame.type === 'diff' ? 'diff-' + frame.id : frame.id
  const index = rows.findIndex((i, k) => k >= offset && i.id === id)
  const prev = rows[index]
  const item: Item =
    frame.type === 'item'
      ? { ...frame.item, text: frame.item.text || prev?.text }
      : frame.type === 'diff'
        ? { kind: 'diff', id, text: frame.text, done: true }
        : { ...(prev ?? { kind: 'answer', id }), text: (prev?.text ?? '') + frame.delta }
  if (index < 0) return [...rows, item]
  const next = rows.slice()
  next[index] = item
  return next
}
