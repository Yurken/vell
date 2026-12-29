import { createProject, type Workspace, type WebExcerpt, type Source } from '../../shared/model'
import { restorePaper } from '../library/removal'
import { foldedName, projectNames } from './projectNames'
import { createPaper, currentLocation, navigate, remember, newNote } from './shared'

export type CaptureItem = { text: string; source?: Source; web?: WebExcerpt }
export type CaptureChoice = { id: string; label: string; name: string }
type ImageInfo = { id: string; name: string; size: number }

export function captureIssue(workspace: Workspace, origin: string, dest: CaptureChoice, blocked: boolean) {
  if (origin !== workspace.active) return '当前项目已切换，请重新选择。'
  if (dest.id !== origin && blocked) return '当前任务完成后才能切换项目。'
  if (dest.id) {
    if (!dest.label || projectNames(workspace.projects).get(dest.id) !== dest.label)
      return '目标项目已变化，请重新选择。'
  } else {
    if (!dest.name.trim()) return '请输入新项目名称。'
    if (dest.name.trim().length > 90) return '项目名称不能超过 90 字。'
    if (workspace.projects.some((p) => foldedName(p.name) === foldedName(dest.name)))
      return '已有同名项目，请选择已有项目或换一个名称。'
  }
  return ''
}

// Allocate IDs once. A concurrent edit may require replaying this exact
// addition on the latest workspace after the first durable save.
export function captureChange(
  base: Workspace,
  origin: string,
  dest: CaptureChoice,
  blocked: boolean,
  items: CaptureItem[],
  image?: ImageInfo,
) {
  const issue = captureIssue(base, origin, dest, blocked)
  if (issue) throw Error(issue)
  if (!items.length || items.some((item) => !item.text.trim())) throw Error('请填写摘录内容。')
  if (image && (items.length !== 1 || items[0].source || items[0].web)) throw Error('请单独保存截图。')
  const current = base.projects.find((p) => p.id === origin)
  if (
    items.some(
      (item) =>
        item.source && (dest.id !== origin || !current?.papers.some((p) => p.id === item.source?.paperId)),
    )
  )
    throw Error('请在原项目中恢复文献后重试。')
  const project = dest.id ? undefined : createProject(dest.name.trim())
  const target = project?.id ?? dest.id
  const paper = image && createPaper(image.id, image.name, image.size)
  const notes = items.map(({ text, source, web }) => {
    const anchor = paper
      ? { paperId: paper.id, page: 1, quote: '', rect: { x: 0, y: 0, w: 1, h: 1 } }
      : source
    const note = newNote(text.trim(), anchor)
    if (web) note.web = web
    return note
  })
  return (w: Workspace): Workspace => {
    const index = w.projects.findIndex((p) => p.id === target)
    // Never revive a deleted project or undo a newer project switch.
    if (index < 0 && !project) return w
    const original = w.projects[index] ?? project!
    const p = { ...original, notes: [...notes, ...original.notes] }
    if (paper) {
      p.papers = original.papers.slice()
      if (original.removedPapers?.some((row) => row.paper.id === paper.id)) {
        p.topics = structuredClone(original.topics)
        p.comparisonIds = original.comparisonIds?.slice()
      }
      if (!restorePaper(p, paper.id)) p.papers.unshift(paper)
    }
    const from = currentLocation(original)
    const follow = w.active === origin
    if (follow) {
      navigate(p, { tab: 'notes', noteId: notes[0].id, noteFilter: '', offset: 0 })
      remember(p, from)
    }
    const projects = w.projects.slice()
    if (index < 0) projects.unshift(p)
    else projects[index] = p
    return { ...w, projects, active: follow ? p.id : w.active }
  }
}
