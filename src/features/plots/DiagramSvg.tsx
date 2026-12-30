import { memo, type Ref } from 'react'
import { clamp, canvasWidth, penVertices, tones, type Diagram, type DiagramNode } from './diagram'
import { connector } from './geometry'
import { ResearchSymbol } from './ResearchSymbol'
import { textWidth } from './drawing'
import { Sketch } from './Sketch'

export const diagramFonts = {
  serif: 'Times New Roman, Songti SC, SimSun, serif',
  sans: 'Arial, Helvetica Neue, PingFang SC, Microsoft YaHei, sans-serif',
}

function extent(s: string) {
  return Array.from(s).reduce((w, c) => w + (/[\u0020-\u007e]/.test(c) ? 0.6 : 1.02), 0)
}

// Text stays editable in the exported SVG. Preserve explicit newlines and fit
// longer module names within the shape without depending on browser HTML layout.
export function captionLayout({ w, h, shape, label, size, graphic, bold }: DiagramNode) {
  if (graphic?.kind === 'type' || graphic?.ink) {
    const vertical = graphic.style === 'v'
    const lines = label.split('\n')
    const width = (vertical ? h : w) * (shape === 'ellipse' ? 0.78 : shape === 'box' ? 0.94 : 1)
    const lineHeight = 1.18
    const font = Math.min(
      size,
      width / Math.max(...lines.map((s) => textWidth(s, 1, bold)), 0.1),
      (vertical ? w : h) / lines.length / lineHeight,
    )
    return { group: false, lines, font, lineHeight, x: w / 2, y: h / 2, width }
  }
  const group = shape === 'group'
  const width = Math.max(12, shape === 'diamond' ? w * 0.62 : group ? w - 36 : w - 12)
  const lines = label.split('\n')
  const lineHeight = 1.18
  const font = Math.min(
    size,
    width / Math.max(...lines.map(extent), 0.1),
    Math.max(1, h - 4) / lines.length / lineHeight,
  )
  const x = group ? Math.min(18, w / 4) : w / 2
  const y = group ? Math.min(16, (h - lines.length * font * lineHeight) / 2) : h / 2
  return { group, lines, font, lineHeight, x, y, width }
}

// Times does not contain all Unicode subscripts on every platform. Use
// ordinary digits on a lower baseline so mixed indices keep their spacing.
function mathText(text: string, size: number) {
  const subscripts = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₕₖₗₘₙₚₛₜᵢᵣ'
  const letters = '0123456789+−=()aeoxhklmnpstir'
  let offset = 0
  return text.split(/([₀-₎ₐ-ₓₕ-ₜᵢᵣ]+)/u).map((part, i) => {
    if (!part) return null
    const lowered = i % 2 === 1
    const y = lowered ? size * 0.26 : 0
    const dy = y - offset
    offset = y
    if (!lowered && !dy) return part
    return (
      <tspan
        key={i}
        dy={dy}
        fontSize={lowered ? size * 0.62 : size}
        fontStyle={lowered ? 'normal' : undefined}
      >
        {lowered ? Array.from(part, (c) => letters[subscripts.indexOf(c)] ?? c).join('') : part}
      </tspan>
    )
  })
}

function Caption({ node, editing }: { node: DiagramNode; editing?: boolean }) {
  const { group, lines, font, lineHeight, x, y } = captionLayout(node)
  const top = group ? y + font * 0.88 : y - (lines.length - 1) * font * 0.6 + font * 0.34
  return (
    <g
      className={editing ? 'diagram-caption-editing' : undefined}
      fontSize={font}
      fontWeight={node.bold ? 700 : 400}
      fill={node.graphic?.ink ?? (node.graphic?.kind === 'type' ? node.graphic.stroke : tones[node.color][2])}
      fontStyle={node.graphic?.style === 'i' ? 'italic' : undefined}
      transform={node.graphic?.style === 'v' ? 'rotate(-90 ' + x + ' ' + y + ')' : undefined}
      textAnchor={group ? 'start' : 'middle'}
    >
      {lines.map((s, i) => (
        <text key={i} x={x} y={top + i * font * lineHeight}>
          {node.graphic ? mathText(s, font) : s}
        </text>
      ))}
    </g>
  )
}

// Illustrative class distributions use identical symbols on both sides of a comparison.
function Distribution({ node }: { node: DiagramNode }) {
  const apart = node.shape === 'clusters'
  const samples = [
    [-40, -14],
    [-28, 11],
    [-19, -30],
    [-8, -7],
    [6, 16],
    [21, -20],
    [38, 6],
    [-14, 32],
    [17, 36],
    [4, -36],
    [30, -2],
    [-1, 1],
  ]
  return (
    <g transform={`scale(${node.w / 300} ${node.h / 180})`}>
      <path d="M10,5V169H297" fill="none" stroke="#748291" strokeWidth="1.6" />
      {[0, 1].map((i) => {
        const c = i ? tones[node.color === 'amber' ? 'blue' : 'amber'][1] : tones[node.color][1]
        const x = apart ? (i ? 223 : 85) : i ? 185 : 130
        const y = apart ? (i ? 57 : 113) : i ? 76 : 93
        return (
          <g key={i} transform={`translate(${x} ${y})`}>
            <ellipse
              rx={apart ? 58 : 78}
              ry={apart ? 47 : 58}
              stroke={c}
              strokeDasharray="5 4"
              strokeWidth="1.6"
              fill={c}
              fillOpacity="0.09"
            />
            {samples.map(([a, b], j) => {
              const px = (i ? -a : a) * (apart ? 1 : 1.46),
                py = b * (apart ? 0.9 : 1.26)
              return i ? (
                <path key={j} d={`M${px},${py - 6}l6,11h-12Z`} fill={c} />
              ) : (
                <circle key={j} cx={px} cy={py} r={4.8} fill={c} />
              )
            })}
          </g>
        )
      })}
    </g>
  )
}

function Features({ node }: { node: DiagramNode }) {
  const { w, h, shape, color } = node
  const [fill, stroke] = tones[color]
  if (shape === 'dots' || shape === 'clusters') return <Distribution node={node} />
  if (shape === 'image')
    return <image href={node.src} x={0} y={0} width={w} height={h} preserveAspectRatio="xMidYMid meet" />
  if (shape === 'pen')
    return (
      <polyline
        points={penVertices(node).join(' ')}
        stroke={stroke}
        fill="none"
        strokeWidth={3.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    )
  if (shape === 'layers') {
    const points = [3, 4, 3].flatMap((total, j) =>
      Array.from({ length: total }, (_, i) => ({
        x: w * (0.09 + j * 0.41),
        y: h * ((i + 0.5) / total),
        column: j,
      })),
    )
    return (
      <g>
        {points.map((a, i) =>
          points.map(
            (b, j) =>
              a.column + 1 === b.column && (
                <line
                  key={i + '-' + j}
                  x1={a.x}
                  x2={b.x}
                  y1={a.y}
                  y2={b.y}
                  stroke={stroke}
                  strokeOpacity="0.65"
                  strokeWidth="1.4"
                />
              ),
          ),
        )}
        {points.map(({ x, y }, i) => (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={Math.min(w, h) * 0.08}
            fill={fill}
            stroke={stroke}
            strokeWidth="1.8"
          />
        ))}
      </g>
    )
  }
  if (shape === 'matrix' || shape === 'stack') {
    const count = shape === 'stack' ? 3 : 1
    const side = count === 3 ? 0.76 : 1
    return (
      <g transform={`scale(${w / 100} ${h / 100})`}>
        {Array.from({ length: count }, (_, i) => (
          <g key={i} transform={`translate(${(count - i - 1) * 12} ${i * 12}) scale(${side})`}>
            <rect width="100" height="100" fill={fill} stroke={stroke} strokeWidth="2" />
            {i === count - 1 &&
              Array.from({ length: 25 }, (_, j) => (
                <rect
                  key={j}
                  width="17"
                  height="17"
                  x={(j % 5) * 20 + 1.5}
                  y={Math.floor(j / 5) * 20 + 1.5}
                  fill={stroke}
                  fillOpacity={j % 6 === 0 ? 0.93 : 0.12 + ((j * 31) % 17) / 40}
                />
              ))}
          </g>
        ))}
      </g>
    )
  }
}

type NodeProps = {
  node: DiagramNode
  sketch?: boolean
  editing?: boolean
}

const Node = memo(function Node({ node, sketch, editing }: NodeProps) {
  const { x, y, w, h, shape, color, dashed, label } = node
  const [fill, stroke] = tones[color]
  const a = w / 2,
    b = h / 2,
    r = Math.min(10, w / 4, h / 4)
  const outline =
    shape === 'ellipse'
      ? `M0,${b}a${a},${b} 0 1 0 ${w},0a${a},${b} 0 1 0 -${w},0Z`
      : shape === 'diamond'
        ? `M${a},0L${w},${b}L${a},${h}L0,${b}Z`
        : shape === 'box' || shape === 'group'
          ? `M${r},0H${w - r}Q${w},0 ${w},${r}V${h - r}Q${w},${h} ${w - r},${h}H${r}Q0,${h} 0,${h - r}V${r}Q0,0 ${r},0Z`
          : ''
  return (
    <g transform={`translate(${x} ${y})`}>
      {node.graphic ? (
        <ResearchSymbol node={node} graphic={node.graphic} />
      ) : (
        outline && (
          <g strokeDasharray={dashed ? '8 6' : undefined}>
            <path
              d={outline}
              stroke={sketch ? 'none' : stroke}
              strokeWidth="2"
              fill={fill}
              fillOpacity={shape === 'group' ? 0.34 : 1}
            />
            {sketch && <Sketch d={outline} color={stroke} seed={node.id} />}
          </g>
        )
      )}
      {!node.graphic && !outline && shape !== 'text' && <Features node={node} />}
      {label && <Caption node={node} editing={editing} />}
    </g>
  )
})

export function routes(d: Diagram) {
  const sheetWidth = canvasWidth(d)
  const nodes = new Map(d.nodes.map((n) => [n.id, n]))
  return d.edges.map((edge) => {
    const line = connector(nodes.get(edge.from), nodes.get(edge.to), edge, d.height, sheetWidth)
    // Share the label position between the SVG, its pointer target and the inline editor.
    const font = 19
    const width = Math.min(sheetWidth - 8, extent(edge.label) * font + 8)
    const margin = width / 2 + 4
    const x = clamp(line.x, sheetWidth - margin, margin)
    const baseline = clamp(line.y < 30 ? line.y + font + 5 : line.y - 9, d.height - 6, font)
    const caption = { x, y: baseline - font * 0.34, baseline, width, font }
    return { edge, ...line, caption }
  })
}

export type DiagramRoute = ReturnType<typeof routes>[number]

export const DiagramSvg = memo(function DiagramSvg({
  diagram,
  svgRef,
  editing,
}: {
  diagram: Diagram
  svgRef?: Ref<SVGSVGElement>
  editing?: string
}) {
  const { nodes, sketch, height } = diagram
  const sheetWidth = canvasWidth(diagram)
  const draw = (n: DiagramNode) => <Node node={n} key={n.id} sketch={sketch} editing={editing === n.id} />
  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={diagram.name}
      viewBox={'0 0 ' + sheetWidth + ' ' + height}
      fontFamily={diagramFonts[diagram.font]}
      fill="#182432"
    >
      <rect width={sheetWidth} height={height} fill="#ffffff" />
      {nodes.filter((n) => n.shape === 'group').map(draw)}
      {routes(diagram).map(({ edge, path, head, tail, caption }) => {
        const color = edge.ink ?? tones[edge.color][2]
        return (
          <g key={edge.id}>
            <g strokeDasharray={edge.dashed ? (edge.weight ? '3 3' : '8 6') : undefined}>
              {sketch ? (
                <Sketch d={path} seed={edge.id} color={color} />
              ) : (
                <path
                  d={path}
                  fill="none"
                  stroke={color}
                  strokeWidth={edge.weight ?? 2.4}
                  strokeLinejoin="round"
                />
              )}
            </g>
            {head && <path d={head} fill={color} />}
            {tail && <path d={tail} fill={color} />}
            {edge.label && (
              <text
                className={editing === edge.id ? 'diagram-caption-editing' : undefined}
                x={caption.x}
                y={caption.baseline}
                textAnchor="middle"
                fill={color}
                fontSize={caption.font}
                stroke="#ffffff"
                strokeWidth="5"
                paintOrder="stroke"
              >
                {edge.label}
              </text>
            )}
          </g>
        )
      })}
      {nodes.filter((n) => n.shape !== 'group').map(draw)}
    </svg>
  )
})
