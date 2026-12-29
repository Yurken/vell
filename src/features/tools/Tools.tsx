import { ToolbarIcon } from '../../shared/ToolbarButton'
import {
  PenTool,
  Clipboard,
  FileSearch,
  Archive,
  BookOpen,
  Search,
  Presentation,
  FileCheck2,
  Languages,
  NotebookPen,
  GitBranch,
  Library,
  ScrollText,
  FolderDown,
  ListChecks,
} from 'lucide-react'
import {
  type Project,
  type EditProject,
  type Source,
  type WebExcerpt,
  type Prepare,
  type Go,
  type Tab,
} from '../../shared/model'
import type { RunInput } from '../experiments/shared'
import type { CheckControls } from '../workspace/useCheckTrail'
import type { Hit } from '../workspace/shared'
import './tools.css'

import { toolLabel, unavailable, type ToolId, type ToolMode } from './catalog'
export type ToolProps = {
  checks: CheckControls
  project: Project
  edit: EditProject
  go: Go
  prepare: Prepare
  record: (run: RunInput) => void
  pick: (hit: Hit) => void
  notify: (s: string) => void
  newNote: (text: string, source?: Source, web?: WebExcerpt) => void
}
const icons = {
  discover: Search,
  github: GitBranch,
  venue: Library,
  patent: ScrollText,
  translation: Languages,
  markdown: NotebookPen,
  plots: PenTool,
  check: FileCheck2,
  slides: Presentation,
  capture: Clipboard,
  temporary: FileSearch,
  global: BookOpen,
  package: FolderDown,
  verify: ListChecks,
  backup: Archive,
}
export function ToolIcon({ id }: { id: ToolId }) {
  const Icon = icons[id]
  return <Icon />
}

export type ToolAccess = { launch: (id: ToolId) => void; blocked: boolean }

function toolsForView(view: Tab): Array<ToolId & ToolMode> {
  if (view.startsWith('pdf:')) return ['translation']
  if (view === 'write') return ['check', 'slides']
  if (view === 'submission') return ['venue']
  return []
}

export function PageTools({ view, launch, blocked }: ToolAccess & { view: Tab }) {
  return toolsForView(view).map((id) => (
    <ToolbarIcon
      key={id}
      label={toolLabel(id)!}
      disabled={unavailable(id, blocked)}
      onClick={() => launch(id)}
    >
      <ToolIcon id={id} />
    </ToolbarIcon>
  ))
}
