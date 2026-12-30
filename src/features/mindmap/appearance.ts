import MindElixir, { type Theme, type Topic } from 'mind-elixir'
import { branchPaths } from './branches'
import { drawSketches, sketchLine } from './sketch'
import { appearanceOf, paint, type Preset } from './styles'
import type { MapSettings, NodeDetails } from './options'
import { activePreset, contrast } from './colors'
import { drawConnections } from './connections'
import type { Canvas } from './tree'

const directions = {
  side: MindElixir.SIDE,
  right: MindElixir.RIGHT,
  left: MindElixir.LEFT,
  down: MindElixir.DOWN,
} as const

function connectors({ line, sketch }: Preset): Pick<Theme, 'generateMainBranch' | 'generateSubBranch'> {
  if (line === 'classic') return {}
  const paths = branchPaths(line)
  if (!sketch) return paths
  return {
    generateMainBranch(nodes) {
      return sketchLine(paths.generateMainBranch.call(this, nodes))
    },
    generateSubBranch(nodes) {
      // Pencilled leaves rest directly on the connector. The parent wrapper
      // has 6 px of vertical padding between its edge and the handwritten rule.
      if (sketch !== 'crayon' && nodes.direction !== 'down') {
        const { pT, pH, cT, cH, isFirst } = nodes
        nodes = { ...nodes, pT: isFirst ? pT : pT + pH / 2 - 6, cT: cT + cH / 2 - 6 }
      }
      return sketchLine(paths.generateSubBranch.call(this, nodes))
    },
  }
}

function themeFor(preset: Preset, classic: boolean): Theme {
  const { radius, palette, name, text, background } = preset
  return {
    name,
    palette,
    ...connectors(preset),
    cssVar: {
      '--bgcolor': background,
      '--color': text,
      '--main-color': preset.mainText ?? (classic ? 'var(--ink)' : text),
      '--main-bgcolor': background,
      '--main-border': '1px solid',
      '--main-radius': radius + 'px',
      '--root-radius': (classic ? 10 : radius) + 'px',
      '--root-bgcolor': preset.root,
      '--root-color': preset.rootText,
      '--selected': 'color-mix(in srgb, var(--color) 70%, var(--bgcolor))',
      '--map-padding': '32px',
      '--main-gap-x': '34px',
      '--main-gap-y': '20px',
      '--node-gap-x': '20px',
      '--node-gap-y': '6px',
      '--topic-padding': preset.leaf === 'underline' ? '4px 6px' : '5px 10px',
    },
  }
}

// Configure before init/refresh so the library measures nodes with the new type and padding.
export function configure(mind: Canvas, value: MapSettings) {
  const { style, layout } = appearanceOf(value)
  const preset = activePreset(value)
  const sheet = value.canvas
  mind.compact = !!sheet?.compact
  mind.direction = directions[layout]
  Object.assign(mind.container.dataset, {
    mindStyle: style,
    sketch: preset.sketch ?? '',
    pattern: preset.pattern ?? '',
    font: preset.font ?? '',
    leaf: preset.leaf,
    lift: sheet?.lift ? 'yes' : 'no',
  })
  mind.container.style.setProperty('--mm-line-width', Math.max(1, (preset.weight * 2) / 3) + 'px')
  const cjk = {
    sans: '"PingFang SC", "Microsoft YaHei", sans-serif',
    song: '"Songti SC", SimSun, serif',
    kai: '"Kaiti SC", KaiTi, serif',
    hei: '"Heiti SC", SimHei, sans-serif',
  }
  const latin = {
    serif: '"Iowan Old Style", Georgia',
    mono: '"SFMono-Regular", Consolas',
    hand: '"Chalkboard SE", "Segoe Print"',
  }
  mind.container.style.fontFamily = sheet?.cjk
    ? (preset.font ? latin[preset.font] : '"SF Pro Text", Arial') + ', ' + cjk[sheet.cjk]
    : ''
  mind.changeTheme(themeFor(preset, style === 'vell' && !sheet?.background), false)
}

export function restyle(mind: Canvas, value: MapSettings, fit: boolean, reorder = false) {
  const direction = mind.direction
  configure(mind, value)
  if (mind.direction === direction && !reorder) {
    mind.linkDiv()
    if (fit) mind.scaleFit()
    return
  }
  // Reflow replaces topic elements. Restore selection without expanding or scrolling a branch.
  const ids = mind.currentNodes.map((topic) => topic.nodeObj.id)
  mind.refresh()
  mind.scaleFit()
  if (ids.length) mind.selectNodes(ids.map((id) => mind.findEle(id)))
}

export function paintBranches(
  mind: Canvas,
  value: MapSettings,
  details: Map<string, NodeDetails>,
  separate = false,
) {
  const preset = activePreset(value)
  const { palette, weight } = preset
  // Paths follow DOM order (left then right), which can change when switching layout.
  // Keep the colour of each subtree tied to document order instead.
  const colors = new Map(
    mind.nodeData.children?.map(({ id }, i) => [
      id,
      details.get(id)?.branch?.color ?? palette[i % palette.length],
    ]),
  )
  drawSketches(mind.nodes, preset, colors)
  mind.nodes.querySelectorAll<Topic>('.me-main > .me-wrapper > .me-parent > .me-tpc').forEach((main, i) => {
    const color = colors.get(main.nodeObj.id) ?? palette[0]
    const { mainFill, mainStroke, leafFill, leafStroke } = paint(preset, color)
    main.style.borderColor = mainStroke
    main.style.backgroundColor = mainFill
    const mix = preset.main === 'soft' ? 0.49 : preset.main === 'tint' ? 0.15 : 0
    main.style.color =
      preset.main === 'solid'
        ? contrast(color)
        : mix && preset.background.startsWith('#')
          ? contrast(color, preset.background, mix)
          : ''
    const branch = main.closest<HTMLElement>('.me-wrapper')!
    branch.style.setProperty('--mm-branch', color)
    branch.style.setProperty('--mm-fill', leafFill)
    branch.style.setProperty('--mm-stroke', leafStroke)
    const path = mind.lines.children[i]
    path.setAttribute('stroke', color)
    path.setAttribute('stroke-width', String(weight))
  })
  drawConnections(mind, value.canvas ?? {}, preset, details, colors, separate)
}
