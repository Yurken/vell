// @vitest-environment jsdom
import { syntaxTree } from '@codemirror/language'
import { Compartment } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, it } from 'vitest'
import { liveBlocks } from './liveBlocks'
import { noteLanguage } from './noteLanguage'

const mode = new Compartment()
const views: EditorView[] = []
function editor(doc: string) {
  const view = new EditorView({
    parent: document.body,
    doc,
    extensions: [noteLanguage, mode.of(liveBlocks)],
  })
  views.push(view)
  return view
}

afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
})

it('公式渲染为 MathML，保留转义、行内代码、代码块、价格和未闭合内容', () => {
  const text = [
    '指标 $x_i^2 + x_j^2$ 和 $\\$5$，价格 $5 到 $8，\\$字面\\$，`$code$`',
    '$$',
    '\\frac{1}{2}',
    '$$',
    '$$ x^2 $$',
    '~~~',
    '$code$',
    '~~~',
    '未闭合 $x',
  ].join('\n')
  const view = editor(text)
  expect(view.dom.querySelectorAll('.nt-live-math math')).toHaveLength(2)
  expect(view.dom.querySelectorAll('.nt-live-equation math')).toHaveLength(2)
  expect(view.dom.querySelector('mfrac')).not.toBeNull()
  expect(view.state.doc.toString()).toBe(text)
  expect(syntaxTree(view.state).toString()).not.toContain('Emphasis')
})

it('表格保留对齐、空列、转义竖线和单元格内的公式与强调；点击定位到原始单元格', () => {
  const doc =
    '前言\n\n| 模型 | 值 | 备注 |\n| :--- | ---: | :---: |\n| **基线** | $x_1$ | a\\|b |\n| | 12 | 完整 |\n\n结论'
  const view = editor(doc)
  const table = view.dom.querySelector('table')!
  expect(table.rows.length).toBe(3)
  expect(table.rows[1].cells[0].querySelector('strong')?.textContent).toBe('基线')
  expect(table.rows[1].cells[1].querySelector('math')).not.toBeNull()
  expect(table.rows[1].cells[2].textContent).toBe('a|b')
  expect(Array.from(table.rows[2].cells, (c) => c.style.textAlign)).toEqual(['left', 'right', 'center'])
  expect(table.rows[2].cells[0].textContent).toBe('')
  table.rows[2].cells[1].click()
  expect(view.dom.querySelector('table')).toBeNull()
  expect(view.state.selection.main.head).toBe(doc.indexOf('12'))
  expect(view.state.doc.toString()).toBe(doc)
  view.dispatch({ changes: { from: doc.indexOf('12'), to: doc.indexOf('12') + 2, insert: '15' } })
  view.dispatch({ selection: { anchor: 0 } })
  expect(view.dom.querySelector('table')!.rows[2].cells[1].textContent).toBe('15')
})

it('公式随编辑位置显隐，选区跨越标记时显示原文，切换源码不会改写 Markdown', () => {
  const doc = '前言\n\n$x+1$，$y$\n\n$$z$$\n\n结尾'
  const view = editor(doc)
  const formula = view.dom.querySelector<HTMLElement>('.nt-live-math')!
  formula.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  expect(view.state.selection.main.anchor).toBe(doc.indexOf('x'))
  expect(view.hasFocus).toBe(true)
  expect(view.dom.querySelectorAll('math')).toHaveLength(2)
  view.dispatch({ selection: { anchor: doc.indexOf('z'), head: doc.indexOf('x') } })
  expect(view.dom.querySelector('math')).toBeNull()
  view.dispatch({ selection: { anchor: 0 } })
  expect(view.dom.querySelectorAll('math')).toHaveLength(3)
  view.dispatch({ effects: mode.reconfigure([]) })
  expect(view.dom.querySelector('math')).toBeNull()
  expect(view.state.doc.toString()).toBe(doc)
})

it('不加载表格中的图片和 HTML，错误公式保留可读原文', () => {
  const doc = [
    '$\\badcommand{x}$ 以及 $\\includegraphics{https://example.invalid/image}$',
    '',
    '| 图片 | 安全 |',
    '| --- | --- |',
    '| ![样本](https://example.invalid/sample.png) | <img src="https://example.invalid/"> |',
  ].join('\n')
  const view = editor(doc)
  expect(view.dom.querySelector('.nt-live-math')?.textContent).toBe('$\\badcommand{x}$')
  expect(view.dom.querySelector('[href], [src]')).toBeNull()
  expect(view.dom.querySelector('td')?.textContent).toBe('样本')
  expect(view.state.doc.toString()).toBe(doc)
})

it('切回即时渲染时保留当前块源码，编辑前文后仍可点击移位的公式', async () => {
  const view = editor('引言\n\n$$a+b$$\n\n$x$ 和 $y$')
  view.dom.querySelector<HTMLElement>('.nt-live-equation')!.click()
  expect(view.state.selection.main.anchor).toBe(view.state.doc.toString().indexOf('a'))
  view.dispatch({ effects: mode.reconfigure([]) })
  view.dispatch({ effects: mode.reconfigure(liveBlocks) })
  await Promise.resolve()
  expect(view.dom.querySelector('.nt-live-equation')).toBeNull()
  expect(view.dom.querySelectorAll('.nt-live-math')).toHaveLength(2)
  view.dispatch({ changes: { from: 0, insert: '新增一行\n' } })
  view.dom.querySelectorAll<HTMLElement>('.nt-live-math')[1].click()
  expect(view.state.selection.main.anchor).toBe(view.state.doc.toString().indexOf('y'))
  expect(view.dom.querySelectorAll('.nt-live-equation')).toHaveLength(1)
})
