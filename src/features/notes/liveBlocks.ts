import { syntaxTree } from '@codemirror/language'
import { StateEffect, StateField, type EditorState, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { renderMarkdownMath } from '../../shared/MarkdownMath'
import { tableAlignment, tableCells } from '../../shared/markdown'
import './liveBlocks.css'

type Tree = ReturnType<typeof syntaxTree>
type Node = Tree['topNode']
const focused = StateEffect.define<boolean>()

function math(text: string, block = false) {
  const el = document.createElement(block ? 'div' : 'span')
  el.className = block ? 'nt-live-equation' : 'nt-live-math'
  renderMarkdownMath(el, text, block)
  return el
}

// Only emit inert cell content. Never treat a URL, image or HTML as DOM.
function fillCell(parent: HTMLElement, node: Node, source: string) {
  let pos = node.from
  for (let part = node.firstChild; part; part = part.nextSibling) {
    parent.append(source.slice(pos, part.from))
    const value = source.slice(part.from, part.to)
    const { name } = part
    if (name === 'InlineMath') parent.append(math(value))
    else if (name === 'Escape') parent.append(value.slice(1))
    else if (name === 'InlineCode') {
      const code = document.createElement('code')
      code.textContent = source.slice(part.firstChild!.to, part.lastChild!.from).replaceAll('\\|', '|')
      parent.append(code)
    } else if (name === 'StrongEmphasis' || name === 'Emphasis' || name === 'Strikethrough') {
      const container = document.createElement(
        name === 'Emphasis' ? 'em' : name === 'StrongEmphasis' ? 'strong' : 'del',
      )
      fillCell(container, part, source)
      parent.append(container)
    } else if (name === 'Image' || name === 'Link') {
      const [open, close] = part.getChildren('LinkMark')
      parent.append(
        open && close ? source.slice(open.to, close.from) || (name === 'Image' ? '图片' : '链接') : value,
      )
    } else if (name !== 'EmphasisMark' && name !== 'StrikethroughMark') parent.append(value)
    pos = part.to
  }
  parent.append(source.slice(pos, node.to))
}

function table(node: Node, source: string) {
  const wrap = document.createElement('div')
  wrap.className = 'nt-live-table scroller'
  const grid = document.createElement('table')
  const align = tableAlignment(node, source)
  const head = grid.createTHead(),
    body = grid.createTBody()
  for (let line = node.firstChild; line; line = line.nextSibling) {
    if (line.name !== 'TableHeader' && line.name !== 'TableRow') continue
    const heading = line.name === 'TableHeader'
    const row = (heading ? head : body).insertRow()
    for (const { node, offset } of tableCells(line)) {
      const cell = document.createElement(heading ? 'th' : 'td')
      if (heading) cell.scope = 'col'
      cell.dataset.offset = String(offset)
      cell.style.textAlign = align[row.cells.length] ?? 'left'
      if (node) fillCell(cell, node, source)
      row.append(cell)
    }
  }
  wrap.append(grid)
  return wrap
}

class LiveWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly indent: number,
    readonly grid?: Tree,
  ) {
    super()
  }
  eq(other: LiveWidget) {
    return this.source === other.source && this.indent === other.indent && !!this.grid === !!other.grid
  }
  get estimatedHeight() {
    return this.grid
      ? Math.min(420, 16 + 36 * (this.source.split('\n').length - 1))
      : this.source.startsWith('$$')
        ? 48
        : -1
  }
  toDOM(view: EditorView) {
    const block = this.source.startsWith('$$')
    const el = this.grid ? table(this.grid.topNode, this.source) : math(this.source, block)
    el.tabIndex = 0
    el.setAttribute('aria-label', this.grid ? '编辑表格源码' : '编辑公式源码')
    el.setAttribute('role', this.grid ? 'group' : 'button')
    const enter = (event: MouseEvent | KeyboardEvent) => {
      const cell = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-offset]') : null
      const offset = this.grid ? Number(cell?.dataset.offset ?? 0) : this.source.search(/[^$\s]/)
      const anchor = view.posAtDOM(el) + this.indent + Math.max(0, offset)
      event.preventDefault()
      view.dispatch({ selection: { anchor }, effects: focused.of(true), scrollIntoView: true })
      view.focus()
    }
    el.onmousedown = (event) => {
      if (event.button === 0) event.preventDefault()
    }
    el.onclick = enter
    el.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') enter(event)
    }
    return el
  }
}

// CodeMirror reuses unchanged Lezer subtrees between edits. Skip whole balanced
// branches without embeds, and leave actual DOM/KaTeX work to visible widgets.
const plain = new WeakSet<Tree>()
function widgets(state: EditorState) {
  const ranges: Range<Decoration>[] = []
  const { doc } = state
  function visit(tree: Tree, offset: number) {
    if (plain.has(tree)) return
    const before = ranges.length
    if (
      (tree.type.name === 'Document' || tree.type.isAnonymous) &&
      tree.children.every((t) => 'iterate' in t)
    ) {
      tree.children.forEach((child, i) => visit(child, offset + tree.positions[i]))
    } else
      tree.iterate({
        enter(ref) {
          const { name } = ref
          if (name === 'Image' || name === 'FencedCode' || name === 'CodeBlock' || name === 'HTMLBlock')
            return false
          if (name !== 'InlineMath' && name !== 'DisplayMath' && name !== 'Table') return
          const from = offset + ref.from,
            to = offset + ref.to
          const block = name !== 'InlineMath'
          const start = block ? doc.lineAt(from).from : from
          const end = block ? doc.lineAt(to).to : to
          if (doc.sliceString(start, from).trim() || doc.sliceString(to, end).trim()) return false
          const grid = name === 'Table' ? ref.node.toTree() : undefined
          const widget = new LiveWidget(doc.sliceString(from, to), from - start, grid)
          ranges.push(Decoration.replace({ block, widget }).range(start, end))
          return false
        },
      })
    if (ranges.length === before) plain.add(tree)
  }
  visit(syntaxTree(state), 0)
  return Decoration.set(ranges)
}

function visible(state: EditorState, all: DecorationSet, focus: boolean) {
  let shown = all
  if (focus)
    for (const { from, to } of state.selection.ranges) {
      shown = shown.update({ filterFrom: from, filterTo: to, filter: () => false })
    }
  return { all, focus, shown }
}

const blocks = StateField.define<ReturnType<typeof visible>>({
  create: (state) => visible(state, widgets(state), false),
  update(value, tr) {
    const focus = tr.effects.find((e) => e.is(focused))?.value ?? value.focus
    const changed = tr.docChanged || syntaxTree(tr.state) !== syntaxTree(tr.startState)
    if (!changed && !tr.selection && focus === value.focus) return value
    return visible(tr.state, changed ? widgets(tr.state) : value.all, focus)
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.shown),
})

export const liveBlocks: Extension = [
  blocks,
  EditorView.focusChangeEffect.of((_, focus) => focused.of(focus)),
  // Re-enabling live mode can leave focus inside the editor without a focus event.
  EditorView.updateListener.of(({ view, state, transactions }) => {
    if (!transactions.some((tr) => tr.reconfigured) || !view.hasFocus || state.field(blocks).focus) return
    queueMicrotask(() => {
      if (view.state === state && view.hasFocus) view.dispatch({ effects: focused.of(true) })
    })
  }),
]
