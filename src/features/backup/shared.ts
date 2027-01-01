import { freshConversation, uid, type Project, type Workspace } from '../../shared/model'
import { parseWorkspace } from '../workspace/parse'
import { tabs } from '../workspace/shared'
import { collectFiles, type FileEntry } from './inventory'
export { inventory, type FileEntry } from './inventory'
import { validExtensions } from './validation'

export const INVALID = '备份数据不完整或校验失败，请选择其他备份。'
export const MAX_MANIFEST = 64 * 1024 * 1024
export const MAX_PDF = 128 * 1024 * 1024
export type Archive = {
  kind?: 'manuscript'
  version: 1 | 2
  created: number
  active: string
  projects: Project[]
  files: FileEntry[]
}

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error(INVALID)
}
function strings(obj: object, fields: string) {
  check(obj && fields.split(' ').every((key) => typeof (obj as Record<string, unknown>)[key] === 'string'))
}
function ids(items: { id: string }[]) {
  check(Array.isArray(items))
  const ids = new Set<string>()
  for (const item of items) {
    check(item && typeof item.id === 'string' && item.id.length > 0 && !ids.has(item.id))
    ids.add(item.id)
  }
  return ids
}
function validateProject(project: Project) {
  check(validExtensions(project))
  strings(project, 'name question view filter draftId sessionId')
  const papers = ids(project.papers)
  const validTab = (tab: string) =>
    typeof tab === 'string' &&
    (tabs.some((t) => t === tab) || (tab.startsWith('pdf:') && papers.has(tab.slice(4))))
  check(validTab(project.view) && project.tabs.includes(project.view) && project.tabs.every(validTab))
  check(project.scrolls && typeof project.scrolls === 'object')
  const allPapers = [...project.papers, ...(project.removedPapers ?? []).map((item) => item.paper)]
  ids(allPapers)
  for (const paper of allPapers) {
    strings(paper, 'title fileName authors year doi tags method dataset result')
    check(
      /^[a-f0-9]{64}$/.test(paper.id) &&
        Number.isSafeInteger(paper.size) &&
        paper.size >= 1 &&
        paper.size <= MAX_PDF,
    )
    check([paper.page, paper.zoom, paper.scroll, paper.added].every(Number.isFinite))
  }
  const notes = [...project.notes, ...(project.deletedNotes ?? []).map((n) => n.note)]
  ids(notes)
  for (const n of notes) if (n.versions) ids(n.versions)
  ids(project.runs)
  if (project.assistantMemories) ids(project.assistantMemories)
  const snapshots = ids(project.codeSnapshots ?? [])
  for (const r of project.runs) if (r.codeSnapshotId !== undefined) check(snapshots.has(r.codeSnapshotId))
  ids(project.messages)
  ids(project.submissions)
  if (project.candidates) {
    ids(project.candidates)
    for (const c of project.candidates) strings(c, 'title authors year doi tags abstract')
  }
  for (const note of project.notes) strings(note, 'text')
  for (const run of project.runs) strings(run, 'name config log result')
  for (const m of project.messages) {
    strings(m, 'question answer')
    if (m.proposal) strings(m.proposal, 'text id status target baseline draftId')
  }
  const drafts = ids(project.drafts)
  for (const d of project.drafts) {
    strings(d, 'title')
    check(d.blocks?.length > 0)
    ids(d.blocks)
    for (const block of d.blocks) strings(block, 'text')
    ids(d.versions)
  }
  for (const sub of project.submissions) {
    strings(sub, 'venue deadline status draftId')
    check(drafts.has(sub.draftId))
    if (sub.submittedPdf) {
      const f = sub.submittedPdf
      check(
        sub.snapshot &&
          /^[a-f0-9]{64}$/.test(f.id) &&
          Number.isSafeInteger(f.size) &&
          f.size > 0 &&
          f.size <= MAX_PDF,
      )
    }
    ids(sub.comments)
    for (const c of sub.comments) strings(c, 'text reply')
  }
  const versions = [
    ...project.drafts.flatMap((d) => d.versions),
    ...project.submissions.map((s) => s.snapshot),
  ]
  for (const v of versions) {
    if (!v) continue
    strings(v, 'id title')
    ids(v.blocks)
    for (const b of v.blocks) strings(b, 'text')
  }
}

// Do not interpret keys in unknown extension data as Vell anchors.
function safeFields(key: string, value: unknown) {
  check(!['__proto__', 'constructor', 'prototype'].includes(key))
  return value
}

export function decodeManifest(raw: string): Archive {
  try {
    const archive = JSON.parse(raw, safeFields) as Archive
    check((archive.version === 1 || archive.version === 2) && Number.isFinite(archive.created))
    check(ids(archive.projects).has(archive.active))
    const workspace = parseWorkspace(
      JSON.stringify({ schema: 1, active: archive.active, projects: archive.projects }),
    )
    for (const p of workspace.projects) validateProject(p)
    const { version, files: expected } = collectFiles(workspace.projects)
    check(archive.version === version)
    check(Array.isArray(archive.files) && archive.files.length === expected.length)
    check(
      expected.every(
        (e, i) =>
          archive.files[i].id === e.id &&
          archive.files[i].size === e.size &&
          archive.files[i].kind === e.kind,
      ),
    )
    return { ...archive, projects: workspace.projects }
  } catch {
    throw new Error(INVALID)
  }
}

export function manifest(
  { active, projects }: Pick<Workspace, 'active' | 'projects'>,
  kind?: Archive['kind'],
) {
  // Model settings, service addresses, local credentials and unrelated PDF blobs stay on this device.
  const raw = JSON.stringify({
    ...collectFiles(projects),
    kind,
    created: Date.now(),
    active,
    projects,
  })
  if (new TextEncoder().encode(raw).length > MAX_MANIFEST) throw new Error('项目清单超过 64 MiB。')
  decodeManifest(raw)
  return raw
}

export function copies(
  base: Workspace,
  source: Pick<Archive, 'projects' | 'active'>,
  draftNote = '从备份恢复的草稿，尚未发送。',
) {
  const taken = new Set(base.projects.map((p) => p.name))
  let active = ''
  const projects = source.projects.map((p) => {
    const id = uid()
    if (p.id === source.active) active = id
    let name = p.name
    for (let n = 1; taken.has(name); n++) name = p.name + (n === 1 ? '（副本）' : '（副本 ' + n + '）')
    taken.add(name)
    const messages: Project['messages'] = p.messages.map((m) => ({ ...m, excludeFromHistory: true }))
    // The destination may use another model provider. Keep even an unsent draft out of the composer.
    for (const question of [p.assistantPaused, p.assistantDraft]) {
      if (!question?.trim()) continue
      messages.push({
        id: uid(),
        sessionId: p.sessionId,
        unsent: true,
        excludeFromHistory: true,
        question,
        answer: '',
        error: draftNote,
      })
    }
    return {
      ...p,
      id,
      name,
      ...freshConversation(p),
      messages,
      assistantHistory: undefined,
      assistantDraft: undefined,
      assistantPaused: undefined,
      assistantDraftOnly: undefined,
    }
  })
  return { projects, active }
}
