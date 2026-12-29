import type { MainLineParams } from 'mind-elixir'
import { useId, useMemo } from 'react'
import { branchPaths } from './branches'
import { sketchBox, sketchLine } from './sketch'
import { paint, presets, type Appearance } from './styles'

type Box = [x: number, y: number, width: number, height: number]
type Props = { value: Appearance; rootOnly?: boolean; template?: boolean }

export function MiniMap({ value, rootOnly = false, template = false }: Props) {
  const patternId = useId()
  const { style, layout } = value
  // The picker creates a new value on every keystroke in the title field.
  return useMemo(
    () => preview({ style, layout }, rootOnly, template, patternId),
    [style, layout, rootOnly, template, patternId],
  )
}

function seedAt(x: number, y: number) {
  return 1 + Math.round(x * 2) * 257 + Math.round(y * 2)
}

function preview(value: Appearance, rootOnly: boolean, template: boolean, patternId: string) {
  const preset = presets[value.style]
  const { background, palette, pattern, radius, weight } = preset
  const down = value.layout === 'down'
  const side = value.layout === 'side'
  const sign = value.layout === 'left' ? -1 : 1
  const count = rootOnly ? 0 : template ? 8 : side ? 4 : 3
  const root: Box = rootOnly
    ? [72, 40, 38, 20]
    : down
      ? [72, 13, 32, 16]
      : [side ? 72 : 72 - sign * 46, 40, 30, 17]
  const line = preset.line === 'classic' ? (down ? 'round' : 'curve') : preset.line
  const draw: (params: MainLineParams) => string = branchPaths(line).generateMainBranch

  function connect([x, y, w, h]: Box, [cx, cy, cw, ch]: Box) {
    const path = draw({
      pL: x - w / 2,
      pT: y - h / 2,
      pW: w,
      pH: h,
      cL: cx - cw / 2,
      cT: cy - ch / 2,
      cW: cw,
      cH: ch,
      direction: down ? 'down' : cx < x ? 'lhs' : 'rhs',
      containerHeight: 80,
    })
    return preset.sketch ? sketchLine(path, seedAt(cx, cy), true) : path
  }

  function topic(
    [x, y, w, h]: Box,
    fill: string,
    stroke: string,
    text: string,
    color = preset.text,
    leaf = false,
  ) {
    const tick = fill === background && stroke === 'transparent' ? w * 0.72 : w / 2
    const border = preset.sketch
      ? sketchBox({ preset, stroke: color, width: w, height: h, seed: seedAt(x, y), leaf, mini: true })
      : undefined
    return (
      <g transform={`translate(${x - w / 2} ${y - h / 2})`}>
        <rect width={w} height={h} rx={radius * 0.38} fill={fill} stroke={border ? 'none' : stroke} />
        {border?.map((path, index) => (
          <path key={index} {...path} />
        ))}
        <path
          d={`M${(w - tick) / 2} ${h / 2}h${tick}`}
          stroke={text}
          strokeWidth={Math.max(1.4, h / 6)}
          opacity=".8"
        />
      </g>
    )
  }

  function branch(index: number) {
    const color = palette[index % palette.length]
    const ink = paint(preset, color)
    const rows = side ? count / 2 : count
    const direction = side && index < rows ? -1 : sign
    const row = 40 + ((index % rows) - (rows - 1) / 2) * (72 / rows)
    let main: Box
    if (down) main = template ? [12 + 17 * index, 59, 13, 9] : [24 + 48 * index, 42, 26, 12]
    else if (side) main = template ? [72 + direction * 48, row, 32, 11] : [72 + direction * 40, row, 21, 12]
    else main = template ? [72 + direction * 36, row, 42, 6] : [72 + direction * 7, row, 28, 12]
    return (
      <g key={index} stroke={color}>
        <path d={connect(root, main)} strokeWidth={weight * 0.7} />
        {!template &&
          [-1, 1].map((offset) => {
            const leaf: Box = down
              ? [main[0] + offset * 10, 66, 14, 8]
              : [72 + direction * (side ? 61 : 51), row + offset * 6, side ? 12 : 21, 7]
            return (
              <g key={offset}>
                <path d={connect(main, leaf)} strokeWidth={Math.max(1, weight * 0.46)} />
                {topic(leaf, ink.leafFill, ink.leafStroke, preset.text, color, true)}
                {preset.leaf === 'underline' && (
                  <path d={`M${leaf[0] - leaf[2] / 2} ${leaf[1] + 3}h${leaf[2]}`} />
                )}
              </g>
            )
          })}
        {topic(main, ink.mainFill, ink.mainStroke, preset.mainText ?? preset.text, color)}
      </g>
    )
  }

  return (
    <svg viewBox="0 0 144 80" fill="none" strokeLinecap="round" style={{ background }} aria-hidden>
      {pattern && (
        <>
          <pattern id={patternId} width="9" height="9" patternUnits="userSpaceOnUse">
            {pattern === 'dots' ? (
              <circle cx="4.5" cy="4.5" r=".9" fill={preset.text} />
            ) : (
              <path d={pattern === 'grid' ? 'M0 9V0H9' : 'M0 0H9'} stroke={preset.text} />
            )}
          </pattern>
          <rect width="144" height="80" fill={`url(#${patternId})`} opacity=".16" />
        </>
      )}
      {Array.from({ length: count }, (_, index) => branch(index))}
      {topic(root, preset.root, 'none', preset.rootText)}
    </svg>
  )
}
