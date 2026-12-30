import type { Topic } from 'mind-elixir'
import { interpolate, progressAt } from '../plots/drawingPlan'
import type { Canvas } from './tree'
import type { MindStep } from './mindDrawing'

const ratio = (x: number) => Math.max(0, Math.min(1, x))
const anchor = (rect: DOMRect) => ({ x: rect.x + rect.width * 0.72, y: rect.bottom - 3 })

// Keep the final layout measured, including wrapped text and reflected branches.
// Future topics are hidden until their actual connector has been traced.
export function drawBranches(canvas: Canvas, steps: MindStep[], stage: HTMLElement) {
  const topics = new Map(
    Array.from(canvas.nodes.querySelectorAll<Topic>('.me-tpc'), (t) => [t.nodeObj.id, t]),
  )
  const order = new Map(steps.map(({ node }, i) => [node.id, i]))
  const branches = new Map<string, SVGGElement>()
  const ties = new Map<number, SVGGElement[]>()
  for (const group of canvas.lines.querySelectorAll<SVGGElement>('g[data-topic]')) {
    const id = group.dataset.topic!
    if (group.dataset.tie) {
      const last = Math.max(order.get(id) ?? -1, order.get(group.dataset.tie) ?? -1)
      if (last >= 0) {
        group.style.visibility = 'hidden'
        ties.set(last, [...(ties.get(last) ?? []), group])
      }
    } else branches.set(id, group)
  }
  const items = steps.map(({ node, previous }) => {
    const topic = topics.get(node.id)
    if (!topic) return
    const box = topic.parentElement!
    const label = topic.querySelector<HTMLElement>('.text')!
    const line = !previous || previous.parentId !== node.parentId ? branches.get(node.id) : undefined
    const path = line?.querySelector('path')
    const length = path?.getTotalLength() ?? 0
    if (!previous) box.style.visibility = 'hidden'
    if (line) line.style.visibility = 'hidden'
    if (previous && previous.topic !== node.topic) {
      // Keep the previous text visible until the cursor reaches this edit.
      label.style.width = label.offsetWidth + 'px'
      label.style.height = label.offsetHeight + 'px'
      label.style.overflow = 'hidden'
      label.textContent = previous.topic
    }
    return { node, box, topic, label, line, path, length, previous }
  })
  let painted = 0
  return (index: number, t: number) => {
    while (painted < index) {
      const item = items[painted]
      if (item) {
        item.box.style.visibility = ''
        item.label.style.clipPath = ''
        item.label.textContent = item.node.topic
        item.topic.removeAttribute('data-writing')
        if (item.line) item.line.style.visibility = ''
        if (item.path) item.path.style.strokeDasharray = ''
      }
      for (const tie of ties.get(painted) ?? []) tie.style.visibility = ''
      painted++
    }
    const waiting = index === items.length
    const item = items[waiting ? index - 1 : index]
    if (!item) return
    if (waiting) t = 1
    const { topic, label, box, line, path, length, node, previous } = item
    // Keep the pointer just under the text, even when stepping or waiting.
    const bounds = stage.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    const rect = topic.getBoundingClientRect()
    const destination = anchor(rect)
    const origin = items[index - 1]?.topic
    const start = origin
      ? anchor(origin.getBoundingClientRect())
      : { x: destination.x - 42, y: destination.y - 38 }
    const { travel } = progressAt(t)
    const action = ratio((t - 0.3) / 0.33)
    const typing = ratio((t - (line ? 0.63 : 0.32)) / (line ? 0.33 : 0.6))
    let point = destination
    const matrix = path?.getScreenCTM()
    if (line && path && length && matrix) {
      line.style.visibility = action ? '' : 'hidden'
      path.style.strokeDasharray = action < 1 ? length * action + ' ' + length : ''
      const along = path.getPointAtLength(length * action).matrixTransform(matrix)
      point = interpolate(along, destination, Math.min(1, typing * 3))
    }
    if (!waiting && typing > 0) {
      box.style.visibility = ''
      if (label.textContent !== node.topic) label.textContent = node.topic
      topic.setAttribute('data-writing', '')
      if (previous?.topic !== node.topic) label.style.clipPath = 'inset(0 ' + (1 - typing) * 100 + '% 0 0)'
    }
    const pos = interpolate(start, point, travel)
    return {
      x: ratio((pos.x - bounds.left) / bounds.width),
      y: ratio((pos.y - bounds.top) / bounds.height),
      color: '#315dc3',
      time: t,
      travel,
      action: typing,
    }
  }
}
