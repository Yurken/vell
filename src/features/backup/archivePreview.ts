import { invoke } from '@tauri-apps/api/core'
import type { Database } from '../workspace/storage'
import type { Project, Workspace } from '../../shared/model'
import { workspaceStore as store } from '../workspace/useWorkspace'
import { copies, decodeManifest, type Archive } from './shared'
import { restoreBrowser, token, unpack } from './archive'
import { backupSubset, type BackupSubset } from './selection'
import type { MigrationReport } from './LegacyReview'
import type { Account } from './WebDavPanel'
import { receivedManuscript, addManuscript } from './receiveManuscript'

export type Preview = {
  base: Workspace
  projects: Project[]
  active: string
  draft?: boolean
  created?: number
  legacy?: MigrationReport
  manuscript?: Project
} & (
  | { commit: Database['save']; archive?: never }
  | { archive: (subset: BackupSubset) => Database['save']; commit?: never }
)

function previewData(base: Workspace, archive: Archive) {
  const copy = copies(base, archive)
  // An archive marker is a hint only. Previous manuscript exports had no marker.
  const manuscript =
    !archive.kind || archive.kind === 'manuscript' ? receivedManuscript(copy.projects) : undefined
  return { base, ...copy, created: archive.created, manuscript }
}
export async function filePreview(base: Workspace, file: File): Promise<Preview> {
  const { archive, pdfs } = await unpack(file)
  return { ...previewData(base, archive), archive: ({ files }) => restoreBrowser(pdfs, files) }
}
type NativeSource = { path: string; dropId?: string } | { account: Account; name: string }
export async function nativePreview(base: Workspace, source: NativeSource): Promise<Preview> {
  const remote = 'account' in source
  const raw = await invoke<string>(remote ? 'preview_webdav' : 'preview_backup', source)
  const archive = decodeManifest(raw)
  const fingerprint = await token(raw)
  return {
    ...previewData(base, archive),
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

export async function savePreview(preview: Preview, selected: ReadonlySet<string>, targetId?: string) {
  const { base, projects, active, manuscript } = preview
  if (preview.archive) {
    const subset = backupSubset(preview, selected)
    const save = preview.archive(subset)
    if (targetId) {
      if (!manuscript || projects.length !== 1 || subset.projects[0] !== projects[0])
        throw new Error('请重新选择文稿。')
      return store.commitAddition(base, (workspace) => addManuscript(workspace, targetId, manuscript), save)
    }
    return store.appendCopies(base, subset.projects, subset.active, save)
  }
  if (targetId) throw new Error('该文件不支持单独导入文稿。')
  return store.appendCopies(base, projects, active, preview.commit)
}
