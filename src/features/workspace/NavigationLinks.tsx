import {
  PenTool,
  Columns2,
  FilePenLine,
  FileText,
  GitFork,
  GitBranch,
  FlaskConical,
  LayoutGrid,
  Library,
  Network,
  NotebookPen,
  Send,
} from 'lucide-react'
import type { Go, Project, Tab } from '../../shared/model'
import { ToolbarIcon, ToolbarText } from '../../shared/ToolbarButton'
import { pages } from '../preferences/navigation'
import type { Hit } from './find'
import { recentItems, resolveItem } from './recentItems'

const icons = {
  home: LayoutGrid,
  evidence: Network,
  papers: Library,
  notes: NotebookPen,
  mindmap: GitFork,
  write: FilePenLine,
  experiments: FlaskConical,
  git: GitBranch,
  plots: PenTool,
  submission: Send,
  matrix: Columns2,
}

export function TabIcon({ id }: { id: Tab }) {
  const Icon = icons[id as keyof typeof icons] ?? FileText
  return <Icon className={id.startsWith('pdf:') ? 'red' : id === 'write' ? 'blue' : ''} />
}

export function RecentLinks({ project, pick }: { project: Project; pick: (hit: Hit) => void }) {
  const rows = recentItems(project).map((item) => {
    const hit = resolveItem(project, item)
    if (!hit) return null
    const draft = item.kind === 'draft' && project.drafts.find((d) => d.id === item.id)
    const file = draft && draft.texProject?.files.find((f) => f.name === draft.cursor?.tex?.name)
    return (
      <ToolbarText
        key={item.kind + ':' + item.id}
        className="nav recent-item"
        data-kind={item.kind}
        title={file ? hit.title + ' · ' + file.name : hit.title}
        aria-label={'打开' + hit.category + ' · ' + hit.title}
        onClick={() => pick(hit)}
      >
        <TabIcon id={hit.tab} />
        <span className="cut">{hit.title}</span>
        {file && <span className="cut count">{file.name}</span>}
      </ToolbarText>
    )
  })
  if (!rows.some(Boolean)) return null
  return (
    <nav aria-label="最近">
      <div className="sectionTitle">最近</div>
      {rows}
    </nav>
  )
}

type Props = { project: Project; hiddenTabs?: Tab[]; go: Go; shortcuts?: boolean; compact?: boolean }

export function NavigationLinks({ project, hiddenTabs, go, shortcuts = false, compact }: Props) {
  const visible = pages.filter(
    ([id]) => (id === 'evidence') === shortcuts && (id === 'home' || !hiddenTabs?.includes(id)),
  )
  if (!visible.length) return null
  const counts: Partial<Record<Tab, number>> = {
    papers: project.papers.length,
    notes: project.notes.length,
    mindmap: project.mindMaps?.length,
    experiments: project.runs.length,
    plots: project.plots?.length,
  }
  const current = project.view === 'matrix' || project.view.startsWith('pdf:') ? 'papers' : project.view
  return (
    <nav aria-label={shortcuts ? '快捷入口' : '研究工作'} className={shortcuts ? 'nav-shortcuts' : undefined}>
      {visible.map(([id, title]) =>
        compact ? (
          <ToolbarIcon
            key={id}
            label={title}
            aria-description={counts[id] ? counts[id] + ' 项' : undefined}
            aria-current={current === id ? 'page' : undefined}
            onClick={() => go(id)}
          >
            <TabIcon id={id} />
          </ToolbarIcon>
        ) : (
          <button
            key={id}
            className="nav"
            aria-label={title}
            aria-description={counts[id] ? counts[id] + ' 项' : undefined}
            aria-current={current === id ? 'page' : undefined}
            onClick={() => go(id)}
          >
            <TabIcon id={id} />
            <span>{title}</span>
            {!!counts[id] && (
              <span className="count" aria-hidden="true">
                {counts[id]}
              </span>
            )}
          </button>
        ),
      )}
    </nav>
  )
}
