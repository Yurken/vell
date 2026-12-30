import type { Project } from '../../shared/model'
import { askOnce, type Ask } from '../actions/approval'
import { actions } from '../actions/catalog'
import { requestDrawing } from '../actions/drawings'
import { drawingStream } from '../actions/streamDiagram'
import { object, validate, type Args } from '../mcp/access'
import { diagramInfo, saveDrawing } from '../mcp/domain/visuals'
import type { Diagram } from '../plots/diagram'
import type { WorkspaceStore } from '../workspace/store'

function schema(name: string, omit: string[]) {
  const spec = actions.find((s) => s.name === name)!.inputSchema
  const properties = { ...spec.properties }
  for (const key of omit) delete properties[key]
  return { ...spec, properties, required: spec.required.filter((key) => !omit.includes(key)) }
}

const edit = schema('vell_edit_diagram', ['plotId'])
// No caller-supplied project IDs, file paths, or references to another canvas.
export const canvasTools = {
  stream: schema('vell_stream_diagram', ['stream']),
  edit: {
    ...edit,
    properties: { ...edit.properties, speed: { type: 'integer', enum: [1, 2, 4] } },
  },
}
export type CanvasCall = {
  type: 'canvas'
  key: string
  name: 'vell_stream_diagram' | 'vell_current_diagram' | 'vell_edit_diagram'
  args: Args
}
export function canvasTurn(store: WorkspaceStore, initial: Project, signal: AbortSignal, ask: Ask = askOnce) {
  let blocked = false
  let inspected: Diagram | undefined
  const stream = drawingStream()
  function current() {
    signal.throwIfAborted()
    const { data, status } = store.get()
    const p = data?.projects.find((x) => x.id === initial.id)
    if (
      !p ||
      data?.active !== initial.id ||
      data.settings.tools === false ||
      status === 'error' ||
      status === 'conflict' ||
      p.sessionId !== initial.sessionId ||
      p.messages.some((m) => m.busy) ||
      document.documentElement.dataset.vellLocked
    )
      throw Error('画布未授权或项目已变化。')
    return p
  }
  function selected() {
    const p = current()
    const plot = p.plots?.find((d) => d.id === p.plotId) ?? p.plots?.[0]
    if (p.view !== 'plots' || plot?.kind !== 'diagram') throw Error('请先打开要修改的画布。')
    return plot
  }
  function guardSelection(snapshot: Diagram) {
    if (JSON.stringify(selected()) !== JSON.stringify(snapshot)) throw Error('画布已变化，请重新核对。')
  }
  function cancel() {
    blocked = true
    return { status: 'cancelled' }
  }
  return async ({ name, args }: CanvasCall): Promise<Args> => {
    const p = current()
    if (blocked && !(name === 'vell_stream_diagram' && Number(args.part) > 1)) return cancel()
    let result: Args
    if (name === 'vell_stream_diagram') {
      validate(canvasTools.stream, args)
      result = await stream(args, {
        store,
        project: p,
        signal,
        origin: 'Codex',
        guard: current,
        ask,
        stopped: () => {
          blocked = true
        },
      })
    } else if (name === 'vell_current_diagram') {
      validate(
        {
          type: 'object',
          properties: { itemOffset: { type: 'integer', minimum: 0 } },
          additionalProperties: false,
        },
        args,
      )
      const plot = selected()
      if (!inspected || JSON.stringify(plot) !== JSON.stringify(inspected)) {
        if (
          !(await ask(
            {
              origin: 'Codex',
              projectId: p.id,
              project: p.name,
              title: '查看当前画布',
              description:
                '本轮 Codex 可读取当前画布的文字、图形和连线位置，按你的要求直接修改。移除元素会另行确认。不发送图片或原始文件。',
              fields: [['画布', plot.name]],
              button: '允许查看',
            },
            signal,
          ))
        )
          return cancel()
        guardSelection(plot)
        inspected = plot
      }
      return { title: plot.name, ...diagramInfo(plot, Number(args.itemOffset ?? 0)) }
    } else if (name === 'vell_edit_diagram') {
      validate(canvasTools.edit, args)
      const before = inspected
      if (!before) throw Error('请先用 vell_current_diagram 核对当前画布。')
      guardSelection(before)
      const prepared = await requestDrawing({
        store,
        project: p,
        name,
        title: '修改当前画布',
        origin: 'Codex',
        args: { ...args, projectId: p.id, plotId: before.id },
        signal,
        ask,
        guard: () => {
          if (selected().id !== before.id) throw Error('目标画布已切换。')
        },
      })
      if (!prepared) return cancel()
      current()
      let info: Args | undefined
      store.editProject(p.id, (project) => {
        info = saveDrawing(project, prepared.job, prepared.result)
      })
      if (!info || !(await store.flush())) throw Error('画布尚未保存，请核对本地更改。')
      result = { ...info, status: 'saved' }
    } else throw Error('未授权的画布操作。')
    if (result.status === 'cancelled' || (object(result.drawing) && result.drawing.outcome === 'taken_over'))
      blocked = true
    if (result.status === 'saved') inspected = undefined
    const response = { ...result }
    delete response.plotId
    return response
  }
}
