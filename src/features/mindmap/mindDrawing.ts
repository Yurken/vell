import type { EditProject, MindMap, MindNode, Project } from '../../shared/model'
import { currentLocation, navigate, remember } from '../workspace/shared'
import { currentDrawing, drawingOptions } from '../plots/drawingSession'
import { orderedMindNodes } from './maps'

export const mindSpeed = {
  type: 'integer',
  enum: [1, 2, 4],
  description: '单光标绘制速度，1 正常，2 或 4 加速。',
}
export const mindTopics = {
  type: 'array',
  minItems: 1,
  maxItems: 64,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['parent', 'topic'],
    properties: {
      topic: { type: 'string', minLength: 1, maxLength: 100 },
      parent: { type: 'integer', minimum: 0 },
    },
  },
}

// Link a committed revision to its predecessor in memory only. Restored
// documents with the same ID must not inherit an earlier editing session.
export const priorMindRevision = new WeakMap<MindMap, MindMap>()

export type MindStep = { node: MindNode; previous?: MindNode }

// Preserve the native tree's sibling order. Collapsed descendants remain in
// the document, but do not get phantom cursor stops outside the visible tree.
export function mindSteps(target: MindMap, before?: MindMap) {
  const previous = new Map(before?.nodes.map((n) => [n.id, n]))
  const steps: MindStep[] = []
  let folded = Infinity
  for (const { node, depth } of orderedMindNodes(target)) {
    if (depth > folded) continue
    folded = node.expanded === false ? depth : Infinity
    const old = previous.get(node.id)
    if (
      !old ||
      JSON.stringify(old) !== JSON.stringify(node) ||
      (!depth && (target.style !== before?.style || target.layout !== before?.layout))
    )
      steps.push({ node, previous: old })
  }
  return steps
}

export type MindSession = {
  projectId: string
  target: MindMap
  steps: MindStep[]
  speed: number
  pending: boolean
  finish: (completed?: boolean) => void
}

let live: MindSession | undefined
const listeners = new Set<() => void>()
export const currentMindDrawing = () => live
export function subscribeMindDrawing(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
function publish(session?: MindSession) {
  live = session
  for (const listener of listeners) listener()
}

export function extendMindDrawing(previous: MindMap, next: MindMap, last: boolean) {
  if (!live?.pending || live.target !== previous || previous.id !== next.id)
    throw Error('本轮导图绘制已结束。')
  const added = mindSteps(next, previous)
  if (!added.length || added.some((step) => step.previous)) throw Error('续画只能追加新节点。')
  publish({ ...live, target: next, steps: [...live.steps, ...added], pending: !last })
}

type Run = {
  project: Project
  edit: EditProject
  target: MindMap
  before?: MindMap
  speed?: number
  pending?: boolean
  signal?: AbortSignal
  active?: () => boolean
}

// A drawing is an unpublished working copy. Only the caller can commit it,
// after rechecking its grant and the revision of the original map.
export async function runMindDrawing({
  project,
  edit,
  target,
  before,
  speed = 1,
  pending = false,
  signal,
  active,
}: Run) {
  if (live || currentDrawing()) throw Error('请先完成或取消正在进行的绘制。')
  if (signal?.aborted || (active && !active())) return
  const steps = mindSteps(target, before)
  if (typeof window === 'undefined' && pending) throw Error('实时绘制导图需要打开 Vell。')
  if (typeof window === 'undefined' || !steps.length) return target
  if (project.view !== 'mindmap') {
    edit((p) => {
      const from = currentLocation(p)
      if (navigate(p, { tab: 'mindmap' })) remember(p, from)
    })
  }
  return new Promise<MindMap | undefined>((resolve) => {
    const cancel = () => finish(false)
    function finish(completed = false) {
      if (!live || live.finish !== finish) return
      const result =
        completed &&
        !live.pending &&
        !signal?.aborted &&
        !document.documentElement.dataset.vellLocked &&
        (!active || active())
          ? live.target
          : undefined
      clearInterval(timer)
      signal?.removeEventListener('abort', cancel)
      window.removeEventListener('vell-cover', cancel)
      window.removeEventListener('pagehide', cancel)
      publish()
      resolve(result)
    }
    const timer = setInterval(() => {
      if (document.documentElement.dataset.vellLocked || (active && !active())) cancel()
    }, 350)
    signal?.addEventListener('abort', cancel, { once: true })
    window.addEventListener('vell-cover', cancel, { once: true })
    window.addEventListener('pagehide', cancel, { once: true })
    publish({ projectId: project.id, target, steps, speed: drawingOptions({ speed }).speed, pending, finish })
  })
}
