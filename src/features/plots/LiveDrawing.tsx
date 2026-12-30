import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FastForward, Pause, Play, StepForward, X, MousePointer2, Sparkles, Minimize2 } from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { canvasWidth, clamp, tones, nodeLimit, edgeLimit, type Diagram } from './diagram'
import { DiagramSvg } from './DiagramSvg'
import { DrawingControls } from './DrawingControls'
import {
  intermediate,
  interpolate,
  previewPace,
  progressAt,
  type DrawingOptions,
  type Motion,
} from './drawingPlan'
import { currentDrawing, type DrawingSession } from './drawingSession'
import './liveDrawing.css'

const inks = ['#315dc3', '#008566', '#a044ae', '#be5318', '#137a94', '#b63557', '#5944bf', '#706422']

function Pointer({ step, time, sheet }: { step: Motion; time: number; sheet: Diagram }) {
  const { line, inkPath, from, to, item, origin, cursor, remove } = step
  const { travel, action } = progressAt(time)
  const width = canvasWidth(sheet)
  const color = remove ? '#bc3548' : inks[cursor]
  const pathData = line?.path ?? inkPath
  const measure = useMemo(() => {
    if (!pathData) return
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute('d', pathData)
    return { path, length: path.getTotalLength() }
  }, [pathData])
  const point =
    travel < 1
      ? interpolate(origin, from, travel)
      : measure
        ? measure.path.getPointAtLength(measure.length * action)
        : interpolate(from, to, action)
  const local = inkPath && 'shape' in item && travel === 1 ? item : undefined
  const x = clamp((point.x + (local?.x ?? 0)) / width, 1),
    y = clamp((point.y + (local?.y ?? 0)) / sheet.height, 1)
  const node = 'shape' in item && sheet.nodes.find((n) => n.id === item.id)
  return (
    <>
      <svg
        aria-hidden
        viewBox={'0 0 ' + width + ' ' + sheet.height}
        className="draw-trace"
        fill="none"
        stroke={color}
      >
        {local && action < 1 && (
          <path
            transform={`translate(${local.x} ${local.y})`}
            d={inkPath}
            pathLength="1"
            stroke={local.graphic?.stroke ?? tones[local.color][1]}
            strokeWidth={local.shape === 'pen' ? 3.4 : 0.85}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={action + ' 1'}
          />
        )}
        {node && !inkPath && travel === 1 && (
          <rect
            x={node.x}
            y={node.y}
            width={node.w}
            height={node.h}
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
            fill={color}
            fillOpacity={remove ? 0.16 : 0.045}
          />
        )}
        {line && !('shape' in item) && travel === 1 && action < 1 && (
          <path
            d={line.path}
            pathLength="1"
            stroke={remove ? color : (item.ink ?? tones[item.color][2])}
            strokeWidth={item.weight ?? 2.4}
            strokeLinecap="round"
            strokeDasharray={action + ' 1'}
          />
        )}
      </svg>
      <div
        className="drawing-pointer"
        aria-hidden
        data-cursor={cursor + 1}
        data-left={x > 0.8 || undefined}
        data-up={y > 0.84 || undefined}
        style={{ color, left: x * 100 + '%', top: y * 100 + '%', opacity: Math.min(1, 0.5 + time * 6) }}
      >
        {travel === 1 && action < 1 && (
          <i
            style={{
              opacity: 1 - action,
              transform: 'translate(-50%,-50%) scale(' + (0.52 + action * 0.8) + ')',
            }}
          />
        )}
        <svg width="20" height="23" viewBox="0 0 20 23">
          <path
            d="M1 1 18 12.3 9.8 13.2 5.4 21Z"
            fill="currentColor"
            stroke="#fff"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
        <span style={{ backgroundColor: color }}>
          <b>Vell </b>
          {cursor + 1}
        </span>
      </div>
    </>
  )
}

type ProposalSession = Pick<DrawingSession, 'queue' | 'options' | 'finish'> & {
  preview: { part?: number; interval?: number; ready: boolean; save: () => void; background: () => void }
}

export function LiveDrawing({
  session,
  notify,
}: {
  session: DrawingSession | ProposalSession
  notify: (message: string) => void
}) {
  const { queue, finish } = session
  const preview = 'preview' in session ? session.preview : undefined
  const stream = 'preview' in session ? undefined : session
  const finishStream = stream?.finish
  const [options, setOptions] = useState(session.options)
  const [paused, pause] = useState(session.options.speed === 0 && !!queue.job.replay)
  const [frame, setFrame] = useState({
    time: 0,
    sheet: queue.sheet,
    batch: queue.batch,
    done: queue.completed,
  })
  const clock = useRef(0)
  const root = useRef<HTMLDivElement>(null)
  const replay = !!queue.job.replay
  const pace = preview && previewPace(queue.total, preview.interval)
  const cursors = options.cursors || pace?.cursors || 0
  const duration = pace?.duration ?? queue.duration
  const lastSchedule = useRef({ queue, cursors: session.options.cursors })
  useLayoutEffect(() => {
    if (lastSchedule.current.queue === queue && lastSchedule.current.cursors === cursors) return
    lastSchedule.current = { queue, cursors }
    queue.changeCount(cursors)
    clock.current = 0
    setFrame({ time: 0, sheet: queue.sheet, batch: queue.batch, done: queue.completed })
  }, [queue, cursors])
  useEffect(() => {
    if (!finishStream) return
    const parent = root.current!
    parent.focus({ preventScroll: true })
    return () => {
      queueMicrotask(() => {
        if (!parent.isConnected && !currentDrawing()?.manual) finishStream()
      })
    }
  }, [finishStream])
  useEffect(() => {
    if (paused || !queue.batch.length) return
    if (!options.speed) {
      while (queue.batch.length) queue.advance()
      if (!queue.job.pending) return stream?.finish(queue.result())
      setFrame({ time: 0, sheet: queue.sheet, batch: queue.batch, done: queue.completed })
      return
    }
    let tick = 0,
      previous = performance.now()
    function step(now: number) {
      // Avoid fast-forwarding past the drawing after a hidden window resumes.
      if (now - previous >= (queue.total > 150 ? 30 : 15)) {
        clock.current += (Math.min(100, now - previous) * options.speed) / duration
        previous = now
        while (clock.current >= 1 && queue.batch.length) {
          clock.current -= 1
          queue.advance()
        }
        if (!queue.batch.length && !queue.job.pending) return stream?.finish(queue.result())
        if (!queue.batch.length) clock.current = 0
        setFrame({ time: clock.current, sheet: queue.sheet, batch: queue.batch, done: queue.completed })
        if (!queue.batch.length) return
      }
      tick = requestAnimationFrame(step)
    }
    tick = requestAnimationFrame(step)
    return () => cancelAnimationFrame(tick)
  }, [paused, options, queue, stream, duration])
  function advance() {
    if (!queue.batch.length) return
    queue.advance()
    if (!queue.batch.length && !queue.job.pending) return finish(queue.result())
    clock.current = 0
    setFrame({ time: 0, sheet: queue.sheet, batch: queue.batch, done: queue.completed })
  }
  function change(value: DrawingOptions) {
    if (value.speed === 0 && !queue.job.pending && !replay) return finish(queue.result())
    if (value.speed === 0) pause(replay)
    setOptions(value)
  }
  function togglePause() {
    if (paused && replay && !options.speed) setOptions({ ...options, speed: 1 })
    pause(!paused)
  }
  const { sheet, time, done } = frame
  const batch = frame.batch.length ? frame.batch : queue.batch
  const waiting = !batch.length && queue.job.pending
  const stage = intermediate(sheet, batch, time)
  const progress = (done + batch.length * time) / Math.max(queue.total, 1)
  const first = batch[0]
  const idleLabel = preview?.ready
    ? '草图已完成'
    : preview && !preview.part
      ? '正在整理结果'
      : '等待下一批图元'
  const label = waiting
    ? idleLabel
    : paused
      ? '已暂停'
      : first?.remove
        ? '移除元素'
        : first?.line
          ? '绘制连线'
          : first?.prior
            ? '调整元素'
            : 'shape' in first.item && first.item.shape === 'group'
              ? '绘制分区'
              : 'shape' in first.item && first.item.shape === 'text'
                ? '输入文字'
                : '绘制图形'
  const w = canvasWidth(stage)
  return (
    <div
      ref={root}
      className="plot-editor drawing-live"
      role="region"
      aria-label={preview ? '实时绘图预览' : replay ? '绘图回放' : 'Vell 正在绘图'}
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.target as Element).closest('input,select') || e.nativeEvent.isComposing) return
        if (e.key === 'Escape') finish()
        else if (e.key === ' ' && e.target === e.currentTarget) {
          e.preventDefault()
          togglePause()
        }
      }}
    >
      <div className="plot-bar row">
        <Sparkles aria-hidden />
        <strong>Vell {preview ? '绘图预览' : replay ? '回放' : '绘图'}</strong>
        <span className="vr" />
        <span className="fill cut">{queue.job.target.name}</span>
        <DrawingControls value={options} change={change} replay={replay} />
        {preview && !preview.ready && (
          <ToolbarIcon label="后台绘制" onClick={preview.background}>
            <Minimize2 />
          </ToolbarIcon>
        )}
      </div>
      <div className="diagram-viewport drawing-stage">
        <div
          className="diagram-sheet"
          data-compact={batch.length > 4 || undefined}
          style={{
            width: 'min(100cqw,' + (100 * w) / stage.height + 'cqh)',
            aspectRatio: w + '/' + stage.height,
          }}
        >
          <DiagramSvg diagram={stage} />
          {batch.map((step) => (
            <Pointer key={step.cursor} step={step} sheet={stage} time={time} />
          ))}
        </div>
        <div
          className="drawing-progress"
          role="progressbar"
          aria-label="绘制进度"
          aria-valuenow={queue.job.pending ? undefined : done}
          aria-valuemin={0}
          aria-valuemax={Math.max(queue.total, 1)}
        >
          <div style={{ transform: 'scaleX(' + (queue.job.pending ? 0 : progress) + ')' }} />
        </div>
      </div>
      <div className="row drawing-status">
        <div className="row drawing-activity" role="status">
          <MousePointer2 aria-hidden />
          {waiting ? (
            <span>{label}</span>
          ) : (
            <>
              <span>{batch.length} 个光标</span>
              <span className="drawing-phase">{label}</span>
            </>
          )}
          <span className="muted">
            {preview
              ? (preview.part ? '第 ' + preview.part + ' 批 · ' : '') +
                sheet.nodes.length +
                ' 个元素 · ' +
                sheet.edges.length +
                ' 条连线'
              : queue.job.pending
                ? '已绘制 ' + done
                : done + ' / ' + queue.total}
          </span>
        </div>
        <div className="row">
          <ToolbarIcon label={paused ? '继续绘制' : '暂停绘制'} onClick={togglePause}>
            {paused ? <Play /> : <Pause />}
          </ToolbarIcon>
          <ToolbarIcon label="绘制下一步" disabled={!paused || waiting} onClick={advance}>
            <StepForward />
          </ToolbarIcon>
          {preview ? (
            <ToolbarIcon
              label="显示整批"
              disabled={waiting}
              onClick={() => {
                while (queue.batch.length) queue.advance()
                clock.current = 0
                setFrame({ time: 0, sheet: queue.sheet, batch: queue.batch, done: queue.completed })
              }}
            >
              <FastForward />
            </ToolbarIcon>
          ) : (
            <ToolbarIcon label="立即完成" disabled={queue.job.pending} onClick={() => finish(queue.result())}>
              <FastForward />
            </ToolbarIcon>
          )}
          {preview?.ready && (
            <button className="btn primary" onClick={preview.save}>
              新建画布并打开
            </button>
          )}
          {!replay && 'takeOver' in session && (
            <button
              className="btn"
              disabled={!done || sheet.nodes.length > nodeLimit || sheet.edges.length > edgeLimit}
              onClick={() => {
                try {
                  session.takeOver(options)
                } catch (error) {
                  notify(error instanceof Error ? error.message : '无法接管画布。')
                }
              }}
            >
              接管画布
            </button>
          )}
          <ToolbarIcon
            label={preview?.ready ? '关闭绘图预览' : replay ? '结束回放' : '取消绘制'}
            onClick={() => finish()}
          >
            <X />
          </ToolbarIcon>
        </div>
      </div>
    </div>
  )
}
