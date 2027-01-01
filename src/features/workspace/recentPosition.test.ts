import { expect, it } from 'vitest'
import { createProject, currentProject, emptyWorkspace, paperTab, type Run } from '../../shared/model'
import { decodeManifest, manifest } from '../backup/shared'
import { projectPosition, recentPlaces, rememberRun } from './recentWork'
import { createPaper, currentLocation, navigate } from './shared'

const run = (id: string): Run => ({
  id,
  name: '同名运行',
  config: '私密配置',
  result: '测量 ' + id,
  created: 10,
  log: '私密日志',
})

it('详情访问按项目和记录 ID 去重，不改前进后退栈，重启仍可从概览继续', () => {
  const w = emptyWorkspace(),
    p = currentProject(w)
  p.runs = ['a', 'b', 'c', 'd', 'e'].map(run)
  p.history = { back: [{ tab: 'experiments' }], forward: [{ tab: 'write' }] }
  const before = structuredClone(p.history)
  for (const id of ['a', 'b', 'c', 'd', 'e', 'c', '无效']) rememberRun(p, id)
  expect(p.recentRunIds).toEqual(['c', 'e', 'd', 'b'])
  expect(p.history).toEqual(before)
  const copy = decodeManifest(manifest(w)).projects[0]
  expect(copy.recentRunIds).toEqual(p.recentRunIds)
  expect(projectPosition(copy)?.place.tab).toBe('write')
  const visits = recentPlaces(copy).filter((item) => item.place.runId)
  expect(visits.map((item) => item.place.runId)).toEqual(['c', 'e', 'd', 'b'])
  expect(new Set(visits.map((item) => item.name)).size).toBe(4)
  expect(JSON.stringify(visits)).not.toMatch(/私密|测量/)
  copy.runs = copy.runs.filter((r) => r.id !== 'c')
  copy.history!.forward = []
  expect(projectPosition(copy)?.place).toEqual({ tab: 'experiments', runId: 'e' })
  expect(recentPlaces(copy).some((r) => r.place.runId === 'c')).toBe(false)
})
it('导入时拒绝无效最近记录列表，仍可加载不含该字段的旧版项目', () => {
  const w = emptyWorkspace()
  const archive = decodeManifest(manifest(w))
  expect(archive.projects[0].recentRunIds).toBeUndefined()
  for (const recentRunIds of ['x', [1], [' '], ['a', 'a'], ['a', 'b', 'c', 'd', 'e']]) {
    const value = { ...archive, projects: [{ ...archive.projects[0], recentRunIds }] }
    expect(() => decodeManifest(JSON.stringify(value))).toThrow()
  }
})
it('从文稿查看实验依据后分别列出运行与文稿，实验被删则只恢复文稿', () => {
  const p = createProject('研究')
  p.runs = [run('a')]
  const draft = p.drafts[0]
  draft.blocks[0].text = '旧段落'
  p.history = {
    back: [
      { tab: 'write', draftId: draft.id, runId: 'a', cursor: { blockId: draft.blocks[0].id, offset: 1 } },
    ],
    forward: [],
  }
  const rows = recentPlaces(p)
  expect(rows.map((r) => r.place.tab)).toEqual(['experiments', 'write'])
  expect(rows[1].place.runId).toBeUndefined()
  expect(rows[1].place.cursor?.offset).toBe(1)
  p.runs = []
  expect(projectPosition(p)?.place.tab).toBe('write')
  expect(projectPosition(p)?.place.runId).toBeUndefined()
  expect(p.history.back[0].runId).toBe('a')
})
it('临时查引与原阅读进度均可恢复，页码、缩放和滚动不互相覆盖', () => {
  const p = createProject('研究')
  const paper = { ...createPaper('a', '原件.pdf', 50), page: 6, scroll: 0.42, zoom: 135, spread: true }
  p.papers.push(paper)
  const tab = paperTab(paper.id)
  const focus = { paperId: paper.id, page: 3, quote: '临时查引' }
  navigate(p, { tab, focus })
  const peek = currentLocation(p)
  navigate(p, { tab: 'home' })
  p.history = { back: [{ tab, page: 2 }, peek], forward: [] }
  const list = recentPlaces(p)
  expect(list).toHaveLength(1)
  expect(projectPosition(p)?.label).toBe('查引 · 第 3 页')
  navigate(p, list[0].place)
  expect(p.peek?.page).toBe(3)
  expect(paper.page).toBe(6)
  navigate(p, list[0].reading!)
  expect(p.peek).toBeUndefined()
  expect(p.focus).toBeUndefined()
  expect(p.papers[0]).toMatchObject({ page: 6, scroll: 0.42, zoom: 135, spread: true })
  expect(projectPosition(p)?.label).toBe('阅读 · 第 6 页')
})
it('概览和后退共用章节位置，正文已改时清除选区，章节移除后回到主文件', () => {
  const p = createProject('研究')
  const d = p.drafts[0]
  d.modified = 12
  d.texProject = { main: 'doc.tex', files: [{ name: 'part.tex', text: '时序建模' }] }
  const block = { blockId: d.blocks[0].id, offset: 0 }
  const tex = { name: 'part.tex', offset: 1, end: 3, backward: true }
  const cursor = { ...block, tex, selectionAt: 12 }
  const place = { tab: 'write' as const, draftId: d.id, cursor }
  p.history = { back: [place], forward: [] }
  expect(projectPosition(p)?.label).toBe('文稿 · part.tex')
  expect(projectPosition(p)?.place.cursor?.tex).toEqual(tex)
  d.modified++
  expect(projectPosition(p)?.place.cursor?.tex).toEqual({ name: 'part.tex', offset: 1 })
  d.texProject.files = []
  expect(projectPosition(p)?.place.cursor).toEqual(block)
  expect(navigate(p, place)).toBe(true)
  expect(p.drafts[0].cursor).toEqual(block)
  expect(place.cursor.tex.end).toBe(3)
})
it('失效分屏只恢复稿件，选区以仍在稿内的段落为准，概览无历史时不虚构上次位置', () => {
  const p = createProject('研究')
  const d = p.drafts[0]
  d.blocks[0].text = '原始段落'
  d.cursor = { blockId: d.blocks[0].id, offset: 1, end: 3, backward: true, selectionAt: 0 }
  expect(projectPosition(p)).toBeUndefined()
  p.history = {
    back: [
      {
        tab: 'write',
        draftId: d.id,
        cursor: { blockId: 'deleted', offset: 40 },
        split: { paperId: 'absent', page: 4, scroll: 0, zoom: 120 },
      },
    ],
    forward: [],
  }
  const recent = projectPosition(p)!
  expect(recent.label).toBe('文稿 · 第 1 段')
  expect(recent.place.split).toBeUndefined()
  expect(recent.place.cursor).toEqual(d.cursor)
  expect(p.history.back[0].split?.page).toBe(4)
  p.papers = [createPaper('absent', '复原.pdf', 60)]
  expect(projectPosition(p)?.label).toContain('分屏第 4 页')
  p.view = 'notes'
  p.notes = [{ id: 'n', modified: 1, text: '内部备忘' }]
  p.noteId = 'n'
  expect(projectPosition(p)?.label).toBe('笔记')
})
