import { expect, it } from 'vitest'
import { createProject, currentDraft, emptyWorkspace, newDraft } from '../../shared/model'
import { indexNotes, noteLinks } from '../notes/links'
import { restoreVersion } from '../notes/history'
import { noteTitle } from '../notes/markdown'
import { newNote } from '../workspace/shared'
import { importKnowledge } from './knowledgeImport'
import { convertLegacy } from './legacy'
import type { Legacy } from './legacyShared'
import { decodeManifest, manifest } from './shared'

const page = (id: string, slug: string, title: string, content = '', topic = 'one') => ({
  id,
  slug,
  title,
  content,
  research_interest_id: topic,
})
const link = (id: string, from: string, to: string, target_slug: string) => ({
  id,
  from_page_id: from,
  to_page_id: to,
  target_slug,
})
function convert(rows: Legacy['rows']) {
  return convertLegacy({
    rows,
    edition: 'com.xiaoyan.desktop',
    token: 'fixture',
    bytes: 1,
    counts: Object.fromEntries(Object.entries(rows).map(([table, items]) => [table, items.length])),
  })
}

it('综述作为可编辑稿件，保留问题和原始 Markdown，不把旧引文标记推断为 PDF', () => {
  const raw =
    '# 文献综述\r\n\r\n**研究问题**：评测\r\n\r\n## 方法\r\n\r\n正文 [12]\r\n\r\n~~~\r\n# 代码\r\n~~~\r\n'
  const { project: p, mapped } = convert({
    surveys: [
      { id: 'a', query: '评测', markdown: raw, created_at: '2025-05-01 06:07:08', report_json: 'PRIVATE' },
    ],
  })
  expect(mapped).toBe(1)
  expect(p.drafts).toHaveLength(1)
  const d = currentDraft(p)
  expect(d.title).toBe('评测')
  expect(d.blocks.map((b) => b.text)).toEqual(['**研究问题**：评测', '方法', '正文 [12]', '~~~\n# 代码\n~~~'])
  expect(d.blocks.filter((b) => b.section)).toHaveLength(1)
  expect(d.blocks.some((b) => b.source || b.extraSources)).toBe(false)
  expect(d.versions[0].blocks[0].text).toBe(raw)
  expect(d.modified).toBe(Date.UTC(2025, 4, 1, 6, 7, 8))
  expect(JSON.stringify(p)).not.toContain('PRIVATE')
})

it('保留已有文稿与当前指针，空报告只留问题，纯标题或超长报告不丢正文', () => {
  const p = createProject('合成项目'),
    issues: string[] = []
  const before = newDraft('文稿')
  p.drafts = [before]
  p.draftId = before.id
  const rows = {
    surveys: [
      { id: 'empty', query: '', markdown: '' },
      { id: 'query', query: '研究问题', markdown: '' },
      { id: 'only', query: '不同问题', markdown: '# 研究设计' },
      { id: 'long', query: '长综述', markdown: '原文\n\n'.repeat(3001) },
    ],
  }
  expect(importKnowledge(p, rows, issues)).toBe(3)
  expect(currentDraft(p)).toBe(before)
  expect(p.drafts.map((d) => d.title)).toEqual(['文稿', '研究问题', '研究设计', '长综述'])
  expect(p.drafts[2].memo).toBe('不同问题')
  expect(p.drafts[3].blocks[0].text).toBe(rows.surveys[3].markdown)
  expect(issues.join('')).toContain('仅保留研究问题')
})

it('同主题优先，旧 slug、别名和循环关系按目标 ID 绑定，重命名后仍可回查', () => {
  const one = page('a', 'first', '起点', '[[Graph RAG|图谱检索]] [[别名]] #阅读\n\n~~~\n[[代码]]\n~~~')
  const { project: p, mapped } = convert({
    research_interests: [
      { id: 'one', topic: '图谱 学习' },
      { id: 'two', topic: '第二主题' },
    ],
    wiki_pages: [one, page('b', 'graph-rag', '目标', '[[first]]'), page('c', 'graph-rag', '目标', '', 'two')],
    wiki_page_links: [
      link('1', 'a', '', 'graph-rag'),
      link('2', 'b', 'a', 'first'),
      link('3', 'a', 'b', '别名'),
    ],
  })
  expect(mapped).toBe(8)
  const [a, b, c] = p.notes
  expect(noteTitle(a)).toBe('起点')
  expect(a.text).toContain(one.content)
  expect(noteLinks(a).tags).toEqual(new Set(['wiki', '图谱-学习', '阅读']))
  expect(a.wikiTargets).toEqual([
    { title: 'Graph RAG', noteId: b.id },
    { title: '别名', noteId: b.id },
  ])
  b.text = b.text.replace('# 目标', '# 改名')
  const index = indexNotes(p.notes)
  expect(index.resolve(a, 'Graph RAG')).toEqual([b])
  expect(index.backlinks.get(b.id)).toEqual([a])
  expect(index.backlinks.get(a.id)).toEqual([b])
  expect(index.backlinks.get(c.id)).toBeUndefined()
  expect(JSON.stringify(p)).not.toContain('[[graph-rag]]')
})

it('两份同名页面、孤儿、同名错误主题及失效目标一律不猜测；正文外存储的关系可以点击', () => {
  const {
    project: p,
    issues,
    mapped,
  } = convert({
    wiki_pages: [
      page('a', 'start', '起点', '[[同名]] [[旧名]] [[异域]] [[无效]]'),
      page('b', 'first', '同名'),
      page('c', 'second', '同名'),
      page('d', 'elsewhere', '异域', '', 'other'),
      page('e', 'move', '旧名'),
    ],
    wiki_page_links: [
      link('1', 'a', 'deleted', '旧名'),
      link('2', 'missing', 'b', 'first'),
      link('3', 'a', 'd', '异域'),
      link('4', 'a', 'c', 'second'),
    ],
  })
  expect(mapped).toBe(6)
  const [a, , c] = p.notes
  expect(a.ambiguousLinks).toEqual(['同名', '旧名', '异域', '无效'])
  expect(a.text).toContain('[[second]]')
  const index = indexNotes(p.notes)
  expect(index.resolve(a, 'second')).toEqual([c])
  expect(index.resolve(a, '同名')).toHaveLength(2)
  expect(index.resolve(a, '旧名')).toEqual([])
  expect(index.resolve(a, '异域')).toEqual([])
  expect(issues.join('')).toContain('3 条 Wiki 关联')
})

it('历史版本按旧序号保存，恢复时只沿用该版正文的链接；孤立历史文本独立可查', () => {
  const {
    project: p,
    mapped,
    issues,
  } = convert({
    wiki_pages: [page('a', 'main', '现标题', '现正文'), page('b', 'ref', '参考')],
    wiki_page_revisions: [
      {
        id: 'x',
        page_id: 'a',
        revision_number: '1',
        title: '最早',
        content: '[[ref]] [source:paper:none]',
        created_at: '2026-01-01',
      },
      {
        id: 'y',
        page_id: 'a',
        revision_number: '2',
        title: '中间',
        summary: '旧摘要',
        content: '第二版',
        change_summary: '补充',
      },
      { id: 'z', page_id: 'missing', revision_number: '3', title: '现标题', content: '独立内容 [[参考]]' },
    ],
    wiki_page_links: [link('1', 'a', 'b', 'current-only')],
  })
  expect(mapped).toBe(6)
  const w = emptyWorkspace()
  const project = decodeManifest(manifest({ ...w, projects: [p], active: p.id })).projects[0]
  const [a, b, orphan] = project.notes
  expect(a.versions?.map((v) => v.label)).toEqual(['版本 2 · 补充', '版本 1'])
  expect(a.versions?.[0].text).toContain('旧摘要')
  expect(orphan.text).toContain('独立内容')
  expect(indexNotes(project.notes).resolve(orphan, '参考')).toEqual([])
  expect(issues.join('')).toContain('单独保存为笔记')
  expect(restoreVersion(project, a.id, a.versions![1].id)).toBe(true)
  expect(a.text).toContain('[source:paper:none]')
  expect(a.text).not.toContain('current-only')
  expect(a.source).toBeUndefined()
  expect(indexNotes(project.notes).resolve(a, 'ref')).toEqual([b])
})

it('普通笔记的既有链接不被同名 Wiki 抢占，保留 YAML 标签与网页外观文本', () => {
  const p = createProject('合成项目')
  const one = newNote('[[目标]]'),
    target = newNote('# 目标')
  p.notes.push(one, target)
  const raw = '---\ntitle: 目标\ntags: [长词, 标签]\n---\n# 正文\n\n<script>未执行</script>'
  importKnowledge(p, { wiki_pages: [page('wiki', 'new', '目标', raw)] }, [])
  const index = indexNotes(p.notes)
  expect(index.resolve(one, '目标')).toEqual([target])
  expect(p.notes[2].text).toContain(raw)
  expect([...noteLinks(p.notes[2]).tags]).toEqual(['长词', '标签', 'wiki'])
})

it('尽量保留原文，也限制行数膨胀和循环引用重复展开', () => {
  const raw = '空\n\n'.repeat(12001)
  const p = createProject('合成项目')
  importKnowledge(p, { surveys: [{ id: 's', query: '分段', markdown: raw }] }, [])
  expect(currentDraft(p).blocks.map((b) => b.text)).toEqual([raw])
  const aliases = Array.from({ length: 100 }, (_, n) => '[[a' + '-'.repeat(n + 1) + 'b]]').join(' ')
  const pages = [page('start', 'first', '起点', aliases), page('a'.repeat(100000), 'a-b', '目标')]
  expect(() => importKnowledge(createProject('合成项目'), { wiki_pages: pages }, [])).toThrow(
    '试迁移副本过大',
  )
})
