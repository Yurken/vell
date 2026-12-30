import type { EditProject, Project } from '../../shared/model'
import { currentLocation, navigate, remember } from '../workspace/shared'
import type { Diagram } from './diagram'
import {
  blankSheet,
  DrawingQueue,
  type DrawingJob,
  type DrawingOptions,
  type DrawingResult,
} from './drawingPlan'

export const drawingFields = {
  cursors: {
    type: 'integer',
    minimum: 0,
    maximum: 8,
    description: 'Vell 画布虚拟光标数量，0 智能分配，1 单光标，2–8 分区并行。',
  },
  speed: { type: 'integer', enum: [0, 1, 2, 4], description: '绘制速度，1 正常，2 或 4 加速，0 直接完成。' },
}
export const drawingHelp =
  '可用 cursors 指定多光标绘制，0 智能分配，1 单光标，2–8 并行。speed 为 1、2、4 倍速或 0 直接完成。外部客户端发起可视化操作需本机确认。'
export function drawingOptions(args: Record<string, unknown> = {}): DrawingOptions {
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  return { cursors: Number(args.cursors ?? 0), speed: reduced ? 0 : Number(args.speed ?? 1) }
}

export type DrawingSession = {
  projectId: string
  queue: DrawingQueue
  options: DrawingOptions
  manual?: boolean
  takeOver: (options: DrawingOptions) => void
  handBack: (edited: Diagram, resume: boolean) => void
  finish: (result?: DrawingResult) => void
}
let live: DrawingSession | undefined
const listeners = new Set<() => void>()
export function subscribeDrawing(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export const currentDrawing = () => live
function publish(session?: DrawingSession) {
  live = session
  for (const fn of listeners) fn()
}

export function extendDrawing(job: DrawingJob, next: Diagram, last: boolean) {
  if (!live || live.queue.job !== job) throw Error('本轮绘图已结束。')
  if (live.manual) throw Error('请等待用户交还画布。')
  live.queue.append(next, last)
  publish({ ...live })
}

// Hold the next tool call while editing, including a final part that arrived
// just after takeover. Cancelling or switching projects also releases the call.
export function waitForHandoff(job: DrawingJob) {
  return new Promise<void>((resolve) => {
    if (live?.queue.job !== job || !live.manual) return resolve()
    const unsubscribe = subscribeDrawing(() => {
      if (live?.queue.job === job && live.manual) return
      unsubscribe()
      resolve()
    })
  })
}

// Keep the latest checkpoint available even if the editor mounts after saving.
let last: { projectId: string; before: Diagram; updated: number } | undefined
export function recordDrawing(p: Project, diagram: Diagram, before?: Diagram) {
  last = { projectId: p.id, before: before ?? blankSheet(diagram), updated: diagram.updated }
}
export function drawingUndo(projectId: string, plot: { id: string; updated: number }) {
  if (last?.projectId === projectId && last.before.id === plot.id && last.updated === plot.updated)
    return last.before
}

type Run = {
  project: Project
  edit: EditProject
  job: DrawingJob
  options: DrawingOptions
  signal?: AbortSignal
  active?: () => boolean
  deadline?: number
  handoff?: {
    save: (result: DrawingResult) => void
    check: (target: Diagram) => void
  }
}
export async function runDrawing({
  project,
  edit,
  job,
  options,
  signal,
  active,
  deadline,
  handoff,
}: Run): Promise<DrawingResult | undefined> {
  if (live) throw Error('请先完成或取消正在进行的绘图。')
  if (signal?.aborted || (active && !active())) return
  const queue = new DrawingQueue(job, options.cursors)
  if (typeof window === 'undefined' && job.pending) throw Error('实时绘图需要打开 Vell 画布。')
  if (typeof window === 'undefined' || (!options.speed && !job.replay && !job.pending) || !queue.total)
    return { ...queue.result(), cursors: 0 }
  if (project.view !== 'plots')
    edit((p) => {
      const from = currentLocation(p)
      navigate(p, { tab: 'plots' })
      remember(p, from)
    })
  return new Promise((resolve) => {
    const cancel = () => finish()
    function takeOver(current: DrawingOptions) {
      if (!live || live.finish !== finish || live.manual || job.replay) return
      const partial = live.queue.result(true)
      if (!handoff) return finish(partial)
      handoff.save(partial)
      publish({ ...live, options: current, manual: true })
    }
    function handBack(edited: Diagram, resume: boolean) {
      if (!live?.manual || live.finish !== finish || !handoff || edited.id !== job.target.id) return
      if (!resume) {
        job.before = edited
        return finish({ ...live.queue.result(true), diagram: edited })
      }
      const next = live.queue.resume(edited, handoff.check)
      if (!next.batch.length && !job.pending) return finish(next.result())
      publish({ ...live, queue: next, manual: false })
    }
    function finish(result?: DrawingResult) {
      if (live?.finish !== finish) return
      clearInterval(timer)
      signal?.removeEventListener('abort', cancel)
      window.removeEventListener('vell-cover', cancel)
      window.removeEventListener('pagehide', cancel)
      publish()
      resolve(result)
    }
    signal?.addEventListener('abort', cancel, { once: true })
    window.addEventListener('vell-cover', cancel, { once: true })
    window.addEventListener('pagehide', cancel, { once: true })
    const timer = setInterval(() => {
      if (
        (deadline && Date.now() >= deadline) ||
        (active && !active()) ||
        document.documentElement.dataset.vellLocked
      )
        cancel()
    }, 350)
    publish({ projectId: project.id, options, queue, finish, takeOver, handBack })
  })
}

export function drawingSummary(result: DrawingResult) {
  const { outcome, cursors, completed, total } = result
  return { outcome, cursors, completed, total }
}
