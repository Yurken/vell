import { it, expect } from 'vitest'
import { emptyWorkspace, currentProject } from '../../shared/model'
import { travel } from '../workspace/shared'
import { isStarter, retainAt } from './retain'

it('保留到既有文献沿用元数据及批注，后退可回原阅读位置', () => {
  const w = emptyWorkspace(),
    p = currentProject(w)
  const f = { id: 'f'.repeat(64), name: '文稿.pdf', size: 2345 }
  expect(isStarter(w)).toBe(true)
  retainAt(w, f, { page: 5, zoom: 160 }, { id: p.id })
  expect(isStarter(w)).toBe(false)
  p.papers[0].title = '已校对'
  p.papers[0].annotations = []
  retainAt(w, { ...f, name: '另一份.pdf' }, { page: 9, zoom: 90 }, { id: p.id })
  expect(p.papers).toMatchObject([
    { page: 9, zoom: 90, title: '已校对', fileName: '文稿.pdf', annotations: [] },
  ])
  travel(p, 'back')
  expect(p.papers[0]).toMatchObject({ page: 5, zoom: 160 })
  travel(p, 'forward')
  expect(p.papers[0].page).toBe(9)
  expect(() => retainAt(w, f, { page: 1, zoom: 100 }, { id: 'unknown' })).toThrow(/项目/)
  expect(w.active).toBe(p.id)
})
