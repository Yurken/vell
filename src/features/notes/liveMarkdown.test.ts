// @vitest-environment jsdom
import { forceParsing } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, it } from 'vitest'
import { noteLanguage } from './noteLanguage'
import { liveMarkdown } from './liveMarkdown'

let view: EditorView

function load(doc: string, readOnly = false) {
  view = new EditorView({
    doc,
    parent: document.body,
    extensions: [noteLanguage, EditorState.readOnly.of(readOnly), liveMarkdown],
  })
  return view.contentDOM
}

afterEach(() => view?.destroy())

it('updates markup as a user types, leaves and replaces a heading in an initially empty note', () => {
  const dom = load('')
  const doc = '## **新笔记**'
  view.focus()
  view.dispatch({ changes: { from: 0, insert: doc }, selection: { anchor: doc.length } })
  expect(dom.querySelector('.nt-h2 .nt-strong')?.textContent).toContain('新笔记')
  expect(dom.textContent).toBe(doc)
  view.dispatch({ changes: { from: doc.length, insert: '\n' }, selection: { anchor: doc.length + 1 } })
  expect(dom.textContent).toBe('新笔记')
  view.dispatch({ changes: { from: 0, to: doc.length + 1, insert: '新笔记' } })
  expect(dom.querySelector('.nt-h2, .nt-strong')).toBeNull()
})

it('shows source and formatting on selected lines, hiding punctuation after the cursor leaves', () => {
  const doc = '# 标题 **结论**\n> *斜体*、~~删除~~ 与 `代码`\n\n末行'
  const dom = load(doc)
  expect(dom.querySelector('.nt-h1')?.textContent).toBe('标题 结论')
  expect(dom.querySelector('.nt-live-quote')?.textContent).toBe('斜体、删除 与 代码')
  expect(dom.querySelector('.nt-emphasis')?.textContent).toBe('斜体')
  expect(dom.querySelector('.nt-del')?.textContent).toBe('删除')
  expect(dom.querySelector('.nt-inline-code')?.textContent).toBe('代码')
  view.focus()
  view.dispatch({ selection: { anchor: 2 } })
  expect(dom.querySelector('.nt-h1')?.textContent).toBe('# 标题 **结论**')
  expect(dom.querySelector('.nt-strong')?.textContent).toContain('结论')
  view.dispatch({ selection: { anchor: 2, head: doc.indexOf('代码') } })
  expect(dom.querySelector('.nt-live-quote')?.textContent).toBe(doc.split('\n')[1])
  view.dispatch({ selection: { anchor: doc.length } })
  expect(dom.querySelector('.nt-h1')?.textContent).toBe('标题 结论')
  expect(view.state.doc.toString()).toBe(doc)
})

it('maintains Vell link targets, aliases and tag metadata on the current line', () => {
  const doc = '[[实验.md#设置|方法]] 和 [[实验]]（#实验/测量），#123'
  const dom = load(doc)
  const links = () =>
    [...dom.querySelectorAll<HTMLElement>('.nt-wiki')].map((node) => [
      node.textContent,
      node.dataset.noteTitle,
    ])
  const labels = [
    ['方法', '实验'],
    ['实验', '实验'],
  ]
  expect(links()).toEqual(labels)
  expect(dom.textContent).toBe('方法 和 实验（#实验/测量），#123')
  expect(dom.querySelectorAll('[data-note-tag]')).toHaveLength(1)
  expect(dom.querySelector('[data-note-tag]')?.getAttribute('data-note-tag')).toBe('实验/测量')
  view.focus()
  view.dispatch({ selection: { anchor: doc.indexOf('设置') } })
  expect(dom.textContent).toBe(doc)
  expect(links()).toEqual(labels)
})

it('passes only approved public URLs to the host and leaves images alone', () => {
  const dom = load(
    '[论文](https://example.org/a?q=1#part) [危险](javascript:alert) ![插图](https://example.org/image.png)',
  )
  expect(dom.textContent).toBe('论文 危险 ![插图](https://example.org/image.png)')
  expect(dom.querySelectorAll('[data-note-url]')).toHaveLength(1)
  expect(dom.querySelector('[data-note-url]')?.getAttribute('data-note-url')).toBe(
    'https://example.org/a?q=1#part',
  )
  expect(dom.querySelector('img[src]')).toBeNull()
})

it('does not decorate escaped text, fenced code, inline code or GFM table cells', () => {
  const dom = load(
    '\\[[转义]] `[[示例]] #标签`\n\n```md\n**示例** [[笔记]] #标签\n```\n\n| 标题 |\n| --- |\n| **值** #标签 |',
  )
  expect(dom.querySelectorAll('.nt-live-code')).toHaveLength(3)
  expect(dom.querySelector('.nt-live-info')?.textContent).toBe('md')
  expect(dom.querySelector('.nt-wiki, .nt-live-tag, .nt-strong')).toBeNull()
})

it('keeps math syntax independent of Markdown decorations', () => {
  const doc = '$x **a** #tag$\n\n$$\n[[A]] #label\n$$'
  const dom = load(doc)
  expect(dom.querySelector('.nt-strong, .nt-wiki, .nt-live-tag')).toBeNull()
})

it('toggles only the task marker, including after an edit above the task', () => {
  const dom = load('- 项目\n- [ ] 测试')
  const task = () => {
    // CodeMirror can defer the end of a reparse to idle time on a busy runner.
    expect(forceParsing(view, view.state.doc.length)).toBe(true)
    return dom.querySelector<HTMLInputElement>('.nt-live-task')!
  }
  expect(dom.querySelector('.nt-live-bullet')?.textContent).toBe('•')
  expect(task().checked).toBe(false)
  view.dispatch({ changes: { from: 0, insert: '清单\n\n' } })
  task().click()
  expect(view.state.doc.toString()).toBe('清单\n\n- 项目\n- [x] 测试')
  expect(task().checked).toBe(true)
  expect(dom.querySelector('.nt-live-done')?.textContent?.trim()).toBe('测试')
  task().click()
  expect(view.state.doc.toString()).toBe('清单\n\n- 项目\n- [ ] 测试')
})

it('disables task changes on read-only notes', () => {
  const dom = load('- [X] 完成', true)
  const task = dom.querySelector<HTMLInputElement>('.nt-live-task')!
  expect(task.disabled).toBe(true)
  task.click()
  expect(view.state.doc.toString()).toBe('- [X] 完成')
})

it('preserves note metadata verbatim without mistaking the YAML delimiter for a heading underline', () => {
  const dom = load('---\ntitle: **原文**\ntags: #文献\n---\n# 正文')
  expect(dom.querySelector('.nt-h2, .nt-live-rule, .nt-strong, .nt-live-tag')).toBeNull()
  expect(dom.querySelector('.nt-h1')?.textContent).toBe('正文')
  expect(dom.textContent).toContain('title: **原文**')
})
