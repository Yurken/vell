// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { createProject, type Submission } from '../../shared/model'
import { replyAddress } from '../submission/replyOrigin'
import { beginSupplement, selectSupplement } from '../submission/supplement'
import { SupplementPanel } from './SupplementPanel'
import { useSupplement } from './useSupplement'

afterEach(() => vi.unstubAllGlobals())

function setup(text: string) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const project = createProject('项目')
  project.runs = ['a', 'b'].map((id, i) => ({
    id,
    name: '跨域',
    created: i,
    log: '私有日志',
    config: '私有配置',
    result: 'F1 = ' + (72 + i) + '%',
    seed: String(i + 12),
    sampleCount: i + 19,
  }))
  const entry: Submission = {
    id: 'entry',
    draftId: project.draftId,
    venue: '会议',
    status: '返修',
    deadline: '',
    comments: [{ id: 'c', text, reply: '原稿', resolved: false, runId: 'a' }],
  }
  const comment = entry.comments[0]
  project.submissions = [entry]
  beginSupplement(project, replyAddress(entry, comment))
  selectSupplement(project, project.supplement!.id, 'b')
  const go = vi.fn()
  function Host() {
    const flow = useSupplement(project, (edit) => edit(project), go)
    return <SupplementPanel project={project} flow={flow} openRelated={vi.fn()} />
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  const render = () => act(async () => root.render(<Host />))
  const dispose = () => act(async () => root.unmount())
  const button = (label: string) =>
    Array.from(host.querySelectorAll('button')).find((b) => b.textContent === label)!
  const check = (label: string) =>
    host.querySelector<HTMLInputElement>('.task-panel input[aria-label="' + label + '"]')!
  const open = () => act(async () => button('预览回复').click())
  const addition = () => Array.from(host.querySelectorAll('.task-panel dd')).at(-1)?.textContent
  return { project, comment, go, host, check, open, button, addition, render, dispose }
}

it('同名实验只在本地标明次序，选择条件更新将追加的文字，取消和重新打开清空选择', async () => {
  const { project, comment, go, host, check, open, button, addition, render, dispose } =
    setup('请说明样本量与随机种子。')
  try {
    await render()
    expect(host.querySelector('option:checked')?.textContent).toContain('跨域 · 第 2 次 · 种子 13')
    await open()
    expect(host.querySelector('.task-panel')?.textContent).not.toContain('私有')
    expect(host.querySelector('.task-panel')?.textContent).toContain('跨域 · 第 1 次 · 种子 12')
    expect(check('样本数').checked).toBe(false)
    expect(check('随机种子').checked).toBe(false)
    expect(check('样本数').closest('details')).toBeNull()
    expect(addition()).toBe('「跨域」\nF1 = 73%')
    await act(async () => check('样本数').click())
    expect(addition()).toBe('「跨域」\nF1 = 73%\n\n「跨域」\n样本数 20')
    await act(async () => button('取消').click())
    expect(comment).toMatchObject({ runId: 'a', reply: '原稿' })
    expect(go).not.toHaveBeenCalled()
    await open()
    expect(check('样本数').checked).toBe(false)
    await act(async () => check('随机种子').click())
    const text = addition()
    expect(text).toBe('「跨域」\nF1 = 73%\n\n「跨域」\n随机种子 13')
    await act(async () => button('更换关联并追加').click())
    expect(comment).toMatchObject({ runId: 'b', reply: '原稿\n\n' + text })
    expect(project.messages).toHaveLength(0)
    expect(go).toHaveBeenCalledWith('submission')
  } finally {
    await dispose()
  }
})

it('未请求的条件初始收起，意见与实验变动时不能借改选条件跳过重新核对', async () => {
  const { project, comment, check, open, button, host, addition, render, dispose } = setup('请补充结果。')
  try {
    comment.reply = '手写修订'
    await render()
    await open()
    expect(check('样本数').closest('details')?.open).toBe(false)
    const approved = host.querySelector<HTMLInputElement>('.task-panel input:not([aria-label])')!
    expect(button('更换关联并追加').disabled).toBe(true)
    await act(async () => approved.click())
    expect(button('更换关联并追加').disabled).toBe(false)
    check('样本数').closest('details')!.open = true
    await act(async () => check('样本数').click())
    project.runs = project.runs.map((r) => (r.id === 'b' ? { ...r, sampleCount: 37 } : r))
    await render()
    expect(button('更换关联并追加').disabled).toBe(true)
    await act(async () => check('随机种子').click())
    expect(addition()).toBe('「跨域」\nF1 = 73%\n\n「跨域」\n样本数 20')
    expect(comment.reply).toBe('手写修订')
    await act(async () => button('取消').click())
    await open()
    expect(check('样本数').checked).toBe(false)
    expect(host.querySelector('.task-panel input:not([aria-label]):checked')).toBeNull()
    expect(button('更换关联并追加').disabled).toBe(true)
  } finally {
    await dispose()
  }
})
