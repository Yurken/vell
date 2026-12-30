import type { Project } from '../../shared/model'
import { validPlotData } from '../backup/plotGuard'
import { type Args, string, tool } from '../mcp/access'
import { saveDrawing } from '../mcp/domain/visuals'
import { edgeLimit, nodeLimit, type Diagram } from '../plots/diagram'
import { drawingGuide, drawingLimit, drawDiagram } from '../plots/drawing'
import type { DrawingJob } from '../plots/drawingPlan'
import {
  currentDrawing,
  drawingFields,
  drawingOptions,
  extendDrawing,
  waitForHandoff,
} from '../plots/drawingSession'
import { checkPlotLimit } from '../plots/model'
import type { WorkspaceStore } from '../workspace/store'
import type { Ask } from './approval'
import { runOnCanvas } from './drawings'

export const streamTool = {
  ...tool(
    'stream_diagram',
    '在 Vell 分批实时绘制一张可编辑图。立即发送标题和第一小组图元，接着逐区发送新增指令。part 从 1 连续递增，首批必填 title、width、height，后续沿用坐标，不重复旧内容。仅末批 last=true。返回 drawing 时继续下一批，saved 才表示保存。用户接管时等待交还，返回 cancelled 或 taken_over 后停止。',
    {
      projectId: string,
      part: { type: 'integer', minimum: 1, maximum: 64 },
      last: { type: 'boolean' },
      title: { ...string, maxLength: 100 },
      width: { type: 'integer', minimum: 100, maximum: 20000 },
      height: { type: 'integer', minimum: 30, maximum: 20000 },
      drawing: { ...string, maxLength: drawingLimit, description: drawingGuide },
      cursors: drawingFields.cursors,
      speed: {
        type: 'integer',
        enum: [1, 2, 4],
        description: '首批按复杂度选择实时绘制速度，1 为正常，2 或 4 为加速。',
      },
      stream: { ...string, maxLength: 64, description: '外部 MCP 客户端续绘时原样传入上一批返回的 stream。' },
    },
    ['projectId', 'part', 'last', 'drawing'],
  ),
  title: '实时绘图',
  button: '开始绘制',
}

type Context = {
  store: WorkspaceStore
  project: Project
  signal: AbortSignal
  guard: () => void
  origin: 'Codex' | 'Vell 助手' | '外部 MCP 客户端'
  ask: Ask
  stopped?: () => void
}
type Feed = {
  projectId: string
  job: DrawingJob
  size: { title: string; width: number; height: number }
  next: number
  length: number
  names: Map<string, string>
  key?: string
  idle: number
  settled: boolean
  result: Promise<Args>
}

function validateTarget(p: Project, diagram: Diagram) {
  if (diagram.nodes.length > nodeLimit || diagram.edges.length > edgeLimit)
    throw Error('累计图元超出画布容量。')
  checkPlotLimit(p, diagram)
  if (!validPlotData(JSON.parse(JSON.stringify({ plots: [diagram] }))))
    throw Error('图形内容、位置或大小无效。')
}

// A provider may resend the accumulated drawing in its next call. Reject
// before advancing the stream so it can retry this part with additions only.
function checkAdditions(previous: Diagram, batch: Diagram, part: number) {
  const key = (item: { id: string }) => JSON.stringify({ ...item, id: undefined })
  const seen = new Set([...previous.nodes, ...previous.edges].map(key))
  const duplicate = [...batch.nodes, ...batch.edges].some((item) => seen.has(key(item)))
  const labels = new Set<string>()
  for (const n of batch.nodes) {
    if (n.shape !== 'text' || !n.label) continue
    if (
      previous.nodes.some(
        (old) =>
          old.shape === 'text' &&
          old.label === n.label &&
          Math.abs(n.x + n.w / 2 - old.x - old.w / 2) < 0.5 * Math.min(n.w, old.w) &&
          Math.abs(n.y + n.h / 2 - old.y - old.h / 2) < 0.5 * Math.min(n.h, old.h),
      )
    )
      labels.add(n.label)
  }
  if (duplicate || labels.size >= 2)
    throw Error('第 ' + part + ' 批与已有图元重复，尚未追加。请保持批号，只提交新增图元。')
}

// A single task owns a single unpublished sheet. The producer receives the
// next part number immediately, while the renderer consumes the previous part.
// Only finishing or explicitly taking over can publish a project change.
export function drawingStream() {
  let feed: Feed | undefined
  let busy = false
  async function send(args: Args, ctx: Context): Promise<Args> {
    const { store, project, signal, guard, origin, ask } = ctx
    guard()
    signal.throwIfAborted()
    const external = origin === '外部 MCP 客户端'
    if (args.part === 1 && feed?.settled) {
      if (!external) throw Error('本轮画布已结束，请勿重复创建。')
      feed = undefined
    }
    const last = args.last === true
    const drawing = String(args.drawing)
    if (feed) {
      const f = feed
      if (f.projectId !== project.id || f.key !== args.stream) throw Error('本次绘图未授权。')
      if (currentDrawing()?.manual) {
        await waitForHandoff(f.job)
        guard()
        signal.throwIfAborted()
      }
      if (f.settled || currentDrawing()?.queue.job !== f.job) return f.result
      if (args.part !== f.next || !f.job.pending) throw Error('请按顺序发送第 ' + f.next + ' 批新增图元。')
      for (const key of ['width', 'height', 'title'] as const)
        if (args[key] !== undefined && args[key] !== f.size[key]) throw Error('同一轮绘图不可更换画布。')
      if (f.length + drawing.length > drawingLimit) throw Error('绘图指令总长度超限。')
      const previous = f.job.target
      const activeIds = new Set(previous.nodes.map((n) => n.id))
      const names = new Map([...f.names].filter(([, id]) => activeIds.has(id)))
      const batch = drawDiagram({ ...f.size, drawing }, names, previous)
      checkAdditions(previous, batch, f.next)
      const target = {
        ...previous,
        nodes: [...previous.nodes, ...batch.nodes],
        edges: [...previous.edges, ...batch.edges],
      }
      validateTarget(store.get().data?.projects.find((p) => p.id === project.id) ?? project, target)
      extendDrawing(f.job, target, last)
      f.names = names
      f.length += drawing.length
      f.next++
      f.idle = Date.now() + (external && last ? 112000 : 120000)
    } else {
      if (args.part !== 1 || args.stream) throw Error('请从第 1 批开始绘制。')
      if (currentDrawing()) throw Error('其他绘图正在进行。')
      const names = new Map<string, string>()
      const target = drawDiagram(args, names)
      const selected = project.plots?.find((plot) => plot.id === project.plotId) ?? project.plots?.[0]
      const before =
        project.view === 'plots' &&
        selected?.kind === 'diagram' &&
        !selected.nodes.length &&
        !selected.edges.length
          ? selected
          : undefined
      if (before) target.id = before.id
      validateTarget(project, target)
      let options = drawingOptions(args)
      if (external) {
        const choice = await ask(
          {
            projectId: project.id,
            project: project.name,
            origin,
            title: streamTool.title,
            description:
              (before ? '在当前空白画布' : '在新画布') +
              '上逐步绘制。仅授权本轮向这张图添加内容，可以随时接管或取消。',
            fields: [
              ['画布', target.name],
              ['尺寸', args.width + ' × ' + args.height],
            ],
            drawing: options,
            button: streamTool.button,
          },
          signal,
        )
        if (!choice) return { status: 'cancelled' }
        if (typeof choice === 'object' && 'drawing' in choice) options = choice.drawing
      }
      guard()
      const latest = store.get().data?.projects.find((p) => p.id === project.id)
      if (
        before &&
        (latest?.plotId !== project.plotId ||
          JSON.stringify(latest?.plots?.find((d) => d.id === before.id)) !== JSON.stringify(before))
      )
        throw Error('当前画布已被修改。')
      if (currentDrawing()) throw Error('其他绘图正在进行。')
      const job = { target, before, pending: !last }
      const f: Feed = {
        job,
        projectId: project.id,
        next: 2,
        length: drawing.length,
        names,
        size: { title: String(args.title), width: Number(args.width), height: Number(args.height) },
        idle: Date.now() + 120000,
        key: external ? crypto.randomUUID() : undefined,
        result: Promise.resolve({ status: 'cancelled' }),
        settled: false,
      }
      feed = f
      f.result = runOnCanvas({
        project,
        store,
        guard,
        job,
        signal,
        options,
        active: () => {
          if (!external && currentDrawing()?.manual) f.idle = Date.now() + 120000
          return (!job.pending && !external) || Date.now() < f.idle
        },
      })
        .then(async (result): Promise<Args> => {
          if (!result || result.outcome === 'taken_over') ctx.stopped?.()
          if (!result || signal.aborted) return { status: 'cancelled' }
          guard()
          let saved: Args | undefined
          store.editProject(project.id, (p) => {
            saved = saveDrawing(p, job, result)
            p.plotId = job.target.id
          })
          if (!saved || !(await store.flush())) throw Error('画布尚未保存，请在 Vell 核对。')
          return { ...saved, status: 'saved' }
        })
        .finally(() => {
          f.settled = true
        })
      // Cancellation or manual takeover may finish while the producer is thinking.
      void f.result.catch(() => {})
    }
    if (last || currentDrawing()?.queue.job !== feed.job) return feed.result
    return {
      status: 'drawing',
      nextPart: feed.next,
      ...(feed.key && { stream: feed.key }),
      nodeCount: feed.job.target.nodes.length,
      edgeCount: feed.job.target.edges.length,
    }
  }
  return async (args: Args, context: Context) => {
    if (busy) throw Error('请等待上一批绘图指令返回。')
    if (args.part === 64 && args.last !== true) throw Error('第 64 批必须是最后一批。')
    busy = true
    try {
      return await send(args, context)
    } finally {
      busy = false
    }
  }
}
