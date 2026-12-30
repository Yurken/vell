import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import MindElixir, { type Topic } from 'mind-elixir'
import { uid, type EditProject, type MindMap } from '../../shared/model'
import { useLatest } from '../../shared/useLatest'
import { selectMindNode, writeMindMap } from '../workspace/edits'
import { fromTree, toTree, type Canvas } from './tree'
import { configure, paintBranches, restyle } from './appearance'
import { appearanceOf, storedAppearance, type Appearance } from './styles'
import { change, detailsOf, type NodeDetails, type MapSettings } from './options'
import { paintFormat } from './format'
import { prepareLayout } from './layout'
import { priorMindRevision } from './mindDrawing'
import { freePosition } from './position'

function settingsOf(map: MindMap): MapSettings {
  return {
    ...storedAppearance(map),
    ...(map.canvas && { canvas: map.canvas }),
    ...(map.presentation && { presentation: map.presentation }),
  }
}

type NodeEdit = { id: string; data: NodeDetails | undefined }
function updateDetails(canvas: Canvas, details: Map<string, NodeDetails>, entry: NodeEdit, fit: boolean) {
  if (entry.data) details.set(entry.id, entry.data)
  else details.delete(entry.id)
  canvas.linkDiv()
  if (fit) canvas.scaleFit()
}

function editDetails(
  canvas: Canvas,
  details: Map<string, NodeDetails>,
  id: string,
  patch: NodeDetails,
  fit: boolean,
) {
  const before = { id, data: details.get(id) }
  const after = { id, data: change(before.data, patch) }
  if (!before.data && !after.data) return
  updateDetails(canvas, details, after, fit)
  canvas.historyStack!.push('details', before, after)
}

// A search hit may be several levels below a collapsed branch.
function reveal(mind: Canvas, id: string) {
  const node = mind.getObjById(id, mind.nodeData)
  if (!node) return
  const parents = []
  for (let parent = node.parent; parent?.parent; parent = parent.parent)
    if (parent.expanded === false) parents.push(parent)
  for (const parent of parents.reverse()) mind.expandNode(mind.findEle(parent.id), true, { silent: true })
  mind.selectNode(mind.findEle(id))
}

function arrow(mind: Canvas, key: string) {
  const current = mind.currentNode
  if (!current) return mind.selectNode(mind.findEle(mind.nodeData.id))
  const origin = current.getBoundingClientRect()
  let best: Topic | undefined
  let score = Infinity
  const vertical = key === 'ArrowUp' || key === 'ArrowDown'
  const sign = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1
  for (const topic of mind.nodes.querySelectorAll<Topic>('.me-tpc')) {
    const rect = topic.getBoundingClientRect()
    const dx = (rect.left + rect.right - origin.left - origin.right) / 2
    const dy = (rect.top + rect.bottom - origin.top - origin.bottom) / 2
    const along = sign * (vertical ? dy : dx)
    const distance = along + Math.abs(vertical ? dx : dy) * 2
    if (along > 2 && distance < score) {
      best = topic
      score = distance
    }
  }
  if (best) mind.selectNode(best)
}

export function removeSelected(mind: Canvas) {
  const nodes = mind.currentNodes.filter((t) => t.isConnected && t.nodeObj.parent)
  if (nodes.length) void mind.removeNodes(nodes)
}

// Keep Vell's project shortcuts and native text/IME handling. The library's
// optional keypress plugin also pastes arbitrary external node JSON.
function keydown(mind: Canvas, e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.target !== mind.container || e.altKey) return
  if (e.ctrlKey || e.metaKey) {
    // The independent history plugin already handled undo and redo.
    if (['z', 'y'].includes(e.key.toLowerCase())) e.preventDefault()
    if (e.key === 'Enter' && mind.currentNode?.nodeObj.parent) {
      e.preventDefault()
      mind.insertParent()
    }
    return
  }
  const current = mind.currentNode
  if (e.shiftKey) return
  if (e.key.startsWith('Arrow')) arrow(mind, e.key)
  else if (e.key === 'Home') mind.selectNode(mind.findEle(mind.nodeData.id))
  else if (!current) return
  else if (e.key === 'Tab') void mind.addChild()
  else if (e.key === 'Enter') void mind.insertSibling('after')
  else if (e.key === 'F2') void mind.beginEdit()
  else if (e.key === 'Delete' || e.key === 'Backspace') removeSelected(mind)
  else if (e.key === 'Escape') {
    e.stopPropagation()
    mind.clearSelection()
  } else return
  e.preventDefault()
}

export function useCanvas(map: MindMap, nodeId: string | undefined, edit: EditProject) {
  const host = useRef<HTMLDivElement>(null)
  const [mind, setMind] = useState<Canvas>()
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(100)
  const [history, setHistory] = useState({ undo: false, redo: false })
  const latest = useLatest({ map, nodeId })
  const revision = useRef(map.updated)
  const appearance = useRef(settingsOf(map))
  // Keep media outside the library's per-keystroke JSON snapshots. Deleted
  // topics can recover their metadata from this table on a structural undo.
  const details = useRef(new Map<string, NodeDetails>())
  const fitting = useRef(true)
  const registering = useRef(false)

  const rememberEdit = useCallback((canvas: Canvas, target: MindMap) => {
    const before = priorMindRevision.get(target)
    if (!before) return false
    // The project already contains the exact approved document. Re-serializing
    // it on push would reorder node numbers before the assistant can read it.
    registering.current = true
    try {
      canvas.historyStack!.push('mindEdit', before, target)
    } finally {
      registering.current = false
    }
    return true
  }, [])

  const restore = useCallback((canvas: Canvas, snapshot: MindMap) => {
    appearance.current = settingsOf(snapshot)
    details.current = detailsOf(snapshot)
    configure(canvas, appearance.current)
    canvas.refresh({ nodeData: toTree(snapshot) })
    canvas.scaleFit()
  }, [])

  function setOptions(patch: MapSettings) {
    if (!mind) return
    const before = appearance.current
    const after = change(before, patch) ?? {}
    if (
      Object.keys(patch).every((key) => before[key as keyof MapSettings] === after[key as keyof MapSettings])
    )
      return
    appearance.current = after
    if (before.style !== after.style || before.layout !== after.layout || before.canvas !== after.canvas)
      restyle(mind, after, fitting.current, before.canvas?.order !== after.canvas?.order)
    mind.historyStack!.push('appearance', before, after)
  }

  function setNode(id: string, patch: NodeDetails) {
    if (mind) editDetails(mind, details.current, id, patch, fitting.current)
  }

  function addFloating(region = false) {
    if (!mind) return
    const id = uid()
    const topic = region ? '新分区' : '自由主题'
    details.current.set(id, { branch: { floating: true, ...(region && { region }) } })
    void mind.addChild(mind.findEle(mind.nodeData.id), { id, topic }).then(() => {
      if (!mind.nodes) return
      if (fitting.current) mind.scaleFit()
      void mind.beginEdit(mind.findEle(id))
    })
  }

  function setAppearance(next: Appearance) {
    if (!mind) return
    const before = appearance.current
    const current = appearanceOf(before)
    // Keep unrecognised fields from a newer version until explicitly replaced.
    if (current.style === next.style && current.layout === next.layout) return
    const after = { ...before }
    if (next.style !== current.style) after.style = next.style
    if (next.layout !== current.layout) after.layout = next.layout
    setOptions(after)
  }

  useLayoutEffect(() => {
    const el = host.current!
    const listeners = new AbortController()
    const { signal } = listeners
    const canvas: Canvas = new MindElixir({
      el,
      alignment: 'nodes',
      mouseSelectionButton: 2,
      keypress: false,
      toolBar: false,
      contextMenu: false,
      newTopicName: '新主题',
      scaleMax: 3,
    })
    details.current = detailsOf(latest.current.map)
    configure(canvas, appearance.current)
    // Measure any new/decorated topics before the library computes line endpoints.
    const link = canvas.linkDiv.bind(canvas)
    canvas.linkDiv = () => {
      prepareLayout(canvas, appearance.current.canvas ?? {}, details.current)
      link()
    }
    const onKey = (e: KeyboardEvent) => keydown(canvas, e)
    const flushInspector = () => {
      // Selection changes can unmount a keyed inspector before the browser's default focus change.
      el.parentElement?.querySelector<HTMLElement>('.mm-appearance :is(input,textarea):focus')?.blur()
    }
    const commit = () => {
      flushInspector()
      el.querySelector<HTMLElement>('#input-box')?.blur()
    }
    el.addEventListener('pointerdown', flushInspector, { signal, capture: true })
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.isComposing || !(e.metaKey || e.ctrlKey)) return
        if (
          ['Tab', 'PageUp', 'PageDown'].includes(e.key) ||
          e.code.startsWith('Bracket') ||
          (e.shiftKey && e.key.toLowerCase() === 't')
        )
          commit()
      },
      { signal, capture: true },
    )
    // The core only recognizes two pointer releases within 300ms. Respect
    // the system's double-click interval without opening a second editor.
    const doubleClick = (e: MouseEvent) => {
      if (e.target === canvas.currentNode && !el.querySelector('#input-box')) void canvas.beginEdit()
    }
    const saveKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !e.isComposing) {
        e.preventDefault()
        commit()
      }
    }
    const resize = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return
      if (fitting.current) canvas.scaleFit()
      else if (canvas.currentNode) canvas.scrollIntoView(canvas.currentNode)
    })
    let disposed = false
    let unsubscribe: (() => void) | undefined
    let selectionQueued = false
    const syncSelection = () => {
      // selectNode emits a transient deselection before selecting the next topic.
      if (selectionQueued) return
      selectionQueued = true
      queueMicrotask(() => {
        selectionQueued = false
        if (disposed) return
        const id = canvas.currentNode?.nodeObj.id
        if (id !== latest.current.nodeId) edit(selectMindNode(map.id, id))
      })
    }
    canvas.container.setAttribute('aria-label', '思维导图画布')
    canvas.container.setAttribute('role', 'application')
    canvas.bus.addListener('scale', (scale) => {
      const { container, nodes } = canvas
      const fit = Math.min(
        1,
        container.clientWidth / nodes.offsetWidth,
        container.clientHeight / nodes.offsetHeight,
      )
      fitting.current = Math.abs(scale - fit) < 0.0001
      setZoom(Math.round(scale * 100))
    })
    canvas.bus.addListener('move', () => {
      fitting.current = false
    })
    canvas.bus.addListener('linkDiv', () => paintBranches(canvas, appearance.current, details.current))
    async function start() {
      const error = await canvas.init({ nodeData: toTree(latest.current.map) })
      if (disposed) return
      if (error) throw error
      canvas.scaleFit()
      const stack = canvas.historyStack!
      const unregister = stack.register('appearance', (entry, direction) => {
        const previous = appearance.current
        appearance.current = direction === 'undo' ? entry.before : entry.after
        restyle(
          canvas,
          appearance.current,
          fitting.current,
          previous.canvas?.order !== appearance.current.canvas?.order,
        )
      })
      signal.addEventListener('abort', unregister)
      signal.addEventListener(
        'abort',
        stack.register('details', (entry, direction) => {
          updateDetails(
            canvas,
            details.current,
            direction === 'undo' ? entry.before : entry.after,
            fitting.current,
          )
        }),
      )
      freePosition(
        canvas,
        () => details.current,
        (id, patch) => editDetails(canvas, details.current, id, patch, fitting.current),
        signal,
      )
      let restored: MindMap | undefined
      signal.addEventListener(
        'abort',
        stack.register('mindEdit', (entry, direction) => {
          const snapshot: MindMap = direction === 'undo' ? entry.before : entry.after
          restore(canvas, snapshot)
          reveal(canvas, snapshot.nodes[0].id)
          restored = snapshot
        }),
      )
      unsubscribe = stack.subscribe(() => {
        setHistory({ undo: stack.canUndo, redo: stack.canRedo })
        // clearHistory re-baselines a freshly loaded document.
        if (!stack.size || registering.current) return
        revision.current = Math.max(revision.current + 1, Date.now())
        if (restored) {
          const document = restored
          restored = undefined
          edit(writeMindMap({ ...document, updated: revision.current }))
          return
        }
        edit(
          writeMindMap({
            id: map.id,
            ...appearance.current,
            nodes: fromTree(canvas.nodeData).map((node) => ({ ...node, ...details.current.get(node.id) })),
            updated: revision.current,
          }),
        )
      })
      rememberEdit(canvas, latest.current.map)
      canvas.bus.addListener('selectNodes', syncSelection)
      canvas.bus.addListener('unselectNodes', syncSelection)
      canvas.bus.addListener('operation', (op) => {
        if (op.name !== 'collapseNode') return
        const hidden = canvas.currentNodes.filter((topic) => !topic.isConnected)
        if (!hidden.length) return
        canvas.unselectNodes(hidden)
        if (!canvas.currentNode) canvas.selectNode(canvas.findEle(op.target.id))
      })
      canvas.container.addEventListener('keydown', onKey, { signal })
      canvas.container.addEventListener('keydown', saveKey, { signal, capture: true })
      canvas.container.addEventListener('dblclick', doubleClick, { signal })
      canvas.container.addEventListener(
        'focusin',
        (e) => {
          if (e.target instanceof HTMLElement && e.target.id === 'input-box') {
            const id = canvas.currentNode?.nodeObj.id
            if (id) paintFormat(e.target, details.current.get(id)?.format)
            e.target.setAttribute('role', 'textbox')
            e.target.setAttribute('aria-label', '节点文字')
          }
        },
        { signal },
      )
      resize.observe(el)
      // Commit before the workspace's close handler flushes to disk.
      for (const event of ['vell-request-close', 'beforeunload', 'pagehide'])
        window.addEventListener(event, commit, { signal, capture: true })
      setMind(canvas)
    }
    void start().catch(() => {
      if (!disposed) setFailed(true)
    })
    return () => {
      disposed = true
      commit()
      listeners.abort()
      resize.disconnect()
      unsubscribe?.()
      canvas.destroy()
    }
  }, [map.id, latest, edit, rememberEdit, restore])

  useLayoutEffect(() => {
    if (!mind) return
    if (map.updated !== revision.current) {
      // A project restore can replace the data without replacing the tab.
      revision.current = map.updated
      restore(mind, map)
      if (!rememberEdit(mind, map)) mind.clearHistory?.()
      if (latest.current.nodeId) reveal(mind, latest.current.nodeId)
    }
  }, [map, mind, latest, rememberEdit, restore])

  useLayoutEffect(() => {
    if (!mind) return
    if (nodeId && mind.currentNode?.nodeObj.id !== nodeId) {
      reveal(mind, nodeId)
      if (!document.querySelector('dialog[open]')) mind.container.focus({ preventScroll: true })
    }
  }, [mind, nodeId])

  return {
    host,
    mind,
    history,
    zoom,
    failed,
    setAppearance,
    setOptions,
    setNode,
    addFloating,
    jump: (id: string) => {
      if (mind) reveal(mind, id)
    },
  }
}
