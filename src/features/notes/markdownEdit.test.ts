import { expect, it } from 'vitest'
import { markdownEdit } from './markdownEdit'

it.each([
  ['bold', '**'],
  ['italic', '*'],
  ['code', '`'],
] as const)('%s 包裹选区，重复操作或选中标记一起操作均可取消', (action, mark) => {
  const source = { text: '📌结果见图', start: 2, end: 4 }
  const wrapped = markdownEdit(source.text, source.start, source.end, action)!
  expect(wrapped).toEqual({
    text: '📌' + mark + '结果' + mark + '见图',
    start: source.start + mark.length,
    end: source.end + mark.length,
  })
  expect(markdownEdit(wrapped.text, wrapped.start, wrapped.end, action)).toEqual(source)
  expect(markdownEdit(wrapped.text, source.start, wrapped.end + mark.length, action)).toEqual(source)
  const empty = markdownEdit('甲乙', 1, 1, action)!
  expect(empty).toEqual({ text: '甲' + mark + mark + '乙', start: mark.length + 1, end: mark.length + 1 })
  expect(markdownEdit(empty.text, empty.start, empty.end, action)).toEqual({ text: '甲乙', start: 1, end: 1 })
})

it('加粗与斜体叠加时只切换对应标记', () => {
  const both = { text: '***方法***', start: 3, end: 5 }
  expect(markdownEdit('**方法**', 2, 4, 'italic')).toEqual(both)
  expect(markdownEdit('*方法*', 1, 3, 'bold')).toEqual(both)
  expect(markdownEdit(both.text, 3, 5, 'italic')).toEqual({ text: '**方法**', start: 2, end: 4 })
  expect(markdownEdit(both.text, 3, 5, 'bold')).toEqual({ text: '*方法*', start: 1, end: 3 })
})

it('含反引号的选区使用更长的代码标记并能原样还原', () => {
  const code = markdownEdit('a`b', 0, 3, 'code')!
  expect(code).toEqual({ text: '``a`b``', start: 2, end: 5 })
  expect(markdownEdit(code.text, 2, 5, 'code')).toEqual({ text: 'a`b', start: 0, end: 3 })
  expect(markdownEdit('`a', 0, 2, 'code')).toEqual({ text: '`` `a ``', start: 3, end: 5 })
})

it.each([
  ['  + 样本', '  + '],
  ['* 分组', '* '],
  ['9. 分析', '10. '],
  ['  009)  分析', '  010)  '],
  ['- [x] 已完成', '- [ ] '],
  ['- [ ] 待办', '- [ ] '],
  ['3. [X] 校验', '4. [ ] '],
  ['> 结论', '> '],
  ['> > 引用', '> > '],
  ['> - 证据', '> - '],
  ['```js\na\n```\n- 后续', '- '],
  ['~~~\na\n~~~~\n- 后续', '- '],
])('行尾续写并定位光标，保留后文 %s', (line, prefix) => {
  const left = line + '\n' + prefix
  expect(markdownEdit(line + '\n后文', line.length, line.length, 'continue')).toEqual({
    text: left + '\n后文',
    start: left.length,
    end: left.length,
  })
})

it.each(['  - ', '2) ', '- [ ] ', '> ', '>'])('回车退出空项 %s', (item) => {
  const text = '前文\n' + item
  expect(markdownEdit(text, text.length, text.length, 'continue')).toEqual({
    text: '前文\n',
    start: 3,
    end: 3,
  })
})

it('在引用里退出空列表仍保留引用层', () => {
  expect(markdownEdit('> - ', 4, 4, 'continue')).toEqual({ text: '> ', start: 2, end: 2 })
})

it('普通正文、行中与有选区时的回车由原生输入处理', () => {
  expect(markdownEdit('普通正文', 4, 4, 'continue')).toBeUndefined()
  expect(markdownEdit('- - -', 5, 5, 'continue')).toBeUndefined()
  expect(markdownEdit('- 任务', 3, 3, 'continue')).toBeUndefined()
  expect(markdownEdit('- 任务', 2, 4, 'continue')).toBeUndefined()
})

it.each(['```js\n- x', '~~~~\n~~~\n> x', '```\n~~~\n1. x', '```\n```js\n+ x', '> ```\n> - x'])(
  '围栏代码中不续写 %s',
  (text) => expect(markdownEdit(text, text.length, text.length, 'continue')).toBeUndefined(),
)
