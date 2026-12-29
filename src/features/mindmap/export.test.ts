// @vitest-environment jsdom
import * as plugin from '@mind-elixir/export-mindmap'
import { expect, it, vi } from 'vitest'
import type { MindMap } from '../../shared/model'
import { exportMindMarkdown, exportMindPng } from './export'
import type { Canvas } from './tree'

vi.mock('../tools/packages', () => ({ downloadPackage: vi.fn() }))
vi.mock('@mind-elixir/export-mindmap', { spy: true })

const map: MindMap = {
  id: 'local-map',
  updated: 42,
  nodes: [
    { id: 'root', topic: '研究问题' },
    { id: 'leaf', parentId: 'branch', topic: '观察\r\n第二行' },
    {
      id: 'branch',
      parentId: 'root',
      topic: '研究方法',
      expanded: false,
      source: { paperId: 'local-doc', page: 14, quote: '未公开的摘录' },
      noteId: 'private-note',
    },
    { id: 'last', parentId: 'root', topic: '讨论' },
    { id: 'next', parentId: 'branch', topic: '实验' },
  ],
}

it('PNG 保留画布的底色和渐变图案，跳过外部图片', async () => {
  const container = document.body.appendChild(document.createElement('div'))
  container.style.setProperty('--bgcolor', '#123b66')
  container.style.backgroundSize = '24px 24px'
  const nodes = container.appendChild(document.createElement('div'))
  Object.defineProperties(nodes, { offsetWidth: { value: 400 }, offsetHeight: { value: 300 } })
  const mind = { container, nodes, nodeData: map.nodes[0] } as unknown as Canvas
  const blob = Object.assign(new Blob(), { arrayBuffer: async () => new ArrayBuffer(1) })
  const png = vi.mocked(plugin.exportImageBlob).mockResolvedValue(blob)
  const patterns = [
    'linear-gradient(white, transparent), linear-gradient(90deg, white, transparent)',
    'radial-gradient(circle, blue 1px, transparent 2px)',
    'repeating-linear-gradient(transparent, blue 20px)',
  ]
  for (const image of [...patterns, 'none', patterns[0] + ', url(https://example.invalid/img.png)']) {
    container.style.backgroundImage = image
    await exportMindPng(mind)
    const options = png.mock.lastCall![2]!
    const host = document.createElement('div')
    host.style.backgroundColor = options.backgroundColor ?? plugin.resolveExportBackground(mind)
    options.onHost?.(host)
    expect(host.style.backgroundColor).toBe('rgb(18, 59, 102)')
    expect(host.style.backgroundImage).toBe(patterns.includes(image) ? image : '')
    if (patterns.includes(image)) expect(host.style.backgroundSize).toBe('24px 24px')
    expect(options.filter?.(document.createElement('img'))).toBe(false)
    expect(options.watermarkEnabled).toBe(false)
  }
  container.remove()
})

it('按兄弟顺序导出折叠分支，保留多行缩进且只含主题文字', () => {
  expect(exportMindMarkdown(map)).toBe(
    '# 研究问题\n\n- 研究方法\n  - 观察  \n    第二行\n  - 实验\n- 讨论\n',
  )
  expect(map.nodes[2].expanded).toBe(false)
})

it('将多行标题、HTML 和列表标记作为普通文字输出', () => {
  const nodes = [
    { id: 'root', topic: 'A & B\n<标题>' },
    { id: 'a', parentId: 'root', topic: '<img src=x>\n\n- 子项\n1. 编号' },
    { id: 'b', parentId: 'a', topic: '# 章节\n![图](path)' },
  ]
  expect(exportMindMarkdown({ ...map, nodes })).toBe(
    'A &amp; B  \n&lt;标题&gt;\n===\n\n' +
      '- &lt;img src=x&gt;  \n  &#160;  \n  \\- 子项  \n  1\\. 编号\n' +
      '  - \\# 章节  \n    !\\[图\\](path)\n',
  )
})
