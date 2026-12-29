import { hex } from './options'

export const shapes = { rectangle: '矩形', rounded: '圆角矩形', pill: '胶囊', ellipse: '椭圆', leaf: '叶形' }
export const borders = { none: '无边框', solid: '实线', dashed: '虚线', dotted: '点线', double: '双线' }
export const effects = { none: '无效果', shadow: '柔和阴影', offset: '偏移阴影', inset: '内阴影' }
export const fonts = { sans: '黑体', serif: '宋体', kai: '楷体', mono: '等宽体', hand: '手写体' }
export const cases = { uppercase: '全部大写', lowercase: '全部小写', capitalize: '首字母大写' }

export type NodeFormatting = {
  shape?: keyof typeof shapes
  fill?: string
  border?: keyof typeof borders
  borderColor?: string
  borderWidth?: number
  effect?: keyof typeof effects
  width?: number
  font?: keyof typeof fonts
  fontSize?: number
  fontWeight?: number
  italic?: boolean
  strike?: boolean
  underline?: boolean
  transform?: keyof typeof cases
  align?: 'left' | 'center' | 'right' | 'justify'
  color?: string
}

const named = (items: object) => (v: unknown) => typeof v === 'string' && Object.hasOwn(items, v)
const integer = (min: number, max: number) => (v: unknown) =>
  typeof v === 'number' && Number.isInteger(v) && min <= v && v <= max
const bool = (v: unknown) => typeof v === 'boolean'
const fields: Record<keyof NodeFormatting, (v: unknown) => boolean> = {
  shape: named(shapes),
  fill: (v) => v === 'none' || hex(v),
  border: named(borders),
  borderColor: hex,
  borderWidth: integer(1, 8),
  effect: named(effects),
  width: integer(96, 720),
  font: named(fonts),
  fontSize: integer(10, 72),
  fontWeight: (v) => typeof v === 'number' && [400, 500, 600, 700, 800].includes(v),
  italic: bool,
  strike: bool,
  underline: bool,
  transform: named(cases),
  align: named({ left: 1, center: 1, right: 1, justify: 1 }),
  color: hex,
}

export function validFormat(v: unknown): v is NodeFormatting {
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null) &&
    Object.entries(v).every(
      ([k, value]) => Object.hasOwn(fields, k) && fields[k as keyof NodeFormatting](value),
    )
  )
}

// Cap the ends on tall, wrapped topics so that first and last lines stay inside the border.
const radius = {
  rectangle: '0',
  rounded: '10px',
  pill: '1.6em',
  ellipse: '50% / min(50%, 2em)',
  leaf: '18px 2px',
}
const shadows = {
  none: 'none',
  shadow: '0 3px 9px #17223d2e',
  offset: '3px 3px 0 #5e71834d',
  inset: 'inset 0 2px 5px #21304a35',
}
const families = {
  sans: 'var(--font)',
  serif: 'var(--roman)',
  kai: '"Kaiti SC", KaiTi, STKaiti, var(--roman)',
  mono: '"SFMono-Regular", Consolas, monospace',
  hand: '"Chalkboard SE", "Segoe Print", "Kaiti SC", KaiTi, var(--font)',
}

// A light fill on a dark root would otherwise retain white lettering.
function contrast(fill: string) {
  if (fill === 'none') return 'var(--color)'
  const [r, g, b] = [1, 3, 5].map((start) => {
    const c = parseInt(fill.slice(start, start + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#121621' : '#ffffff'
}

// Keep overrides separate from the inline colours Mind Elixir rewrites on each layout.
export function paintFormat(topic: HTMLElement, format: NodeFormatting | undefined): void {
  if (!format && !topic.hasAttribute('data-mm-format')) return
  const f = validFormat(format) ? format : {}
  const border = f.border ?? (f.borderColor || f.borderWidth || f.shape ? 'solid' : undefined)
  const thickness = border === 'double' ? Math.max(3, f.borderWidth ?? 3) : (f.borderWidth ?? 1)
  const decoration = [f.underline && 'underline', f.strike && 'line-through'].filter(Boolean).join(' ')
  const values = {
    radius: f.shape && radius[f.shape],
    padding: f.shape === 'ellipse' && '.9em min(1.35em, 24px)',
    fill: f.fill === 'none' ? 'transparent' : f.fill,
    border:
      border &&
      (border === 'none'
        ? 'none'
        : `${thickness}px ${border} ${f.borderColor ?? 'var(--mm-branch, var(--color))'}`),
    shadow: f.effect && shadows[f.effect],
    width: f.width && f.width + 'px',
    family: f.font && families[f.font],
    size: f.fontSize && f.fontSize + 'px',
    weight: f.fontWeight,
    style: f.italic && 'italic',
    decoration,
    transform: f.transform,
    align: f.align ?? (f.shape === 'ellipse' && 'center'),
    color: f.color ?? (f.fill && contrast(f.fill)),
  }
  const active: string[] = []
  for (const [key, value] of Object.entries(values)) {
    const property = '--mm-node-' + key
    if (value) {
      active.push(key)
      topic.style.setProperty(property, String(value))
    } else topic.style.removeProperty(property)
  }
  if (active.length) topic.dataset.mmFormat = active.join(' ')
  else delete topic.dataset.mmFormat
}
