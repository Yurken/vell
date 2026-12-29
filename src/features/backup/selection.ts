import type { Workspace } from '../../shared/model'
import { inventory, type FileEntry } from './inventory'

export type ProjectList = Pick<Workspace, 'projects' | 'active'>
export type BackupSubset = ProjectList & { indices: number[]; files: FileEntry[] }

// Project ids in a restore preview belong to newly minted copies. Their positions
// still match the original archive and stay fixed across all selection changes.
export function selectedProjects(source: ProjectList, selected: ReadonlySet<string>) {
  if (!selected.size) throw new Error('请至少选择一个项目。')
  const indices: number[] = []
  const projects = source.projects.filter(({ id }, i) => {
    if (!selected.has(id)) return false
    indices.push(i)
    return true
  })
  if (projects.length !== selected.size) throw new Error('项目列表已变化，请重新选择。')
  const active = selected.has(source.active) ? source.active : projects[0].id
  return { projects, active, indices }
}

export function backupSubset(source: ProjectList, selected: ReadonlySet<string>): BackupSubset {
  const subset = selectedProjects(source, selected)
  return { ...subset, files: inventory(subset.projects) }
}
