import { invoke } from '@tauri-apps/api/core'
import type { WorkspaceStore } from './store'

type FolderReport = { files: number; directories: string[]; conflicts: number }

export async function openProjectFolder(
  store: WorkspaceStore,
  projectId: string,
  guard: () => void = () => {},
) {
  const check = () => {
    guard()
    if (document.documentElement.dataset.vellLocked || store.get().data?.active !== projectId)
      throw Error('请先打开要查看的项目。')
  }
  check()
  if (!(await store.persistProject())) throw Error('请先处理工作区保存问题。')
  check()
  const report = await invoke<FolderReport>('open_project_folder', { projectId })
  const message = report.conflicts
    ? '有 ' + report.conflicts + ' 个原件缺失，请核对项目目录。'
    : '已打开项目目录。外部编辑在重新加载工作区后生效。'
  return {
    status: 'opened',
    directories: report.directories,
    files: report.files,
    conflicts: report.conflicts,
    message,
  }
}
