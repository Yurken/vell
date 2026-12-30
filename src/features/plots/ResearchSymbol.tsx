import { outlinePath, type DiagramNode, type Graphic } from './diagram'

const range = (n: number) => Array.from({ length: n }, (_, i) => i)
function Matrix({ ink }: { ink: string }) {
  return (
    <>
      <rect width="100" height="100" fill="white" />
      <rect width="100" height="100" fill={ink} fillOpacity={0.16} />
      <path d="M33 0V100 M66 0V100 M0 33H100 M0 66H100" />
    </>
  )
}

function Network({ ink }: { ink: string }) {
  const nodes = [3, 4, 3].map((count, i) =>
    range(count).map((j) => ({ x: 18 + 32 * i, y: 50 + (j - (count - 1) / 2) * 21 })),
  )
  return (
    <>
      <path d="M0 0L100 18V82L0 100Z" fill="white" />
      <path d="M0 0L100 18V82L0 100Z" fill={ink} fillOpacity={0.16} />
      <g strokeWidth={0.8}>
        {nodes
          .slice(0, 2)
          .flatMap((column, i) =>
            column.flatMap((a, j) =>
              nodes[i + 1].map((b, k) => (
                <line key={[i, j, k].join('-')} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
              )),
            ),
          )}
      </g>
      {nodes.flat().map(({ x, y }, i) => (
        <ellipse key={i} cx={x} cy={y} rx="8.5" ry="5.4" fill={ink} strokeWidth="1" />
      ))}
    </>
  )
}

function Block({ ink }: { ink: string }) {
  return (
    <>
      <path d="M0 68L68 0H100V32L32 100H0Z" fill="white" />
      <path d="M0 68L68 0H100V32L32 100H0Z" fill={ink} fillOpacity={0.3} />
      <path d="M0 68H32V100H0Z" fill={ink} fillOpacity={0.2} />
      <path d="M32 68L100 0V32L32 100Z" fill={ink} fillOpacity={0.64} />
    </>
  )
}

function SymbolPaths({ kind, ink }: { ink: string; kind: Graphic['kind'] }) {
  switch (kind) {
    case 'document':
      return (
        <>
          <path d="M0 0H70L100 26V100H0Z M70 0V26H100" fill="white" />
          <path d="M14 25H48M14 39H85M14 51H85M14 63H85M14 75H85M14 87H85" />
        </>
      )
    case 'extract':
      return (
        <>
          <path d="M20 36L14 8L70 0L74 14 M32 34L35 12L85 18V36 M15 39H87L84 48H18Z M23 55L43 75V90M76 55L56 75V90 M39 28H53 M60 29H74" />
          <circle cx="50" cy="59" r="8" />
          <path d="M50 47V70M39 59H61M15 70L4 74M20 81L11 89M28 86L25 99" />
        </>
      )
    case 'clock':
      return (
        <>
          <circle cx="50" cy="50" r="49" fill="white" />
          <path d="M50 17V50L68 66" strokeWidth={5} />
          {range(12).map((i) => (
            <path key={i} transform={'rotate(' + i * 30 + ' 50 50)'} d="M50 1V10" />
          ))}
        </>
      )
    case 'search':
      return (
        <>
          <circle cx="44" cy="50" r="44" />
          <ellipse cx="44" cy="50" rx="20" ry="44" />
          <path d="M5 32H84M5 68H84" />
          <circle cx="73" cy="63" r="18" fill="white" />
          <path d="M86 76L100 91" strokeWidth={4} />
        </>
      )
    case 'cylinder':
      return (
        <>
          <path d="M0 17V83A50 17 0 0 0 100 83V17" fill="white" />
          <ellipse cx={50} cy={17} rx={50} ry={17} fill="white" />
        </>
      )
    case 'embedding':
      return <Block ink={ink} />
    case 'stack':
      return (
        <>
          {range(4).map((i) => (
            <g key={i} transform={'translate(0 ' + (3 - i) * 18 + ') scale(1 .46)'}>
              <Block ink={ink} />
            </g>
          ))}
        </>
      )
    case 'network':
      return <Network ink={ink} />
    case 'matrix':
      return <Matrix ink={ink} />
    case 'sum':
    case 'product':
      return (
        <>
          <circle cx="50" cy="50" r="49" fill="white" />
          <circle cx="50" cy="50" r="49" fill={ink} fillOpacity={0.15} />
          <path d={kind === 'sum' ? 'M1 50H99M50 1V99' : 'M15 15L85 85M85 15L15 85'} />
        </>
      )
    case 'crown':
      return <path d="M0 12L28 42L50 4L72 42L100 12L79 81H21Z M20 94H80" fill={ink} />
    case 'clusters':
      return (
        <>
          <path d="M0 94L50 43L100 94M50 43V0" stroke="#777777" strokeWidth="1" />
          {[
            [25, 35, -30],
            [76, 35, 30],
            [50, 81, 0],
          ].map(([x, y, r], i) => (
            <g key={i} transform={'translate(' + x + ' ' + y + ') rotate(' + r + ')'}>
              <ellipse rx={19} ry={20} fill={ink} fillOpacity=".24" stroke="none" />
              {range(13).map((j) => (
                <g
                  key={j}
                  transform={'translate(' + (((j * 13) % 37) - 18) + ' ' + (((j * 19) % 33) - 16) + ')'}
                  fill={j % 3 ? 'white' : ink}
                  strokeWidth={0.35}
                >
                  {i === 0 ? (
                    <path d="M0 -3L-2 3H2Z" />
                  ) : i === 1 ? (
                    <circle r="2.6" />
                  ) : (
                    <rect width="4" height="5" />
                  )}
                </g>
              ))}
            </g>
          ))}
        </>
      )
    case 'bars':
      return (
        <>
          <path d="M10 2V98H99" stroke="#111111" strokeWidth="1" />
          <path d="M8 5L10 0L12 5Z M95 96L100 98L95 100Z" stroke="none" fill="#111111" />
          {['#baaf49', '#bd7853', '#6698b8', '#84b872', '#9d9d9d'].map((fill, i) => (
            <g key={i}>
              <rect
                x="10.5"
                y={10 + i * 19}
                width={[37, 28, 43, 65, 20][i]}
                height="9"
                stroke="none"
                fill={fill}
              />
              <text
                x="8"
                y={16 + i * 19}
                fontSize={9}
                fontStyle="italic"
                textAnchor="end"
                stroke="none"
                fill="black"
              >
                {['e₁', 'e₂', 'e₃', 'eᵢ', 'eₙ'][i]}
              </text>
            </g>
          ))}
        </>
      )
    case 'attention':
      return (
        <>
          {range(3).map((i) => (
            <rect key={i} x={i * 6} y={i * 6} width="88" height="88" fill="#fff5ce" strokeWidth="1" />
          ))}
          {['Q', 'K', 'V'].map((label, i) => (
            <g key={label} transform={'translate(18 ' + (25 + i * 25) + ')'}>
              <g transform="scale(.22 .14)" stroke="#222222" strokeWidth="4">
                <Matrix ink={ink} />
              </g>
              <path d="M27 7H44M39 4L45 7L39 10" strokeWidth="1.2" fill={ink} />
              <g fontSize={12} fontStyle="italic" stroke="none" fill="#111111">
                <text y="-1">W{label}</text>
                <text x="53" y="12" fontSize="15">
                  {label}
                </text>
                {i < 2 && (
                  <text x="55" y="24">
                    ×
                  </text>
                )}
              </g>
            </g>
          ))}
        </>
      )
    case 'transformer':
      return (
        <>
          <rect width="100" height="100" rx={6} fill="#f2f6ef" />
          <path d="M50 0V100 M25 86V91H75V86 M25 65V52H75V65" strokeWidth="0.9" />
          {range(3).map((i) => (
            <g key={i}>
              <rect
                x={i === 1 ? 20 : 10}
                y={10 + i * 18}
                width={i === 1 ? 60 : 80}
                height="12"
                rx="1"
                fill={i === 1 ? '#d6d6d6' : '#e4f2d9'}
              />
              <g transform={'translate(' + (17 + i * 25) + ' 64) scale(.15 .2)'} strokeWidth="3">
                <Matrix ink={ink} />
              </g>
            </g>
          ))}
        </>
      )
    // The heading and the matrix names are separate, editable labels.
    case 'lora':
      return (
        <>
          <path
            d="M9 25H17L44 0L42 25H91Q100 25 100 37V88Q100 100 91 100H9Q0 100 0 88V37Q0 25 9 25Z"
            fill="#f1f5ef"
          />
          <g transform="translate(13 49) scale(.32 .37)" strokeWidth="1.25" stroke="#171717">
            <Matrix ink="#999999" />
          </g>
          <path d="M29 49V39H71V49 M29 86V94H71V84 M50 39V21M50 95V100" strokeWidth={0.65} />
          <ellipse cx="50" cy="39" rx="3.7" ry="5" strokeWidth=".65" />
          <path d="M54 49H89L82 62H61Z M54 84H89L82 71H61Z" fill="#e4f3db" />
          <path d="M61 62V71M82 62V71M61 66.5H82" strokeDasharray="1 1" strokeWidth=".6" />
        </>
      )
  }
}

function Vector({ w, h, ink }: { w: number; h: number; ink: string }) {
  const vertical = h > w
  const length = Math.max(w, h),
    side = Math.min(w, h)
  const interval = length / 5
  const curve = range(4)
    .map(
      (i) =>
        'c' +
        [
          interval / 2,
          0,
          interval / 2,
          (i % 2 ? 1 : -1) * side * 0.6,
          interval,
          (i % 2 ? 1 : -1) * side * 0.6,
        ].join(' '),
    )
    .join('')
  return (
    <g transform={vertical ? 'translate(' + w + ' 0) rotate(90)' : undefined}>
      <rect width={length} height={side} fill="white" />
      {range(5).map((i) => (
        <g key={i}>
          <rect x={interval * i} width={interval} height={side} fill={ink} fillOpacity={1 - i * 0.17} />
          {i < 2 && (
            <rect
              x={interval * i}
              width={interval}
              height={side}
              fill="black"
              fillOpacity={0.48 - i * 0.22}
            />
          )}
          {i > 0 && (
            <line
              x1={interval * i}
              x2={interval * i}
              y2={side}
              stroke="#323232"
              strokeWidth={0.28}
              strokeDasharray="1 1"
            />
          )}
        </g>
      ))}
      <rect width={length} height={side} rx={side * 0.1} fill="none" stroke={ink} strokeWidth=".42" />
      <path
        d={'M' + interval + ' ' + side * 0.8 + curve}
        stroke="#111111"
        fill="none"
        strokeWidth={Math.min(0.75, side / 14)}
      />
    </g>
  )
}

export function ResearchSymbol({ node, graphic }: { node: DiagramNode; graphic: Graphic }) {
  const { w, h, dashed } = node
  const { stroke, fill, radius, kind } = graphic
  const pen = {
    stroke,
    fill,
    strokeWidth: graphic.weight ?? 0.88,
    strokeDasharray: dashed ? '4 3' : undefined,
  }
  if (kind === 'outline') return <path d={outlinePath(node)} fill={stroke} fillRule="evenodd" />
  if (kind === 'linePlot' || kind === 'barsPlot') {
    const values = graphic.samples!
    const band = w / values.length
    const points = values.map((v, i) => [(w * i) / (values.length - 1), h * (1 - v / 100)])
    const line = 'M' + points.join(' ')
    return (
      <g stroke={stroke} strokeWidth={Math.min(w, h) * 0.03} strokeLinejoin="round">
        <path d={`M0 0V${h}H${w}`} fill="none" opacity={0.5} />
        {kind === 'barsPlot' ? (
          values.map((v, i) => (
            <rect
              key={i}
              stroke="none"
              fill={stroke}
              x={(i + 0.14) * band}
              width={band * 0.72}
              y={h * (1 - v / 100)}
              height={(h * v) / 100}
              opacity={v === Math.max(...values) ? 1 : 0.48}
            />
          ))
        ) : (
          <>
            <path d={line + 'V' + h + 'H0Z'} fill={stroke} stroke="none" fillOpacity={0.13} />
            <path d={line} fill="none" />
          </>
        )}
      </g>
    )
  }
  if (kind === 'panel' || kind === 'module') return <rect {...pen} width={w} height={h} rx={radius} />
  if (kind === 'oval') return <ellipse {...pen} cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} />
  if (kind === 'type') return null
  if (kind === 'vector') return <Vector w={w} h={h} ink={stroke} />
  return (
    <g
      transform={'scale(' + w / 100 + ' ' + h / 100 + ')'}
      fill="none"
      stroke={stroke}
      strokeWidth={clampWidth(w, h)}
      strokeLinejoin="round"
    >
      <SymbolPaths kind={kind} ink={stroke} />
    </g>
  )
}

function clampWidth(w: number, h: number) {
  return Math.max(0.65, Math.min(6, 142 / (w + h)))
}
