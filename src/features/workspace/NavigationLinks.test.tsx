import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { createProject, paperTab, type Tab } from '../../shared/model'
import { PageTools } from '../tools/Tools'
import { NavigationLinks } from './NavigationLinks'

function links(view: Tab, shortcuts: boolean, hiddenTabs: Tab[] = []) {
  const project = { ...createProject('研究'), view }
  return renderToStaticMarkup(
    <NavigationLinks project={project} go={() => {}} shortcuts={shortcuts} hiddenTabs={hiddenTabs} />,
  )
}

test('主导航和快捷入口分开显示，隐藏全部快捷入口后不留空组', () => {
  const main = links(paperTab('a'), false)
  expect(main.match(/<button /g)).toHaveLength(7)
  expect(main).toContain('aria-label="文献库" aria-current="page"')
  expect(main).not.toMatch(/证据关系|工具/)
  const shortcut = links('evidence', true, ['tools'])
  expect(shortcut.match(/<button /g)).toHaveLength(1)
  expect(shortcut).toContain('aria-label="证据关系" aria-current="page"')
  expect(links('write', true, ['tools', 'evidence'])).toBe('')
  expect(links('write', false, ['write'])).not.toContain('写作')
})

test('就地工具与当前页面对应，不重复显示工具页按钮', () => {
  function labels(view: Tab) {
    const html = renderToStaticMarkup(<PageTools view={view} launch={() => {}} blocked={false} />)
    return Array.from(html.matchAll(/aria-label="([^"]+)"/g), (hit) => hit[1])
  }
  expect(labels(paperTab('a'))).toEqual(['学术翻译'])
  expect(labels('write')).toEqual(['文稿校验', '生成 PPT'])
  expect(labels('submission')).toEqual(['刊会查询'])
  expect(labels('tools')).toEqual([])
})
