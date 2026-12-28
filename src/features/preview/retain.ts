import { restorePaper } from '../library/removal'
import { createProject, paperTab, type Workspace } from '../../shared/model'
import { createPaper, currentLocation, navigate, remember } from '../workspace/shared'
import { addExcerpts, type Excerpt } from './excerpts'

export type Position = { page: number; zoom: number }
export type Destination = { id: string; name?: string }
type PaperInfo = { id: string; name: string; size: number }

export function isStarter(w: Workspace) {
  const p = w.projects[0]
  return (
    w.projects.length === 1 &&
    p.name === '我的研究' &&
    p.view === 'home' &&
    !p.question &&
    !p.papers.length &&
    !p.removedPapers?.length &&
    !p.notes.length &&
    !p.messages.length &&
    !p.runs.length &&
    !p.submissions.length &&
    !p.plans?.length &&
    !p.candidates?.length &&
    !p.topics?.length &&
    p.drafts.length === 1 &&
    !p.drafts[0].blocks.some((b) => b.text.trim())
  )
}

export function retainAt(
  workspace: Workspace,
  file: PaperInfo,
  position: Position,
  dest: Destination,
  items: Excerpt[] = [],
) {
  const name = dest.name?.trim()
  const project = dest.id
    ? workspace.projects.find((p) => p.id === dest.id)
    : name
      ? createProject(name)
      : undefined
  if (!project) throw Error('请选择要保留到的项目。')
  if (!dest.id) workspace.projects.unshift(project)
  const before = currentLocation(project)
  let record = restorePaper(project, file.id)
  if (!record) {
    record = createPaper(file.id, file.name, file.size)
    project.papers.unshift(record)
  }
  if (items.length) addExcerpts(project, file.id, items)
  navigate(project, { tab: paperTab(file.id), page: position.page, zoom: position.zoom, scroll: 0 })
  remember(project, before)
  workspace.active = project.id
}
