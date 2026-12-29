import { ToolbarIcon } from '../../shared/ToolbarButton'
import { Fragment } from 'react'
import {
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
  Link2,
  FolderDown,
  ListChecks,
} from 'lucide-react'
import { Title } from '../../shared/ui'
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

import { toolGroups, toolLabel, unavailable, type ToolId, type ToolMode } from './catalog'
export type ToolProps = {
  checks: CheckControls
  project: Project
  edit: EditProject
  go: Go
  prepare: Prepare
  record: (run: RunInput) => void
  pick: (hit: Hit) => void
  notify: (s: string) => void
  discover: (query: string) => void

  newNote: (text: string, source?: Source, web?: WebExcerpt) => void
}
const icons = {
  discover: Search,
  github: GitBranch,
  venue: Library,
  patent: ScrollText,
  links: Link2,
  translation: Languages,
  markdown: NotebookPen,
  check: FileCheck2,
  slides: Presentation,
  capture: Clipboard,
  temporary: FileSearch,
  global: BookOpen,
  package: FolderDown,
  verify: ListChecks,
  backup: Archive,
}
export type ToolAccess = { launch: (id: ToolId) => void; blocked: boolean }

function toolsForView(view: Tab): Array<ToolId & ToolMode> {
  if (view.startsWith('pdf:')) return ['translation']
  if (view === 'write') return ['check', 'slides']
  if (view === 'submission') return ['venue']
  return []
}

export function PageTools({ view, launch, blocked }: ToolAccess & { view: Tab }) {
  return toolsForView(view).map((id) => {
    const Icon = icons[id]
    return (
      <ToolbarIcon
        key={id}
        label={toolLabel(id)!}
        disabled={unavailable(id, blocked)}
        onClick={() => launch(id)}
      >
        <Icon />
      </ToolbarIcon>
    )
  })
}

export function Tools({ launch, blocked }: ToolAccess) {
  return (
    <div className="page utilities">
      <Title>工具</Title>
      <div className="tool-list">
        {toolGroups.map((group) => (
          <Fragment key={group.label}>
            <h2>{group.label}</h2>
            {group.entries.map(([id, label]) => {
              const Icon = icons[id]
              return (
                <button
                  key={id}
                  className="list-row"
                  disabled={unavailable(id, blocked)}
                  onClick={() => launch(id)}
                >
                  <Icon />
                  {label}
                </button>
              )
            })}
          </Fragment>
        ))}
      </div>
    </div>
  )
}
