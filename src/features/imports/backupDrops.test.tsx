// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { route } from './files'
import { useInitialFile } from './useInitialFile'
import { useDrops } from './useDrops'
import { useBackupDrop } from '../backup/useBackupDrop'

type DropEvent = { payload: { type: 'drop'; paths: string[] } }
const { invoke, subscribe } = vi.hoisted(() => ({ invoke: vi.fn(), subscribe: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke, isTauri: () => true }))
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: () => ({ onDragDropEvent: subscribe }) }))
afterEach(() => {
  delete document.documentElement.dataset.vellLocked
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('只对单个 .vell 启动核验，拒绝伪后缀、混拖和多份备份，不影响多 PDF', () => {
  expect(route([new File(['data'], '文稿.VeLL')])).toBe('backup')
  expect(route(['C:\\资料\\文稿.vell'])).toBe('backup')
  expect(route(['/研究/vell.VELL'])).toBe('backup')
  for (const files of [
    ['a.vell.zip'],
    ['a.vell.exe'],
    ['a.vell '],
    ['a.vell', 'b.vell'],
    ['a.vell', 'b.pdf'],
    ['a.pdf', 'b.vell'],
  ]) {
    expect(() => route(files)).toThrow()
  }
  expect(route(['a.pdf', 'b.PDF'])).toBe('pdf')
})

it('原生路径绕开普通文件及 PDF 导入；锁屏、已有对话框、导入中和多选均不打开预览', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const pdf = vi.fn(),
    notify = vi.fn(),
    backup = vi.fn()
  let receive!: (event: DropEvent) => void
  subscribe.mockImplementation(async (fn) => {
    receive = fn
    return () => {}
  })
  const drop = (...paths: string[]) => receive({ payload: { type: 'drop', paths } })
  function Host({ disabled }: { disabled: boolean }) {
    useDrops({ disabled, pdf, notify, backup })
    return null
  }
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(<Host disabled />))
    drop('a.vell')
    await act(async () => root.render(<Host disabled={false} />))
    document.documentElement.dataset.vellLocked = 'true'
    drop('a.vell')
    delete document.documentElement.dataset.vellLocked
    const modal = document.createElement('dialog')
    modal.open = true
    document.body.appendChild(modal)
    drop('a.vell')
    modal.remove()
    drop('one.vell', 'two.pdf')
    expect(backup).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledOnce()
    drop('D:\\资料\\稿件.vell')
    expect(backup).toHaveBeenCalledWith('D:\\资料\\稿件.vell')
    expect(invoke).not.toHaveBeenCalled()
    expect(pdf).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
  }
})

it('严格模式重挂 effect 不重复消费原生凭证，显式再次拖入可重新预览', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const read = vi.fn(async () => {})
  function Host({ file }: { file?: string }) {
    useInitialFile(file, read)
    return null
  }
  const root = createRoot(document.createElement('div'))
  const render = (file?: string) =>
    act(async () =>
      root.render(
        <StrictMode>
          <Host file={file} />
        </StrictMode>,
      ),
    )
  try {
    await render('a.vell')
    await render('a.vell')
    expect(read).toHaveBeenCalledOnce()
    await render()
    await render('a.vell')
    expect(read).toHaveBeenCalledTimes(2)
  } finally {
    await act(async () => root.unmount())
  }
})

it('返回、核验失败与关闭时只释放各自的预览，变化前的异步结果不能覆盖新预览', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  invoke.mockResolvedValue(undefined)
  let drop!: ReturnType<typeof useBackupDrop>
  function Host() {
    drop = useBackupDrop()
    return null
  }
  const root = createRoot(document.createElement('div'))
  const show = vi.fn()
  const keys: string[] = []
  const read = async (id: string) => {
    keys.push(id)
    return '有效预览'
  }
  try {
    await act(async () => root.render(<Host />))
    await drop.preview(read, show)
    drop.close()
    expect(invoke).toHaveBeenCalledWith('revoke_backup_preview', { dropId: keys[0] })
    await expect(
      drop.preview(async (id) => {
        keys.push(id)
        throw Error('资料已损坏')
      }, show),
    ).rejects.toThrow('资料已损坏')
    expect(invoke).toHaveBeenCalledWith('revoke_backup_preview', { dropId: keys[1] })
    let finish!: () => void
    const pending = drop.preview(async (id) => {
      keys.push(id)
      await new Promise<void>((resolve) => {
        finish = resolve
      })
      return '陈旧预览'
    }, show)
    drop.close()
    await drop.preview(read, show)
    finish()
    await pending
    expect(new Set(keys).size).toBe(4)
    expect(show).not.toHaveBeenCalledWith('陈旧预览')
    expect(invoke).not.toHaveBeenCalledWith('revoke_backup_preview', { dropId: keys[3] })
  } finally {
    await act(async () => root.unmount())
  }
  expect(invoke).toHaveBeenCalledWith('revoke_backup_preview', { dropId: keys[3] })
})
