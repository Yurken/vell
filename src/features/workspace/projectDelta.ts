import type { Project, Workspace, Paper } from '../../shared/model'

type Fields = Record<string, unknown>
export type ProjectDelta = {
  id: string
  fields: Fields
  remove: string[]
  view?: Fields
  keepVersions?: boolean
}
export type WorkspaceDelta = { updates: ProjectDelta[]; active?: string }
const views = ['scrolls', 'noteViews', 'libraryPage', 'split', 'peek', 'focus', 'splitPercent'] as const
const position = new Set(['page', 'scroll', 'zoom', 'spread'])
const reserved = new Set<string>(['id', ...views])

// Most writes retain exact references. Nested comparison covers general edits
// which intentionally deep-copy a project before mutating arbitrary fields.
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]))
  const present = (v: object) => Object.keys(v).filter((k) => (v as Fields)[k] !== undefined)
  const keys = present(a)
  return (
    keys.length === present(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && same((a as Fields)[k], (b as Fields)[k]))
  )
}

function samePaper(a: Paper, b: Paper) {
  if (a === b) return true
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Paper)[])
  for (const key of keys) if (!position.has(key) && !same(a[key], b[key])) return false
  return true
}
function projectDelta(before: Project, after: Project): ProjectDelta | undefined {
  if (before === after) return
  const update: ProjectDelta = { id: after.id, fields: {}, remove: [] }
  const keys = new Set([...Object.keys(before), ...Object.keys(after)] as (keyof Project)[])
  let dirtyView = views.some((k) => !same(before[k], after[k]))
  for (const key of keys) {
    if (reserved.has(key) || before[key] === after[key]) continue
    if (key === 'papers') {
      if (same(before.papers, after.papers)) continue
      dirtyView = true
      if (
        before.papers.length === after.papers.length &&
        before.papers.every((p, i) => samePaper(p, after.papers[i]))
      )
        continue
    } else if (same(before[key], after[key])) continue
    if (after[key] === undefined) update.remove.push(key)
    else if (
      key === 'drafts' &&
      before.drafts.length === after.drafts.length &&
      after.drafts.every(
        (d, i) => d.id === before.drafts[i].id && same(d.versions, before.drafts[i].versions),
      )
    ) {
      update.keepVersions = true
      update.fields.drafts = after.drafts.map((d) => ({ ...d, versions: undefined }))
    } else update.fields[key] = after[key]
  }
  if (dirtyView) {
    update.view = Object.fromEntries(views.map((key) => [key, after[key]]))
    update.view.positions = after.papers.map(({ id, page, scroll, zoom, spread }) => ({
      id,
      page,
      scroll,
      zoom,
      spread,
    }))
  }
  return dirtyView || update.remove.length || Object.keys(update.fields).length ? update : undefined
}

export function workspaceDelta(before: Workspace, after: Workspace): WorkspaceDelta | undefined {
  const { projects, active, ...settings } = after
  if (before.projects.length !== projects.length || projects.some((p, i) => p.id !== before.projects[i].id))
    return
  if (!same({ ...before, projects: null, active: null }, { ...settings, projects: null, active: null }))
    return
  const updates = projects.flatMap((p, i) => projectDelta(before.projects[i], p) ?? [])
  return { updates, active: active === before.active ? undefined : active }
}
