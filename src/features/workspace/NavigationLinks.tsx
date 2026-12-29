import {
  Columns2,
  FilePenLine,
  FileText,
  FlaskConical,
  LayoutGrid,
  Library,
  ListTodo,
  Network,
  NotebookPen,
  Send,
  Wrench,
} from 'lucide-react'
import type { Go, Project, Tab } from '../../shared/model'
import { pages } from '../preferences/navigation'

const icons = {
  home: LayoutGrid,
  plan: ListTodo,
  evidence: Network,
  tools: Wrench,
  papers: Library,
  notes: NotebookPen,
  write: FilePenLine,
  experiments: FlaskConical,
  submission: Send,
  matrix: Columns2,
}

export function TabIcon({ id }: { id: Tab }) {
  const Icon = icons[id as keyof typeof icons] ?? FileText
  return <Icon className={id.startsWith('pdf:') ? 'red' : id === 'write' ? 'blue' : ''} />
}

type Props = { project: Project; hiddenTabs?: Tab[]; go: Go; shortcuts?: boolean }

export function NavigationLinks({ project, hiddenTabs, go, shortcuts = false }: Props) {
  const visible = pages.filter(
    ([id]) =>
      (id === 'evidence' || id === 'tools') === shortcuts && (id === 'home' || !hiddenTabs?.includes(id)),
  )
  if (!visible.length) return null
  const counts: Partial<Record<Tab, number>> = {
    papers: project.papers.length,
    notes: project.notes.length,
    experiments: project.runs.length,
  }
  const current = project.view.startsWith('pdf:') ? 'papers' : project.view
  return (
    <nav aria-label={shortcuts ? '快捷入口' : '研究工作'} className={shortcuts ? 'nav-shortcuts' : undefined}>
      {visible.map(([id, title]) => (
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
      ))}
    </nav>
  )
}
