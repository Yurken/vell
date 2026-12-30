// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AnswerMarkdown } from './AnswerMarkdown'
import { openResource } from '../tools/useTools'

vi.mock('../tools/useTools', () => ({ openResource: vi.fn(async () => {}) }))

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

async function show(text: string) {
  await act(async () => root.render(<AnswerMarkdown text={text} />))
}

it('流式补全中文强调和列表，保留段落、普通换行和文献编号', async () => {
  const start = '先说明目前的情况：**本次没有附任何原文'
  await show(start)
  expect(host.textContent).toBe(start)
  await show(start + '或材料**，请补充。\r\n见 [1]\r\n\r\n- **梳理与核读**：区分推断\n- **审稿意见回应**等')
  expect(host.querySelector('p')?.textContent).toBe('先说明目前的情况：本次没有附任何原文或材料，请补充。\n见 [1]')
  expect(host.querySelector('strong')?.textContent).toBe('本次没有附任何原文或材料')
  expect([...host.querySelectorAll('ul > li strong')].map((el) => el.textContent)).toEqual([
    '梳理与核读',
    '审稿意见回应',
  ])
  expect(host.textContent).not.toContain('**')
})

it('渲染标题、嵌套列表和引文，代码中的 Markdown、公式和标签按字面显示', async () => {
  const code = '  **原文**\n<svg onload="test()">\n$x$'
  const text = '## 步骤\n\n3. *核读*\n   - ~~删除~~\n\n> 引用 `**文字**`\n> 下一行\n\n```txt\n' + code
  await show(text)
  expect(host.querySelector('pre code')?.textContent).toBe(code)
  await show(text + '\n```')
  expect(host.querySelector('h2')?.textContent?.trim()).toBe('步骤')
  expect(host.querySelector('ol[start="3"] em')?.textContent).toBe('核读')
  expect(host.querySelector('ol ul del')?.textContent).toBe('删除')
  expect(host.querySelector('blockquote')?.textContent).toBe('引用 **文字**\n下一行')
  expect(host.querySelector('pre code')?.textContent).toBe(code)
  expect(host.querySelector('svg, math, strong')).toBeNull()
})

it('表格中保留空列和对齐方式，支持两种公式分隔符，错误公式退回原文', async () => {
  await show([
    '| 标签 | 数值 | 说明 |',
    '| :--- | ---: | :---: |',
    '| | $x_i$ | **基线** |',
    '',
    '\\(y^2\\) 与 $\\badcommand{x}$',
    '',
    '\\[\\frac{1}{2}\\]',
    '',
    '$$a+b$$',
  ].join('\n'))
  await act(async () => {
    await import('../../shared/MarkdownMath')
  })
  const row = host.querySelector('tbody tr')!
  expect([...row.querySelectorAll('td')].map((td) => td.style.textAlign)).toEqual(['left', 'right', 'center'])
  expect(row.firstChild?.textContent).toBe('')
  expect(row.querySelector('strong')?.textContent).toBe('基线')
  expect(row.querySelector('msub')).not.toBeNull()
  expect(host.querySelectorAll('math')).toHaveLength(4)
  expect(host.querySelector('mfrac')).not.toBeNull()
  expect(host.textContent).toContain('$\\badcommand{x}$')
})

it('只允许用户主动打开公开 HTTPS 链接，不执行 HTML 或加载图片', async () => {
  await show([
    '[**论文**](https://example.org/paper?id=3#result) [脚本](javascript:alert(1)) [文件](file:///tmp/a)',
    '![示意图](https://example.org/image.png) [本机](https://localhost/)',
    '',
    '<img src="https://example.org/a.png" onerror="alert(1)"><script>alert(1)</script>',
  ].join('\n'))
  expect(host.querySelector('img, script, [src], [onerror]')).toBeNull()
  expect(host.textContent).toContain('示意图')
  expect(host.textContent).toContain('<script>alert(1)</script>')
  expect(host.querySelectorAll('a')).toHaveLength(1)
  expect(host.querySelector('a strong')?.textContent).toBe('论文')
  expect(openResource).not.toHaveBeenCalled()
  await act(async () => host.querySelector('a')!.click())
  expect(openResource).toHaveBeenCalledWith('https://example.org/paper?id=3#result')
})

it('异常深的嵌套仍能阅读，后续回复可继续正常渲染', async () => {
  const marks = '*'.repeat(6000)
  await show(marks + '保留内容' + marks)
  expect(host.textContent).toContain('保留内容')
  expect(host.querySelectorAll('strong').length).toBeLessThan(50)
  await show('**下一条回复**')
  expect(host.querySelector('strong')?.textContent).toBe('下一条回复')
})

it('窄栏代码与标点一起排版，目录边界不改变原文、表格和代码块', async () => {
  const path = 'src/features/codex/test-1.ts'
  const win = 'C:\\lab\\report.json'
  const text = [
    '运行 `' + path + '`，查看 `' + win + '`。**完成**',
    '',
    '| 参数 |',
    '| --- |',
    '| `a\\|b` |',
    '',
    '```',
    path,
    '```',
  ].join('\n')
  await act(async () => root.render(<AnswerMarkdown text={text} keepInlineCode />))
  expect(host.querySelector('p')?.textContent).toBe('运行 ' + path + '，查看 ' + win + '。完成')
  expect(host.querySelector('.answer-inline-code')?.textContent).toBe(path + '，')
  expect([...host.querySelectorAll('p code')].map((el) => el.textContent)).toEqual([path, win])
  expect(host.querySelectorAll('p wbr')).toHaveLength(5)
  expect(host.querySelector('td code')?.textContent).toBe('a|b')
  expect(host.querySelector('pre code')?.textContent).toBe(path)
  expect(host.querySelector('pre wbr')).toBeNull()
  await show(text)
  expect(host.querySelector('.answer-inline-code, wbr')).toBeNull()
})
