// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { createProject, type Project, type EditProject } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { VenueDirectory } from './VenueDirectory'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function mount() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn())
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const choose = vi.fn()
  const close = vi.fn()
  let current = createProject('项目甲')
  current.papers.push({ ...createPaper('a', '实际论文.pdf', 100), venue: '文献期刊' })
  current.submissions.push({
    id: 's',
    venue: '历史会议',
    deadline: '2020-01-01',
    status: '已投稿',
    draftId: current.draftId,
    comments: [],
  })
  const render = (p: Project) => {
    current = p
    root.render(<VenueDirectory project={p} edit={edit} onClose={close} choose={choose} />)
  }
  const edit: EditProject = (change) => {
    const next = structuredClone(current)
    change(next)
    render(next)
  }
  function active() {
    return [...host.querySelectorAll('.task-panel, dialog[open]')].at(-1)!
  }
  async function click(text: string) {
    const button = [...active().querySelectorAll<HTMLElement>('button,input[type="checkbox"]')].find(
      (item) => item.getAttribute('aria-label') === text || item.textContent?.trim() === text,
    )
    expect(button, text).toBeTruthy()
    await act(async () => button!.click())
  }
  async function fill(label: string, value: string) {
    const wrapper = [...active().querySelectorAll('label')].find((item) =>
      item.textContent?.startsWith(label),
    )
    const input = wrapper!.querySelector('input,textarea,select')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
    })
  }
  await act(async () => render(current))
  return {
    active,
    click,
    fill,
    choose,
    close,
    project: () => current,
    render,
    unmount: () =>
      act(async () => {
        root.unmount()
        host.remove()
      }),
  }
}

it('关注、筛选及跨筛选比较均不联网，确认后只将选择的刊会交给投稿表单', async () => {
  const ui = await mount()
  try {
    await ui.click('项目推荐')
    expect(ui.active().textContent).toContain('实际论文')
    expect(ui.active().textContent).not.toContain('历史会议')
    await ui.click('关注 · 文献期刊')
    await ui.click('已关注')
    expect(ui.project().venues).toHaveLength(1)
    await ui.click('比较 · 文献期刊')
    await ui.click('全部')
    await ui.click('比较 · 历史会议')
    await ui.click('比较 · 2')
    expect(ui.active().getAttribute('aria-label')).toBe('刊会比较')
    expect(ui.active().textContent).toContain('已投稿')
    expect(ui.active().textContent).not.toContain('2020-01-01')
    expect(ui.choose).not.toHaveBeenCalled()
    await ui.click('选择 · 历史会议')
    expect(ui.choose).toHaveBeenCalledOnce()
    expect(ui.choose.mock.calls[0][0]).toMatchObject({ name: '历史会议' })
    expect(ui.choose.mock.calls[0][0].deadline).toBeUndefined()
    expect(ui.close).not.toHaveBeenCalled()
    expect(ui.project().submissions).toHaveLength(1)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    await ui.unmount()
  }
})

it('新增、验证、编辑及移除独立于已有投稿，切换项目不会带入未保存的表单', async () => {
  const ui = await mount()
  try {
    await ui.click('添加刊会')
    await ui.fill('刊会名称', '本地会议')
    await ui.fill('类型', 'conference')
    await ui.fill('备注', '保留原有字段')
    await ui.fill('截止日期', '2099-06-01')
    await ui.fill('来源网址', 'http://venue.example.org/')
    await ui.click('保存并选择')
    expect(ui.active().querySelector('[role="alert"]')?.textContent).toContain('HTTPS')
    expect(ui.choose).not.toHaveBeenCalled()
    await ui.fill('来源网址', 'https://venue.example.org/')
    await ui.click('保存并选择')
    expect(ui.choose).toHaveBeenCalledWith(
      expect.objectContaining({
        name: '本地会议',
        kind: 'conference',
        note: '保留原有字段',
        deadline: '2099-06-01',
        url: 'https://venue.example.org/',
      }),
    )
    await ui.click('编辑 · 本地会议')
    await ui.fill('刊会名称', '修订会议')
    await ui.click('保存刊会')
    await ui.click('编辑 · 修订会议')
    await ui.click('移除记录')
    await ui.click('确认移除')
    expect(ui.project().venues).toEqual([])
    expect(ui.project().submissions[0].venue).toBe('历史会议')
    await ui.click('添加刊会')
    await ui.fill('刊会名称', '临时草稿')
    await act(async () => ui.render(createProject('项目乙')))
    expect(ui.active().getAttribute('aria-label')).toBe('刊会目录')
    expect(ui.active().textContent).not.toContain('历史会议')
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    await ui.unmount()
  }
})
