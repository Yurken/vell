import type { ToolId } from '../tools/catalog'
import type { ChatImage, ReservedImage } from '../assistant/useImagePaste'

export type Review = {
  projectId: string
  project: string
  origin: string
  title: string
  description: string
  fields: [string, string][]
  diagram?: import('../plots/diagram').Diagram
  drawing?: import('../plots/drawingPlan').DrawingOptions
  replay?: boolean
  accept?: string
  chooseModel?: boolean
  reservedImages?: ReservedImage[]
  destructive?: boolean
  button: string
}
// The selected connection stays in the UI until the caller rechecks the grant.
export type Decision =
  | boolean
  | File
  | { drawing: import('../plots/drawingPlan').DrawingOptions }
  | { images: ChatImage[] }
  | { switchModel: (shared?: () => boolean) => { status: string; message: string } }
export type Ask = (review: Review, signal: AbortSignal) => Promise<Decision>
type Pending = Review & { respond: (answer: Decision) => void }

let pending: Pending | undefined
const observers = new Set<() => void>()
function publish(next?: Pending) {
  pending = next
  for (const notify of observers) notify()
}
export const subscribe = (fn: () => void) => {
  observers.add(fn)
  return () => {
    observers.delete(fn)
  }
}
export const snapshot = () => pending

export const askOnce: Ask = (review, signal) => {
  if (signal.aborted || pending || !observers.size || document.documentElement.dataset.vellLocked)
    return Promise.resolve(false)
  return new Promise((resolve) => {
    const cancel = () => respond(false)
    function respond(value: Decision) {
      if (pending?.respond !== respond) return
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      window.removeEventListener('vell-cover', cancel)
      publish()
      resolve(value)
    }
    const timer = setTimeout(cancel, 85000)
    window.addEventListener('vell-cover', cancel)
    signal.addEventListener('abort', cancel, { once: true })
    publish({ ...review, respond })
  })
}

export type PanelRequest =
  | { projectId: string; id: ToolId; file?: File }
  | { projectId: string; id: 'app-update' }
  | { projectId: string; id: 'resume-task'; messageId: string }
  | { projectId: string; id: 'draft-preview'; draftId: string; proof: import('../writing/useCompile').Proof }
let launch: ((entry: PanelRequest) => void) | undefined
export function registerLauncher(fn: NonNullable<typeof launch>) {
  launch = fn
  return () => {
    if (launch === fn) launch = undefined
  }
}
export function openPanel(entry: PanelRequest) {
  if (!launch) throw Error('当前窗口无法打开技能。')
  launch(entry)
  if (entry.id === 'draft-preview')
    return { status: 'compiled', preview: 'requested', warnings: entry.proof.warnings }
  if (entry.id === 'resume-task')
    return {
      status: 'interactive',
      message: '已请求继续执行。请用 vell_task_progress 核对任务状态和操作结果。',
    }
  return { status: 'interactive', message: '已请求在 Vell 打开面板。后续步骤由用户完成，尚未提交。' }
}
