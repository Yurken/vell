import type { Topic } from 'mind-elixir'
import { paintFormat } from './format'
import { paintContent } from './NodeContent'
import type { NodeDetails, SheetOptions } from './options'
import type { Canvas } from './tree'

export function orderedSides(weights: number[], order: NonNullable<SheetOptions['order']>) {
  const left: number[] = [],
    right: number[] = []
  if (order === 'balanced') {
    let a = 0,
      b = 0
    weights.forEach((size, i) => {
      if (a <= b) {
        left.push(i)
        a += size
      } else {
        right.push(i)
        b += size
      }
    })
  } else {
    const clockwise = order === 'clockwise'
    weights.forEach((_, i) => {
      const first = i < Math.ceil(weights.length / 2)
      const list = first === clockwise ? right : left
      list.push(i)
    })
    if (clockwise) left.reverse()
    else right.reverse()
  }
  return [left, right]
}

function distribute(mind: Canvas, order: NonNullable<SheetOptions['order']>) {
  const left = mind.nodes.querySelector<HTMLElement>('.me-main.lhs')
  const right = mind.nodes.querySelector<HTMLElement>('.me-main.rhs')
  if (!left || !right) return
  const wrappers = new Map<string, Element>()
  for (const el of [...left.children, ...right.children]) {
    const main = el.querySelector<Topic>('.me-tpc')
    if (main) wrappers.set(main.nodeObj.id, el)
  }
  const groups = (mind.nodeData.children ?? [])
    .map((n) => wrappers.get(n.id))
    .filter((g): g is Element => !!g)
  const sides = orderedSides(
    groups.map((g) => g.querySelectorAll('.me-tpc').length),
    order,
  )
  ;[left, right].forEach((column, side) => {
    sides[side].forEach((idx, i) => {
      if (column.children[i] !== groups[idx]) column.insertBefore(groups[idx], column.children[i] ?? null)
    })
  })
}

// Run immediately before Mind Elixir measures the DOM, including after a native
// fold, move, undo or edit. Never put decorations into the editable text span.
export function prepareLayout(mind: Canvas, sheet: SheetOptions, details: Map<string, NodeDetails>) {
  const list = mind.nodes.querySelectorAll<Topic>('.me-tpc')
  const families = new Map<string, HTMLElement[]>()
  let x = 0,
    y = 0
  for (const topic of list) {
    const { id, parent } = topic.nodeObj
    const info = details.get(id)
    paintFormat(topic, info?.format)
    if (info?.content || topic.querySelector('.mm-node-content'))
      paintContent(topic, info?.content, !!sheet.showNotes)
    const branch = info?.branch
    const caption = topic.querySelector('.mm-caption')
    if (branch?.summary) {
      const el = caption ?? document.createElement('span')
      el.className = 'mm-caption'
      el.textContent = branch.summary
      if (!caption) topic.append(el)
    } else caption?.remove()
    const box = topic.parentElement!
    const wrapper = parent ? box.parentElement! : box
    wrapper.classList.toggle('mm-region', !!branch?.region)
    if (!parent) continue
    box.style.minWidth = ''
    box.style.minHeight = ''
    if (sheet.align) {
      const siblings = families.get(parent.id) ?? []
      siblings.push(box)
      families.set(parent.id, siblings)
    }
    const primary = !parent.parent
    const pos = primary ? branch?.position : undefined
    wrapper.classList.toggle('mm-shifted', !!pos)
    wrapper.classList.toggle('mm-draggable', primary && !!(sheet.free || branch?.floating))
    wrapper.style.left = pos ? pos.x + 'px' : ''
    wrapper.style.top = pos ? pos.y + 'px' : ''
    if (pos) {
      x = Math.max(x, Math.abs(pos.x))
      y = Math.max(y, Math.abs(pos.y))
    }
  }
  // Symmetric padding reserves space for the unscaled export and for zoom-to-fit.
  mind.container.style.setProperty('--map-padding', 32 + y + 'px ' + (32 + x) + 'px')
  const down = mind.direction === 3
  const sizes = Array.from(families.values(), (boxes) => ({
    boxes,
    size: boxes.reduce((max, el) => Math.max(max, down ? el.offsetHeight : el.offsetWidth), 0),
  }))
  for (const { boxes, size } of sizes)
    for (const box of boxes) box.style[down ? 'minHeight' : 'minWidth'] = size + 'px'
  if (sheet.order && mind.direction === 2) distribute(mind, sheet.order)
}
