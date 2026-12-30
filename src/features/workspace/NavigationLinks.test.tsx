// @vitest-environment jsdom
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import { createProject, paperTab, type Tab } from '../../shared/model'
import { pages } from '../preferences/navigation'
import { PageTools } from '../tools/Tools'
import { NavigationLinks } from './NavigationLinks'
import { createPaper } from './shared'

function links(view: Tab, shortcuts: boolean, hiddenTabs: Tab[] = []) {
  const project = { ...createProject('研究'), view }
  return renderToStaticMarkup(
    <NavigationLinks project={project} go={() => {}} shortcuts={shortcuts} hiddenTabs={hiddenTabs} />,
  )
}

test('主导航和快捷入口分开显示，隐藏全部快捷入口后不留空组', () => {
  const main = links(paperTab('a'), false)
  expect(main.match(/<button /g)).toHaveLength(9)
  expect(main).toContain('aria-label="Git 仓库"')
  expect(main).toContain('aria-label="项目概览"')
  expect(main).not.toContain('研究计划')
  expect(pages.map(([, name]) => name)).not.toContain('研究计划')
  expect(main).toContain('aria-label="思维导图"')
  expect(links('plots', false)).toContain('aria-label="绘图" aria-current="page"')
  expect(links('plots', false, ['plots'])).not.toContain('绘图')
  expect(main).toContain('aria-label="文献库" aria-current="page"')
  expect(main).not.toMatch(/证据关系|工具/)
  const shortcut = links('evidence', true)
  expect(shortcut.match(/<button /g)).toHaveLength(1)
  expect(shortcut).toContain('aria-label="证据关系" aria-current="page"')
  expect(links('write', true, ['evidence'])).toBe('')
  expect(links('write', false, ['write'])).not.toContain('写作')
})

test('文献对比不再单列于侧栏设置，兼容原有隐藏偏好', () => {
  expect(pages.map(([id]) => id)).not.toContain('matrix')
  expect(links('matrix', false, ['matrix'])).toContain('aria-label="文献库" aria-current="page"')
  expect(links('matrix', false, ['papers'])).not.toMatch(/文献库|文献对比/)
})

test.each([false, true])('文献对比页高亮文献库，点击返回列表（精简模式 %s）', (compact) => {
  const project = createProject('研究')
  project.papers = [createPaper('a', '文献.pdf', 1)]
  project.tabs = ['papers', 'matrix']
  project.view = 'matrix'
  const go = vi.fn()
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    flushSync(() => root.render(<NavigationLinks project={project} go={go} compact={compact} />))
    expect(host.querySelector('[aria-label="文献对比"]')).toBeNull()
    const active = host.querySelectorAll<HTMLButtonElement>('button[aria-current="page"]')
    expect(active).toHaveLength(1)
    expect(active[0].getAttribute('aria-label')).toBe('文献库')
    active[0].click()
    expect(go).toHaveBeenCalledWith('papers')
  } finally {
    root.unmount()
  }
})

test('就地技能与当前页面对应', () => {
  function labels(view: Tab) {
    const html = renderToStaticMarkup(<PageTools view={view} launch={() => {}} blocked={false} />)
    return Array.from(html.matchAll(/aria-label="([^"]+)"/g), (hit) => hit[1])
  }
  expect(labels(paperTab('a'))).toEqual(['学术翻译'])
  expect(labels('write')).toEqual(['文稿校验', '生成 PPT'])
  expect(labels('submission')).toEqual(['刊会查询'])
  expect(labels('home')).toEqual([])
})
