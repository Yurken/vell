import { syntaxTree } from '@codemirror/language'
import type { Extension, Range } from '@codemirror/state'
import {
  Decoration,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from '@codemirror/view'
import { publicAddress } from '../web/address'
import { frontMatter, inline } from './markdown'
import './liveMarkdown.css'

class CheckBox extends WidgetType {
  constructor(readonly checked: boolean) {
    super()
  }
  eq(other: CheckBox) {
    return this.checked === other.checked
  }
  toDOM(view: EditorView) {
    const box = document.createElement('input')
    box.className = 'nt-live-task'
    box.type = 'checkbox'
    box.checked = this.checked
    box.disabled = view.state.readOnly
    box.setAttribute('aria-label', '完成任务')
    box.onmousedown = (event) => event.preventDefault()
    box.onchange = () => {
      // An edit above the widget may have shifted it since the DOM was created.
      const pos = view.posAtDOM(box)
      if (view.state.readOnly || !/^\[[ xX]\]$/.test(view.state.sliceDoc(pos, pos + 3))) return
      view.dispatch({
        changes: { from: pos + 1, to: pos + 2, insert: box.checked ? 'x' : ' ' },
        userEvent: 'input.toggleTask',
      })
    }
    return box
  }
}

class SymbolWidget extends WidgetType {
  constructor(readonly bullet: boolean) {
    super()
  }
  toDOM() {
    const span = document.createElement('span')
    span.className = this.bullet ? 'nt-live-bullet' : 'nt-live-rule'
    span.textContent = this.bullet ? '•' : ''
    span.setAttribute('aria-hidden', 'true')
    return span
  }
}

const bullet = new SymbolWidget(true)
const rule = new SymbolWidget(false)
const styles = new Map([
  ['StrongEmphasis', 'nt-strong'],
  ['Emphasis', 'nt-emphasis'],
  ['Strikethrough', 'nt-del'],
  ['InlineCode', 'nt-inline-code'],
])
const literal = new Set([
  'Image',
  'Table',
  'InlineMath',
  'DisplayMath',
  'HTMLBlock',
  'HTMLTag',
  'LinkReference',
])
const noTags = new Set([...literal, 'InlineCode', 'FencedCode', 'CodeBlock', 'Link', 'URL', 'Escape'])

// YAML's closing delimiter would otherwise style the preceding fields as a
// Setext heading. Limit the lookup to a small prefix near the viewport.
function bodyStart(view: EditorView) {
  const { state } = view
  const limit = 8192
  if (view.viewport.from >= limit || state.sliceDoc(0, 3) !== '---') return 0
  const end = state.doc.length <= limit ? state.doc.length : state.doc.lineAt(limit).from
  const prefix = state.sliceDoc(0, end)
  return end - frontMatter(prefix).body.length
}

function render(view: EditorView): DecorationSet {
  const { state } = view
  const { doc } = state
  const tree = syntaxTree(state)
  const output: Range<Decoration>[] = []
  const active = view.hasFocus ? state.selection.ranges : []
  const body = bodyStart(view)
  for (const { from: visibleFrom, to: end } of view.visibleRanges) {
    const start = Math.max(visibleFrom, body)
    if (start >= end) continue
    function mark(from: number, to: number, name: string, attributes?: Record<string, string>) {
      const left = Math.max(start, from),
        right = Math.min(end, to)
      if (left < right) output.push(Decoration.mark({ class: name, attributes }).range(left, right))
    }
    function lines(from: number, to: number, name: string) {
      const first = doc.lineAt(Math.max(start, from)).number
      const last = doc.lineAt(Math.min(end, to)).number
      for (let line = first; line <= last; line++)
        output.push(Decoration.line({ class: name }).range(doc.line(line).from))
    }
    function syntax(from: number, to: number, widget?: WidgetType) {
      if (from >= to || from < start || to > end) return
      const line = doc.lineAt(from)
      // Indirect decorations must never cover a line break. Keep the source
      // visible on every selected line, including both ends of a drag.
      if (to > line.to || active.some((r) => r.from <= line.to && r.to >= line.from))
        mark(from, to, 'nt-live-mark')
      else output.push(Decoration.replace({ widget }).range(from, to))
    }
    function link(from: number, to: number, url: { from: number; to: number } | null) {
      const raw =
        url && url.to - url.from <= 2050 ? state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '') : ''
      mark(from, to, 'nt-live-link', publicAddress(raw) ? { 'data-note-url': raw } : undefined)
    }
    tree.iterate({
      from: start,
      to: end,
      enter(ref) {
        const { name, from, to } = ref
        if (literal.has(name)) return false
        const style = styles.get(name)
        if (style) mark(from, to, style)
        else if (/^(?:ATX|Setext)Heading[1-6]$/.test(name)) lines(from, to, 'nt-h' + name.at(-1))
        else if (name === 'Blockquote') lines(from, to, 'nt-live-quote')
        else if (name === 'FencedCode' || name === 'CodeBlock') lines(from, to, 'nt-live-code')
        else if (name === 'CodeInfo') mark(from, to, 'nt-live-info')
        else if (name === 'HorizontalRule') syntax(from, to, rule)
        else if (name === 'HeaderMark' || name === 'QuoteMark') {
          const space = /[ \t]/.test(state.sliceDoc(to, to + 1))
          syntax(from, space ? to + 1 : to)
        } else if (name === 'EmphasisMark' || name === 'StrikethroughMark' || name === 'CodeMark') {
          syntax(from, to)
        } else if (name === 'ListMark') {
          if (to - from > 1) mark(from, to, 'nt-live-number')
          else {
            const next = ref.node.nextSibling
            if (next?.name === 'Task') syntax(from, next.from)
            else syntax(from, to, bullet)
          }
        } else if (name === 'TaskMarker') {
          const checked = state.sliceDoc(from + 1, to - 1) !== ' '
          syntax(from, to, new CheckBox(checked))
          if (checked) mark(to, ref.node.parent!.to, 'nt-live-done')
        } else if (name === 'Link') {
          // Lezer treats the inner brackets of [[note|alias]] as a shortcut
          // link. Use Vell's title rules, leaving the source offsets intact.
          if (
            from &&
            to < doc.length &&
            to - from <= 502 &&
            state.sliceDoc(from - 1, from) === '[' &&
            state.sliceDoc(to, to + 1) === ']' &&
            state.sliceDoc(Math.max(0, from - 2), from - 1) !== '\\'
          ) {
            const raw = state.sliceDoc(from - 1, to + 1)
            const token = inline(raw)[0]
            if (token?.kind === 'link' && token.title) {
              const alias = raw.slice(2, -2).split('|', 2)[1]?.trim()
              const label = raw.indexOf(token.value, alias ? raw.indexOf('|') + 1 : 2)
              const begin = from - 1 + label,
                finish = begin + token.value.length
              syntax(from - 1, begin)
              mark(begin, finish, 'nt-wiki', { 'data-note-title': token.title })
              syntax(finish, to + 1)
              return false
            }
          }
          const url = ref.node.getChild('URL')
          const close = ref.node.getChildren('LinkMark')[1]
          if (!close || close.from === from + 1 || (!url && !ref.node.getChild('LinkLabel'))) return
          syntax(from, from + 1)
          link(from + 1, close.from, url)
          syntax(close.from, to)
        } else if (name === 'URL' && ref.node.parent?.name !== 'Link') {
          link(from, to, ref)
        } else if (name === 'LinkMark' && ref.node.parent?.name === 'Autolink') syntax(from, to)
      },
    })

    // A tag is not part of CommonMark. Match only the visible slice and
    // consult the incremental tree to keep code, tables and URLs literal.
    const visible = state.sliceDoc(start, end)
    for (const match of visible.matchAll(
      /(?:^|[\s(（,，、;；:：])(#([\p{L}\p{N}_][\p{L}\p{N}\p{M}_-]*(?:\/[\p{L}\p{N}\p{M}_-]+)*))/gu,
    )) {
      const from = start + match.index + match[0].length - match[1].length
      if (/^\d+$/.test(match[2])) continue
      let node = tree.resolveInner(from, 1)
      while (node.parent && !noTags.has(node.name)) node = node.parent
      if (!noTags.has(node.name))
        mark(from, from + match[1].length, 'nt-live-tag', { 'data-note-tag': match[2] })
    }
  }
  return Decoration.set(output, true)
}

export const liveMarkdown: Extension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = render(view)
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.selectionSet ||
        update.focusChanged ||
        syntaxTree(update.state) !== syntaxTree(update.startState)
      )
        this.decorations = render(update.view)
    }
  },
  { decorations: (plugin) => plugin.decorations },
)
