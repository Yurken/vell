// Each thumbnail and its PNG share one set of local paths in a 160 × 100 view box.
const ink = '#29445a'
const ivory = '#fffdf6'
const teal = '#61c6af'
const gold = '#ffca69'
const coral = '#f48d73'
const blue = '#8dbaf4'

type Layer = { d: string; fill: string; stroke: string; width: number }
export type Illustration = { name: string; paper: string; layers: Layer[] }

const shape = (fill: string, d: string, stroke = ink, width = 2.2): Layer => ({ d, fill, stroke, width })
const line = (d: string, width = 2, color = ink) => shape('none', d, color, width)
const dot = (x: number, y: number, r: number, fill: string, stroke = ink) =>
  shape(fill, `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`, stroke)

export const illustrations: Illustration[] = [
  {
    name: '文献堆叠',
    paper: '#f8efdf',
    layers: [
      shape(teal, 'M38 60L90 43L125 59V71L74 88L38 72Q33 66 38 60Z'),
      shape(ivory, 'M74 76L125 59Q121 65 125 71L74 88Z'),
      line('M38 60L74 76M46 69L53 72M57 74L60 75'),
      shape(coral, 'M46 44L97 27L131 43V55L80 72L46 56Q41 50 46 44Z'),
      shape(ivory, 'M80 60L131 43Q127 49 131 55L80 72Z'),
      line('M46 44L80 60M54 53L63 57'),
      shape(blue, 'M33 29L86 12L121 28V40L68 57L33 41Q28 35 33 29Z'),
      shape(ivory, 'M68 45L121 28Q117 34 121 40L68 57Z'),
      line('M33 29L68 45M42 38L52 42'),
      shape(gold, 'M92 43L103 39V55L98 53L92 59Z'),
      shape(ivory, 'M58 27L83 19L96 25L71 33Z', ink, 1.5),
    ],
  },
  {
    name: '关系图谱',
    paper: '#edf0fc',
    layers: [
      line('M32 57L61 20L115 28L130 66L92 82L49 77ZM61 20L77 49L115 28M32 57L77 49L130 66M92 82L77 49L49 77'),
      dot(32, 57, 9, teal),
      dot(61, 20, 8, gold),
      dot(115, 28, 11, coral),
      dot(130, 66, 6, ivory),
      dot(92, 82, 8, blue),
      dot(49, 77, 5, ivory),
      dot(77, 49, 16, ivory),
      dot(77, 49, 9, teal),
      line('M109 27Q110 22 115 22M74 48L77 45', 2.5, ivory),
    ],
  },
  {
    name: '实验烧瓶',
    paper: '#e2f5ee',
    layers: [
      shape(ivory, 'M69 22V41L43 76Q38 85 50 85H110Q122 85 117 76L91 41V22Z'),
      shape(teal, 'M58 56C72 47 86 66 103 57L117 76Q122 85 110 85H50Q38 85 43 76Z'),
      shape(blue, 'M66 16H94A4 4 0 0 1 94 24H66A4 4 0 0 1 66 16Z'),
      line('M83 32H91M86 39H91M86 46H94M53 76L61 65', 2.5),
      dot(75, 67, 4, ivory, 'none'),
      dot(85, 75, 2.5, ivory, 'none'),
      dot(95, 68, 2, ivory, 'none'),
      dot(44, 38, 6, gold),
      dot(115, 21, 4, coral),
      dot(122, 43, 7, blue),
    ],
  },
  {
    name: '趋势图',
    paper: '#e9f1fc',
    layers: [
      line('M31 34H133M31 56H133', 1.5, '#c6d8e5'),
      shape(blue, 'M41 79V63H54V79ZM85 79V54H98V79Z'),
      shape(teal, 'M63 79V49H76V79ZM107 79V38H120V79Z'),
      line('M31 19V79H134M40 49L67 30L91 40L125 15M111 15H125V29', 3),
      dot(40, 49, 4, ivory),
      dot(67, 30, 6, gold),
      dot(91, 40, 5, coral),
    ],
  },
]

export function illustrationPng({ paper, layers }: Illustration) {
  const canvas = document.createElement('canvas')
  canvas.width = 480
  canvas.height = 300
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('无法生成插画。')
  ctx.scale(3, 3)
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, 160, 100)
  ctx.lineCap = ctx.lineJoin = 'round'
  for (const { d, fill, stroke, width } of layers) {
    const path = new Path2D(d)
    if (fill !== 'none') {
      ctx.fillStyle = fill
      ctx.fill(path)
    }
    if (stroke !== 'none') {
      ctx.strokeStyle = stroke
      ctx.lineWidth = width
      ctx.stroke(path)
    }
  }
  return canvas.toDataURL('image/png')
}
