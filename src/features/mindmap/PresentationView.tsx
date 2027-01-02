import {
  Check,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Columns3,
  List,
  ListOrdered,
  ListTree,
  Minimize2,
  Play,
  RotateCcw,
  TextQuote,
} from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import type { MindMap } from '../../shared/model'
import { Dialog, TaskPanel } from '../../shared/Dialog'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { validPicture } from './content'
import { formula } from './NodeContent'
import {
  defaultPresentation,
  layouts,
  listOptions,
  modes,
  presentationSlides,
  ratios,
  themes,
  topicOptions,
  validPresentation,
  type PresentationSettings,
  type Slide,
} from './presentation'
import './presentation.css'

type Props = {
  map: MindMap
  onChange: (settings: PresentationSettings | undefined) => void
  onClose: () => void
}

const layoutIcons = { numbered: ListOrdered, bullet: List, caption: TextQuote, tree: ListTree, row: Columns3 }
const keys = <T extends object>(values: T) => Object.keys(values) as (keyof T)[]
const number = (value: number) => String(value).padStart(2, '0')

function colors(theme: PresentationSettings['theme']) {
  const { ink, paper, accent } = themes[theme]
  return { '--vp-ink': ink, '--vp-paper': paper, '--vp-accent': accent } as CSSProperties
}

function Options({
  value,
  change,
  reset,
}: {
  value: PresentationSettings
  change: (patch: Partial<PresentationSettings>) => void
  reset: () => void
}) {
  function field(
    key: 'topics' | 'lists' | 'mode' | 'ratio',
    title: string,
    options: Record<string, string>,
    requirePages = false,
  ) {
    return (
      <label className="row between">
        {title}
        <select aria-label={title} value={value[key]} onChange={(e) => change({ [key]: e.target.value })}>
          {Object.entries(options).map(([id, name]) => (
            <option key={id} value={id} disabled={requirePages && id === 'off'}>
              {name}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <aside className="vp-options scroller" aria-label="演示设置">
      <div className="row between">
        <h3>演示主题</h3>
        <ToolbarIcon label="恢复默认演示设置" onClick={reset}>
          <RotateCcw />
        </ToolbarIcon>
      </div>
      <div className="vp-themes" role="group" aria-label="演示主题">
        {keys(themes).map((id) => (
          <button
            type="button"
            key={id}
            style={colors(id)}
            data-theme-id={id}
            onClick={() => change({ theme: id })}
            aria-pressed={id === value.theme}
          >
            {themes[id].name}
            {id === value.theme && <Check aria-hidden />}
          </button>
        ))}
      </div>
      {field('ratio', '画面比例', ratios)}
      <hr />
      {field('topics', '主题页', topicOptions, value.lists === 'off')}
      {field('lists', '列表页', listOptions, value.topics === 'off')}
      {field('mode', '讲解顺序', modes)}
      <hr />
      <h3>列表布局</h3>
      <div className="vp-layouts" role="group" aria-label="列表布局">
        {keys(layouts).map((id) => {
          const Icon = layoutIcons[id]
          return (
            <ToolbarIcon
              key={id}
              label={layouts[id]}
              disabled={value.lists === 'off'}
              aria-pressed={id === value.layout}
              onClick={() => change({ layout: id })}
            >
              <Icon />
            </ToolbarIcon>
          )
        })}
      </div>
    </aside>
  )
}

// A small branch motif anchors the title slide and shares the slide's own ink.
function Branches() {
  return (
    <svg className="vp-motif" aria-hidden viewBox="0 0 240 360" fill="none" stroke="currentColor">
      <path
        d="M260 180H36 M96 180C185 180 118 69 208 69H260 M126 180C190 180 148 288 218 288H260"
        strokeWidth="3"
      />
      <path d="M259 125H214Q177 125 177 83V24 M221 288Q190 288 190 318V366" strokeWidth="2" />
      <g fill="var(--vp-paper)" strokeWidth="3">
        <circle cx="36" cy="180" r="14" />
        <circle cx="177" cy="24" r="8" />
        <circle cx="190" cy="318" r="10" />
        <circle cx="135" cy="180" r="9" />
      </g>
    </svg>
  )
}

function PageContent({ slide, layout }: { slide: Slide; layout: PresentationSettings['layout'] }) {
  const body = useRef<HTMLDivElement>(null)
  const math = useRef<HTMLDivElement>(null)
  const content = slide.kind === 'topic' ? slide.node.content : undefined
  const picture = useMemo(() => (validPicture(content?.picture) ? content.picture : undefined), [content])
  // Fit long titles to the available space. Keep scrolling for unusually long text.
  useLayoutEffect(() => {
    const el = body.current!
    el.scrollTop = 0
    if (math.current && content?.equation) formula(math.current, content.equation)
    function fit() {
      let scale = 1
      el.style.setProperty('--vp-fit', '1')
      if (!el.clientHeight) return
      while (el.scrollHeight > el.clientHeight + 1 && scale > 0.55) {
        scale = Math.max(0.55, scale * Math.min(0.92, Math.sqrt(el.clientHeight / el.scrollHeight)))
        el.style.setProperty('--vp-fit', String(scale))
      }
    }
    fit()
    const resize = new ResizeObserver(fit)
    resize.observe(el)
    const image = el.querySelector('img')
    if (image) resize.observe(image)
    return () => resize.disconnect()
  }, [slide, layout, content])

  return (
    <div className="vp-page" data-kind={slide.kind} data-layout={layout}>
      {slide.kind === 'topic' && !picture && <Branches />}
      <div className="vp-body" ref={body}>
        <div className="vp-copy">
          {slide.parent && <div className="vp-parent cut">{slide.parent.topic}</div>}
          <h3>{slide.node.topic.trim() || '未命名主题'}</h3>
          {content?.equation && <div className="vp-equation" ref={math} />}
          {slide.kind === 'list' && (
            <ol>
              {slide.items.map(({ node, caption }, i) => (
                <li key={node.id} aria-hidden={i >= slide.shown}>
                  <span className="vp-number" aria-hidden>
                    {number(slide.offset + i + 1)}
                  </span>
                  <div>
                    {node.topic.trim() || '未命名主题'}
                    {caption && <div className="vp-caption">{caption}</div>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
        {picture && <img className="vp-picture" alt={slide.node.topic + ' · 插图'} src={picture} />}
      </div>
    </div>
  )
}

function useRatio(ratio: PresentationSettings['ratio']) {
  const [auto, setAuto] = useState(() => window.innerWidth / window.innerHeight)
  useLayoutEffect(() => {
    if (ratio !== 'auto') return
    const update = () => setAuto(window.innerWidth / Math.max(1, window.innerHeight))
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [ratio])
  if (ratio === 'auto') return auto
  const [width, height] = ratio.split(':').map(Number)
  return width / height
}

export function Presentation({ map, onChange, onClose }: Props) {
  const [playing, play] = useState(false)
  const [index, setIndex] = useState(0)
  const settings = validPresentation(map.presentation) ? map.presentation : defaultPresentation
  const ratio = useRatio(settings.ratio)
  const slides = useMemo(() => presentationSlides(map, settings), [map, settings])
  const last = slides.length - 1
  const current = Math.min(index, last)
  const slide = slides[current]
  const move = (delta: number) => setIndex(Math.max(0, Math.min(last, current + delta)))

  function change(patch: Partial<PresentationSettings>) {
    const next = { ...settings, ...patch }
    if (
      next.layout !== settings.layout ||
      next.mode !== settings.mode ||
      next.topics !== settings.topics ||
      next.lists !== settings.lists
    ) {
      const steps = presentationSlides(map, next)
      // Show a populated list while choosing layouts, even when the cover was selected.
      const list = (item: Slide) => item.kind === 'list' && item.shown === item.items.length
      let target = steps.findIndex(
        (item) => item.node.id === slide.node.id && (patch.layout ? list(item) : item.kind === slide.kind),
      )
      if (target < 0 && patch.layout) target = steps.findIndex(list)
      setIndex(Math.max(0, target))
    }
    if (keys(patch).some((key) => patch[key] !== settings[key])) onChange(next)
  }
  function navigate(e: KeyboardEvent) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return
    if (e.target instanceof HTMLInputElement) return
    if ((e.key === ' ' || e.key === 'Enter') && (e.target as HTMLElement).closest('button')) return
    if (e.key === 'Home') setIndex(0)
    else if (e.key === 'End') setIndex(last)
    else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) move(-1)
    else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) move(1)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const Panel = playing ? Dialog : TaskPanel
  return (
    <Panel placement="wide"
      key={playing ? 'play' : 'setup'}
      title={playing ? '导图放映' : '演示导图'}
      onClose={() => (playing ? play(false) : onClose())}
      header={
        <>
          <h2>演示导图</h2>
          <span className="fill muted cut">{map.nodes[0].topic}</span>
        </>
      }
      actions={
        <button
          className="btn primary"
          type="button"
          onClick={() => {
            setIndex(0)
            play(true)
          }}
        >
          <Play />
          开始演示
        </button>
      }
    >
      <div className={playing ? 'vp-player' : 'vp-setup'}>
        <section className="vp-preview" aria-label={playing ? '放映画面' : '演示预览'} onKeyDown={navigate}>
          <div
            className="vp-frame"
            data-focus
            tabIndex={0}
            aria-live="polite"
            aria-keyshortcuts="ArrowLeft ArrowRight PageUp PageDown Home End Space Enter"
            onClick={() => {
              if (playing && !window.getSelection()?.toString()) move(1)
            }}
          >
            <div
              className="vp-sheet"
              data-theme-id={settings.theme}
              style={{ ...colors(settings.theme), '--vp-ratio': ratio } as CSSProperties}
            >
              <PageContent slide={slide} layout={settings.layout} />
            </div>
          </div>
          <div className="vp-controls row">
            <ToolbarIcon
              label="第一页"
              aria-keyshortcuts="Home"
              disabled={!current}
              onClick={() => setIndex(0)}
            >
              <ChevronFirst />
            </ToolbarIcon>
            <ToolbarIcon
              label="上一步"
              aria-keyshortcuts="ArrowLeft PageUp"
              disabled={!current}
              onClick={() => move(-1)}
            >
              <ChevronLeft />
            </ToolbarIcon>
            <output aria-label="演示页码">
              {current + 1} / {slides.length}
            </output>
            <ToolbarIcon
              label="下一步"
              aria-keyshortcuts="ArrowRight PageDown Space"
              disabled={current === last}
              onClick={() => move(1)}
            >
              <ChevronRight />
            </ToolbarIcon>
            <ToolbarIcon
              label="最后一页"
              aria-keyshortcuts="End"
              disabled={current === last}
              onClick={() => setIndex(last)}
            >
              <ChevronLast />
            </ToolbarIcon>
            <input
              className="fill"
              type="range"
              aria-label="演示进度"
              min={1}
              max={slides.length}
              value={current + 1}
              disabled={!last}
              onChange={(e) => setIndex(Number(e.target.value) - 1)}
            />
            {playing ? (
              <ToolbarIcon label="退出放映" aria-keyshortcuts="Escape" onClick={() => play(false)}>
                <Minimize2 />
              </ToolbarIcon>
            ) : (
              <ToolbarIcon label="从当前页播放" onClick={() => play(true)}>
                <Play />
              </ToolbarIcon>
            )}
          </div>
        </section>
        {!playing && (
          <Options
            value={settings}
            change={change}
            reset={() => {
              setIndex(0)
              onChange(undefined)
            }}
          />
        )}
      </div>
    </Panel>
  )
}
