// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useOpenedArchive } from './useOpenedArchive'

const { invoke, isTauri, listen } = vi.hoisted(() => ({
  invoke: vi.fn(),
  isTauri: vi.fn(),
  listen: vi.fn(),
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke, isTauri }))
vi.mock('@tauri-apps/api/event', () => ({ listen }))

type Handler = (event: { payload?: unknown }) => void
const handlers = new Set<Handler>()
const open = vi.fn()
const notify = vi.fn()
const mac = '/Users/test/合作稿.vell'
const windows = 'C:\\资料\\复核.VeLL'
let root: Root
function Host(props: { disabled: boolean; open: (path: string) => void }) {
  useOpenedArchive({ ...props, notify })
  return null
}
const render = (disabled = false, key = 'a', show = open) =>
  act(async () =>
    root.render(
      <StrictMode>
        <Host key={key} disabled={disabled} open={show} />
      </StrictMode>,
    ),
  )
function emit(payload?: unknown) {
  for (const fn of handlers) fn({ payload })
}
function delayedTake() {
  let resolve!: (file: string | null) => void
  invoke.mockReturnValueOnce(
    new Promise<string | null>((done) => {
      resolve = done
    }),
  )
  return resolve
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot(document.createElement('div'))
  isTauri.mockReturnValue(true)
  invoke.mockResolvedValue(null)
  listen.mockImplementation(async (_: string, fn: Handler) => {
    handlers.add(fn)
    return () => handlers.delete(fn)
  })
})
afterEach(async () => {
  await act(async () => root.unmount())
  delete document.documentElement.dataset.vellLocked
  document.body.replaceChildren()
  handlers.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('浏览器不注册也不读取，桌面先监听后取启动文件，StrictMode 只交付一次', async () => {
  isTauri.mockReturnValue(false)
  await render()
  expect(listen).not.toHaveBeenCalled()
  expect(invoke).not.toHaveBeenCalled()
  isTauri.mockReturnValue(true)
  let ready!: () => void
  const gate = new Promise<void>((done) => {
    ready = done
  })
  const remove = vi.fn()
  listen.mockImplementation(async () => {
    await gate
    return remove
  })
  invoke.mockResolvedValueOnce(mac)
  await render(false, 'desktop')
  expect(listen).toHaveBeenCalledWith('vell-open-archive', expect.any(Function))
  expect(invoke).not.toHaveBeenCalled()
  await act(async () => ready())
  expect(remove).toHaveBeenCalledOnce()
  expect(invoke.mock.calls).toEqual([['take_pending_backup']])
  expect(open.mock.calls).toEqual([[mac]])
})

it('锁屏、禁用和已有对话框时不取件，重复信号不会越过当前预览，关闭后才继续队列', async () => {
  const modal = document.createElement('dialog')
  modal.open = true
  document.body.append(modal)
  document.documentElement.dataset.vellLocked = 'true'
  invoke.mockResolvedValueOnce(mac).mockResolvedValueOnce(windows)
  await render(true)
  await act(async () => {
    emit()
    emit()
  })
  await render(false)
  await act(async () => {
    delete document.documentElement.dataset.vellLocked
  })
  expect(invoke).not.toHaveBeenCalled()
  await act(async () => modal.remove())
  expect(open.mock.calls).toEqual([[mac]])
  await act(async () => {
    emit()
    emit(windows)
  })
  expect(invoke).toHaveBeenCalledOnce()
  await act(async () => document.body.append(modal))
  await act(async () => emit())
  expect(invoke).toHaveBeenCalledOnce()
  await act(async () => {
    modal.open = false
  })
  expect(open.mock.calls).toEqual([[mac], [windows]])
  expect(handlers.size).toBe(1)
})

it('取件中切换项目后等待新项目就绪，弹窗与锁屏解除后仅向新回调交付', async () => {
  const reply = delayedTake()
  const fresh = vi.fn()
  await render()
  await render(true, 'new', fresh)
  document.documentElement.dataset.vellLocked = 'true'
  const modal = document.createElement('dialog')
  modal.open = true
  document.body.append(modal)
  await act(async () => reply(mac))
  await render(false, 'new', fresh)
  await act(async () => modal.remove())
  expect(open).not.toHaveBeenCalled()
  expect(fresh).not.toHaveBeenCalled()
  await act(async () => {
    delete document.documentElement.dataset.vellLocked
  })
  expect(fresh.mock.calls).toEqual([[mac]])
  expect(invoke).toHaveBeenCalledOnce()
})

it('交付期间弹窗占用超过授权时限则丢弃路径，锁屏中不提示也不取下一份', async () => {
  vi.useFakeTimers()
  const reply = delayedTake()
  await render()
  await act(async () => {
    document.documentElement.dataset.vellLocked = 'true'
    reply(mac)
  })
  await act(async () => vi.advanceTimersByTimeAsync(60000))
  expect(invoke).toHaveBeenCalledOnce()
  expect(notify).not.toHaveBeenCalled()
  await act(async () => {
    delete document.documentElement.dataset.vellLocked
  })
  expect(open).not.toHaveBeenCalled()
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('过期'))
  expect(JSON.stringify(notify.mock.calls)).not.toContain(mac)
})

it('只信任原生取件结果，拒绝事件载荷、非本地或伪后缀，旧宿主的未知命令保持静默', async () => {
  invoke.mockRejectedValueOnce(new Error('take_pending_backup'))
  await render()
  await act(async () => emit(mac))
  expect(notify).not.toHaveBeenCalled()
  const invalid = [
    'https://host/paper.vell',
    'file:///tmp/paper.vell',
    'a.vell',
    '/tmp/a.vell.zip',
    '/tmp/a.vell ',
    '/tmp/a.vell\n',
    '/tmp/.vell',
    '/tmp/../a.vell',
    'C:relative.vell',
    '\\\\share\\x.vell',
    '//host/x.vell',
  ]
  for (const file of invalid) {
    invoke.mockResolvedValueOnce(file)
    await act(async () => emit({ path: mac }))
  }
  expect(open).not.toHaveBeenCalled()
  const warning = '待打开的备份已达上限，请处理后重试。'
  invoke.mockRejectedValueOnce(warning)
  await act(async () => emit())
  expect(notify).toHaveBeenLastCalledWith(warning)
  expect(JSON.stringify(notify.mock.calls)).not.toMatch(/paper|host|Users|tmp|relative/)
  invoke.mockResolvedValueOnce('\\\\?\\C:\\工作\\校验.vell')
  await act(async () => emit())
  expect(open.mock.calls).toEqual([['\\\\?\\C:\\工作\\校验.vell']])
})

it('旧宿主未实现事件和取件命令时静默兼容，移除弹窗时再检查原生队列', async () => {
  listen.mockRejectedValue(new Error('unsupported'))
  invoke.mockResolvedValueOnce(true).mockRejectedValueOnce('Command take_pending_backup not found')
  await render()
  const close = async () => {
    const modal = document.createElement('dialog')
    modal.open = true
    document.body.append(modal)
    await act(async () => modal.remove())
  }
  await close()
  expect(invoke).toHaveBeenCalledTimes(2)
  expect(notify).not.toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()
  invoke.mockResolvedValueOnce(windows)
  await close()
  expect(open.mock.calls).toEqual([[windows]])
})

it('空结果到达前发生的新通知不会丢失，自动保存、详情切换和卸载后的旧回调不触发轮询', async () => {
  const reply = delayedTake()
  await render()
  await act(async () => {
    emit()
    emit()
    emit()
  })
  expect(invoke).toHaveBeenCalledOnce()
  await act(async () => reply(null))
  expect(invoke).toHaveBeenCalledTimes(2)
  await render(true)
  await render(false)
  const details = document.createElement('details')
  document.body.append(details)
  await act(async () => {
    details.open = true
  })
  expect(invoke).toHaveBeenCalledTimes(2)
  const old = [...handlers][0]
  const late = delayedTake()
  await act(async () => emit())
  await act(async () => root.render(null))
  await act(async () => {
    old({})
    late(mac)
  })
  expect(open).not.toHaveBeenCalled()
  expect(invoke).toHaveBeenCalledTimes(3)
  expect(handlers.size).toBe(0)
})
