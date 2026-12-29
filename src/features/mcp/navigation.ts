import { paperTab, type Project, type Tab, type Workspace } from '../../shared/model'
import { currentLocation, navigate, remember, type Location } from '../workspace/shared'
import { tabs } from '../workspace/find'
import { type Args, positive, string, tool } from './access'

export const openView = tool(
  'open',
  '在 Vell 打开指定项目和科研模块。home 可用 id 在项目概览中定位研究计划。notes、write、submission、plots、mindmap 可用 id 定位记录。pdf 需要 paperId，可选 page。',
  {
    projectId: string,
    view: { type: 'string', enum: [...tabs, 'pdf'] },
    paperId: string,
    page: positive,
    id: string,
  },
  ['projectId', 'view'],
)

export function open(data: Workspace, p: Project, args: Args, taskId?: string) {
  if (
    data.projects.some((project) =>
      project.messages.some((m) => m.busy && (!taskId || project !== p || m.id !== taskId)),
    )
  )
    throw Error('请等待当前助手任务完成后再切换')
  const loc: Location = { tab: args.view as Tab }
  if (args.view === 'pdf') {
    const paper = p.papers.find((f) => f.id === args.paperId)
    if (!paper) throw Error('项目中没有该原文')
    loc.tab = paperTab(paper.id)
    loc.page = Number(args.page ?? paper.page)
  }
  if (typeof args.id === 'string') {
    const id = args.id
    if (args.view === 'write' && p.drafts.some((d) => d.id === id)) loc.draftId = id
    else if (args.view === 'plots' && p.plots?.some((item) => item.id === id)) loc.plotId = id
    else if (args.view === 'mindmap' && p.mindMaps?.some((item) => item.id === id)) loc.mindMapId = id
    else if (args.view === 'notes' && p.notes.some((n) => n.id === id)) {
      loc.noteId = id
      loc.noteFilter = ''
    } else if (args.view === 'home' && p.plans?.some((n) => n.id === id)) loc.planId = id
    else if (args.view === 'submission' && p.submissions.some((n) => n.id === id))
      loc.review = { submissionId: id }
    else throw Error('模块或记录标识不匹配')
  }
  const from = currentLocation(p)
  if (!navigate(p, loc)) throw Error('无法打开该记录')
  remember(p, from)
  data.active = p.id
  return { projectId: p.id, view: p.view }
}
