import { memo, type Ref } from 'react'
import { axisLabels, type ScientificPlot } from './model'
import { kinds, palettes } from './options'
import { numberLabel, type Analysis } from './science'

const ink = '#20242b'
const font = 15
const sizeOf = (s: string) =>
  Array.from(s).reduce(
    (sum, ch) => sum + (/[\u0020-\u007e]/.test(ch) ? (/[il., 1]/.test(ch) ? 0.36 : 0.64) : 1.03),
    0,
  ) * font
function fitText(value: string, width: number) {
  if (sizeOf(value) > width) return { textLength: width, lengthAdjust: 'spacingAndGlyphs' }
}

type Props = { plot: ScientificPlot; data: Analysis; svgRef?: Ref<SVGSVGElement> }
const coord = (n: number) => Number(n.toFixed(3))

// Use compact paths for large tables. A missing reading always starts a new subpath.
function symbol(x: number, y: number, shape: number, r: number) {
  const move = 'M' + coord(x) + ',' + coord(y)
  const d = 2 * r
  switch (shape) {
    case 1:
      return move + `m-${r},-${r}h${d}v${d}h-${d}Z`
    case 2:
      return move + `m0,-${r + 1}l${r + 1},${d + 1}h-${d + 2}Z`
    case 3:
      return move + `m0,-${r + 1}l${r + 1},${r + 1}l-${r + 1},${r + 1}l-${r + 1},-${r + 1}Z`
    case 4:
      return move + `m0,${r + 1}l${r + 1},-${d + 1}h-${d + 2}Z`
    case 5:
      return move + `m-1,-${r}h2v${r - 1}h${r - 1}v2h-${r - 1}v${r - 1}h-2v-${r - 1}h-${r - 1}v-2h${r - 1}Z`
    default:
      return move + `m-${r},0a${r},${r} 0 1,0 ${d},0a${r},${r} 0 1,0 -${d},0Z`
  }
}

function legendRows(names: string[], width: number) {
  const columns = Math.max(1, Math.floor(width / Math.max(...names.map((s) => sizeOf(s) + 56))))
  const perRow = Math.max(Math.min(3, names.length), Math.min(columns, names.length))
  const rows = []
  for (let i = 0; i < names.length; i += perRow) rows.push(names.slice(i, i + perRow))
  return rows
}

export const Figure = memo(function Figure({ plot, data, svgRef }: Props) {
  const { series, xAxis, yAxis, bins, boxes, fit, categories } = data
  const { kind, title, ys } = plot
  const line = kind === 'line',
    bars = kind === 'bar'
  const colors = palettes[plot.palette]
  const width = plot.width === 85 ? 504 : 760
  const [w, h] = plot.ratio.split(':').map(Number)
  const height = (width * h) / w
  const labels = axisLabels(plot)
  const xLabel = plot.xLabel || labels.x,
    yLabel = plot.yLabel || labels.y
  const legend =
    plot.legend && (line || bars || kind === 'scatter') && (ys.length > 1 || yLabel !== ys[0])
      ? legendRows(ys, width - 30)
      : []
  const pad = Math.min(115, Math.max(...yAxis.ticks.map((v) => sizeOf(v.text))))
  const left = (yLabel ? 46 : 25) + pad
  const right = width - (xAxis ? Math.min(55, Math.max(23, sizeOf(xAxis.ticks.at(-1)!.text) / 2 + 6)) : 18)
  const span = right - left
  const top = 20 + (title ? 27 : 0) + legend.length * 25
  const band = span / categories.length
  const bottom = height - (xLabel ? 59 : 36)
  const Y = (v: number) => bottom - yAxis.position(v) * (bottom - top)
  const X = (v: number) => left + 6 + (span - 12) * xAxis!.position(v)
  const center = (i: number) => left + (i + 0.5) * band
  const stamp = (i: number) => (xAxis ? X(data.x[i] as number) : center(i))
  const step = Math.max(1, Math.ceil(34 / band))
  const xTicks = xAxis
    ? xAxis.ticks.map((tick) => ({ ...tick, x: left + 6 + (span - 12) * tick.at }))
    : categories.flatMap((text, i) => (i % step ? [] : [{ text, x: center(i) }]))
  const mid = (left + right) / 2
  const face =
    plot.font === 'serif'
      ? 'Times New Roman, Songti SC, SimSun, serif'
      : 'Arial, Helvetica Neue, PingFang SC, Microsoft YaHei, sans-serif'
  const dash = (i: number) =>
    plot.palette === '灰阶' ? [undefined, '8 4', '3 3', '9 3 2 3', '6 3', '2 4'][i] : undefined
  const zero = bars || bins ? Y(0) : bottom
  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={kinds[kind] + ' · ' + plot.name}
      fontFamily={face}
      fontSize={font}
      fill={ink}
      textAnchor="middle"
    >
      <rect width={width} height={height} fill="#ffffff" />
      {title && (
        <text x={width / 2} y={25} fontSize={18} fontWeight="600" {...fitText(title, width - 40)}>
          {title}
        </text>
      )}
      {legend.map((row, j) => {
        const slot = Math.min((width - 24) / row.length, Math.max(...row.map(sizeOf)) + 53)
        return row.map((name, i) => {
          const index = ys.indexOf(name),
            color = colors[index]
          const x = (width - slot * row.length) / 2 + slot * i + 18
          const y = (title ? 27 : 0) + j * 25 + 21
          return (
            <g key={name}>
              {line && (
                <path
                  d={`M${x - 12},${y}h24`}
                  stroke={color}
                  strokeWidth="2.2"
                  strokeDasharray={dash(index)}
                />
              )}
              {bars ? (
                <rect x={x - 8} y={y - 6} width={16} height={12} fill={color} />
              ) : (
                (!line || plot.markers) && <path d={symbol(x, y, index, 3.5)} fill={color} stroke={color} />
              )}
              <text x={x + 18} y={y + 5} textAnchor="start" {...fitText(name, slot - 44)}>
                {name}
              </text>
            </g>
          )
        })
      })}
      {yAxis.ticks.map(({ at, text }) => {
        const y = bottom - at * (bottom - top)
        return (
          <g key={text}>
            {!!at && plot.grid && <line x1={left} x2={right} y1={y} y2={y} stroke="#dfe3e8" />}
            <line x1={left - 5} x2={left} y1={y} y2={y} stroke={ink} />
            <text x={left - 10} y={y + 5} textAnchor="end" {...fitText(text, pad)}>
              {text}
            </text>
          </g>
        )
      })}
      {xTicks.map(({ text, x }, i) => {
        const gap = Math.min(x - (xTicks[i - 1]?.x ?? -width), (xTicks[i + 1]?.x ?? width * 2) - x)
        const space = Math.max(1, Math.min(gap - 6, (width - x - 4) * 2, xAxis ? width : band * step - 4))
        return (
          <g key={i}>
            <line x1={x} x2={x} y1={bottom} y2={bottom + 5} stroke={ink} />
            <text x={x} y={bottom + 22} {...fitText(text, space)}>
              {text}
            </text>
          </g>
        )
      })}
      {xLabel && (
        <text x={mid} y={height - 12} fontSize={16} {...fitText(xLabel, span)}>
          {xLabel}
        </text>
      )}
      {yLabel && (
        <text
          transform={`translate(22 ${(top + bottom) / 2}) rotate(-90)`}
          fontSize={16}
          {...fitText(yLabel, bottom - top + 12)}
        >
          {yLabel}
        </text>
      )}
      {bins?.map(({ left, right, count }, i) => (
        <rect
          key={i}
          x={X(left)}
          width={X(right) - X(left)}
          y={Y(count)}
          height={zero - Y(count)}
          fill={colors[0]}
          fillOpacity="0.84"
          stroke="#ffffff"
          strokeWidth="0.7"
        />
      ))}
      {boxes?.map(({ q1, q3, low, high, median, outliers }, i) => {
        const x = center(i),
          color = colors[i],
          half = Math.min(43, band * 0.27)
        return (
          <g key={i} stroke={color} strokeWidth="1.7">
            <path
              d={`M${x},${Y(low)}V${Y(q1)}M${x},${Y(q3)}V${Y(high)}M${x - half / 2},${Y(high)}h${half}M${x - half / 2},${Y(low)}h${half}`}
            />
            <rect
              x={x - half}
              width={half * 2}
              y={Y(q3)}
              height={Y(q1) - Y(q3)}
              fill={color}
              fillOpacity="0.17"
            />
            <line x1={x - half} x2={x + half} y1={Y(median)} y2={Y(median)} strokeWidth="2.8" />
            {outliers.map((v, j) => (
              <circle key={j} cx={x} cy={Y(v)} r="3" fill="#ffffff" />
            ))}
          </g>
        )
      })}
      {!bins &&
        !boxes &&
        series.map(({ name, values, errors }, s) => {
          const color = colors[s],
            barWidth = Math.min((band * 0.72) / series.length, 88)
          let path = '',
            points = '',
            whiskers = ''
          values.forEach((v, i) => {
            if (v === null) return
            const x = coord(stamp(i) + (bars ? barWidth * (s - (series.length - 1) / 2) : 0))
            const y = coord(Y(v))
            if (bars) {
              const w = Math.max(0, barWidth * 0.93)
              path += `M${x - w / 2},${coord(zero)}V${y}h${w}V${coord(zero)}Z`
            } else {
              if (line) path += (values[i - 1] == null ? 'M' : 'L') + x + ',' + y
              if (!line || plot.markers || (values[i - 1] == null && values[i + 1] == null))
                points += symbol(x, y, s, values.length > 300 ? 1.5 : 3.5)
            }
            const e = errors?.[i]
            if (e) {
              const lo = coord(Y(v - e)),
                hi = coord(Y(v + e)),
                cap = Math.min(5, bars ? barWidth / 3 : 5)
              whiskers += `M${x},${lo}V${hi}M${x - cap},${lo}h${cap * 2}M${x - cap},${hi}h${cap * 2}`
            }
          })
          return (
            <g key={name}>
              {path && (
                <path
                  d={path}
                  fill={bars ? color : 'none'}
                  stroke={line ? color : 'none'}
                  strokeWidth="2.3"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeDasharray={dash(s)}
                />
              )}
              {whiskers && <path d={whiskers} fill="none" stroke={bars ? ink : color} strokeWidth="1.45" />}
              {points && (
                <path
                  d={points}
                  fill={color}
                  stroke={color}
                  strokeWidth="0.7"
                  fillOpacity={line ? 1 : 0.78}
                />
              )}
            </g>
          )
        })}
      {fit && (
        <path
          d={fit.points.map(({ x, y }, i) => (i ? 'L' : 'M') + X(x) + ',' + Y(y)).join('')}
          stroke={colors[0]}
          strokeDasharray="6 4"
          strokeWidth="1.8"
          fill="none"
        />
      )}
      <path d={`M${left},${top}V${bottom}H${right}`} stroke={ink} fill="none" strokeWidth="1.35" />
      {zero !== bottom && <line x1={left} x2={right} y1={zero} y2={zero} stroke={ink} />}
    </svg>
  )
})

export function fitLabel(fit: NonNullable<Analysis['fit']>) {
  return (
    'y = ' +
    numberLabel(fit.slope) +
    'x ' +
    (fit.intercept < 0 ? '− ' : '+ ') +
    numberLabel(Math.abs(fit.intercept)) +
    ' · R² ' +
    (fit.r2 === undefined ? '未定义' : numberLabel(fit.r2)) +
    ' · n = ' +
    fit.n
  )
}
