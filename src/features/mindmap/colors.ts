import type { MapSettings } from './options'
import { presets, appearanceOf, type Preset } from './styles'

export const palettes = [
  { name: '海岸', colors: ['#0e7490', '#208884', '#4968ba', '#7364b9', '#477692', '#469688'] },
  { name: '秋日', colors: ['#c75c31', '#c78331', '#b34d68', '#977346', '#697f45', '#b35240'] },
  { name: '铅印', colors: ['#414c59', '#738090', '#505f72', '#7b7985'] },
  { name: '花境', colors: ['#bb4e8a', '#755bbd', '#c86a4e', '#30978e', '#6181c2', '#bb8832'] },
  { name: '极光', colors: ['#71e4d1', '#b8a5fc', '#ffadbd', '#f5d689', '#9bc2fe', '#8fdfb9'] },
]

// Match the sRGB mix used by the soft and tinted topic fills.
export function contrast(color: string, paper = color, amount = 1) {
  const channel = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16) / 255
  const rgb = [1, 3, 5]
    .map((i) => channel(color, i) * amount + channel(paper, i) * (1 - amount))
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] > 0.19 ? '#15191f' : '#f8f9fc'
}

export function activePreset(value: MapSettings): Preset {
  const preset = presets[appearanceOf(value).style]
  const sheet = value.canvas
  if (!sheet) return preset
  const palette = sheet.palette ?? preset.palette
  const line = sheet.line ?? preset.line
  return {
    ...preset,
    text: sheet.background ? contrast(sheet.background) : preset.text,
    background: sheet.background ?? preset.background,
    font: sheet.font === 'sans' ? undefined : (sheet.font ?? preset.font),
    pattern: sheet.pattern === 'none' ? undefined : (sheet.pattern ?? preset.pattern),
    palette: sheet.rainbow === false ? [sheet.color ?? palette[0]] : palette,
    weight: sheet.weight ?? preset.weight,
    line,
    leaf: preset.leaf === 'underline' && line !== 'classic' ? 'plain' : preset.leaf,
  }
}
