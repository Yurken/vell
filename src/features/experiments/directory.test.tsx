// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { createProject } from '../../shared/model'
import { Experiments } from './Experiments'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({
  invoke,
  isTauri: () => true,
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  invoke.mockReset()
})

it('只在显式点击时打开关联目录和终端，按次读取目录日志与快照，解绑及项目副本不会自动授权', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const p = createProject('合成项目')
  const host = document.createElement('section')
  const root = createRoot(host)
  const files = [{ path: 'logs/run.csv', text: 'name,acc\nsynthetic,40', sha256: 'a'.repeat(64) }]
  const key = 'local-grant'
  invoke.mockImplementation(async (command: string) => {
    if (command === 'experiment_directory') return null
    if (command === 'bind_experiment_directory') return { name: 'fixture', binding: key }
    if (command === 'scan_experiment_directory')
      return {
        files: files.map(({ path, text, sha256 }) => ({ path, sha256, size: text.length })),
        token: 'grant',
        skipped: 0,
      }
    if (command === 'read_code_files') return files
    return null
  })
  const render = (project: typeof p) =>
    act(async () => {
      root.render(
        <Experiments
          project={project}
          edit={(change) => change(project)}
          go={vi.fn()}
          onInsertRun={vi.fn()}
          prepare={vi.fn()}
          notify={vi.fn()}
          openSource={vi.fn()}
        />,
      )
    })
  async function click(text: string) {
    const target = [...host.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === text || item.getAttribute('aria-label') === text,
    )
    expect(target, text).toBeTruthy()
    await act(async () => target!.click())
    // Import and snapshot dialogs load on first use.
    await act(async () => {
      await vi.dynamicImportSettled()
    })
  }
  try {
    await render(p)
    expect(invoke.mock.calls).toEqual([['experiment_directory', { projectId: p.id }]])
    await click('关联本机代码目录')
    expect(invoke.mock.calls.at(-1)).toEqual([
      'bind_experiment_directory',
      { projectId: p.id, previous: null },
    ])
    await click('fixture')
    expect(invoke.mock.calls.at(-1)).toEqual([
      'open_experiment_directory',
      { projectId: p.id, binding: key, target: 'files' },
    ])
    await click('打开终端')
    expect(invoke.mock.calls.at(-1)).toEqual([
      'open_experiment_directory',
      { projectId: p.id, binding: key, target: 'terminal' },
    ])
    await click('目录日志')
    expect(invoke.mock.calls.at(-1)).toEqual([
      'scan_experiment_directory',
      { projectId: p.id, binding: key, logs: true },
    ])
    await click('logs/run.csv')
    expect(invoke.mock.calls.at(-1)).toEqual(['read_code_files', { token: 'grant', paths: ['logs/run.csv'] }])
    expect(host.querySelector('.task-panel')?.textContent).toContain('synthetic')
    await click('取消')
    await click('代码快照')
    await click('使用关联目录')
    expect(invoke.mock.calls.at(-1)).toEqual([
      'scan_experiment_directory',
      { projectId: p.id, binding: key, logs: false },
    ])
    await click('关闭')
    expect(invoke.mock.calls.at(-1)).toEqual(['release_code_directory', { token: 'grant' }])
    await click('解除目录关联')
    expect(invoke.mock.calls.at(-1)).toEqual([
      'forget_experiment_directory',
      { projectId: p.id, binding: key },
    ])
    expect(JSON.stringify(p)).not.toMatch(/local-grant|fixture/)
    const copy = { ...p, id: crypto.randomUUID() }
    await render(copy)
    expect(invoke.mock.calls.at(-1)).toEqual(['experiment_directory', { projectId: copy.id }])
    expect(host.textContent).not.toContain('打开终端')
  } finally {
    await act(async () => root.unmount())
  }
})
