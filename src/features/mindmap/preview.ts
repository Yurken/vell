import MindElixir from 'mind-elixir'
import type { MindMap } from '../../shared/model'
import { configure, paintBranches } from './appearance'
import { prepareLayout } from './layout'
import { detailsOf } from './options'
import { toTree, type Canvas } from './tree'
import 'mind-elixir/style.css'
import './mindmap.css'

// The same layout, colours and topic decorations as the editor, with no
// selection or edit callbacks into the project.
export function mountPreview(
  el: HTMLElement,
  map: MindMap,
  fail: () => void,
  draw?: (canvas: Canvas) => void,
) {
  const canvas: Canvas = new MindElixir({
    el,
    alignment: 'nodes',
    editable: false,
    keypress: false,
    toolBar: false,
    contextMenu: false,
    allowUndo: false,
  })
  const details = detailsOf(map)
  configure(canvas, map)
  const link = canvas.linkDiv.bind(canvas)
  canvas.linkDiv = () => {
    prepareLayout(canvas, map.canvas ?? {}, details)
    link()
  }
  canvas.bus.addListener('linkDiv', () => paintBranches(canvas, map, details, !!draw))
  const resize = new ResizeObserver(() => {
    if (el.clientWidth && el.clientHeight) canvas.scaleFit()
  })
  let disposed = false
  void canvas
    .init({ nodeData: toTree(map) })
    .then((error) => {
      if (disposed) return
      if (error) return fail()
      canvas.scaleFit()
      draw?.(canvas)
      resize.observe(el)
    })
    .catch(() => {
      if (!disposed) fail()
    })
  return () => {
    disposed = true
    resize.disconnect()
    canvas.destroy()
  }
}
