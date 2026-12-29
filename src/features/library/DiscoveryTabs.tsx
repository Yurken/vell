import type { Project } from '../../shared/model'

export type DiscoveryTab = 'online' | 'file' | 'watch' | 'project'

export function DiscoveryTabs({
  project,
  fromPlan,
  tab,
  loading,
  change,
}: {
  project: Project
  fromPlan: boolean
  tab: DiscoveryTab
  loading: boolean
  change: (next: DiscoveryTab) => void
}) {
  const unread = project.discoveryFeeds?.reduce((n, feed) => n + feed.unread.length, 0) ?? 0
  const options: [DiscoveryTab, string][] = [
    ['online', 'Crossref'],
    ['file', 'RIS / BibTeX / Zotero'],
  ]
  if (project.savedSearches?.length) options.push(['watch', '领域动态' + (unread ? ' · ' + unread : '')])
  if (fromPlan && (project.papers.length || project.candidates?.length))
    options.push(['project', project.candidates?.length ? '项目文献' : '项目全文'])
  return (
    <div className="segments wrap">
      {options.map(([id, label]) => (
        <button
          key={id}
          disabled={loading}
          aria-pressed={tab === id}
          title={id === 'file' ? '导入 RIS、BibTeX 或 Zotero CSL JSON' : undefined}
          onClick={() => {
            if (tab !== id) change(id)
          }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
