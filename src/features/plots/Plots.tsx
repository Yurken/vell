import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Ref } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FilePenLine,
  FileInput,
  ScanLine,
  Sparkles,
  MessageSquareText,
  LayoutTemplate,
  ChartNoAxesCombined,
  PanelRight,
  Plus,
  Redo2,
  TableProperties,
  Trash2,
  Undo2,
  Play,
} from 'lucide-react'
import { uid, type EditProject, type Go, type Prepare, type Project } from '../../shared/model'
import { CancelEdit, Dialog, TaskPanel } from '../../shared/Dialog'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { writePlot } from '../workspace/edits'
import type { Hit } from '../workspace/find'
import { parsePlotTable, type PlotTable } from './data'
import {
  addPlot,
  checkPlotLimit,
  plotRequest,
  remap,
  type ScientificPlot,
  type ResearchFigure,
} from './model'
import { analyse, type Analysis } from './science'
import { Figure, fitLabel } from './Figure'
import { DataDialog, OutputDialog } from './PlotDialogs'
import { PlotMenu } from './PlotMenu'
import { maxLabel } from './options'
import { Controls, KindPicker } from './Controls'
import { Gallery } from './Gallery'
import { DiagramBoard, type CaptionEdit } from './DiagramBoard'
import { drawDiagram } from './drawing'
import { traceAccept, traceFile } from './traceDiagram'
import { saveDrawing } from '../mcp/domain/visuals'
import type { DrawingJob, DrawingResult } from './drawingPlan'
import { emptyDiagram } from './diagram'
import { LiveDrawing } from './LiveDrawing'
import { ProposalDrawing } from './ProposalDrawing'
import type { Assistant } from '../assistant/useAssistant'
import {
  currentDrawing,
  drawingOptions,
  drawingUndo,
  runDrawing,
  subscribeDrawing,
  type DrawingSession,
} from './drawingSession'
import './plots.css'

type Props = {
  assistant: Pick<Assistant, 'drawingPreview' | 'backgroundDrawing' | 'dismissDrawing' | 'stop'>
  project: Project
  edit: EditProject
  go: Go
  notify: (message: string) => void
  prepare: Prepare
  pick: (hit: Hit) => void
}
type Actions = {
  hidden: boolean
  manual?: DrawingSession
  importDrawing: () => void
  traceDrawing: () => void
  create: (target: ResearchFigure) => void
  start: (mode: 'templates' | 'import') => void
}

export default function Plots(props: Props) {
  return <ProjectPlots key={props.project.id} {...props} />
}

function ProjectPlots(props: Props) {
  const { project, edit, notify } = props
  const session = useSyncExternalStore(subscribeDrawing, currentDrawing)
  const running = session?.projectId === project.id
  const preview = !session && !props.assistant.drawingPreview?.background && props.assistant.drawingPreview
  const showingDrawing = (running && !session.manual) || !!preview
  const page = useRef<HTMLDivElement>(null)
  const wasDrawing = useRef(false)
  useLayoutEffect(() => {
    // Keep the mounted editor's selection, scroll position and undo stack.
    // Only restore keyboard control if the disappearing player had focus.
    if (wasDrawing.current && !showingDrawing && document.activeElement === document.body)
      page.current?.querySelector<SVGSVGElement>('.diagram-overlay')?.focus({ preventScroll: true })
    wasDrawing.current = showingDrawing
  }, [showingDrawing])
  useEffect(() => {
    const element = page.current
    return () => {
      queueMicrotask(() => {
        const task = currentDrawing()
        if (task?.manual && task.projectId === project.id && !element?.isConnected) task.finish()
      })
    }
  }, [project.id])
  const drawingFile = useRef<HTMLInputElement>(null)
  const reference = useRef<HTMLInputElement>(null)
  const [mode, start] = useState<'templates' | 'import'>()
  // The first canvas stays local until edited. Opening the tab alone creates no project record.
  const [blank, setBlank] = useState(() => emptyDiagram())
  const plots = project.plots ?? []
  const selected = plots.find(({ id }) => project.plotId === id) ?? plots[0]

  function create(target: ResearchFigure) {
    try {
      checkPlotLimit(project, target)
      edit((p) => addPlot(p, target))
      if (target.id === blank.id) setBlank(emptyDiagram())
      start(undefined)
    } catch (error) {
      notify(error instanceof Error ? error.message : '无法创建图表。')
    }
  }
  const plot = selected ?? blank
  return (
    <div className="plot-page" ref={page}>
      {running && !session.manual && <LiveDrawing session={session} notify={notify} />}
      {preview && (
        <ProposalDrawing
          key={preview.id}
          preview={preview}
          project={project}
          edit={edit}
          pick={props.pick}
          notify={notify}
          background={() => props.assistant.backgroundDrawing(true)}
          dismiss={props.assistant.dismissDrawing}
          stop={props.assistant.stop}
        />
      )}
      <input
        type="file"
        ref={reference}
        hidden
        aria-label="选择重绘参考图"
        accept={traceAccept}
        onChange={async (e) => {
          const input = e.currentTarget
          const file = input.files?.[0]
          input.value = ''
          if (!file) return
          try {
            const target = await traceFile(file)
            if (!input.isConnected || document.documentElement.dataset.vellLocked) return
            checkPlotLimit(project, target)
            const job: DrawingJob = { target }
            const save = (outcome: DrawingResult) => edit((p) => {
              saveDrawing(p, job, outcome)
            })
            const result = await runDrawing({
              project, edit, job, options: drawingOptions(),
              handoff: { save, check: (next) => checkPlotLimit(project, next) },
            })
            if (result) save(result)
          } catch (error) {
            notify(error instanceof Error ? error.message : '无法重绘，请选择清晰的浅底示意图。')
          }
        }}
      />
      <input
        type="file"
        ref={drawingFile}
        hidden
        aria-label="选择 Vell 绘图文件"
        accept=".json"
        onChange={async (e) => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (!file) return
          try {
            if (file.size > 256 * 1024) throw Error('绘图文件不能超过 256 KB。')
            create(drawDiagram(JSON.parse(await file.text())))
          } catch (error) {
            notify(
              error instanceof Error && !(error instanceof SyntaxError)
                ? error.message
                : '请选择有效的 Vell 绘图 JSON 文件。',
            )
          }
        }}
      />
      <Editor
        hidden={showingDrawing}
        manual={running && session.manual && plot.id === session.queue.job.target.id ? session : undefined}
        importDrawing={() => drawingFile.current?.click()}
        traceDrawing={() => reference.current?.click()}
        key={plot.id}
        {...props}
        plot={plot}
        create={create}
        start={start}
      />
      {mode === 'templates' && (
        <TaskPanel placement="wide" title="从模板新建" onClose={() => start(undefined)}>
          <Gallery create={create} />
        </TaskPanel>
      )}
      {mode === 'import' && (
        <DataDialog project={project} mode="file" save={create} close={() => start(undefined)} />
      )}
    </div>
  )
}

function DataPreview({
  table,
  plot,
  data,
  open,
}: {
  table: PlotTable
  plot: ScientificPlot
  data?: Analysis
  open: () => void
}) {
  const [page, setPage] = useState(0)
  const start = page * 50
  const { rows, headers } = table
  const selected = new Set(plot.ys)
  if (!['histogram', 'box'].includes(plot.kind)) selected.add(plot.x)
  if (plot.error) selected.add(plot.error)
  return (
    <section className="plot-preview">
      <div className="row">
        <ToolbarIcon label="编辑绘图数据" onClick={open}>
          <TableProperties />
        </ToolbarIcon>
        <span className="cut">{plot.source}</span>
        <span className="muted">
          {rows.length} 行 · {headers.length} 列
        </span>
        {!!data?.missing && <span className="muted">{data.missing} 个缺失值</span>}
        <div className="fill" />
        {rows.length > 50 && (
          <div className="row">
            <ToolbarIcon label="上一页数据" disabled={!page} onClick={() => setPage(page - 1)}>
              <ChevronLeft />
            </ToolbarIcon>
            {page + 1} / {Math.ceil(rows.length / 50)}
            <ToolbarIcon
              label="下一页数据"
              disabled={start + 50 >= rows.length}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight />
            </ToolbarIcon>
          </div>
        )}
      </div>
      <div className="scroller" key={page} tabIndex={0} role="region" aria-label="绘图数据预览">
        <table>
          <thead>
            <tr>
              <th>#</th>
              {headers.map((s) => (
                <th key={s} scope="col" data-used={selected.has(s)}>
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(start, start + 50).map((row, i) => (
              <tr key={i}>
                <th scope="row">{start + i + 1}</th>
                {row.map((cell, j) => (
                  <td key={j}>{cell || '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Editor({
  assistant,
  hidden,
  manual,
  project,
  edit,
  go,
  prepare,
  notify,
  pick,
  plot,
  start,
  create,
  importDrawing,
  traceDrawing,
}: Props & Actions & { plot: ResearchFigure }) {
  const [dialog, show] = useState<'data' | 'delete' | 'insert' | 'export'>()
  const close = () => show(undefined)
  const [settings, toggle] = useState(true)
  const svg = useRef<SVGSVGElement>(null)
  const [past, setPast] = useState<ResearchFigure[]>([])
  const [future, setFuture] = useState<ResearchFigure[]>([])
  const external = drawingUndo(project.id, plot)
  const [seen, setSeen] = useState<ResearchFigure>()
  if (external && seen !== external) {
    setSeen(external)
    setPast([...past.slice(-29), external])
    setFuture([])
  }
  const beforeTyping = useRef<{
    original: CaptionEdit
    past: ResearchFigure[]
    future: ResearchFigure[]
  } | null>(null)
  const saved = !!project.plots?.length
  function handBack(resume: boolean) {
    if (plot.kind !== 'diagram') return
    try {
      manual?.handBack(plot, resume)
    } catch (error) {
      notify(error instanceof Error ? error.message : '无法继续绘制。')
    }
  }
  function update(next: ResearchFigure) {
    const value = { ...next, updated: Math.max(plot.updated + 1, Date.now()) }
    if (saved) edit(writePlot(value))
    else create(value)
  }
  function commit(next: ResearchFigure, original?: CaptionEdit) {
    if (next.kind === 'diagram') {
      try {
        checkPlotLimit(project, next)
      } catch (error) {
        notify(error instanceof Error ? error.message : '无法保存绘图。')
        return
      }
    }
    // Persist each keystroke, but keep a single undo step for the entire caption edit.
    const history = beforeTyping.current
    if (!original || history?.original !== original) {
      beforeTyping.current = original ? { original, past, future } : null
      setPast([...past.slice(-29), plot])
      setFuture([])
    } else if (
      next.kind === 'diagram' &&
      next[original.collection].find((item) => item.id === original.id)?.label === original.label
    ) {
      setPast(history.past)
      setFuture(history.future)
      beforeTyping.current = null
    }
    update(next)
  }
  function undo() {
    if (!past.length) return
    setFuture([plot, ...future])
    setPast(past.slice(0, -1))
    update(past.at(-1)!)
  }
  function redo() {
    if (!future.length) return
    setPast([...past, plot])
    setFuture(future.slice(1))
    update(future[0])
  }
  const text = plot.kind === 'diagram' ? undefined : plot.text
  const table = useMemo(() => (text ? parsePlotTable(text) : undefined), [text])
  const result = useMemo(() => {
    if (!table || plot.kind === 'diagram') return {}
    try {
      return { data: analyse(plot, table) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : '请检查数据列。' }
    }
  }, [plot, table])
  const ready = plot.kind === 'diagram' ? plot.nodes.length + plot.edges.length > 0 : !!result.data
  async function play() {
    if (plot.kind !== 'diagram' || !ready) return
    try {
      await runDrawing({ project, edit, job: { target: plot, replay: true }, options: drawingOptions() })
    } catch (e) {
      notify(e instanceof Error ? e.message : '回放失败。')
    }
  }
  function ask() {
    if (plot.kind === 'diagram' || !table) return
    const request = plotRequest(plot, table)
    if (request.materials[0].text.length > 120000) return notify('已选数据较多，请减少行数后再分析。')
    prepare(request)
  }
  function remove() {
    edit((p) => {
      p.plots = p.plots?.filter((item) => item.id !== plot.id)
      p.plotId = p.plots?.[0]?.id
    })
  }
  return (
    <div className="plot-editor" hidden={hidden}>
      {manual ? (
        <div className="plot-bar row drawing-handoff" role="group" aria-label="已接管画布">
          <span className="cut muted" role="status">
            已接管画布
          </span>
          <ToolbarIcon label="撤销绘图更改" disabled={!past.length} onClick={undo}>
            <Undo2 />
          </ToolbarIcon>
          <ToolbarIcon label="重做绘图更改" disabled={!future.length} onClick={redo}>
            <Redo2 />
          </ToolbarIcon>
          <div className="fill" />
          <button className="btn" onClick={() => handBack(false)}>
            结束绘制
          </button>
          <button className="btn primary" onClick={() => handBack(true)}>
            让 AI 继续
          </button>
        </div>
      ) : (
        <div className="plot-bar row" role="group" aria-label="绘图管理">
          <PlotMenu
            label="文件"
            items={[
              { label: '新建画布', icon: Plus, onSelect: () => create(emptyDiagram()) },
              { label: '从模板新建', icon: LayoutTemplate, onSelect: () => start('templates') },
              { label: '描摹轮廓', icon: ScanLine, onSelect: traceDrawing },
              'separator',
              { label: '导入 Vell 绘图', icon: FileInput, onSelect: importDrawing },
              { label: '导入绘图数据', icon: ChartNoAxesCombined, onSelect: () => start('import') },
              'separator',
              {
                label: '复制当前图',
                icon: Copy,
                disabled: !saved,
                onSelect: () => create({ ...plot, id: uid(), updated: Date.now() }),
              },
              {
                label: '删除当前图',
                icon: Trash2,
                danger: true,
                disabled: !saved,
                onSelect: () => show('delete'),
              },
            ]}
          />
          <div className="vr" />
          <div className="plot-title row">
            {plot.kind === 'diagram' && (
              <input
                aria-label="画布名称"
                maxLength={maxLabel}
                value={plot.name}
                placeholder="未命名画布"
                onChange={(e) => commit({ ...plot, name: e.target.value })}
                onBlur={() => {
                  if (!plot.name.trim()) commit({ ...plot, name: '未命名画布' })
                }}
                onKeyDown={(e) => {
                  if (!e.nativeEvent.isComposing && e.key === 'Enter') e.currentTarget.blur()
                }}
              />
            )}
            <select
              aria-label="切换绘图"
              value={plot.id}
              disabled={!saved}
              onChange={(e) => {
                const selected = project.plots?.find((p) => p.id === e.target.value)
                if (selected)
                  pick({ tab: 'plots', category: '绘图', title: selected.name, plotId: selected.id })
              }}
            >
              {(saved ? project.plots! : [plot]).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="vr" />
          <div className="row plot-history" role="group" aria-label="编辑历史">
            <ToolbarIcon label="撤销绘图更改" disabled={!past.length} onClick={undo}>
              <Undo2 />
            </ToolbarIcon>
            <ToolbarIcon label="重做绘图更改" disabled={!future.length} onClick={redo}>
              <Redo2 />
            </ToolbarIcon>
          </div>
          <div className="row plot-outputs" role="group" aria-label="分析与输出">
            {assistant.drawingPreview?.background && (
              <ToolbarIcon label="返回绘图预览" onClick={() => assistant.backgroundDrawing(false)}>
                <Sparkles />
              </ToolbarIcon>
            )}
            {plot.kind === 'diagram' ? (
              <ToolbarIcon label="回放绘制过程" disabled={!ready} onClick={() => void play()}>
                <Play />
              </ToolbarIcon>
            ) : (
              <ToolbarIcon label="请 Vell 分析绘图数据" disabled={!ready} onClick={ask}>
                <MessageSquareText />
              </ToolbarIcon>
            )}
            <ToolbarIcon label="插入文稿" disabled={!ready} onClick={() => show('insert')}>
              <FilePenLine />
            </ToolbarIcon>
            <ToolbarIcon label="导出图片" disabled={!ready} onClick={() => show('export')}>
              <Download />
            </ToolbarIcon>
            {plot.kind !== 'diagram' && (
              <ToolbarIcon
                label="绘图设置"
                aria-pressed={settings}
                className={settings ? 'on' : ''}
                onClick={() => toggle(!settings)}
              >
                <PanelRight />
              </ToolbarIcon>
            )}
          </div>
        </div>
      )}
      {plot.kind === 'diagram' ? (
        <DiagramBoard diagram={plot} svgRef={svg} save={commit} notify={notify} undo={undo} redo={redo} />
      ) : (
        <DataBoard
          plot={plot}
          table={table!}
          result={result}
          settings={settings}
          svg={svg}
          change={(patch) => commit({ ...plot, ...patch })}
          toggle={toggle}
          showData={() => show('data')}
        />
      )}
      {dialog === 'data' && plot.kind !== 'diagram' && (
        <DataDialog project={project} plot={plot} mode="paste" save={commit} close={close} />
      )}
      {dialog === 'delete' && (
        <Dialog title="删除当前图？" onClose={close} compact>
          <p>将删除“{plot.name}”。文稿中已插入的图片会保留。</p>
          <div className="actions">
            <CancelEdit />
            <button className="btn red" onClick={remove}>
              删除
            </button>
          </div>
        </Dialog>
      )}
      {(dialog === 'export' || dialog === 'insert') && svg.current && (
        <OutputDialog
          project={project}
          edit={edit}
          svg={svg.current}
          plot={plot}
          insert={dialog === 'insert'}
          close={close}
          done={() => go('write')}
        />
      )}
    </div>
  )
}

function DataBoard({
  plot,
  table,
  result,
  settings,
  svg,
  change,
  toggle,
  showData,
}: {
  plot: ScientificPlot
  table: PlotTable
  result: { data?: Analysis; error?: string }
  settings: boolean
  svg: Ref<SVGSVGElement>
  change: (patch: Partial<ScientificPlot>) => void
  toggle: (value: boolean) => void
  showData: () => void
}) {
  const data = result.data
  const note = data?.fit
    ? fitLabel(data.fit)
    : data?.bins
      ? data.bins.length + ' 个等宽区间 · 最后一个区间含右端点'
      : data?.boxes
        ? '中位数与四分位区间 · 须线延至 1.5 倍四分位距内最远观测值'
        : plot.error
          ? '误差线 ± ' + plot.error
          : ''
  return (
    <div className="plot-stage">
      <div className="plot-work">
        <KindPicker
          current={plot.kind}
          choose={(kind) => {
            if (kind !== plot.kind) change(remap(table, kind, plot))
          }}
        />
        <div className="plot-canvas">
          {data ? (
            <>
              <div className="plot-paper">
                <Figure plot={plot} data={data} svgRef={svg} />
              </div>
              {note && <p className="plot-note">{note}</p>}
            </>
          ) : (
            <div className="empty">
              <p role="alert">{result.error}</p>
              {!settings && (
                <button className="btn" onClick={() => toggle(true)}>
                  调整数据列
                </button>
              )}
            </div>
          )}
        </div>
        <DataPreview key={plot.text} table={table} plot={plot} data={data} open={showData} />
      </div>
      {settings && <Controls table={table} plot={plot} change={change} />}
    </div>
  )
}
