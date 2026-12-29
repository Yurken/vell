// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { createProject, emptyWorkspace, type Workspace, type Project } from '../../shared/model'
import { decodeManifest, manifest } from './shared'
import { token } from './archive'
import { useBackup } from './useBackup'

const { invoke, get, append, flush } = vi.hoisted(() => ({
  invoke: vi.fn(),
  get: vi.fn(),
  append: vi.fn(),
  flush: vi.fn(),
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke, isTauri: () => true }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: async () => '/synthetic.vell' }))
vi.mock('../workspace/useWorkspace', () => ({
  workspaceStore: { get, subscribe: () => () => {}, flush, appendCopies: append },
}))
const account = { server: 'https://example.invalid', username: 'test', password: 'local-fixture-only' }
const close = vi.fn()
let dispose: () => Promise<void>
afterEach(async () => {
  await dispose()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

async function setup() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('crypto', webcrypto)
  const base = emptyWorkspace()
  base.projects[0].assistantDraft = '本机未选草稿'
  const second = createProject('本机第二个')
  base.projects.push(second)
  get.mockReturnValue({ status: 'ready', data: base })
  flush.mockResolvedValue(true)
  const archive = emptyWorkspace()
  archive.projects[0].assistantDraft = '其他项目草稿'
  archive.projects.push(createProject('历史第二个'))
  archive.projects[1].assistantPaused = '历史草稿'
  const raw = manifest(archive)
  invoke.mockImplementation(async (cmd: string) =>
    cmd.startsWith('preview_') ? raw : cmd.startsWith('restore_') ? 8 : true,
  )
  append.mockImplementation(
    async (
      source: Workspace,
      projects: Project[],
      active: string,
      commit: (revision: number, data: string) => Promise<number>,
    ) => {
      expect(source).toBe(base)
      await commit(7, JSON.stringify({ ...source, active, projects: [...source.projects, ...projects] }))
    },
  )
  const root = createRoot(document.createElement('div'))
  dispose = async () => {
    await act(async () => root.unmount())
  }
  let state: ReturnType<typeof useBackup>
  function Hook() {
    state = useBackup(close)
    return null
  }
  await act(async () => root.render(<Hook />))
  return { current: () => state, base, second, raw }
}

it.each(['local', 'webdav'])(
  '导出选择和恢复选择互相独立，%s 按最终选择生成清单与写入范围',
  async (channel) => {
    const { current, base, second, raw } = await setup()
    const save = () => (channel === 'local' ? current().save() : current().upload(account))
    const preview = () => (channel === 'local' ? current().read() : current().remote(account, 'test.vell'))
    expect(current().exportSelection.selected.size).toBe(2)
    await act(async () => current().exportSelection.setAll(false))
    await act(save)
    expect(invoke).not.toHaveBeenCalled()
    expect(current().error).toContain('至少选择')
    await act(async () => current().exportSelection.toggle(second.id))
    await act(save)
    const [exportCommand, args] = invoke.mock.calls[0]
    expect(exportCommand).toBe(channel === 'local' ? 'export_backup' : 'upload_webdav')
    expect(args.manifest).not.toContain(account.password)
    expect(args.manifest).not.toContain('本机未选草稿')
    expect(decodeManifest(args.manifest)).toMatchObject({ active: second.id, projects: [{ id: second.id }] })
    await act(preview)
    const firstPreview = current().restoreSelection!
    expect(firstPreview.selected.size).toBe(2)
    await act(async () => firstPreview.setAll(false))
    await act(async () => current().apply())
    expect(append).not.toHaveBeenCalled()
    await act(async () => current().back())
    expect(current().restoreSelection).toBeUndefined()
    expect(current().exportSelection.selected).toEqual(new Set([second.id]))
    await act(preview)
    const select = current().restoreSelection!
    expect(select.selected.size).toBe(2)
    expect(select.projects[0].id).not.toEqual(firstPreview.projects[0].id)
    await act(async () => select.toggle(select.projects[0].id))
    expect(current().restoreSelection!.active).toBe(select.projects[1].id)
    await act(async () => current().apply())
    expect(close).toHaveBeenCalledOnce()
    expect(append).toHaveBeenCalledWith(
      base,
      [select.projects[1]],
      select.projects[1].id,
      expect.any(Function),
    )
    const [restoreCommand, params] = invoke.mock.calls.at(-1)!
    expect(restoreCommand).toBe(channel === 'local' ? 'restore_backup' : 'restore_webdav')
    expect(params).toMatchObject({ revision: 7, token: await token(raw), projectIndices: [1] })
    expect(params.data).not.toContain(account.password)
    expect(params.data).not.toContain('其他项目草稿')
    const data = JSON.parse(params.data) as Workspace
    expect(data.projects).toHaveLength(3)
    expect(data.projects[2]).toMatchObject({
      id: select.projects[1].id,
      messages: [{ question: '历史草稿', unsent: true, excludeFromHistory: true }],
    })
    expect(data.active).toBe(data.projects[2].id)
  },
)

it('等待保存时选中项目已移除，禁止将其他项目作为备份上传', async () => {
  const { current, second } = await setup()
  await act(async () => current().exportSelection.toggle(second.id))
  flush.mockImplementationOnce(async () => {
    get.mockReturnValue({ status: 'ready', data: emptyWorkspace() })
    return true
  })
  await act(async () => current().upload(account))
  expect(invoke).not.toHaveBeenCalled()
  expect(current().error).toContain('项目列表已变化')
})
