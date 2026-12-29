import { useMemo } from 'react'
import { sketchLine } from '../mindmap/sketch'

type Props = { d: string; color: string; seed: string }

export function Sketch({ d, color, seed }: Props) {
  // Reuse the mind map pen in sheet coordinates. A nonzero seed keeps the
  // same stroke through zooms, recolouring, component remounts and exports.
  const path = useMemo(() => {
    if (!d) return ''
    let value = 17
    for (let i = 0; i < seed.length; i++) value = (Math.imul(value, 31) + seed.charCodeAt(i)) & 0x7fffffff
    return sketchLine(d, value || 1)
  }, [d, seed])
  if (!path) return null
  return (
    <path
      d={path}
      stroke={color}
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  )
}
