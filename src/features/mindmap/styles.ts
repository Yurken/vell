import {
  mindLayouts,
  mindStyleIds,
  type MindLayout,
  type MindMap,
  type MindStyleId,
} from '../../shared/model'
import type { BranchLine } from './branches'

export type Appearance = { style: MindStyleId; layout: MindLayout }
export const layoutNames = { side: '双向', right: '向右', left: '向左', down: '向下' }
export const defaultAppearance: Appearance = { style: 'vell', layout: 'side' }

export type StoredAppearance = Pick<MindMap, 'style' | 'layout'>

// Older maps omit these keys. The backup schema requires a string for every key present.
export function storedAppearance({ style, layout }: StoredAppearance): StoredAppearance {
  return { ...(style !== undefined && { style }), ...(layout !== undefined && { layout }) }
}

export function appearanceOf(map: StoredAppearance): Appearance {
  const { style, layout } = map
  return {
    style: style && mindStyleIds.includes(style) ? style : defaultAppearance.style,
    layout: layout && mindLayouts.includes(layout) ? layout : defaultAppearance.layout,
  }
}

export type Preset = {
  name: string
  background: string
  text: string
  root: string
  rootText: string
  palette: string[]
  line: BranchLine | 'classic'
  weight: number
  radius: number
  main: 'tint' | 'solid' | 'outline' | 'plain' | 'soft'
  mainText?: string
  leaf: 'underline' | 'plain' | 'tint' | 'outline'
  font?: 'serif' | 'mono' | 'hand'
  sketch?: 'pencil' | 'marker' | 'crayon' | 'chalk'
  pattern?: 'dots' | 'grid' | 'ruled'
}

// Palettes are bundled with the editor. Project files contain only identifiers.
export const presets: Record<MindStyleId, Preset> = {
  pencil: {
    name: '铅笔草稿',
    background: '#faf9f4',
    text: '#30343b',
    root: '#f4f2e7',
    rootText: '#292f39',
    palette: ['#575f6d', '#68635c', '#555d62', '#655e68'],
    line: 'straight',
    weight: 1.25,
    radius: 0,
    main: 'plain',
    leaf: 'plain',
    font: 'hand',
    sketch: 'pencil',
    pattern: 'grid',
  },
  marker: {
    name: '彩色马克笔',
    background: '#fffefa',
    text: '#222832',
    root: '#fff2a8',
    rootText: '#222832',
    palette: ['#1971c2', '#e67700', '#2b8a3e', '#9c36b5', '#e03131', '#087f80', '#6741d9', '#c2255c'],
    line: 'curve',
    weight: 2,
    radius: 9,
    main: 'tint',
    leaf: 'plain',
    font: 'hand',
    sketch: 'marker',
  },
  crayon: {
    name: '蜡笔手帐',
    background: '#fffaee',
    text: '#4d3640',
    root: '#ffdccd',
    rootText: '#4d3640',
    palette: ['#bd547b', '#43866e', '#6f67ba', '#ce7630', '#3c83a7', '#a5607e', '#808e3a', '#c45047'],
    line: 'round',
    weight: 2.3,
    radius: 4,
    main: 'tint',
    leaf: 'tint',
    font: 'hand',
    sketch: 'crayon',
    pattern: 'ruled',
  },
  chalk: {
    name: '黑板粉笔',
    background: '#193b37',
    text: '#f9f6df',
    root: '#2c514b',
    rootText: '#fff5c6',
    palette: ['#ffda7c', '#a1d4fc', '#f6a4ab', '#93ddc3', '#efb478', '#cbbeff', '#a6da98', '#f4accd'],
    line: 'curve',
    weight: 1.6,
    radius: 1,
    main: 'plain',
    leaf: 'plain',
    font: 'hand',
    sketch: 'chalk',
  },
  vell: {
    name: 'Vell 经典',
    background: 'var(--base)',
    text: 'var(--body)',
    root: 'var(--cta)',
    rootText: 'var(--on)',
    palette: ['#7e9ddb', '#62ac9c', '#ab91cd', '#d59a75', '#8094c6', '#c8879e', '#74a7bc', '#b6a05d'],
    line: 'classic',
    weight: 3,
    radius: 8,
    main: 'tint',
    leaf: 'underline',
    pattern: 'dots',
  },
  pastel: {
    name: '马卡龙',
    background: '#fffdfa',
    text: '#41394c',
    root: '#654c85',
    rootText: '#ffffff',
    palette: ['#ed9ba7', '#e6b071', '#87c6a5', '#9bafe3', '#bca1de', '#7fc8cf', '#df99c0', '#b5c982'],
    line: 'curve',
    weight: 4,
    radius: 22,
    main: 'soft',
    leaf: 'tint',
  },
  ink: {
    name: '水墨',
    background: '#f8f8f3',
    text: '#303938',
    root: '#263635',
    rootText: '#f8f8f3',
    palette: ['#4a6664', '#818881', '#54606a', '#a1604a'],
    line: 'classic',
    weight: 2,
    radius: 2,
    main: 'plain',
    leaf: 'underline',
    font: 'serif',
  },
  garden: {
    name: '松林',
    background: '#f2f7ef',
    text: '#234535',
    root: '#193d32',
    rootText: '#fafff1',
    palette: ['#427257', '#577038', '#2d7265', '#776435', '#496877', '#5e6743'],
    line: 'round',
    weight: 2.5,
    radius: 6,
    main: 'solid',
    mainText: '#ffffff',
    leaf: 'outline',
  },
  sunset: {
    name: '落日',
    background: '#fff3e8',
    text: '#62332c',
    root: '#a63828',
    rootText: '#fff9ef',
    palette: ['#cf6849', '#db8a34', '#cc5369', '#ac6489', '#be744f', '#a74950'],
    line: 'curve',
    weight: 3,
    radius: 12,
    main: 'tint',
    leaf: 'plain',
  },
  blueprint: {
    name: '工程蓝图',
    background: '#123b66',
    text: '#e2f3ff',
    root: '#e4f5ff',
    rootText: '#153e65',
    palette: ['#8ed2ff', '#a2e8ef', '#d4e4ff', '#8bb5ff'],
    line: 'elbow',
    weight: 1.6,
    radius: 0,
    main: 'outline',
    leaf: 'outline',
    font: 'mono',
    pattern: 'grid',
  },
  paper: {
    name: '旧书页',
    background: '#f6edd8',
    text: '#4f3926',
    root: '#704a2a',
    rootText: '#fffae6',
    palette: ['#99724d', '#a54c36', '#787043', '#896861'],
    line: 'round',
    weight: 1.8,
    radius: 3,
    main: 'outline',
    leaf: 'plain',
    font: 'serif',
    pattern: 'ruled',
  },
  candy: {
    name: '缤纷',
    background: '#ffffff',
    text: '#21243a',
    root: '#ffdc51',
    rootText: '#211f32',
    palette: ['#cc415b', '#2a6ec4', '#00846f', '#7c51bb', '#be5519', '#ad4586'],
    line: 'curve',
    weight: 4,
    radius: 16,
    main: 'solid',
    mainText: '#ffffff',
    leaf: 'tint',
  },
  ocean: {
    name: '海风',
    background: '#eef8fc',
    text: '#183c54',
    root: '#136898',
    rootText: '#ffffff',
    palette: ['#2185bb', '#3884a5', '#209691', '#5d78c2', '#2279a7'],
    line: 'straight',
    weight: 2,
    radius: 18,
    main: 'outline',
    leaf: 'tint',
  },
  mono: {
    name: '黑白极简',
    background: '#ffffff',
    text: '#191919',
    root: '#191919',
    rootText: '#ffffff',
    palette: ['#555555'],
    line: 'elbow',
    weight: 1.5,
    radius: 0,
    main: 'plain',
    leaf: 'plain',
  },
  night: {
    name: '星夜',
    background: '#191e35',
    text: '#e4e7fb',
    root: '#f8d889',
    rootText: '#22253a',
    palette: ['#a698ee', '#799ddd', '#e48eaa', '#e5b775', '#78c5c8', '#99afa4'],
    line: 'straight',
    weight: 2,
    radius: 8,
    main: 'tint',
    leaf: 'plain',
    pattern: 'dots',
  },
  neon: {
    name: '霓虹',
    background: '#13151b',
    text: '#eff2fc',
    root: '#77f1db',
    rootText: '#121923',
    palette: ['#5ee5cc', '#ff83bb', '#b49bff', '#f8ce6a', '#63c3ff', '#a6e164'],
    line: 'round',
    weight: 3,
    radius: 21,
    main: 'solid',
    mainText: '#10141c',
    leaf: 'outline',
  },
}

// Shared by the miniature previews and the editor.
export function paint(preset: Preset, branch: string) {
  const { background, main, leaf } = preset
  const tint = (amount: number) => `color-mix(in srgb, ${branch} ${amount}%, ${background})`
  const fills = { solid: branch, tint: tint(15), soft: tint(49), outline: background, plain: background }
  return {
    mainFill: fills[main],
    mainStroke: !preset.sketch && (main === 'outline' || main === 'tint') ? branch : 'transparent',
    leafFill: leaf === 'tint' ? tint(14) : background,
    leafStroke: leaf === 'outline' ? tint(72) : 'transparent',
  }
}
