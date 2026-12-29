import { useRef, useState, useSyncExternalStore } from 'react'
import { useDraftPicker } from './useDraftPicker'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { workspaceStore as store } from '../workspace/useWorkspace'
import { database, type Database } from '../workspace/storage'
import type { Project, Workspace } from '../../shared/model'
import { copies, decodeManifest, manifest } from './shared'
import { pack, restoreBrowser, token, unpack } from './archive'
import { backupSubset, selectedProjects, type BackupSubset } from './selection'
import { useBackupSelection } from './useBackupSelection'
import { convertLegacy, type Legacy } from './legacy'
import type { MigrationReport } from './LegacyReview'
import type { Account } from './WebDavPanel'
export type { BackupSelection } from './useBackupSelection'

type Preview = {
  base: Workspace
  projects: Project[]
  active: string
  draft?: boolean
  created?: number
  legacy?: MigrationReport
} & (
  | { commit: Database['save']; archive?: never }
  | { archive: (subset: BackupSubset) => Database['save']; commit?: never }
)

async function synced() {
  if (!(await store.flush())) throw new Error('请先处理当前工作区的保存问题。')
  const workspace = store.get().data
  if (!workspace) throw new Error('工作区尚未打开。')
  return workspace
}

async function selectedManifest(ids: Set<string>) {
  const selected = new Set(ids)
  return manifest(selectedProjects(await synced(), selected))
}

type NativeSource = { path: string } | { account: Account; name: string }
async function nativePreview(base: Workspace, source: NativeSource): Promise<Preview> {
  const remote = 'account' in source
  const raw = await invoke<string>(remote ? 'preview_webdav' : 'preview_backup', source)
  const archive = decodeManifest(raw)
  const fingerprint = await token(raw)
  return {
    base,
    ...copies(base, archive),
    created: archive.created,
    archive:
      ({ indices }) =>
      (revision, data) =>
        invoke(remote ? 'restore_webdav' : 'restore_backup', {
          ...source,
          token: fingerprint,
          revision,
          data,
          projectIndices: indices,
        }),
  }
}

function explain(error: unknown) {
  const reason = error instanceof Error ? error.message : String(error)
  if (reason.includes('workspace_conflict')) return '另一窗口已修改工作区，未恢复副本。请关闭预览后处理冲突。'
  return /[\u4e00-\u9fff]/.test(reason) ? reason : '操作未完成，请检查文件和可用空间后重试。'
}

export function useBackup(onClose: () => void) {
  const desktop = isTauri()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const workspace = useSyncExternalStore(store.subscribe, store.get).data
  const exportSelection = useBackupSelection(workspace, 'workspace')
  const archive = preview?.archive ? preview : undefined
  const restoreSelection = useBackupSelection(archive, archive?.projects[0]?.id ?? '')
  const [attachments, setAttachments] = useState(false)
  const [pdfs, setPdfs] = useState(false)

  const run = async (text: string, task: () => Promise<void>) => {
    if (busy) return
    setBusy(text)
    setError('')
    setNotice('')
    try {
      await task()
    } catch (e) {
      setError(explain(e))
    } finally {
      setBusy('')
    }
  }

  const drafts = useDraftPicker(
    run,
    setBusy,
    () => setError(''),
    async (source) => {
      const base = await synced()
      setPreview({
        base,
        ...copies(base, source, '从工作区草稿恢复，尚未发送。'),
        draft: true,
        commit: (revision, data) => database.save(revision, data),
      })
    },
  )
  const save = () =>
    run('正在创建备份…', async () => {
      const raw = await selectedManifest(exportSelection.selected)
      if (desktop) {
        const saved = await invoke<boolean>('export_backup', { manifest: raw })
        if (saved) setNotice('备份已保存。')
      } else {
        const blob = await pack(raw, database.readPdf)
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'Vell-' + new Date().toISOString().slice(0, 10) + '.vell'
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 30000)
        setNotice('已生成备份，请查看浏览器下载记录。')
      }
    })

  const read = (file?: File) =>
    run('正在核验备份…', async () => {
      const base = await synced()
      if (file) {
        const { archive, pdfs } = await unpack(file)
        setPreview({
          base,
          ...copies(base, archive),
          created: archive.created,
          archive: ({ files }) => restoreBrowser(pdfs, files),
        })
        return
      }
      const path = await open({ multiple: false, filters: [{ name: 'Vell', extensions: ['vell'] }] })
      if (!path) return
      setPreview(await nativePreview(base, { path }))
    })

  const migrate = () =>
    run('正在只读核对旧库…', async () => {
      const base = await synced()
      const path = await open({
        multiple: false,
        filters: [{ name: '小妍 SQLite', extensions: ['db', 'sqlite', 'sqlite3'] }],
      })
      if (!path) return
      const report = await invoke<Legacy>('preview_migration', { path, pdfs, attachments })
      const { project, issues, source, mapped, attachments: reportResult } = convertLegacy(report)
      const commit: Database['save'] = (revision, data) =>
        invoke('apply_migration', { path, pdfs, attachments, token: report.token, revision, data })
      setPreview({
        base,
        ...copies(base, { projects: [project], active: project.id }),
        commit,
        legacy: {
          title: source,
          issues,
          counts: report.counts,
          bytes: report.bytes,
          mapped,
          attachments: reportResult,
        },
      })
    })

  const apply = () =>
    run('正在保存副本…', async () => {
      if (!preview) return
      if (preview.archive) {
        const subset = backupSubset(preview, restoreSelection.selected)
        await store.appendCopies(preview.base, subset.projects, subset.active, preview.archive(subset))
      } else {
        await store.appendCopies(preview.base, preview.projects, preview.active, preview.commit)
      }
      onClose()
    })
  const upload = (account: Account) =>
    run('正在准备 WebDAV 备份…', async () => {
      const raw = await selectedManifest(exportSelection.selected)
      const name = await invoke<string | null>('upload_webdav', { account, manifest: raw })
      if (name) setNotice('已上传至 Vell-v1 并完成回读校验。')
    })
  const list = (account: Account, show: (names: string[]) => void) =>
    run('正在读取远端清单…', async () => {
      const names = await invoke<string[]>('list_webdav', { account })
      show(names)
      if (!names.length) setNotice('Vell-v1 目录下暂无备份。')
    })
  const remote = (account: Account, name: string) =>
    run('正在下载并核验备份…', async () => {
      setPreview(await nativePreview(await synced(), { account, name }))
    })
  return {
    desktop,
    drafts,
    input,
    busy,
    error,
    notice,
    preview,
    exportSelection,
    restoreSelection: archive ? restoreSelection : undefined,
    pdfs,
    setPdfs,
    attachments,
    setAttachments,
    save,
    read,
    migrate,
    apply,
    upload,
    list,
    remote,
    back: () => {
      setPreview(undefined)
      setError('')
    },
    close: () => {
      if (!busy) onClose()
    },
  }
}
