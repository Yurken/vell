import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import type { Workspace } from '../../shared/model'
import type { Database } from '../workspace/storage'
import type { Preview } from './archivePreview'
import { legacyPlan, type Legacy } from './legacy'
import { copies } from './shared'

// Both arrangements derive from the same read-only inspection. Keep the path
// and inspection token inside this preview; never persist them in the project.
export async function inspectLegacy(
  base: Workspace,
  pdfs: boolean,
  attachments: boolean,
  show: (preview: Preview) => void,
) {
  const path = await open({
    multiple: false,
    filters: [{ name: '小妍 SQLite', extensions: ['db', 'sqlite', 'sqlite3'] }],
  })
  if (!path) return
  const request = { path, pdfs, attachments }
  const report = await invoke<Legacy>('preview_migration', request)
  const commit: Database['save'] = (revision, data) =>
    invoke('apply_migration', { ...request, token: report.token, revision, data })
  function arrange(byTopic?: boolean) {
    let plan
    try {
      plan = legacyPlan(report, byTopic)
    } catch (error) {
      // A large library may fit the manifest only without cross-project copies.
      if (byTopic !== undefined || !(error instanceof Error) || !error.message.includes('64 MiB')) throw error
      plan = legacyPlan(report, false)
      plan.legacy.issues.unshift('拆分后的项目清单超过 64 MiB，已切换为单个项目。')
    }
    show({
      base,
      ...copies(base, plan),
      commit,
      legacy: { ...plan.legacy, regroup: plan.legacy.canSplit ? arrange : undefined },
    })
  }
  arrange()
}
