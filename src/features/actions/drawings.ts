import type { Project } from '../../shared/model'
import { object, type Args } from '../mcp/access'
import { writeTools } from '../mcp/domain'
import { saveDrawing } from '../mcp/domain/visuals'
import { currentDrawing, drawingOptions, drawingSummary, runDrawing } from '../plots/drawingSession'
import {
  overlappingBlocks,
  type DrawingJob,
  type DrawingOptions,
  type DrawingResult,
} from '../plots/drawingPlan'
import { checkPlotLimit } from '../plots/model'
import { validPlotData } from '../backup/plotGuard'
import type { WorkspaceStore } from '../workspace/store'
import type { Ask } from './approval'

export type PreparedDrawing = { job: DrawingJob; result: DrawingResult }
type Request = {
  store: WorkspaceStore
  project: Project
  name: string
  args: Args
  title: string
  ask: Ask
  signal: AbortSignal
  guard: () => void
  external?: boolean
  origin?: string
  createdHere?: boolean
}

type CanvasRun = Pick<Request, 'store' | 'project' | 'signal' | 'guard'> & {
  job: DrawingJob
  options: DrawingOptions
  active?: () => boolean
  deadline?: number
}

// A handoff publishes one real undo checkpoint. Manual changes use the normal
// editor and survive a later stop, even if the model never sends another part.
export function runOnCanvas({ store, project, job, guard, active, ...rest }: CanvasRun) {
  function current() {
    guard()
    const p = store.get().data?.projects.find((p) => p.id === project.id)
    if (!p) throw Error('项目已切换。')
    return p
  }
  return runDrawing({
    ...rest,
    project,
    job,
    edit: (change) => store.editProject(project.id, change),
    active: () => {
      try {
        const p = current()
        if (currentDrawing()?.manual && (p.view !== 'plots' || p.plotId !== job.target.id)) return false
        return !active || active()
      } catch {
        return false
      }
    },
    handoff: {
      save(partial) {
        current()
        store.editProject(project.id, (p) => {
          saveDrawing(p, job, partial)
          p.plotId = job.target.id
        })
      },
      check(target) {
        const p = current()
        checkPlotLimit(p, target)
        if (!validPlotData(JSON.parse(JSON.stringify({ plots: [target] }))))
          throw Error('剩余图元与当前画布冲突，请调整后再继续。')
      },
    },
  })
}

export async function requestDrawing({
  store,
  project,
  name,
  args,
  title,
  ask,
  signal,
  guard,
  external,
  origin,
  createdHere,
}: Request): Promise<PreparedDrawing | undefined> {
  guard()
  const deadline = external ? Date.now() + 112000 : undefined
  const replay = name === 'vell_replay_diagram'
  const trace = name === 'vell_trace_diagram'
  const original = project.plots?.find((item) => item.id === args.plotId)
  const before = original?.kind === 'diagram' ? original : undefined
  let target = before
  if (trace) {
    const { traceAccept, traceFile } = await import('../plots/traceDiagram')
    guard()
    const file = await ask({
      projectId: project.id,
      project: project.name,
      origin: origin ?? (external ? '外部 MCP 客户端' : 'Vell 助手'),
      title,
      description: '选择浅底示意图，按原图尺寸和颜色在新画布上重绘。文字将保留为矢量轮廓。原图只在本机处理。',
      fields: args.title ? [['画布', String(args.title)]] : [],
      accept: traceAccept,
      button: '开始重绘',
    }, signal)
    if (!file) return
    guard()
    if (!(file instanceof File)) throw Error('请选择参考图。')
    target = await traceFile(file, String(args.title ?? '原图重绘'), signal)
    guard()
    checkPlotLimit(project, target)
  } else if (!replay) {
    const data = store.get().data!
    const writer = writeTools.find((t) => t.name === name)
    if (!writer) throw Error('绘图操作不存在。')
    const copy = structuredClone(project)
    const result = writer.apply({ ...data, projects: [copy] }, args)
    const draft = object(result) && copy.plots?.find((item) => item.id === result.plotId)
    if (!draft || draft.kind !== 'diagram') throw Error('无法生成画布。')
    target = draft
  }
  if (!target || (replay && !target.nodes.length && !target.edges.length))
    throw Error('请选择有内容的示意图。')
  const job: DrawingJob = { target, before: replay ? undefined : before, replay }
  const ids = new Set([...target.nodes, ...target.edges].map((item) => item.id))
  const removed = before ? [...before.nodes, ...before.edges].filter((item) => !ids.has(item.id)).length : 0
  let options = drawingOptions(!external && !args.speed ? { ...args, speed: 1 } : args)
  // Drawing settings are chosen by the model. Keep the scope check for a
  // pre-existing project figure, destructive edits and external MCP requests.
  if (!trace && (external || removed || (before && !replay && !createdHere && origin !== 'Codex'))) {
    const fields: [string, string][] = [
      ['画布', target.name],
      ['内容', target.nodes.length + ' 个元素 · ' + target.edges.length + ' 条连线'],
    ]
    if (removed) fields.push(['移除', removed + ' 个原有元素或连线'])
    const overlaps = overlappingBlocks(target)
    if (!replay && overlaps.length)
      fields.push([
        '模块重叠',
        overlaps.map((pair) => pair.map((i) => target.nodes[i - 1].label).join(' 与 ')).join('、'),
      ])
    const decision = await ask(
      {
        projectId: project.id,
        project: project.name,
        origin: origin ?? (external ? '外部 MCP 客户端' : 'Vell 助手'),
        title,
        replay,
        diagram: target,
        drawing: external ? options : undefined,
        description: replay
          ? '在绘图页回放，原图保持不变。'
          : before
            ? '在原画布上绘制，可暂停、接管或撤销本轮修改。'
            : '在新画布上绘制，完成后可以继续编辑。',
        fields,
        destructive: removed > 0,
        button: replay ? '开始回放' : '确认执行',
      },
      signal,
    )
    if (!decision) return
    if (typeof decision === 'object' && 'drawing' in decision) options = decision.drawing
  }
  guard()
  const latest = store.get().data?.projects.find((p) => p.id === project.id)
  if (before && JSON.stringify(latest?.plots?.find((d) => d.id === before.id)) !== JSON.stringify(before))
    throw Error('目标画布已变化，请重新核对。')
  const result = await runOnCanvas({
    project,
    store,
    guard,
    job,
    options,
    signal,
    deadline,
  })
  guard()
  if (!result) return
  return { job, result }
}

export function replaySummary({ result }: PreparedDrawing) {
  return { status: 'completed', drawing: drawingSummary(result) }
}
