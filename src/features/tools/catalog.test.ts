import { expect, test } from 'vitest'
import { createProject } from '../../shared/model'
import { suggestedAction, toolGroups, unavailable, withTools } from './catalog'
import { looksLikeAddress, patentRecord, relatedPatents } from './patent'

test('搜索命中内置技能只包含标题与入口，不传入查询内容或自动携带材料', () => {
  const titles = toolGroups.flatMap<string>((group) => group.entries.map(([, name]) => name))
  expect(new Set(titles).size).toBe(titles.length)
  expect(withTools([], '科研友链')).toEqual([])
  for (const group of toolGroups)
    for (const [tool, title] of group.entries) {
      const matches = withTools([{ hit: { title, category: '笔记', tab: 'notes' } }], title)
      expect(matches[0]).toEqual({ hit: { title, category: '内置技能', tab: 'home', tool } })
      expect(matches[1].hit.category).toBe('笔记')
    }
  expect(withTools([], '技能')).toHaveLength(titles.length)
  expect(withTools([], ' ')).toHaveLength(0)
  expect(withTools([], '生成ｐｐｔ')[0].hit.tool).toBe('slides')
  expect(withTools([], '科研绘图')[0].hit.title).toBe('绘图')
  expect(withTools([], '散点图')[0].hit.tool).toBe('plots')
  expect(withTools([{ hit: { title: '绘图', tab: 'plots', category: '前往' } }], '绘图')).toEqual([
    { hit: { title: '绘图', category: '内置技能', tab: 'home', tool: 'plots' } },
  ])
  expect(withTools([], 'WebDAV')[0].hit.tool).toBe('backup')
  expect(withTools([], '无关私密词')).toEqual([])
  expect(unavailable('backup', true)).toBe(true)
  expect(unavailable('temporary', true)).toBe(true)
  expect(unavailable('translation', true)).toBe(false)
})
test('聊天明确提到一个技能时提供快捷操作，多个技能或普通问题不猜测', () => {
  expect(suggestedAction('帮我根据文稿生成ＰＰＴ')?.id).toBe('slides')
  expect(suggestedAction('生成 PPT 前先文稿校验')).toBeUndefined()
  expect(suggestedAction('这篇论文的方法是什么？')).toBeUndefined()
})

test('专利摘录只保留单条专利详情地址，匹配公开号时跨语言且不按标题推断', () => {
  const code = 'CN1234567A'
  const detail = 'https://patents.google.com/patent/' + code
  expect(patentRecord('cn 1234567-A')).toEqual({ id: code, url: detail })
  expect(patentRecord(detail + '/zh?q=secret#abstract')).toEqual({ id: code, url: detail + '/zh' })
  const p = createProject('实验')
  const clip = {
    id: 'clip',
    title: code,
    quote: '摘要',
    url: detail + '/en',
    authors: '',
    doi: '',
    year: '',
    accessed: '2025-01-01',
  }
  p.notes = [
    { id: 'selected', text: '段落', modified: 1, web: clip },
    { id: 'other', text: code, modified: 1, web: { ...clip, id: 'other-page', url: 'https://example.org' } },
  ]
  expect(relatedPatents(p, code).map((n) => n.id)).toEqual(['selected'])
})
test('专利检索页、外域、用户信息或其他协议不能充当详情地址', () => {
  for (const url of [
    'https://patents.google.com/?q=abc',
    'https://patents.google.com.test/patent/US1234A',
    'https://user:password@patents.google.com/patent/CN1234A',
    'http://patents.google.com/patent/GB3456',
    'file:///a',
    '//localhost/test',
    'https://patents.google.com/patent/US1234A/en/other',
  ]) {
    expect(patentRecord(url)).toBeUndefined()
    expect(looksLikeAddress(url)).toBe(true)
  }
  expect(patentRecord('流体')).toBeUndefined()
  expect(looksLikeAddress('流体')).toBe(false)
})
