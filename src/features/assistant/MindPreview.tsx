import { useLayoutEffect, useRef, useState } from 'react'
import type { MindMap } from '../../shared/model'
import { mountPreview } from '../mindmap/preview'

export default function MindPreview({ map }: { map: MindMap }) {
  const host = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => mountPreview(host.current!, map, () => setFailed(true)), [map])
  return failed ? null : <div className="mm-canvas visual-map" ref={host} />
}
