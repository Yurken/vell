import rough from 'roughjs'
import type { Topic } from 'mind-elixir'
import type { Preset } from './styles'

const pen = rough.generator()
const ns = 'http://www.w3.org/2000/svg'

// Redrawing a subtree must not randomise its pen strokes.
function seedOf(id: string) {
  let seed = 17
  for (let i = 0; i < id.length; i++) seed = (Math.imul(seed, 31) + id.charCodeAt(i)) & 0x7fffffff
  return seed || 1
}

export function sketchLine(path: string, seed = seedOf(path), mini = false) {
  const line = pen.path(path, { seed, roughness: mini ? 0.52 : 1.1, preserveVertices: true })
  return pen.opsToPath(line.sets[0], 2)
}

type Box = {
  preset: Preset
  stroke: string
  width: number
  height: number
  seed: number
  leaf: boolean
  mini?: boolean
}

export function sketchBox({ preset, stroke, width: w, height: h, seed, leaf, mini }: Box) {
  const kind = preset.sketch
  const scale = mini ? 0.55 : 1
  const options = {
    seed,
    stroke,
    roughness: scale * (kind === 'marker' ? 0.62 : 0.94),
    strokeWidth: preset.weight * (leaf ? 0.62 : 0.84) * (mini ? 0.8 : 1),
  }
  // Short pencilled underlines keep dense outlines legible at deeper levels.
  if (leaf && kind !== 'crayon') return pen.toPaths(pen.line(0, h, w, h, options))

  const r = Math.min(preset.radius * scale, h / 3, w / 3)
  const outline =
    r < 2
      ? pen.rectangle(0, 0, w, h, options)
      : pen.path(
          `M${r} 0 H${w - r} Q${w} 0 ${w} ${r} V${h - r} Q${w} ${h} ${w - r} ${h} H${r} Q0 ${h} 0 ${h - r} V${r} Q0 0 ${r} 0`,
          options,
        )
  const box = pen.toPaths(outline)
  if (leaf) return box

  // Clip the line ends by insetting the hatch instead of cropping the rough outline.
  const inset = mini ? 1 : 3
  const fill = pen.rectangle(inset, inset, w - 2 * inset, h - 2 * inset, {
    ...options,
    stroke: 'none',
    fill: stroke + (kind === 'chalk' ? '22' : '32'),
    fillStyle: kind === 'crayon' ? 'cross-hatch' : 'hachure',
    fillWeight: (kind === 'marker' ? 2.6 : 1.15) * scale,
    hachureGap: (kind === 'crayon' ? 7 : 5) * scale,
    hachureAngle: kind === 'pencil' ? -30 : -55,
    disableMultiStrokeFill: true,
  })
  return [...pen.toPaths(fill), ...box]
}

export function drawSketches(nodes: HTMLElement, preset: Preset, colors: Map<string, string>) {
  if (!preset.sketch) {
    nodes.querySelectorAll('.mm-sketch').forEach((el) => el.remove())
    return
  }
  // Read unscaled dimensions together. The in-flow text is still the editor's hit target.
  const boxes = Array.from(nodes.querySelectorAll<Topic>('.me-tpc'), (topic) => ({
    topic,
    width: topic.offsetWidth,
    height: topic.offsetHeight,
  }))
  for (const { topic, width, height } of boxes) {
    if (!width || !height) continue
    const { id, parent } = topic.nodeObj
    let branch = topic.nodeObj
    while (branch.parent?.parent) branch = branch.parent
    const stroke = colors.get(branch.id) ?? preset.text
    const leaf = !!parent?.parent
    const key = [preset.sketch, width, height, stroke, leaf].join('-')
    const previous = topic.querySelector<SVGSVGElement>('.mm-sketch')
    // Explicit node borders and shapes take priority over the theme's rough outline.
    if (topic.matches('[data-mm-format~="border"]')) {
      previous?.remove()
      continue
    }
    if (previous?.dataset.key === key) continue
    previous?.remove()
    const svg = document.createElementNS(ns, 'svg')
    svg.classList.add('mm-sketch')
    svg.dataset.key = key
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('preserveAspectRatio', 'none')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
    for (const layer of sketchBox({ preset, stroke, width, height, seed: seedOf(id), leaf })) {
      const path = document.createElementNS(ns, 'path')
      path.setAttribute('d', layer.d)
      path.setAttribute('stroke', layer.stroke)
      path.setAttribute('stroke-width', String(layer.strokeWidth))
      path.setAttribute('fill', layer.fill ?? 'none')
      svg.append(path)
    }
    topic.append(svg)
  }
}
