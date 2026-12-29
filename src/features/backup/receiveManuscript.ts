import type { Project, Workspace } from '../../shared/model'
import { foldedName } from '../workspace/projectNames'
import { currentLocation, navigate, remember } from '../workspace/shared'
import { manuscriptCopy } from '../writing/manuscriptCopy'
import { inventory } from './inventory'
import { invalidManuscript, manuscriptShape } from './manuscriptShape'

const conflict = '项目中已有相同标识的文稿或实验，请重新选择文件。'

export function receivedManuscript(projects: Project[]): Project | undefined {
  try {
    if (projects.length !== 1) return
    const { scope, figures } = manuscriptShape(projects[0])
    const copy = manuscriptCopy(
      scope,
      {
        pdfs: new Set(scope.pdfs.map((f) => f.id)),
        runs: new Set(scope.runs.map((r) => r.id)),
      },
      figures,
    )
    // The storage transaction still sees the source archive's inventory.
    // Do not let it install an unreferenced PDF or other hidden attachment.
    const files = inventory(projects)
    const rebuilt = inventory([copy])
    if (
      files.length !== rebuilt.length ||
      files.some(
        ({ id, size, kind }, i) =>
          id !== rebuilt[i].id || size !== rebuilt[i].size || kind !== rebuilt[i].kind,
      )
    )
      return
    return copy
  } catch {
    return undefined
  }
}

function titleFor(target: Project, title: string) {
  const name = title.trim() || '未命名文稿'
  const taken = new Set(target.drafts.map((d) => foldedName(d.title || '未命名文稿')))
  let result = name
  for (let i = 1; taken.has(foldedName(result)); i++)
    result = name + (i === 1 ? '（副本）' : '（副本 ' + i + '）')
  return result
}

type Plan = {
  draftTitle: string
  addedPdfs: number
  sharedPdfs: number
  missingPdfs: number
  results: number
  error?: string
}

function conflicts(target: Project, manuscript: Project) {
  const draft = manuscript.drafts[0]
  const blocks = new Set(draft.blocks.map((b) => b.id))
  const web = new Set(draft.blocks.flatMap((b) => (b.web ? [b.web.id] : [])))
  const runs = new Set(manuscript.runs.map((r) => r.id))
  if (target.runs.some((r) => runs.has(r.id))) return true
  // An old citation to a deleted result must not silently bind to the new one.
  return target.drafts.some(
    (d) =>
      d.id === draft.id ||
      d.frozenRuns?.some((r) => runs.has(r.id)) ||
      d.blocks.some(
        (b) =>
          blocks.has(b.id) ||
          (b.web && web.has(b.web.id)) ||
          (b.runId && runs.has(b.runId)) ||
          b.runIds?.some((id) => runs.has(id)),
      ),
  )
}

export function receivePlan(target: Project, manuscript: Project): Plan {
  const plan: Plan = { draftTitle: '', addedPdfs: 0, sharedPdfs: 0, missingPdfs: 0, results: 0 }
  try {
    const { cited, scope } = manuscriptShape(manuscript)
    const draft = scope.draft
    plan.draftTitle = titleFor(target, draft.title)
    plan.results = manuscript.runs.length
    const active = new Set(target.papers.map((f) => f.id))
    const removed = new Set(target.removedPapers?.map((r) => r.paper.id))
    const offered = new Set(manuscript.papers.map((f) => f.id))
    for (const id of cited) {
      if (active.has(id)) plan.sharedPdfs++
      else if (offered.has(id) && !removed.has(id)) plan.addedPdfs++
      else plan.missingPdfs++
    }
    if (conflicts(target, manuscript)) return { ...plan, error: conflict }
    const files = inventory([target, manuscript])
    if (files.some((f) => f.kind === 'png' && cited.has(f.id)))
      return { ...plan, error: '文献与插图的文件标识冲突。' }
    return plan
  } catch (error) {
    return {
      ...plan,
      error:
        error instanceof Error && error.message === invalidManuscript
          ? invalidManuscript
          : '文稿中的原件与项目记录不一致。',
    }
  }
}

export function addManuscript(workspace: Workspace, targetId: string, manuscript: Project): Workspace {
  const matches = workspace.projects.filter((p) => p.id === targetId)
  if (matches.length !== 1) throw Error('目标项目已变化，请重新选择。')
  const target = matches[0]
  const plan = receivePlan(target, manuscript)
  if (plan.error) throw Error(plan.error)
  const used = new Set([
    ...target.papers.map((f) => f.id),
    ...(target.removedPapers ?? []).map((r) => r.paper.id),
  ])
  const draft = structuredClone(manuscript.drafts[0])
  draft.title = plan.draftTitle
  const project: Project = {
    ...target,
    drafts: [...target.drafts, draft],
    papers: [...target.papers, ...structuredClone(manuscript.papers.filter((f) => !used.has(f.id)))],
    runs: [...target.runs, ...structuredClone(manuscript.runs)],
  }
  remember(project, { ...currentLocation(target), draftId: target.draftId })
  navigate(project, { tab: 'write', draftId: draft.id, offset: 0 })
  return {
    ...workspace,
    active: target.id,
    projects: workspace.projects.map((p) => (p === target ? project : p)),
  }
}
