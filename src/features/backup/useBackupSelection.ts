import { useMemo, useState } from 'react'
import type { Project } from '../../shared/model'
import type { FileEntry } from './inventory'
import { backupSubset, type ProjectList } from './selection'

export type BackupSelection = {
  projects: Project[]
  selected: Set<string>
  toggle: (id: string) => void
  setAll: (checked: boolean) => void
  files: FileEntry[]
  active: string
  error: string
}

const empty: ProjectList = { projects: [], active: '' }
const emptyInfo = { active: '', files: [] as FileEntry[], error: '' }

function summary(source: ProjectList, ids: Set<string>) {
  if (!ids.size) return emptyInfo
  try {
    const { active, files } = backupSubset(source, ids)
    return { active, files, error: '' }
  } catch (e) {
    return { ...emptyInfo, error: e instanceof Error ? e.message : '所选项目的附件信息不完整。' }
  }
}

// Use an opaque key for each preview, never retain its archive bytes or account
// inside picker state. Export and restore have independent hook instances.
export function useBackupSelection(source: ProjectList | null | undefined, scope: string): BackupSelection {
  const { projects, active } = source ?? empty
  const [choice, change] = useState<{ scope: string; selected: Set<string> }>()
  const selected = useMemo(
    () =>
      new Set(projects.map((p) => p.id).filter((id) => choice?.scope !== scope || choice.selected.has(id))),
    [choice, projects, scope],
  )
  const info = useMemo(() => summary({ projects, active }, selected), [projects, active, selected])
  function toggle(id: string) {
    if (!projects.some((p) => p.id === id)) return
    change((previous) => {
      const next = new Set(previous?.scope === scope ? previous.selected : selected)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return { scope, selected: next }
    })
  }
  function setAll(checked: boolean) {
    change({ scope, selected: new Set(checked ? projects.map((p) => p.id) : []) })
  }
  return { projects, selected, toggle, setAll, ...info }
}
