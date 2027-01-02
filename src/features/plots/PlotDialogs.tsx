import { useMemo, useRef, useState } from 'react'
import { FileUp, FlaskConical, ClipboardPaste } from 'lucide-react'
import { CancelEdit, TaskPanel } from '../../shared/Dialog'
import { currentDraft, type EditProject, type Project } from '../../shared/model'
import { destination, InsertionFields } from '../experiments/InsertionFields'
import { parsePlotTable, plotBytes, runPlotText } from './data'
import { checkPlotLimit, createPlot, type ScientificPlot, type ResearchFigure } from './model'
import { maxLabel } from './options'
import { exportPlot, insertPlot } from './output'

type InputMode = 'paste' | 'runs' | 'file'
const inputs = [
  ['file', '导入 CSV / TSV', FileUp],
  ['paste', '粘贴数据', ClipboardPaste],
  ['runs', '从实验绘图', FlaskConical],
] as const

const message = (e: unknown) => (e instanceof Error ? e.message : '操作失败，请重试。')

export function DataDialog({
  project,
  plot,
  mode,
  save,
  close,
}: {
  project: Project
  plot?: ScientificPlot
  mode: InputMode
  save: (plot: ScientificPlot) => void
  close: () => void
}) {
  const [method, select] = useState(mode)
  const [name, setName] = useState(plot?.name ?? '')
  const [manual, change] = useState(plot?.text ?? '')
  const [file, load] = useState({ name: '', text: '' })
  const [problem, report] = useState('')
  const [busy, wait] = useState(false)
  const [selection, setSelection] = useState(!!project.compareRuns?.length)
  const fileInput = useRef<HTMLInputElement>(null)
  const input = useMemo(() => {
    if (method === 'file') return file
    if (method === 'paste') return { name: '', text: manual }
    try {
      const selected = selection
        ? project.compareRuns?.flatMap((id) => project.runs.find((run) => run.id === id) ?? [])
        : project.runs
      return { name: '实验指标', text: runPlotText(selected ?? []) }
    } catch (err) {
      return { name: '', text: '', error: message(err) }
    }
  }, [method, project.runs, project.compareRuns, file, manual, selection])
  const preview = useMemo(() => {
    try {
      if (!input.text) return {}
      const { headers, rows } = parsePlotTable(input.text)
      return { size: rows.length + ' 行 · ' + headers.length + ' 列' }
    } catch (err) {
      return { error: message(err) }
    }
  }, [input.text])
  const error = problem || ('error' in input && input.error) || preview.error

  async function read(f: File) {
    wait(true)
    report('')
    load({ name: '', text: '' })
    try {
      if (f.size > plotBytes) throw Error('文件超过 512 KiB，请减少行数或列数。')
      load({ name: f.name, text: await f.text() })
    } catch (e) {
      report(message(e))
    } finally {
      wait(false)
    }
  }
  function submit() {
    try {
      const from =
        method === 'runs'
          ? '实验数据快照'
          : method === 'file'
            ? input.name
            : plot?.text === input.text
              ? plot.source
              : '手工数据'
      const next = createPlot(name || input.name.replace(/\.(csv|tsv)$/i, ''), input.text, from, plot)
      if (method === 'runs' && !plot) next.kind = 'bar'
      checkPlotLimit(project, next)
      save(next)
      close()
    } catch (err) {
      report(message(err))
    }
  }

  return (
    <TaskPanel placement="wide" title={plot ? '编辑绘图数据' : '导入绘图数据'} onClose={close} draft={{ name, manual }}>
      <div className="segments plot-methods" role="group" aria-label="数据来源">
        {inputs.map(([key, label, Icon]) => (
          <button
            key={key}
            aria-pressed={key === method}
            disabled={busy}
            onClick={() => {
              select(key)
              report('')
            }}
          >
            <Icon />
            {key === 'paste' && plot ? '编辑表格' : label}
          </button>
        ))}
      </div>
      <label className="row">
        图名
        <input
          className="field fill"
          maxLength={maxLabel}
          value={name}
          placeholder={input.name.replace(/\.(csv|tsv)$/i, '') || '未命名图'}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {method === 'file' && (
        <div className="row">
          <input
            hidden
            ref={fileInput}
            type="file"
            aria-label="选择绘图文件"
            accept=".csv,.tsv,text/csv,text/tab-separated-values"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void read(f)
            }}
          />
          <button className="btn" data-focus disabled={busy} onClick={() => fileInput.current?.click()}>
            <FileUp />
            {busy ? '正在读取' : '选择文件'}
          </button>
          <span className={file.name ? 'muted cut' : 'hint'}>{file.name || 'UTF-8 · 最多 512 KiB'}</span>
        </div>
      )}
      {method === 'runs' && (
        <>
          <div className="row wrap">
            <select
              aria-label="实验范围"
              value={selection ? 'selected' : 'all'}
              onChange={(e) => {
                setSelection(e.target.value === 'selected')
                report('')
              }}
            >
              <option value="all">全部实验</option>
              {!!project.compareRuns?.length && <option value="selected">已勾选的实验</option>}
            </select>
            <span className="hint">仅导入已记录的数值指标，单位不同的指标分列。</span>
          </div>
        </>
      )}
      {(method === 'paste' || input.text) && (
        <textarea
          key={method}
          className="field plot-text"
          aria-label="绘图数据"
          data-focus={method === 'paste' ? '' : undefined}
          readOnly={method !== 'paste'}
          value={input.text}
          spellCheck={false}
          wrap="off"
          rows={9}
          placeholder={
            '从表格粘贴，第一行为列名。也可以用逗号分隔。\n\n时间 (s),信号 (mV),标准差\n1,0.5,0.03\n2,0.7,0.02'
          }
          onChange={(e) => {
            change(e.target.value)
            report('')
          }}
        />
      )}
      {error && (
        <p className="red" role="alert">
          {String(error)}
        </p>
      )}
      <div className="actions">
        <span className="muted fill" role="status">
          {preview.size ?? ''}
        </span>
        <CancelEdit />
        <button className="btn primary" disabled={busy || !input.text || !!preview.error} onClick={submit}>
          {plot ? '应用数据' : '创建图表'}
        </button>
      </div>
    </TaskPanel>
  )
}

export function OutputDialog({
  project,
  edit,
  plot,
  svg,
  insert,
  close,
  done,
}: {
  project: Project
  edit: EditProject
  plot: ResearchFigure
  svg: SVGSVGElement
  insert: boolean
  close: () => void
  done: () => void
}) {
  const [target, setTarget] = useState(() => destination(currentDraft(project)))
  const [caption, setCaption] = useState(plot.kind === 'diagram' ? plot.name : plot.title || plot.name)
  const [format, setFormat] = useState<'svg' | 'canvas' | 300 | 600>('svg')
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  async function submit() {
    wait(true)
    report('')
    try {
      if (insert) await insertPlot(svg, caption, plot.width, project, edit, target)
      else await exportPlot(svg, plot.name, plot.width, format)
      close()
      if (insert) done()
    } catch (e) {
      report(message(e))
    } finally {
      wait(false)
    }
  }
  const box = svg.viewBox.baseVal
  const size =
    format === 'svg' || insert
      ? plot.width + ' × ' + Number(((plot.width * box.height) / box.width).toFixed(1)) + ' mm'
      : format === 'canvas'
        ? box.width + ' × ' + box.height + ' px'
        : Math.round((plot.width * format) / 25.4) +
          ' × ' +
          Math.round((((plot.width * format) / 25.4) * box.height) / box.width) +
          ' px'
  return (
    <TaskPanel
      compact={!insert}
      title={insert ? '插入文稿' : '导出图片'}
      draft={insert && !busy ? caption : undefined}
      onClose={() => {
        if (!busy) close()
      }}
    >
      {insert ? (
        <>
          <InsertionFields project={project} target={target} setTarget={setTarget} />
          <label>
            图注
            <input
              data-focus
              className="field"
              value={caption}
              disabled={busy}
              onChange={(e) => setCaption(e.target.value)}
            />
          </label>
        </>
      ) : (
        <label className="row between">
          格式
          <select
            aria-label="导出格式"
            value={format}
            data-focus
            disabled={busy}
            onChange={(e) => {
              const value = e.target.value
              setFormat(value === 'svg' || value === 'canvas' ? value : value === '300' ? 300 : 600)
            }}
          >
            <option value="svg">SVG 矢量图</option>
            {plot.kind === 'diagram' && <option value="canvas">PNG · 画布尺寸</option>}
            <option value="300">PNG · 300 dpi</option>
            <option value="600">PNG · 600 dpi</option>
          </select>
        </label>
      )}
      <div className="field-group">
        <span className="muted">
          {size}
          {insert && ' · PNG · 300 dpi'}
        </span>
        {insert && (
          <p className="hint">
            插入的是快照，<strong>修改原图后文稿不会同步更新。</strong>
          </p>
        )}
      </div>
      {error && (
        <p className="red" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <CancelEdit />
        <button
          className="btn primary"
          disabled={busy || (insert && !caption.trim())}
          onClick={() => void submit()}
        >
          {busy ? '正在处理…' : insert ? '插入' : '导出'}
        </button>
      </div>
    </TaskPanel>
  )
}
