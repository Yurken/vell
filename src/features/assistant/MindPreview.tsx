import { useLayoutEffect, useRef, useState } from 'react'
import MindElixir from 'mind-elixir'
import type { MindMap } from '../../shared/model'
import { configure, paintBranches } from '../mindmap/appearance'
import { toTree, type Canvas } from '../mindmap/tree'
import 'mind-elixir/style.css'
import '../mindmap/mindmap.css'

// Render a detached tree with the editor's own theme. The preview has no
// project edit callback and never synchronizes selection with the open map.
export default function MindPreview({ map }: { map: MindMap }) {
  const host = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => {
    const el = host.current!
    const canvas: Canvas = new MindElixir({
      el,
      alignment: 'nodes',
      editable: false,
      keypress: false,
      toolBar: false,
      contextMenu: false,
      allowUndo: false,
    })
    configure(canvas, map)
    canvas.bus.addListener('linkDiv', () => paintBranches(canvas, map, new Map()))
    const resize = new ResizeObserver(() => canvas.scaleFit())
    let disposed = false
    void canvas
      .init({ nodeData: toTree(map) })
      .then((error) => {
        if (disposed) return
        if (error) setFailed(true)
        else resize.observe(el)
      })
      .catch(() => {
        if (!disposed) setFailed(true)
      })
    return () => {
      disposed = true
      resize.disconnect()
      canvas.destroy()
    }
  }, [map])
  return failed ? null : <div className="mm-canvas visual-map" ref={host} />
}
