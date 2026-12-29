import { useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from 'react'
import {
  CirclePlus,
  Diamond,
  Frame,
  Grid3X3,
  Hand,
  ImagePlus,
  Layers,
  Maximize,
  Minus,
  MousePointer2,
  MoveUpRight,
  Network,
  PenLine,
  Plus,
  RectangleHorizontal,
  ScatterChart,
  Type,
  Ungroup,
} from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import {
  clamp,
  duplicateNodes,
  moveNodes,
  newEdge,
  newNode,
  penNode,
  removeItems,
  resized,
  shapes,
  snap,
  tones,
  type Diagram,
  type DiagramNode,
  type Point,
  type Port,
  type Tone,
} from './diagram'
import { DiagramSvg, routes } from './DiagramSvg'
import { DiagramInspector } from './DiagramInspector'
import { readRaster } from './raster'
import './diagram.css'

const tools = [
  ['select', '选择', MousePointer2],
  ['hand', '平移', Hand],
  ['box', '模块', RectangleHorizontal],
  ['ellipse', '运算符', CirclePlus],
  ['diamond', '判断', Diamond],
  ['text', '文字', Type],
  ['group', '分组框', Frame],
  ['connect', '连线', MoveUpRight],
  ['pen', '画笔', PenLine],
  ['stack', '特征图', Layers],
  ['layers', '网络层', Network],
  ['matrix', '矩阵', Grid3X3],
  ['dots', '类别重叠', ScatterChart],
  ['clusters', '类别分离', Ungroup],
] as const
type Tool = (typeof tools)[number][0]
type Drag = {
  action: 'move' | 'resize' | 'box' | 'draw' | 'pan' | 'connect' | 'place'
  rect: DOMRect
  origin: Point
  here: Point
  ids: string[]
  stroke?: Point[]
  node?: DiagramNode
  port?: Port
  scroll?: Point
}
type Props = {
  diagram: Diagram
  save: (next: Diagram) => void
  svgRef: Ref<SVGSVGElement>
  notify: (text: string) => void
  undo: () => void
  redo: () => void
}

const bounds = ([x, y]: Point, [u, v]: Point) => ({
  x: Math.min(x, u),
  y: Math.min(y, v),
  width: Math.abs(x - u),
  height: Math.abs(y - v),
})
function moved(d: Diagram, drag: Drag) {
  const { origin, here, ids, action, node } = drag
  const dx = snap(here[0] - origin[0]),
    dy = snap(here[1] - origin[1])
  if (action === 'resize')
    return { ...d, nodes: d.nodes.map((n) => (ids.includes(n.id) ? resized(n, d.height, dx, dy) : n)) }
  if (action === 'move') return { ...d, nodes: moveNodes(d, ids, dx, dy) }
  if (action !== 'place' || !node) return d
  const { x, y, width, height } = bounds(origin, here)
  const drawing = width >= 20 && height >= 20
  const placed = drawing
    ? { ...node, x, y, w: width, h: height }
    : {
        ...node,
        x: clamp(snap(x - node.w / 2), 1000 - node.w),
        y: clamp(snap(y - node.h / 2), d.height - node.h),
      }
  return { ...d, nodes: [...d.nodes, placed] }
}

export function DiagramBoard({ diagram: d, save, svgRef, notify, undo, redo }: Props) {
  const [tool, setTool] = useState<Tool>('select')
  const [zoom, scale] = useState(100)
  const [chosen, select] = useState<string[]>([])
  const [drag, setDrag] = useState<Drag>()
  const [penColor, setColor] = useState<Tone>('coral')
  const input = useRef<HTMLInputElement>(null)
  const text = useRef<HTMLTextAreaElement>(null)
  const overlay = useRef<SVGSVGElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const latest = useRef({ d, save })
  latest.current = { d, save }
  const active = drag ? moved(d, drag) : d
  const ids = chosen.filter((id) => d.nodes.some((n) => n.id === id) || d.edges.some((e) => e.id === id))
  const selected = d.nodes.filter((n) => ids.includes(n.id))
  const one = selected.length === 1 ? selected[0] : undefined
  const picking = tool === 'select'
  const marquee = drag?.action === 'box' ? bounds(drag.origin, drag.here) : undefined

  function editLabel() {
    requestAnimationFrame(() => {
      text.current?.focus()
      text.current?.select()
    })
  }
  function chooseTool(next: Tool) {
    setDrag(undefined)
    setTool(next)
    if (next !== 'connect' || !one) select([])
    overlay.current?.focus({ preventScroll: true })
  }
  function addLink(from: string, to: string, port: Port = 'auto') {
    if (from === to || !d.nodes.some((n) => n.id === from) || !d.nodes.some((n) => n.id === to)) return
    const edge = { ...newEdge(from, to), start: port }
    save({ ...d, edges: [...d.edges, edge] })
    select([edge.id])
    setTool('select')
  }
  function connect(id: string) {
    if (one && one.id !== id) addLink(one.id, id)
    else select([id])
  }
  function point(e: PointerEvent<SVGSVGElement>): Point {
    // The inspector can wrap on selection. Keep the coordinate system fixed until pointerup.
    const r = drag?.rect ?? e.currentTarget.getBoundingClientRect()
    return [
      clamp(Math.round(((e.clientX - r.left) * 1000) / r.width), 1000),
      clamp(Math.round(((e.clientY - r.top) * d.height) / r.height), d.height),
    ]
  }
  function begin(e: PointerEvent<SVGSVGElement>) {
    if (drag || e.button !== 0) return
    const origin = point(e)
    const target = e.target as SVGElement
    const { node, edge, resize, port } = target.dataset
    const start = (action: Drag['action'], props: Partial<Drag> = {}) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      setDrag({ action, origin, here: origin, ids, rect: e.currentTarget.getBoundingClientRect(), ...props })
    }
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    if (tool === 'hand')
      return start('pan', {
        origin: [e.clientX, e.clientY],
        scroll: [viewport.current!.scrollLeft, viewport.current!.scrollTop],
      })
    if (tool === 'pen') return start('draw', { stroke: [origin] })
    if (tool === 'connect') {
      if (node) connect(node)
      else select([])
      return
    }
    if (!picking) return start('place', { node: newNode(tool, ...origin) })
    if (resize) return start('resize')
    if (port && one) return start('connect', { ids: [one.id], port: port as Port })
    if (edge) return select([edge])
    if (!node) {
      if (!e.shiftKey) select([])
      return start('box', { ids: e.shiftKey ? selected.map((n) => n.id) : [] })
    }
    if (e.shiftKey) {
      select(ids.includes(node) ? ids.filter((id) => id !== node) : [...selected.map((n) => n.id), node])
      return
    }
    const next = ids.includes(node) ? ids : [node]
    select(next)
    start('move', { ids: next })
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (!drag) return
    if (drag.scroll) {
      viewport.current!.scrollTo(
        drag.scroll[0] + drag.origin[0] - e.clientX,
        drag.scroll[1] + drag.origin[1] - e.clientY,
      )
      return
    }
    const here = point(e)
    const stroke = drag.stroke
    if (stroke && stroke.length < 2048) {
      const last = stroke.at(-1)!
      if (Math.hypot(last[0] - here[0], last[1] - here[1]) < 2) return
      setDrag({ ...drag, here, stroke: [...stroke, here] })
    } else setDrag({ ...drag, here })
  }
  function finish(e: PointerEvent<SVGSVGElement>) {
    if (!drag) return
    setDrag(undefined)
    const here = point(e)
    if (drag.action === 'pan') return
    if (drag.action === 'box') {
      const box = bounds(drag.origin, here)
      const hits = d.nodes.filter(
        (n) =>
          n.x >= box.x && n.y >= box.y && n.x + n.w <= box.x + box.width && n.y + n.h <= box.y + box.height,
      )
      select([...new Set([...drag.ids, ...hits.map((n) => n.id)])])
    } else if (drag.action === 'connect') {
      const [x, y] = here
      const other = d.nodes.findLast(
        (n) =>
          n.shape !== 'group' &&
          n.id !== drag.ids[0] &&
          n.x <= x &&
          n.x + n.w >= x &&
          n.y <= y &&
          n.y + n.h >= y,
      )
      if (other) addLink(drag.ids[0], other.id, drag.port)
      else setTool('connect')
    } else if (drag.stroke) {
      if (drag.stroke.length < 2) return
      const n = penNode(drag.stroke, d.height, penColor)
      save({ ...d, nodes: [...d.nodes, n] })
    } else {
      if (!drag.node && Math.hypot(here[0] - drag.origin[0], here[1] - drag.origin[1]) < 3) return
      save(moved(d, { ...drag, here }))
      if (drag.node) {
        select([drag.node.id])
        setTool('select')
        if (drag.node.label) editLabel()
      }
    }
  }
  function remove() {
    save({ ...d, ...removeItems(d, ids) })
    select([])
  }
  function duplicate() {
    const { nodes, edges, selected } = duplicateNodes(d, ids)
    save({ ...d, nodes, edges })
    select(selected)
  }
  function keyboard(e: KeyboardEvent<SVGSVGElement>) {
    const key = e.key
    const mod = e.metaKey || e.ctrlKey
    const step = e.shiftKey ? 10 : 1
    const target = (e.target as SVGElement).dataset
    if (key === 'Escape') chooseTool('select')
    else if (drag) return
    else if (mod && key.toLowerCase() === 'z') (e.shiftKey ? redo : undo)()
    else if (mod && key.toLowerCase() === 'y') redo()
    else if (mod && key.toLowerCase() === 'a') select(d.nodes.map((n) => n.id))
    else if (mod && key.toLowerCase() === 'd' && selected.length) duplicate()
    else if ((key === 'Delete' || key === 'Backspace') && ids.length) remove()
    else if ((key === 'Enter' || key === ' ') && (target.node || target.edge)) {
      const id = target.node || target.edge!
      if (tool === 'connect' && target.node) connect(id)
      else {
        select([id])
        if (key === 'Enter') editLabel()
      }
    } else if (key === 'Enter' && ids.length === 1) editLabel()
    else if (selected.length && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) {
      const x = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0
      const y = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0
      save({ ...d, nodes: moveNodes(d, ids, x, y) })
    } else if (!picking && key === 'Enter' && tool !== 'connect' && tool !== 'hand' && tool !== 'pen') {
      const n = newNode(tool, 0, 0)
      n.x = snap((1000 - n.w) / 2)
      n.y = snap((d.height - n.h) / 2)
      save({ ...d, nodes: [...d.nodes, n] })
      select([n.id])
      setTool('select')
      editLabel()
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  async function picture(file: File) {
    try {
      const image = await readRaster(file)
      if (!overlay.current) return
      const { d: current, save: saveCurrent } = latest.current
      const ratio = Math.min(280 / image.w, 240 / image.h)
      const w = Math.max(20, Math.round(image.w * ratio)),
        h = Math.max(20, Math.round(image.h * ratio))
      const n = {
        ...newNode('image', snap(500 - w / 2), snap((current.height - h) / 2)),
        w,
        h,
        src: image.src,
      }
      saveCurrent({ ...current, nodes: [...current.nodes, n] })
      setTool('select')
      select([n.id])
    } catch (e) {
      notify(e instanceof Error ? e.message : '读图失败。')
    }
  }
  function hit(n: DiagramNode) {
    return (
      <rect
        key={n.id}
        className="diagram-hit"
        x={n.x}
        y={n.y}
        width={n.w}
        height={n.h}
        data-node={n.id}
        fill="transparent"
        tabIndex={0}
        role="button"
        aria-label={shapes[n.shape] + (n.label ? ' · ' + n.label : '')}
        aria-pressed={ids.includes(n.id)}
      />
    )
  }
  const hint =
    tool === 'connect'
      ? one
        ? '选择终点'
        : '选择起点'
      : tool === 'hand'
        ? '拖动画布'
        : tool === 'pen'
          ? '拖动绘制'
          : picking
            ? ''
            : '单击放置或拖出' + shapes[tool]

  return (
    <div
      className="diagram-board"
      onPaste={(e) => {
        if (drag || (e.target as Element).closest('input, textarea, select')) return
        const file = Array.from(e.clipboardData.files).find((f) =>
          ['image/png', 'image/jpeg'].includes(f.type),
        )
        if (!file) return
        e.preventDefault()
        void picture(file)
      }}
    >
      <div className="diagram-tools row wrap" role="group" aria-label="画布工具">
        {tools.map(([key, label, Icon]) => (
          <ToolbarIcon
            key={key}
            label={label}
            aria-pressed={key === tool}
            className={key === tool ? 'on' : ''}
            onClick={() => chooseTool(key === tool ? 'select' : key)}
          >
            <Icon />
          </ToolbarIcon>
        ))}
        <ToolbarIcon label="插入图片" onClick={() => input.current?.click()}>
          <ImagePlus />
        </ToolbarIcon>
        <input
          hidden
          type="file"
          ref={input}
          aria-label="选择画布图片"
          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void picture(f)
          }}
        />
        <div className="row diagram-zoom">
          <ToolbarIcon label="缩小画布" disabled={zoom <= 50} onClick={() => scale(zoom - 25)}>
            <Minus />
          </ToolbarIcon>
          <button className="ghost" aria-label="重置画布缩放" onClick={() => scale(100)}>
            {zoom}%
          </button>
          <ToolbarIcon label="放大画布" disabled={zoom >= 300} onClick={() => scale(zoom + 25)}>
            <Plus />
          </ToolbarIcon>
          <ToolbarIcon
            label="适应画布"
            onClick={() => {
              scale(100)
              chooseTool('select')
            }}
          >
            <Maximize />
          </ToolbarIcon>
        </div>
      </div>
      <div className="diagram-viewport scroller" ref={viewport}>
        <div
          className="diagram-sheet"
          style={{
            width: `min(${zoom}%, ${(zoom * 1000) / d.height}cqh)`,
            aspectRatio: '1000 / ' + d.height,
          }}
        >
          <DiagramSvg diagram={active} svgRef={svgRef} />
          <svg
            className="diagram-overlay"
            aria-label="绘图画布"
            tabIndex={0}
            ref={overlay}
            viewBox={'0 0 1000 ' + d.height}
            data-tool-mode={tool}
            onPointerDown={begin}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={() => setDrag(undefined)}
            onKeyDown={keyboard}
            onDoubleClick={() => {
              if (picking && ids.length === 1) editLabel()
            }}
          >
            {active.nodes.filter((n) => n.shape === 'group').map(hit)}
            {routes(active).map(({ edge, path }) => (
              <path
                key={edge.id}
                data-edge={edge.id}
                aria-label={'连线' + (edge.label ? ' · ' + edge.label : '')}
                role="button"
                tabIndex={0}
                className="diagram-hit"
                fill="none"
                stroke={ids.includes(edge.id) ? '#2874b039' : 'transparent'}
                strokeWidth={16}
                d={path}
              />
            ))}
            {active.nodes.filter((n) => n.shape !== 'group').map(hit)}
            {active.nodes
              .filter((n) => ids.includes(n.id))
              .map(({ id, x, y, w, h }) => (
                <g key={id}>
                  <rect
                    x={x - 4}
                    y={y - 4}
                    width={w + 8}
                    height={h + 8}
                    fill="none"
                    stroke="#2770aa"
                    strokeWidth={1.8}
                    pointerEvents="none"
                  />
                  {picking && one && (
                    <>
                      {Object.entries({
                        left: [x, y + h / 2],
                        right: [x + w, y + h / 2],
                        top: [x + w / 2, y],
                        bottom: [x + w / 2, y + h],
                      }).map(([side, [cx, cy]]) => (
                        <circle
                          key={side}
                          cx={cx}
                          cy={cy}
                          r={6}
                          data-port={side}
                          fill="#fff"
                          stroke="#2770aa"
                          strokeWidth={2}
                        />
                      ))}
                      <rect
                        data-resize="true"
                        x={x + w - 5}
                        y={y + h - 5}
                        width={16}
                        height={16}
                        fill="#fff"
                        stroke="#2770aa"
                        strokeWidth={2}
                      />
                    </>
                  )}
                </g>
              ))}
            {drag?.action === 'connect' && (
              <line
                x1={drag.origin[0]}
                y1={drag.origin[1]}
                x2={drag.here[0]}
                y2={drag.here[1]}
                stroke="#2770aa"
                strokeWidth={2}
              />
            )}
            {drag?.stroke && (
              <polyline
                points={drag.stroke.join(' ')}
                stroke={tones[penColor][1]}
                strokeWidth={3}
                fill="none"
              />
            )}
            {marquee && <rect {...marquee} fill="#2874b014" stroke="#2770aa" strokeDasharray="5 4" />}
          </svg>
        </div>
      </div>
      <DiagramInspector
        diagram={d}
        ids={ids}
        save={save}
        text={text}
        remove={remove}
        duplicate={duplicate}
        drawing={tool === 'pen'}
        penColor={penColor}
        setColor={setColor}
        hint={hint}
      />
    </div>
  )
}
