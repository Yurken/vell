import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type Ref,
} from 'react'
import type { MenuAnchor } from '../../shared/ContextMenu'
import { DiagramMenu } from './DiagramMenu'
import { DiagramTools, toolKey, type Tool } from './DiagramTools'
import { DiagramHandles } from './DiagramHandles'
import { useDiagramViewport } from './useDiagramViewport'
import { copySelection, pasteSelection } from './diagramClipboard'
import { groupMembers, transformNodes, type Handle, type Transform } from './diagramTransforms'
import {
  connectionTarget,
  duplicateLine,
  extendStroke,
  linkAt,
  moveLine,
  preview,
  startLink,
  withLink,
  type Drag,
} from './diagramGestures'
import {
  attach,
  canvasWidth,
  clamp,
  duplicateNodes,
  freePoints,
  hasCaption,
  newEdge,
  newNode,
  penNode,
  outlinePath,
  penVertices,
  removeItems,
  shapes,
  placeNode,
  tones,
  type Diagram,
  type DiagramNode,
  type DiagramEdge,
  type Point,
  type Port,
  type Tone,
} from './diagram'
import { DiagramSvg, routes } from './DiagramSvg'
import { CaptionEditor } from './DiagramCaptionEditor'
import { DiagramInspector } from './DiagramInspector'
import { readRaster } from './raster'
import './diagram.css'

export type CaptionEdit = { id: string; label: string; collection: 'nodes' | 'edges' }
type Props = {
  diagram: Diagram
  save: (next: Diagram, original?: CaptionEdit) => void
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

export function DiagramBoard({ diagram: d, save, svgRef, notify, undo, redo }: Props) {
  const [tool, setTool] = useState<Tool>('select')
  const sheetWidth = canvasWidth(d)
  const { viewport, overlay, zoom, scale, focus, width, plane } = useDiagramViewport(sheetWidth, d.height)
  const [locked, setLocked] = useState(false)
  const [snapping, setSnapping] = useState(false)
  const [grid, setGrid] = useState(false)
  const gridId = useId()
  const [space, setSpace] = useState(false)
  const [pending, setPending] = useState<DiagramEdge>()
  const [hover, setHover] = useState<Point>()
  const [chosen, select] = useState<string[]>([])
  const [menu, setMenu] = useState<MenuAnchor>()
  const closeMenu = useCallback(() => setMenu(undefined), [])
  const [drag, setDrag] = useState<Drag>()
  const [penColor, setColor] = useState<Tone>('coral')
  const [editing, setEditing] = useState<CaptionEdit>()
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef({ d, save })
  latest.current = { d, save }
  const gesture = drag ? preview(d, drag, snapping) : undefined
  const active = gesture?.diagram ?? d
  const pendingLine =
    pending && hover && (!pending.from || d.nodes.some((n) => n.id === pending.from))
      ? routes({ ...d, edges: [attach(pending, 'end', { point: hover })] })[0]
      : undefined
  const panning = space || tool === 'hand'
  const linking = tool === 'connect' || tool === 'line'
  useEffect(() => {
    const release = (e: globalThis.KeyboardEvent) => {
      if (e.key === ' ') setSpace(false)
    }
    const cancel = () => {
      setSpace(false)
      setDrag(undefined)
    }
    window.addEventListener('keyup', release)
    window.addEventListener('blur', cancel)
    if (
      !document.querySelector('dialog[open]') &&
      !document.activeElement?.closest('input,textarea,[contenteditable]')
    )
      overlay.current?.focus({ preventScroll: true })
    return () => {
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', cancel)
    }
  }, [overlay])
  const ids = chosen.filter((id) => d.nodes.some((n) => n.id === id) || d.edges.some((e) => e.id === id))
  const selected = d.nodes.filter((n) => ids.includes(n.id))
  const one = selected.length === 1 ? selected[0] : undefined
  const links = routes(active)
  const currentLink = ids.length === 1 && !one ? links.find(({ edge }) => edge.id === ids[0]) : undefined
  const editor = editing && ids.length === 1 && editing.id === ids[0] ? (one ?? currentLink) : undefined
  const editingId = editor ? editing?.id : undefined
  const handleScale = Math.max(sheetWidth / 1000, d.height / 600) * Math.min(2, 100 / zoom)
  const picking = tool === 'select'
  const marquee = drag?.action === 'box' ? bounds(drag.origin, drag.here) : undefined

  function editLabel(target: string | DiagramNode) {
    const item =
      typeof target === 'string'
        ? (d.nodes.find((n) => n.id === target) ?? d.edges.find((e) => e.id === target))
        : target
    if (!item || ('shape' in item && !hasCaption(item.shape))) return
    setEditing({ id: item.id, label: item.label, collection: 'shape' in item ? 'nodes' : 'edges' })
  }
  function changeLabel(label: string) {
    if (!editing || !editor || ('edge' in editor ? editor.edge : editor).label === label) return
    const { id, collection } = editing
    const items = d[collection].map((item) => (item.id === id ? { ...item, label } : item))
    save({ ...d, [collection]: items }, editing)
  }
  function chooseTool(next: Tool) {
    setDrag(undefined)
    setTool(next)
    setPending(undefined)
    if (next !== 'connect' && next !== 'line') select([])
    overlay.current?.focus({ preventScroll: true })
  }

  function openMenu(e: MouseEvent<SVGSVGElement> | KeyboardEvent<SVGSVGElement>) {
    const keyboard = 'key' in e
    const target = e.target as SVGElement
    const { node, edge, edgeCaption, port, resize, endpoint, waypoint } = target.dataset
    const handle = port || resize || endpoint || waypoint !== undefined
    const id = node ?? edge ?? edgeCaption ?? (keyboard || handle ? ids[0] : undefined)
    if (!id || drag) return
    e.preventDefault()
    e.stopPropagation()
    const next = ids.includes(id) ? ids : node ? groupMembers(d.nodes, [node]) : [id]
    const row = keyboard ? target : e.currentTarget
    const anchor =
      target === e.currentTarget
        ? (target.querySelector('.diagram-hit[aria-pressed="true"]') ?? target)
        : target
    const rect = anchor.getBoundingClientRect()
    setTool('select')
    setPending(undefined)
    select(next)
    setMenu({
      id,
      row,
      x: keyboard ? rect.left + 12 : e.clientX,
      y: keyboard ? rect.bottom : e.clientY,
    })
  }

  function placed(n: DiagramNode) {
    if (locked && tool !== 'text' && tool !== 'select') {
      select([])
      return
    }
    select([n.id])
    if (!locked) setTool('select')
    editLabel(n)
  }
  function textAt([x, y]: Point) {
    const n = placeNode(d, newNode('text', 0, 0), x, y)
    save({ ...d, nodes: [...d.nodes, n] })
    placed(n)
  }
  function finishLink(edge: DiagramEdge) {
    const next = withLink(d, edge)
    if (
      next === d ||
      (edge.from && !d.nodes.some((n) => n.id === edge.from)) ||
      (edge.to && !d.nodes.some((n) => n.id === edge.to))
    )
      return
    save(next)
    setPending(undefined)
    if (locked && linking) select([])
    else {
      select([edge.id])
      setTool('select')
    }
  }

  function point(e: PointerEvent<SVGSVGElement>): Point {
    const r = drag?.rect ?? e.currentTarget.getBoundingClientRect()
    const unit = grid && !e.ctrlKey && !e.metaKey && tool !== 'pen' ? 20 : 1
    return [
      clamp(Math.round(((e.clientX - r.left) * sheetWidth) / r.width / unit) * unit, sheetWidth),
      clamp(Math.round(((e.clientY - r.top) * d.height) / r.height / unit) * unit, d.height),
    ]
  }
  const modifiers = (e: PointerEvent) => ({ shift: e.shiftKey, alt: e.altKey, free: e.ctrlKey || e.metaKey })

  function begin(e: PointerEvent<SVGSVGElement>) {
    if (drag || (e.button !== 0 && e.button !== 1)) return
    const origin = point(e)
    const { node, edge, edgeCaption, resize, port, endpoint, waypoint } = (e.target as SVGElement).dataset
    const line = edge ?? edgeCaption
    const start = (action: Drag['action'], props: Partial<Drag> = {}) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      setDrag({
        action,
        origin,
        here: origin,
        ids,
        rect: e.currentTarget.getBoundingClientRect(),
        pointer: e.pointerId,
        ...modifiers(e),
        ...props,
      })
    }
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    if (panning || e.button === 1)
      return start('pan', {
        origin: [e.clientX, e.clientY],
        scroll: [viewport.current!.scrollLeft, viewport.current!.scrollTop],
      })
    if (tool === 'pen') return start('draw', { stroke: [origin] })
    if (tool === 'erase') {
      const item = node ?? line
      return start('erase', { ids: item ? [item] : [] })
    }
    if (linking) {
      const target =
        e.ctrlKey || e.metaKey ? { point: origin } : node ? { node } : connectionTarget(d, origin)
      if (pending && (!pending.from || d.nodes.some((n) => n.id === pending.from)))
        return finishLink(attach(pending, 'end', target))
      return start('connect', { edge: startLink(target, tool === 'line' ? 'none' : 'end') })
    }
    if (tool === 'text' && (node || line)) {
      const id = node ?? line!
      const n = d.nodes.find((item) => item.id === id)
      if (!n || hasCaption(n.shape)) {
        setTool('select')
        select([id])
        editLabel(id)
        return
      }
    }
    if (tool !== 'select') return start('place', { node: newNode(tool, ...origin) })
    if (resize) return start('resize', { handle: resize as Handle })
    if (port && one) return start('connect', { edge: startLink({ node: one.id, port: port as Port }, 'end') })
    if (waypoint !== undefined && currentLink)
      return start('waypoint', { edge: currentLink.edge, waypoint: Number(waypoint) })
    if (endpoint && currentLink)
      return start('connect', { edge: currentLink.edge, endpoint: endpoint as 'start' | 'end' })
    if (line) {
      if (e.shiftKey) {
        select(ids.includes(line) ? ids.filter((id) => id !== line) : [...ids, line])
        return
      }
      if (ids.includes(line) && ids.length > 1) return start('move', { ids })
      select([line])
      const link = d.edges.find((item) => item.id === line)
      if (link?.startPoint || link?.endPoint) start('edge', { edge: link, ids: [line] })
      return
    }
    if (!node) {
      if (!e.shiftKey) select([])
      return start('box', { ids: e.shiftKey ? selected.map((n) => n.id) : [] })
    }
    const group = e.metaKey || e.ctrlKey ? [node] : groupMembers(d.nodes, [node])
    // The top title of a section doubles as its drag handle. Editing and
    // direct selection still target the title, never the enclosing frame.
    const hit = d.nodes.find(n => n.id === node)
    const frame = hit?.parentId && d.nodes.find(n => n.id === hit.parentId)
    if (hit?.label && frame && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey &&
        hit.y - frame.y < Math.min(frame.h * 0.12, hit.size) &&
        Math.abs(hit.x + hit.w / 2 - frame.x - frame.w / 2) < frame.w * 0.12) {
      select([frame.id])
      return start('move', {ids: [frame.id]})
    }
    if (e.shiftKey && !ids.includes(node) && !e.altKey) {
      select([...new Set([...ids, ...group])])
      return
    }
    const next = ids.includes(node) && !e.ctrlKey && !e.metaKey ? ids : group
    select(next)
    if (e.altKey) {
      const copy = duplicateNodes(d, next, 0, 0)
      return start('move', { ids: copy.selected, copied: { ...d, nodes: copy.nodes, edges: copy.edges } })
    }
    start('move', { ids: next })
  }
  function eraseHits(e: PointerEvent<SVGSVGElement>, state: Drag) {
    const hits = new Set(state.ids)
    const r = state.rect
    const x = r.left + (state.here[0] * r.width) / sheetWidth
    const y = r.top + (state.here[1] * r.height) / d.height
    const count = Math.max(1, Math.ceil(Math.hypot(e.clientX - x, e.clientY - y) / 5))
    for (let i = 1; i <= count; i++) {
      const hit = document.elementFromPoint(
        x + ((e.clientX - x) * i) / count,
        y + ((e.clientY - y) * i) / count,
      )
      if (!hit || !e.currentTarget.contains(hit)) continue
      const data = (hit as SVGElement).dataset
      const id = data.node ?? data.edge ?? data.edgeCaption
      if (id) hits.add(id)
    }
    return [...hits]
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (!drag) {
      if (pending) setHover(point(e))
      return
    }
    if (drag.pointer !== e.pointerId) return
    if (drag.scroll) {
      viewport.current!.scrollTo(
        drag.scroll[0] + drag.origin[0] - e.clientX,
        drag.scroll[1] + drag.origin[1] - e.clientY,
      )
      return
    }
    const here = point(e)
    if (drag.stroke) {
      setDrag((current) => {
        if (!current?.stroke || current.pointer !== drag.pointer) return current
        const stroke = extendStroke(current.stroke, here)
        return stroke === current.stroke ? current : { ...current, here, stroke }
      })
    } else if (drag.action === 'erase') {
      setDrag({ ...drag, here, ids: eraseHits(e, drag) })
    } else setDrag({ ...drag, here, ...modifiers(e) })
  }
  function finish(e: PointerEvent<SVGSVGElement>) {
    if (!drag || drag.pointer !== e.pointerId) return
    setDrag(undefined)
    const here = point(e)
    const click = Math.hypot(here[0] - drag.origin[0], here[1] - drag.origin[1]) < 3
    const final = { ...drag, here, ...modifiers(e) }
    if (drag.action === 'pan') return
    if (drag.action === 'box') {
      const box = bounds(drag.origin, here)
      const hits = d.nodes.filter(
        (n) =>
          n.x >= box.x && n.y >= box.y && n.x + n.w <= box.x + box.width && n.y + n.h <= box.y + box.height,
      )
      const next = [...new Set([...drag.ids, ...hits.map((n) => n.id)])]
      const lines = d.edges.filter(
        (e) =>
          !e.from &&
          !e.to &&
          freePoints(e).every(
            ([x, y]) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height,
          ),
      )
      select([...(e.ctrlKey || e.metaKey ? next : groupMembers(d.nodes, next)), ...lines.map((e) => e.id)])
    } else if (drag.action === 'connect') {
      if (click) {
        if (drag.endpoint) return
        const source = drag.edge!
        if (linking && one && source.from && source.from !== one.id) {
          finishLink({ ...source, from: one.id, to: source.from })
          return
        }
        setPending(source)
        setHover(here)
        select(source.from ? [source.from] : [])
        if (!linking) setTool('connect')
      } else finishLink(linkAt(d, final))
    } else if (drag.action === 'erase') {
      const hits = eraseHits(e, drag)
      if (hits.length) save({ ...d, ...removeItems(d, hits) })
    } else if (drag.stroke) {
      const stroke = extendStroke(drag.stroke, here, true)
      if (stroke.length < 2) return
      const n = penNode(stroke, d.height, penColor, sheetWidth)
      save({ ...d, nodes: [...d.nodes, n] })
    } else {
      if (!drag.node && click) {
        if (drag.action === 'move' && e.shiftKey && !drag.copied) {
          const hit = document.elementFromPoint(e.clientX, e.clientY)?.getAttribute('data-node')
          if (hit) {
            const remove = groupMembers(d.nodes, [hit])
            select(ids.filter((id) => !remove.includes(id)))
          }
        }
        return
      }
      save(preview(d, final, snapping).diagram)
      if (drag.node) placed(drag.node)
      if (drag.copied) select(drag.ids)
    }
  }
  function remove() {
    overlay.current?.focus({ preventScroll: true })
    save({ ...d, ...removeItems(d, ids) })
    select([])
  }
  function duplicate() {
    overlay.current?.focus({ preventScroll: true })
    if (currentLink) {
      const copy = duplicateLine(d, currentLink.edge)
      save(copy.diagram)
      select([copy.id])
    } else {
      const { nodes, edges, selected } = duplicateNodes(d, ids)
      save({ ...d, nodes, edges })
      select(selected)
    }
  }
  function transform(action: Transform) {
    if (!selected.length || (action === 'group' && selected.length < 2)) return
    const next = transformNodes(d, ids, action)
    if (next !== d) save(next)
  }
  function keyboard(e: KeyboardEvent<SVGSVGElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    const key = e.key
    const lower = key.toLowerCase()
    const mod = e.metaKey || e.ctrlKey
    const step = e.shiftKey ? 10 : 1
    const target = (e.target as SVGElement).dataset
    const next = !mod && !e.shiftKey && !e.altKey ? toolKey(key) : undefined
    if (key === 'Escape') {
      setSpace(false)
      chooseTool('select')
    } else if (drag) return
    else if (key === 'ContextMenu' || (e.shiftKey && key === 'F10')) return openMenu(e)
    else if (next) chooseTool(next)
    else if (!mod && lower === 'q' && !e.repeat) setLocked(!locked)
    else if (!mod && key === '9') input.current?.click()
    else if (mod && lower === 'z') (e.shiftKey ? redo : undo)()
    else if (mod && lower === 'y') redo()
    else if (mod && lower === 'a') select([...d.nodes, ...d.edges].map((n) => n.id))
    else if (mod && lower === 'd' && ids.length) duplicate()
    else if (mod && lower === 'g') transform(e.shiftKey ? 'ungroup' : 'group')
    else if (mod && (key === '+' || key === '=')) scale(zoom + 25)
    else if (mod && key === '-') scale(zoom - 25)
    else if ((mod && key === '0') || (e.shiftKey && e.code === 'Digit1')) focus()
    else if (e.shiftKey && e.code === 'Digit2' && selected.length) focus(selected)
    else if (mod && key === "'") setGrid(!grid)
    else if (e.altKey && e.code === 'KeyS') setSnapping(!snapping)
    else if (mod && selected.length && (e.code === 'BracketLeft' || e.code === 'BracketRight'))
      transform(
        e.code === 'BracketLeft' ? (e.shiftKey ? 'back' : 'backward') : e.shiftKey ? 'front' : 'forward',
      )
    else if ((key === 'Delete' || key === 'Backspace') && ids.length) remove()
    else if (key === ' ' && !target.node && !target.edge) setSpace(true)
    else if ((key === 'Enter' || key === ' ' || key === 'F2') && (target.node || target.edge)) {
      const id = target.node || target.edge!
      if (linking && target.node) {
        if (pending) finishLink(attach(pending, 'end', { node: id }))
        else if (one && one.id !== id)
          finishLink({ ...newEdge(one.id, id), arrow: tool === 'line' ? 'none' : 'end' })
        else {
          setPending(startLink({ node: id }, tool === 'line' ? 'none' : 'end'))
          select([id])
        }
      } else {
        select([id])
        if (key !== ' ') editLabel(id)
      }
    } else if ((key === 'Enter' || key === 'F2') && ids.length === 1) editLabel(ids[0])
    else if (ids.length && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) {
      const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0
      const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0
      if (currentLink) finishLink(moveLine(currentLink.edge, dx, dy, d))
      else if (e.altKey && e.shiftKey) transform(dx ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'top' : 'bottom')
      else save(transformNodes(d, ids, 'move', dx, dy))
    } else if (
      key === 'Enter' &&
      tool !== 'select' &&
      tool !== 'hand' &&
      tool !== 'pen' &&
      tool !== 'erase' &&
      tool !== 'connect' &&
      tool !== 'line'
    ) {
      const n = placeNode(d, newNode(tool, 0, 0), sheetWidth / 2, d.height / 2, true)
      save({ ...d, nodes: [...d.nodes, n] })
      placed(n)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  async function picture(file: File) {
    try {
      const image = await readRaster(file)
      if (!overlay.current) return
      const { d: current, save: saveCurrent } = latest.current
      const ratio = Math.min(
        Math.min(280, canvasWidth(current)) / image.w,
        Math.min(240, current.height) / image.h,
      )
      const w = Math.max(20, Math.round(image.w * ratio)),
        h = Math.max(20, Math.round(image.h * ratio))
      const n = placeNode(
        current,
        { ...newNode('image', 0, 0), w, h, src: image.src },
        canvasWidth(current) / 2,
        current.height / 2,
        true,
      )
      saveCurrent({ ...current, nodes: [...current.nodes, n] })
      setTool('select')
      select([n.id])
    } catch (e) {
      notify(e instanceof Error ? e.message : '读图失败。')
    }
  }
  function hit(n: DiagramNode) {
    const common = {
      className: 'diagram-hit',
      'data-node': n.id,
      tabIndex: 0,
      role: 'button',
      'aria-haspopup': 'menu' as const,
      'aria-label': (n.graphic?.kind === 'outline' ? '矢量轮廓' : n.graphic?.samples ? '图表' : shapes[n.shape]) + (n.label || n.section ? ' · ' + (n.label || n.section) : ''),
      'aria-pressed': ids.includes(n.id),
    }
    const erasing = drag?.action === 'erase' && drag.ids.includes(n.id)
    if (n.graphic?.kind === 'outline')
      return (
        <path
          key={n.id}
          {...common}
          transform={`translate(${n.x} ${n.y})`}
          d={outlinePath(n)}
          fill={erasing ? '#c4594950' : 'transparent'}
          fillRule="evenodd"
          stroke="transparent"
          strokeWidth={2 * handleScale}
          pointerEvents="all"
        />
      )
    if (n.shape === 'pen')
      return (
        <polyline
          key={n.id}
          {...common}
          transform={`translate(${n.x} ${n.y})`}
          points={penVertices(n).join(' ')}
          pointerEvents="stroke"
          fill="none"
          stroke={erasing ? '#c4594950' : 'transparent'}
          strokeWidth={Math.max(5, 10 * handleScale)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
    return (
      <rect
        key={n.id}
        {...common}
        x={n.x}
        y={n.y}
        width={n.w}
        height={n.h}
        fill={erasing ? '#c4594940' : gesture?.target === n.id ? '#2874b032' : 'transparent'}
        stroke={n.graphic?.kind === 'panel' ? 'transparent' : undefined}
        strokeWidth={n.graphic?.kind === 'panel' ? 5 : undefined}
        pointerEvents={
          (n.graphic?.kind === 'panel' && !n.section) || (tool === 'erase' && n.shape === 'group') ? 'stroke' : undefined
        }
      />
    )
  }
  const hint = linking
    ? pending || one
      ? '选择终点，或拖出连线'
      : '单击两个端点或拖出连线'
    : panning
      ? '拖动画布'
      : tool === 'pen'
        ? '拖动绘制'
        : tool === 'erase'
          ? '拖动擦除元素'
          : tool === 'select'
            ? ''
            : '单击放置或拖出' + shapes[tool]
  function copy(e: ClipboardEvent<HTMLDivElement>, cut: boolean) {
    if (drag || !ids.length || !overlay.current?.contains(e.target as Node)) return
    const copied = copySelection(e.clipboardData, d, ids)
    if (!copied.length) return
    e.preventDefault()
    if (cut) {
      save({ ...d, ...removeItems(d, copied) })
      select([])
    }
  }
  return (
    <div
      className="diagram-board"
      onCopy={(e) => copy(e, false)}
      onCut={(e) => copy(e, true)}
      onPaste={(e) => {
        if (drag || (e.target as Element).closest('input, textarea, select')) return
        const file = Array.from(e.clipboardData.files).find((f) =>
          ['image/png', 'image/jpeg'].includes(f.type),
        )
        if (file) {
          e.preventDefault()
          void picture(file)
          return
        }
        try {
          const frame = viewport.current!.getBoundingClientRect()
          const sheet = overlay.current!.getBoundingClientRect()
          const result = pasteSelection(e.clipboardData, d, [
            Math.round(((frame.left + frame.width / 2 - sheet.left) * sheetWidth) / sheet.width),
            Math.round(((frame.top + frame.height / 2 - sheet.top) * d.height) / sheet.height),
          ])
          if (!result) return
          e.preventDefault()
          save(result.diagram)
          chooseTool('select')
          select(result.ids)
        } catch (error) {
          notify(error instanceof Error ? error.message : '未能粘贴图形。')
        }
      }}
    >
      <DiagramTools
        tool={tool}
        choose={chooseTool}
        locked={locked}
        lock={() => {
          setLocked(!locked)
          overlay.current?.focus({ preventScroll: true })
        }}
        snapping={snapping}
        snap={() => {
          setSnapping(!snapping)
          overlay.current?.focus({ preventScroll: true })
        }}
        grid={grid}
        toggleGrid={() => {
          setGrid(!grid)
          overlay.current?.focus({ preventScroll: true })
        }}
        picture={() => input.current?.click()}
      />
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
      <div className="diagram-viewport scroller" ref={viewport}>
        <div className="diagram-plane" style={plane}>
          <div className="diagram-sheet" style={{ width, aspectRatio: sheetWidth + ' / ' + d.height }}>
            <DiagramSvg diagram={active} svgRef={svgRef} editing={editingId} />
            <svg
              className="diagram-overlay"
              aria-label="绘图画布"
              tabIndex={0}
              ref={overlay}
              viewBox={'0 0 ' + sheetWidth + ' ' + d.height}
              data-tool-mode={panning || drag?.action === 'pan' ? 'hand' : tool}
              onPointerDown={begin}
              onPointerMove={move}
              onPointerUp={finish}
              onPointerCancel={(e) => {
                if (drag?.pointer === e.pointerId) setDrag(undefined)
              }}
              onLostPointerCapture={(e) => {
                if (drag?.pointer === e.pointerId) setDrag(undefined)
              }}
              onKeyDown={keyboard}
              onContextMenu={openMenu}
              onDoubleClick={(e) => {
                if (!picking || panning) return
                const hit = (e.target as SVGElement).dataset.node ?? document.elementFromPoint(e.clientX, e.clientY)?.getAttribute('data-node')
                if (hit && d.nodes.some(n => n.id === hit && hasCaption(n.shape))) {
                  select([hit])
                  editLabel(hit)
                } else if (ids.length === 1) editLabel(ids[0])
                else if (!ids.length && e.target === e.currentTarget) {
                  const rect = e.currentTarget.getBoundingClientRect()
                  textAt([
                    Math.round(((e.clientX - rect.left) * sheetWidth) / rect.width),
                    Math.round(((e.clientY - rect.top) * d.height) / rect.height),
                  ])
                }
              }}
            >
              {pendingLine && (
                <g pointerEvents="none">
                  <path d={pendingLine.path} fill="none" stroke="#354355" strokeWidth={2.4} />
                  {pendingLine.head && <path d={pendingLine.head} fill="#354355" />}
                </g>
              )}
              {grid && (
                <g pointerEvents="none">
                  <defs>
                    <pattern id={gridId} x={-10} y={-10} width={20} height={20} patternUnits="userSpaceOnUse">
                      <circle cx={10} cy={10} r={1.2} fill="#798797" opacity={0.45} />
                    </pattern>
                  </defs>
                  <rect width={sheetWidth} height={d.height} fill={'url(#' + gridId + ')'} />
                </g>
              )}
              {active.nodes.filter((n) => n.shape === 'group').map(hit)}
              {links.map(({ edge, path, caption }) => (
                <g key={edge.id}>
                  <path
                    data-edge={edge.id}
                    aria-label={'连线' + (edge.label ? ' · ' + edge.label : '')}
                    aria-pressed={ids.includes(edge.id)}
                    role="button"
                    aria-haspopup="menu"
                    tabIndex={0}
                    className="diagram-hit"
                    fill="none"
                    stroke={
                      drag?.action === 'erase' && drag.ids.includes(edge.id)
                        ? '#c4594950'
                        : ids.includes(edge.id) && editingId !== edge.id
                          ? '#2874b039'
                          : 'transparent'
                    }
                    strokeWidth={edge.weight ? Math.max(4, 10 * handleScale) : Math.max(8, 16 * handleScale)}
                    d={path}
                  />
                  {edge.label && (
                    <rect
                      data-edge-caption={edge.id}
                      aria-hidden="true"
                      fill="transparent"
                      x={caption.x - caption.width / 2}
                      y={caption.y - caption.font * 0.6}
                      width={caption.width}
                      height={caption.font * 1.2}
                    />
                  )}
                </g>
              ))}
              {active.nodes.filter((n) => n.shape !== 'group').map(hit)}
              {picking && !editingId && !panning && (
                <DiagramHandles
                  nodes={active.nodes.filter((n) => (drag?.copied ? drag.ids : ids).includes(n.id))}
                  scale={handleScale}
                />
              )}
              {picking && currentLink && !editingId && !panning && (
                <g fill="white" stroke="#2770aa" strokeWidth={1.8 * handleScale}>
                  {currentLink.edge.waypoints?.map(([x, y], i) => (
                    <circle key={i} data-waypoint={i} cx={x} cy={y} r={4.5 * handleScale} />
                  ))}
                  {(['start', 'end'] as const).map((side) => (
                    <circle
                      key={side}
                      data-endpoint={side}
                      cx={currentLink[side].x}
                      cy={currentLink[side].y}
                      r={6 * handleScale}
                    />
                  ))}
                </g>
              )}
              {gesture?.guideX !== undefined && (
                <line
                  className="diagram-guide"
                  x1={gesture.guideX}
                  x2={gesture.guideX}
                  y1={0}
                  y2={d.height}
                />
              )}
              {gesture?.guideY !== undefined && (
                <line
                  className="diagram-guide"
                  x1={0}
                  x2={sheetWidth}
                  y1={gesture.guideY}
                  y2={gesture.guideY}
                />
              )}
              {drag?.stroke && (
                <polyline
                  points={drag.stroke.join(' ')}
                  stroke={tones[penColor][1]}
                  strokeWidth={3.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  pointerEvents="none"
                />
              )}
              {marquee && <rect {...marquee} fill="#2874b014" stroke="#2770aa" strokeDasharray="5 4" />}
            </svg>
            {editor && editing && (
              <CaptionEditor
                key={editing.id}
                sheetWidth={sheetWidth}
                target={editor}
                font={d.font}
                change={changeLabel}
                blur={() => setEditing(undefined)}
                finish={(cancel) => {
                  if (cancel) changeLabel(editing.label)
                  overlay.current?.focus({ preventScroll: true })
                }}
              />
            )}
          </div>
        </div>
      </div>
      <DiagramInspector
        diagram={d}
        selectParent={(id) => {
          select([id])
          overlay.current?.focus({preventScroll:true})
        }}
        ids={ids}
        save={save}
        zoom={zoom}
        scale={scale}
        fit={() => focus()}
        transform={transform}
        openMenu={setMenu}
        menuOpen={!!menu?.dropdown && ids.includes(menu.id)}
        drawing={tool === 'pen'}
        penColor={penColor}
        setColor={setColor}
        hint={hint}
      />
      {menu && ids.includes(menu.id) && (
        <DiagramMenu
          anchor={menu}
          close={closeMenu}
          nodes={d.nodes}
          selected={selected}
          count={ids.length}
          edit={() => editLabel(menu.id)}
          connect={() => {
            chooseTool('connect')
            setHover(undefined)
            setPending(startLink({ node: menu.id }, 'end'))
          }}
          duplicate={duplicate}
          transform={transform}
          zoom={() => focus(selected)}
          remove={remove}
        />
      )}
    </div>
  )
}
