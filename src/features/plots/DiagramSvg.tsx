import { memo, type Ref } from 'react'
import { tones, type Diagram, type DiagramNode } from './diagram'
import { connector } from './geometry'
import { Sketch } from './Sketch'

function extent(s: string) {
  return Array.from(s).reduce((w, c) => w + (/[\u0020-\u007e]/.test(c) ? 0.6 : 1.02), 0)
}

// Text stays editable in the exported SVG. Preserve explicit newlines and fit
// longer module names within the shape without depending on browser HTML layout.
function Caption({ node }: { node: DiagramNode }) {
  const { w, h, shape, label, size, bold, color } = node
  const group = shape === 'group'
  const width = Math.max(12, shape === 'diamond' ? w * 0.62 : group ? w - 36 : w - 12)
  const lines = label.split('\n')
  const font = Math.min(size, width / Math.max(...lines.map(extent), 0.1), (h - 4) / lines.length / 1.18)
  const top = group
    ? Math.min(16, (h - lines.length * font * 1.18) / 2) + font * 0.88
    : h / 2 - (lines.length - 1) * font * 0.6 + font * 0.34
  return (
    <g
      fontSize={font}
      fontWeight={bold ? 700 : 400}
      fill={tones[color][2]}
      textAnchor={group ? 'start' : 'middle'}
    >
      {lines.map((s, i) => (
        <text key={i} x={group ? Math.min(18, w / 4) : w / 2} y={top + i * font * 1.18}>
          {s}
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
        points={node.points?.map(([x, y]) => x * w + ',' + y * h).join(' ')}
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

const Node = memo(function Node({ node, sketch }: { node: DiagramNode; sketch?: boolean }) {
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
      {outline && (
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
      )}
      {!outline && shape !== 'text' && <Features node={node} />}
      {label && <Caption node={node} />}
    </g>
  )
})

export function routes(d: Diagram) {
  const nodes = new Map(d.nodes.map((n) => [n.id, n]))
  return d.edges.map((edge) => ({
    edge,
    ...connector(nodes.get(edge.from)!, nodes.get(edge.to)!, edge, d.height),
  }))
}

export const DiagramSvg = memo(function DiagramSvg({
  diagram,
  svgRef,
}: {
  diagram: Diagram
  svgRef?: Ref<SVGSVGElement>
}) {
  const { nodes, sketch, height } = diagram
  const font =
    diagram.font === 'serif'
      ? 'Times New Roman, Songti SC, SimSun, serif'
      : 'Arial, Helvetica Neue, PingFang SC, Microsoft YaHei, sans-serif'
  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={diagram.name}
      viewBox={'0 0 1000 ' + height}
      fontFamily={font}
      fill="#182432"
    >
      <rect width={1000} height={height} fill="#ffffff" />
      {nodes
        .filter((n) => n.shape === 'group')
        .map((n) => (
          <Node node={n} key={n.id} sketch={sketch} />
        ))}
      {routes(diagram).map(({ edge, path, head, tail, x, y }) => {
        const color = tones[edge.color][2]
        return (
          <g key={edge.id}>
            <g strokeDasharray={edge.dashed ? '8 6' : undefined}>
              {sketch ? (
                <Sketch d={path} seed={edge.id} color={color} />
              ) : (
                <path d={path} fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" />
              )}
            </g>
            {head && <path d={head} fill={color} />}
            {tail && <path d={tail} fill={color} />}
            {edge.label && (
              <text
                x={x}
                y={y - 9}
                textAnchor="middle"
                fill={color}
                fontSize="19"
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
      {nodes
        .filter((n) => n.shape !== 'group')
        .map((n) => (
          <Node node={n} key={n.id} sketch={sketch} />
        ))}
    </svg>
  )
})
