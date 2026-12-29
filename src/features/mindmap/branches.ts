import type { MainLineParams, SubLineParams, Theme } from 'mind-elixir'

export type BranchLine = 'curve' | 'elbow' | 'straight' | 'round'

function path(line: BranchLine, nodes: MainLineParams | SubLineParams, parentPad = 0, childPad = 0) {
  const { direction, pT, pL, pW, pH, cT, cL, cW, cH } = nodes
  const down = direction === 'down'
  const left = direction === 'lhs'
  // Route along x, swapping axes for a top-to-bottom tree. Keep all turns
  // between the facing edges, even when the child sits above its parent.
  const x1 = down ? pT + pH : pL + (left ? parentPad : pW - parentPad)
  const x2 = down ? cT : cL + (left ? cW - childPad : childPad)
  const y1 = down ? pL + pW / 2 : pT + pH / 2
  const y2 = down ? cL + cW / 2 : cT + cH / 2
  const point = (x: number, y: number) => (down ? `${y} ${x}` : `${x} ${y}`)
  const start = 'M ' + point(x1, y1)
  const end = point(x2, y2)
  if (line === 'straight' || x1 === x2 || y1 === y2) return `${start} L ${end}`

  const mid = (x1 + x2) / 2
  const first = point(mid, y1)
  const second = point(mid, y2)
  if (line === 'curve') return `${start} C ${first} ${second} ${end}`
  if (line === 'elbow') return `${start} L ${first} L ${second} L ${end}`

  const radius = Math.min(10, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2)
  const dx = Math.sign(x2 - x1) * radius
  const dy = Math.sign(y2 - y1) * radius
  return [
    start,
    `L ${point(mid - dx, y1)}`,
    `Q ${first} ${point(mid, y1 + dy)}`,
    `L ${point(mid, y2 - dy)}`,
    `Q ${second} ${point(mid + dx, y2)}`,
    `L ${end}`,
  ].join(' ')
}

export function branchPaths(
  line: BranchLine,
): Required<Pick<Theme, 'generateMainBranch' | 'generateSubBranch'>> {
  return {
    generateMainBranch(nodes) {
      return path(line, nodes)
    },
    generateSubBranch(nodes) {
      // Mind Elixir measures sub-branches from padded wrappers. First-level
      // parents and the vertical edges of downward trees have no inset.
      const gap = parseFloat(this.container.style.getPropertyValue('--node-gap-x')) || 0
      return path(line, nodes, nodes.isFirst ? 0 : gap, gap)
    },
  }
}
