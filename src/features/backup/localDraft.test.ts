import { expect, it, vi } from 'vitest'
import { createProject, emptyWorkspace } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { loadDraft, selectedDraft } from './localDraft'

it('旧草稿只带入选择的项目，忽略设备设置，核对所需文件且不重复读取', async () => {
  const w = emptyWorkspace()
  w.settings.baseUrl = 'https://example.invalid'
  w.projects.push(createProject('另一个项目'))
  const a = createPaper('a'.repeat(64), '研究甲.pdf', 1000)
  const b = createPaper('b'.repeat(64), '研究乙.pdf', 1001)
  w.projects[0].papers.push(a)
  w.projects[1].papers.push(a, b)
  const data = await loadDraft(new Blob([JSON.stringify(w)]))
  expect(data).not.toHaveProperty('settings')
  const verify = vi.fn(async () => {})
  const stop = new AbortController()
  const one = await selectedDraft(data, [w.active], stop.signal, vi.fn(), verify)
  expect(verify).toHaveBeenCalledTimes(1)
  expect(one?.projects).toHaveLength(1)
  verify.mockClear()
  await selectedDraft(
    data,
    w.projects.map((p) => p.id),
    stop.signal,
    vi.fn(),
    verify,
  )
  expect(verify).toHaveBeenCalledTimes(2)
  verify.mockRejectedValueOnce(Error('unavailable'))
  await expect(selectedDraft(data, [w.active], stop.signal, vi.fn(), verify)).rejects.toThrow('研究甲')
  stop.abort()
  expect(await selectedDraft(data, [w.active], stop.signal, vi.fn(), verify)).toBeUndefined()
})
it('拒绝错误版本、缺少项目、损坏正文及重复项目', async () => {
  const w = emptyWorkspace()
  for (const data of [
    { ...w, schema: 0 },
    { ...w, projects: [] },
    { ...w, projects: [...w.projects, ...w.projects] },
    { ...w, projects: [{ ...w.projects[0], drafts: [] }] },
  ])
    await expect(loadDraft(new Blob([JSON.stringify(data)]))).rejects.toThrow('工作区草稿')
})
