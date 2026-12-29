import { useMemo, useRef, useState, type Ref } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FilePenLine,
  MessageSquareText,
  LayoutTemplate,
  ChartNoAxesCombined,
  PanelRight,
  Plus,
  Redo2,
  TableProperties,
  Trash2,
  Undo2,
} from 'lucide-react'
import { uid, type EditProject, type Go, type Prepare, type Project } from '../../shared/model'
import { CancelEdit, Dialog } from '../../shared/Dialog'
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
import { Controls, KindPicker } from './Controls'
import { Gallery } from './Gallery'
import { DiagramBoard } from './DiagramBoard'
import { emptyDiagram, shapes } from './diagram'
import './plots.css'

type Props = {
  project: Project
  edit: EditProject
  go: Go
  notify: (message: string) => void
  prepare: Prepare
  pick: (hit: Hit) => void
}
type Actions = { create: (target: ResearchFigure) => void; start: (mode: 'templates' | 'import') => void }

export default function Plots(props: Props) {
  return <ProjectPlots key={props.project.id} {...props} />
}

function ProjectPlots(props: Props) {
  const { project, edit, notify } = props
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
    <div className="plot-page">
      <Editor key={plot.id} {...props} plot={plot} create={create} start={start} />
      {mode === 'templates' && (
        <Dialog title="从模板新建" onClose={() => start(undefined)}>
          <Gallery create={create} />
        </Dialog>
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
  project,
  edit,
  go,
  prepare,
  notify,
  pick,
  plot,
  start,
  create,
}: Props & Actions & { plot: ResearchFigure }) {
  const [dialog, show] = useState<'data' | 'delete' | 'insert' | 'export'>()
  const close = () => show(undefined)
  const [settings, toggle] = useState(true)
  const svg = useRef<SVGSVGElement>(null)
  const [past, setPast] = useState<ResearchFigure[]>([])
  const [future, setFuture] = useState<ResearchFigure[]>([])
  const saved = !!project.plots?.length
  function update(next: ResearchFigure) {
    const value = { ...next, updated: Date.now() }
    if (saved) edit(writePlot(value))
    else create(value)
  }
  function commit(next: ResearchFigure) {
    if (next.kind === 'diagram') {
      try {
        checkPlotLimit(project, next)
      } catch (error) {
        notify(error instanceof Error ? error.message : '无法保存绘图。')
        return
      }
    }
    setPast([...past.slice(-29), plot])
    setFuture([])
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
  const ready = plot.kind === 'diagram' ? plot.nodes.length > 0 : !!result.data
  function ask() {
    if (plot.kind === 'diagram') {
      const labels = new Map(
        plot.nodes.map((node, i) => [node.id, String(i + 1) + '. ' + (node.label || shapes[node.shape])]),
      )
      const links = plot.edges.map((e) =>
        [
          labels.get(e.from),
          e.arrow === 'end' ? '→' : e.arrow === 'both' ? '↔' : '—',
          labels.get(e.to),
          e.label,
        ].join(' '),
      )
      prepare({
        prompt:
          '请检查图中模块与连线是否完整，给出论文图注建议。仅依据提供的文字和连线，不推断未附带的图像内容。',
        materials: [{ label: '绘图 · ' + plot.name, text: [...labels.values(), ...links].join('\n') }],
      })
      return
    }
    if (!table) return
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
    <div className="plot-editor">
      <div className="plot-bar row wrap">
        <select
          aria-label="切换绘图"
          value={plot.id}
          disabled={!saved}
          onChange={(e) => {
            const selected = project.plots?.find((p) => p.id === e.target.value)
            if (selected) pick({ tab: 'plots', category: '绘图', title: selected.name, plotId: selected.id })
          }}
        >
          {(saved ? project.plots! : [plot]).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <ToolbarIcon label="新建画布" onClick={() => create(emptyDiagram())}>
          <Plus />
        </ToolbarIcon>
        <ToolbarIcon label="从模板新建" onClick={() => start('templates')}>
          <LayoutTemplate />
        </ToolbarIcon>
        <ToolbarIcon label="导入绘图数据" onClick={() => start('import')}>
          <ChartNoAxesCombined />
        </ToolbarIcon>
        <ToolbarIcon
          label="复制当前图"
          disabled={!saved}
          onClick={() => create({ ...plot, id: uid(), updated: Date.now() })}
        >
          <Copy />
        </ToolbarIcon>
        <ToolbarIcon label="删除当前图" disabled={!saved} onClick={() => show('delete')}>
          <Trash2 />
        </ToolbarIcon>
        <div className="vr" />
        <ToolbarIcon label="撤销绘图更改" disabled={!past.length} onClick={undo}>
          <Undo2 />
        </ToolbarIcon>
        <ToolbarIcon label="重做绘图更改" disabled={!future.length} onClick={redo}>
          <Redo2 />
        </ToolbarIcon>
        <div className="row plot-outputs">
          <ToolbarIcon
            label={plot.kind === 'diagram' ? '请 Vell 分析此图' : '请 Vell 分析绘图数据'}
            disabled={!ready}
            onClick={ask}
          >
            <MessageSquareText />
          </ToolbarIcon>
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
