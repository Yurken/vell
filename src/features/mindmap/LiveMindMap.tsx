import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FastForward, MousePointer2, Pause, Play, StepForward, X } from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { DrawingControls } from '../plots/DrawingControls'
import { DrawingPointer } from '../plots/DrawingPointer'
import { mountPreview } from './preview'
import { drawBranches } from './drawBranches'
import { type MindSession } from './mindDrawing'
import './liveMindMap.css'

type Props = { session: MindSession; notify: (message: string) => void }

export function LiveMindMap({ session, notify }: Props) {
  const { target, steps, pending, finish } = session
  const host = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLElement>(null)
  const [speed, setSpeed] = useState(session.speed)
  const [paused, pause] = useState(false)
  const [done, setDone] = useState(0)
  const clock = useRef(0)
  const scene = useRef<ReturnType<typeof drawBranches> | undefined>(undefined)
  const [ready, setReady] = useState<typeof target>()
  const [pointer, point] = useState<ReturnType<ReturnType<typeof drawBranches>>>()
  const total = steps.length
  const waiting = done >= total
  const next = steps[done]

  useEffect(() => {
    const el = root.current!
    el.focus({ preventScroll: true })
    return () => {
      queueMicrotask(() => {
        if (!el.isConnected) finish()
      })
    }
  }, [finish])

  useLayoutEffect(() => {
    const el = host.current!
    el.style.visibility = 'hidden'
    return mountPreview(
      el,
      target,
      () => {
        notify('导图显示失败，已取消本次绘制。')
        finish()
      },
      (canvas) => {
        scene.current = drawBranches(canvas, steps, el)
        setReady(target)
      },
    )
  }, [target, steps, finish, notify])

  useLayoutEffect(() => {
    if (ready !== target) return
    point(scene.current?.(done, clock.current))
    host.current!.style.visibility = ''
    if (waiting && !pending) finish(true)
  }, [ready, target, done, waiting, pending, finish])

  useEffect(() => {
    if (ready !== target || waiting || paused) return
    if (speed === 0) {
      clock.current = 0
      setDone(total)
      return
    }
    let frame = 0
    let previous = performance.now()
    const duration = pending ? 980 : Math.min(820, Math.max(150, 18000 / total))
    function tick(now: number) {
      clock.current += (Math.min(100, now - previous) * speed) / duration
      previous = now
      if (clock.current >= 1) {
        clock.current = 0
        setDone(done + 1)
        return
      }
      point(scene.current?.(done, clock.current))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [ready, target, done, total, paused, speed, waiting, pending])

  function advance(count: number) {
    clock.current = 0
    if (count === total && !pending) return finish(true)
    setDone(count)
  }
  const status = paused
    ? '已暂停'
    : waiting
      ? '等待下一批节点'
      : !next.node.parentId
        ? next.previous
          ? '更新中心主题'
          : '创建中心主题'
        : !next.previous
          ? '添加分支'
          : next.previous.parentId !== next.node.parentId
            ? '移动分支'
            : '修改节点'
  return (
    <section
      ref={root}
      tabIndex={0}
      className="mm-board mm-live"
      aria-label="实时绘制思维导图"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || (e.target as Element).closest('select,input')) return
        if (e.key === 'Escape') {
          e.stopPropagation()
          finish()
        } else if (e.key === ' ' && e.target === e.currentTarget) {
          e.preventDefault()
          pause(!paused)
        }
      }}
    >
      <div className="mm-bar row">
        <strong className="cut">Vell 绘制导图</strong>
        <span className="fill cut">{target.nodes[0].topic}</span>
        <DrawingControls
          single
          value={{ cursors: 1, speed }}
          change={(value) => {
            setSpeed(value.speed)
            if (!value.speed) pause(false)
          }}
        />
      </div>
      <div className="mm-stage">
        <div className="mm-canvas" ref={host} inert />
        {pointer && ready === target && (
          <DrawingPointer {...pointer} time={paused || waiting ? 1 : pointer.time} />
        )}
      </div>
      <div className="mm-status row">
        <MousePointer2 size={15} aria-hidden />
        <div className="fill cut" role="status">
          {status} · {done} / {total}
        </div>
        <ToolbarIcon label={paused ? '继续绘制' : '暂停绘制'} onClick={() => pause(!paused)}>
          {paused ? <Play /> : <Pause />}
        </ToolbarIcon>
        <ToolbarIcon label="绘制下一步" disabled={!paused || waiting} onClick={() => advance(done + 1)}>
          <StepForward />
        </ToolbarIcon>
        <ToolbarIcon
          label={pending ? '显示整批' : '立即完成'}
          disabled={waiting}
          onClick={() => advance(total)}
        >
          <FastForward />
        </ToolbarIcon>
        <ToolbarIcon label="取消绘制" onClick={() => finish()}>
          <X />
        </ToolbarIcon>
      </div>
    </section>
  )
}
