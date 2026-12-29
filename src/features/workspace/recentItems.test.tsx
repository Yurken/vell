import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { createProject, currentProject, emptyWorkspace, newDraft, paperTab, type Project } from '../../shared/model'
import { decodeManifest, manifest } from '../backup/shared'
import { createMindMap } from '../mindmap/maps'
import { moveToTrash } from '../notes/recovery'
import { changeLocation, selectNote, visitRun, writeDraft } from './edits'
import { RecentLinks } from './NavigationLinks'
import { recentItems, resolveItem } from './recentItems'
import { createPaper, currentLocation, navigate, newNote, travel } from './shared'
import { WorkspaceStore } from './store'

const titles = (p: Project) => recentItems(p).map((item) => resolveItem(p, item)?.title)
const sidebar = (p: Project) => renderToStaticMarkup(<RecentLinks project={p} pick={() => {}} />)

it('最近只显示实际打开的记录，跳过空白页面、初始空稿和未读文献', () => {
  const p = createProject('项目')
  p.papers = [createPaper('b', '未读.pdf', 1), createPaper('a', '已读.pdf', 1)]
  for (const tab of ['papers', 'matrix', 'notes', 'mindmap', 'experiments', 'write', 'submission'] as const)
    navigate(p, { tab })
  expect(sidebar(p)).toBe('')
  navigate(p, { tab: paperTab('a') })
  navigate(p, { tab: 'home' })
  expect(titles(p)).toEqual(['已读'])
  expect(sidebar(p)).toContain('aria-label="最近"')
  expect(sidebar(p)).not.toMatch(/未读|文献对比|未命名文稿/)
})

it('同页切换、阅读中摘录、实验详情和写作均按记录去重，标题随内容更新', async () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const a = newNote('# 甲')
  const b = newNote('# 乙')
  p.notes.push(a, b)
  p.papers.push(createPaper('a'.repeat(64), '来源.pdf', 1))
  p.runs.push({ id: a.id, name: '基线', created: 1, log: '', result: '', config: '' })
  w.projects.push(createProject('其他项目'))
  const store = new WorkspaceStore({
    load: async () => ({ data: JSON.stringify(w), revision: 1 }),
    save: async (revision) => revision + 1,
    readPdf: async () => new Uint8Array(),
    storePdf: async () => {},
  })
  await store.init()
  const project = () => currentProject(store.get().data!)
  const edit = (change: (p: Project) => void) => store.editProject(p.id, change)
  edit(changeLocation({ tab: 'notes', noteId: a.id }, currentLocation(project())))
  const first = project()
  edit(selectNote(b.id))
  edit(selectNote(a.id))
  expect(titles(first)).toEqual(['甲'])
  expect(titles(project())).toEqual(['甲', '乙'])
  edit(changeLocation({ tab: paperTab(p.papers[0].id) }, currentLocation(project())))
  const clip = newNote('')
  edit((next) => {
    next.notes.unshift(clip)
    next.noteId = clip.id
  })
  expect(titles(project())).toEqual(['未命名笔记', '来源', '甲', '乙'])
  edit((next) => {
    next.notes[0].text = '# 摘录'
    moveToTrash(next, b.id)
  })
  edit(visitRun(a.id))
  edit(changeLocation({ tab: 'write' }, currentLocation(project())))
  edit(writeDraft(p.draftId, { title: '初稿' }))
  edit((next) => {
    const draft = newDraft('修订稿')
    next.drafts.push(draft)
    next.draftId = draft.id
  })
  edit(visitRun(a.id))
  const expected = ['基线', '修订稿', '初稿', '摘录', '来源', '甲']
  expect(titles(project())).toEqual(expected)
  expect(await store.flush()).toBe(true)
  const copy = decodeManifest(manifest(store.get().data!))
  expect(titles(copy.projects[0])).toEqual(expected)
  expect(titles(copy.projects[1])).toEqual([])
})

it('旧项目从当前导图与历史位置恢复，回退和再次打开会置顶，保留同名记录', () => {
  const p = createProject('项目')
  const a = createMindMap('方案')
  const b = createMindMap('方案')
  p.view = 'mindmap'
  p.mindMaps = [a, b]
  p.mindMapId = b.id
  p.history = { back: [{ tab: 'papers' }, { tab: 'mindmap', mindMapId: a.id }], forward: [] }
  expect(recentItems(p).map((item) => item.id)).toEqual([b.id, a.id])
  travel(p, 'back')
  expect(recentItems(p).map((item) => item.id)).toEqual([a.id, b.id])
  b.nodes[0].topic = '对照组'
  const hit = resolveItem(p, recentItems(p)[1])!
  expect(hit).toMatchObject({ title: '对照组', tab: 'mindmap', mindMapId: b.id })
  navigate(p, hit)
  expect(p.mindMapId).toBe(b.id)
  expect(titles(p)).toEqual(['对照组', '方案'])
  p.mindMaps = [b]
  expect(sidebar(p)).not.toContain('方案')
})

it('最多保留六个不同条目，备份不接受页面名、无效标识或重复记录', () => {
  const w = emptyWorkspace()
  const p = currentProject(w)
  p.notes = Array.from({ length: 8 }, (_, i) => newNote('条目' + i))
  for (const note of p.notes) navigate(p, { tab: 'notes', noteId: note.id })
  expect(titles(p)).toEqual(['条目7', '条目6', '条目5', '条目4', '条目3', '条目2'])
  const archive = decodeManifest(manifest(w))
  const item = p.recentItems![0]
  for (const recentItems of [['notes'], [{ kind: 'page', id: 'notes' }], [item, item], [{ ...item, id: '' }]]) {
    const bad = { ...archive, projects: [{ ...p, recentItems }] }
    expect(() => decodeManifest(JSON.stringify(bad))).toThrow()
  }
})
