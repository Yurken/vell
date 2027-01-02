import { paperTab, type Project, type Tab, type Workspace } from '../../shared/model'
import { currentLocation, navigate, remember, type Location } from '../workspace/shared'
import { tabs } from '../workspace/find'
import { noteTitle } from '../notes/markdown'
import { notePdfSource } from '../notes/pdfSource'
import { hasTexFile, mainFile, texCursor } from '../writing/texPosition'
import { referenceIndexForTex } from '../writing/texReferences'
import { type Args, positive, string, tool } from './access'

export const openView = tool(
  'open',
  '在 Vell 打开指定项目和科研模块。home 可用 id 定位研究计划。notes、write、submission、plots、mindmap 可用 id 定位记录。write 恢复上次编辑位置，或用文稿 id 和 fileName 打开 LaTeX 文件。定位引用时加 citationKey 和文件内序号 occurrence（从 1 开始），可用 paperId 核对原文。位置来自 vell_export_draft 的 citation_uses。pdf 需要 paperId，可选 page。定位笔记的 PDF 摘录时，传 view=pdf、paperId、page 和 noteId，经确认打开笔记所引原文。定位前提时另传 premiseNumber（从 1 开始），page 填前提所在页。',
  {
    projectId: string,
    view: { type: 'string', enum: [...tabs, 'pdf'] },
    paperId: string,
    page: positive,
    noteId: string,
    premiseNumber: positive,
    id: string,
    fileName: { ...string, maxLength: 255 },
    citationKey: { ...string, maxLength: 255 },
    occurrence: positive,
  },
  ['projectId', 'view'],
)

export function targetNoteSource(p: Project, args: Args) {
  if (args.noteId === undefined) {
    if (args.premiseNumber !== undefined) throw Error('定位前提时请提供笔记编号。')
    return
  }
  if (args.view !== 'pdf' || typeof args.noteId !== 'string' || args.id !== undefined)
    throw Error('仅定位 PDF 摘录时使用 noteId，请同时指定文献和页码。')
  const target = notePdfSource(p, args.noteId, args.premiseNumber as number | undefined)
  if (!target || target.source.paperId !== args.paperId || target.source.page !== args.page)
    throw Error('笔记的原文与指定文献或页码不匹配，请重新核对。')
  const { note, paper, source } = target
  const fields: [string, string][] = [
    ['笔记', noteTitle(note)],
    ['文献', paper.title],
    ['页码', String(source.page)],
    ['摘录', source.quote],
  ]
  if (args.premiseNumber) fields.push(['前提序号', String(args.premiseNumber)])
  return {
    source,
    review: { fields, description: '打开这条笔记在 PDF 中引用的原文。' },
    stamp: JSON.stringify([source, noteTitle(note), paper.title]),
  }
}

export function targetTexFile(p: Project, args: Args) {
  if (args.occurrence !== undefined && args.citationKey === undefined) throw Error('请指定引用键。')
  if (args.citationKey !== undefined && args.fileName === undefined) throw Error('请指定引用所在的文件。')
  if (args.view === 'write' && args.paperId !== undefined && args.citationKey === undefined)
    throw Error('核对原文时请指定引用键。')
  if (args.fileName === undefined) return
  const draft = args.view === 'write' && p.drafts.find((d) => d.id === args.id)
  if (!draft) throw Error('请指定写作模块和对应文稿。')
  if (typeof args.fileName !== 'string' || !hasTexFile(draft, args.fileName))
    throw Error('文稿中没有这个文件。')
  const name = args.fileName
  if (args.citationKey === undefined) return { draft, name }
  const entry = referenceIndexForTex(p, draft).entries.find((r) => r.key === args.citationKey)
  const occurrence = args.occurrence ?? 1
  const use = entry?.uses.find((u) => u.file === name && u.occurrence === occurrence)
  if (!entry || entry.duplicate || entry.generated || entry.missing || !use)
    throw Error('找不到唯一的 LaTeX 引用，请重新查看书目和位置。')
  if (args.paperId !== undefined && entry.paperId !== args.paperId)
    throw Error('引用与指定原文不匹配，请重新核对。')
  return { draft, name, citation: { ...use, key: entry.key, paperId: entry.paperId } }
}

export function open(data: Workspace, p: Project, args: Args, taskId?: string) {
  if (
    data.projects.some((project) =>
      project.messages.some((m) => m.busy && (!taskId || project !== p || m.id !== taskId)),
    )
  )
    throw Error('请等待当前助手任务完成后再切换')
  const loc: Location = { tab: args.view as Tab }
  const note = targetNoteSource(p, args)
  const file = targetTexFile(p, args)
  if (file) {
    const { draft, name, citation } = file
    if (citation) {
      const { offset, length } = citation
      loc.cursor = texCursor(draft, { name, offset, end: offset + length })
    } else
      loc.cursor = draft.cursor?.tex?.name === name ? draft.cursor : texCursor(draft, { name, offset: 0 })
    if (draft.cursor?.tex?.name !== name) loc.offset = 0
  }
  if (args.view === 'pdf') {
    const paper = p.papers.find((f) => f.id === args.paperId)
    if (!paper) throw Error('项目中没有该原文')
    loc.tab = paperTab(paper.id)
    if (note) {
      loc.focus = note.source
      if (loc.tab !== p.view) loc.returnTo = p.view
    } else if (args.page !== undefined) loc.page = Number(args.page)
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
  const active = p.view === 'write' && p.drafts.find((d) => d.id === p.draftId)
  const fileName =
    active &&
    (active.texProject?.files.find((f) => f.name === active.cursor?.tex?.name)?.name ?? mainFile(active))
  return {
    projectId: p.id,
    view: p.view,
    ...(note && { noteId: args.noteId, paperId: note.source.paperId, page: note.source.page }),
    ...(args.premiseNumber !== undefined && { premiseNumber: args.premiseNumber }),
    ...(fileName && { fileName }),
    ...(file?.citation && { citationKey: file.citation.key, occurrence: file.citation.occurrence }),
  }
}
