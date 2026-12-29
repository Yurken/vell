import { expect, it } from 'vitest'
import { emptyWorkspace, currentProject, paperTab } from '../../shared/model'
import { createPaper, currentLocation, navigate, travel } from './shared'
import { removePaper, restorePaper } from '../library/removal'
import { manifest, decodeManifest } from '../backup/shared'
import { asBib } from '../writing/texWriter'
import { recentPlaces, pendingChecks } from './recentWork'

it('同一篇论文只出现最新位置；移除后移出续接，保留引文和 PDF，恢复后风险消失', () => {
  const w = emptyWorkspace(),
    p = currentProject(w)
  const f = createPaper('a'.repeat(64), '论文甲.pdf', 800)
  p.papers.push(f)
  const tab = paperTab(f.id)
  navigate(p, { tab, page: 1 })
  const first = currentLocation(p)
  navigate(p, { tab, page: 5 })
  p.history = { back: [first, currentLocation(p)], forward: [] }
  p.drafts[0].blocks[0].text = '结果为 32 例'
  p.drafts[0].blocks[0].source = { paperId: f.id, page: 3, quote: '32 例' }
  expect(
    recentPlaces(p)
      .filter((x) => x.place.tab === tab)
      .map((x) => x.detail),
  ).toEqual(['第 5 页'])
  expect(removePaper(p, f.id)).toBe(true)
  expect(recentPlaces(p).some((x) => x.place.tab === tab)).toBe(false)
  expect(pendingChecks(p)[0].category).toContain('原文已移除')
  const saved = decodeManifest(manifest(w))
  expect(saved.files).toEqual([{ id: f.id, size: 800 }])
  const restored = saved.projects[0]
  expect(asBib(restored, restored.drafts[0])).toContain('论文甲')
  expect(restorePaper(restored, f.id)?.page).toBe(5)
  expect(pendingChecks(restored)).toHaveLength(0)
  restored.history = { back: [first], forward: [] }
  travel(restored, 'back')
  expect(restored.papers[0].page).toBe(1)
})

it('后退到概览仍可从刚离开的分屏继续，显式关闭后再次切换不自动恢复', async () => {
  const { parkedSplit } = await import('./splitState')
  const w = emptyWorkspace(),
    p = currentProject(w)
  const f = createPaper('b'.repeat(64), '原文.pdf', 800)
  p.papers.push(f)
  const start = currentLocation(p)
  const split = { paperId: f.id, page: 7, zoom: 1.2, scroll: 0.2 }
  navigate(p, { tab: 'write', split })
  p.history = { back: [start], forward: [] }
  travel(p, 'back')
  expect(recentPlaces(p)[0]?.place.split).toEqual(split)
  expect(parkedSplit(p)).toEqual(split)
  expect(parkedSplit({ ...p, draftId: 'another' })).toBeUndefined()
  expect(parkedSplit({ ...p, papers: [] })).toBeUndefined()
  const restored = decodeManifest(manifest(w)).projects[0]
  expect(parkedSplit(restored)).toEqual(split)
  navigate(p, { tab: 'write' })
  navigate(p, { tab: 'notes' })
  expect(parkedSplit(p)).toBeUndefined()
})
