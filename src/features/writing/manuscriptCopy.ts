import {
  blockSources,
  createProject,
  currentDraft,
  newBlock,
  uid,
  type Attachment,
  type Block,
  type Draft,
  type Project,
  type Reference,
  type Source,
  type WebExcerpt,
} from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { hasResult } from '../experiments/comparisonData'
import { publicAddress } from '../web/address'
import { copyBib } from '../library/bibMetadata'
import { references } from './shared'
import { runIds } from './versionEvidence'

export function copyScope(project: Project, draft: Draft) {
  const refs = references(project, draft)
  const files = new Map(project.papers.map(({ id, size }) => [id, size]))
  const byId = new Map(refs.map((ref) => [ref.id, ref]))
  const pdfIds = new Set(
    draft.blocks.flatMap((b) => [...blockSources(b).map((s) => s.paperId), ...(b.referenceIds ?? [])]),
  )
  const pdfs = [...pdfIds].flatMap((id) => {
    const size = files.get(id),
      ref = byId.get(id)
    return ref && size ? [{ id, title: ref.title, size }] : []
  })
  const pinned = new Map(draft.frozenRuns?.map((r) => [r.id, r]))
  const live = new Map(project.runs.map((r) => [r.id, r]))
  const used = new Set(draft.blocks.flatMap(runIds))
  const runs = [...used].flatMap((id) => {
    const run = pinned.get(id) ?? live.get(id)
    return run && hasResult(run) ? [{ id, name: run.name, result: run.result }] : []
  })
  return {
    draft,
    refs,
    pdfs,
    runs,
    missingPdfs: pdfIds.size - pdfs.length,
    missingRuns: used.size - runs.length,
    figures: draft.blocks.filter((b) => b.figure).length,
  }
}

export type CopyScope = ReturnType<typeof copyScope>
export type CopySelection = { pdfs: ReadonlySet<string>; runs: ReadonlySet<string> }

// A source quote is an excerpt that need not appear in the manuscript itself.
// Preserve page navigation and normalized coordinates without copying that text.
function location({ paperId, page, rect, textRegion }: Source): Source {
  const source: Source = { paperId, page, quote: '' }
  if (rect) source.rect = { x: rect.x, y: rect.y, w: rect.w, h: rect.h }
  if (textRegion) source.textRegion = true
  return source
}

function citation(ref: Reference, id: string): Reference {
  const { title, authors, year, doi, venue, bibKey, accessed, url } = ref
  return {
    id,
    title,
    authors,
    year,
    doi,
    venue,
    bibKey,
    bib: copyBib(ref.bib),
    accessed,
    url: url ? publicAddress(url) : undefined,
  }
}

function webLink(ref: Reference): WebExcerpt {
  const { id, title, authors, year, doi, accessed, url } = ref
  return { id, title, authors, year, doi, accessed: accessed ?? '', url: url ?? '', quote: '' }
}

function attachResults(b: Block, target: Block, ids: ReadonlyMap<string, string>) {
  const related = runIds(b).flatMap((id) => ids.get(id) ?? [])
  if (!related.length) return
  if (b.runId && ids.has(b.runId)) target.runId = related.shift()
  if (related.length) target.runIds = related
}

// Start with an empty project. Never serialize a Draft or a Project and then
// subtract private fields: edits, version history and pinned data evolve independently.
export function manuscriptCopy(
  scope: CopyScope,
  selection: CopySelection,
  figures: ReadonlyMap<number, Attachment>,
) {
  const { draft, refs, pdfs, runs } = scope
  const copy = createProject(draft.title.trim() || '未命名文稿')
  copy.view = 'write'
  copy.tabs.push('write')
  const out = currentDraft(copy)
  out.title = draft.title
  if (draft.tex) out.tex = { head: draft.tex.head, tail: draft.tex.tail }
  if (draft.texProject)
    out.texProject = {
      main: draft.texProject.main,
      files: draft.texProject.files.map(({ name, text }) => ({ name, text })),
    }
  const webIds = new Set(draft.blocks.flatMap((b) => (b.web ? [b.web.id] : [])))
  const bibliography = new Map(
    refs.map((ref) => [ref.id, citation(ref, webIds.has(ref.id) ? 'web:' + uid() : ref.id)]),
  )
  out.frozenPapers = [...bibliography.values()]

  for (const { id, size } of pdfs) {
    if (!selection.pdfs.has(id)) continue
    const { title, authors, year, doi, venue, bibKey } = bibliography.get(id)!
    copy.papers.push({
      ...createPaper(id, 'reference-' + (copy.papers.length + 1) + '.pdf', size),
      title,
      authors,
      year,
      doi,
      venue,
      bibKey,
      bib: copyBib(bibliography.get(id)!.bib),
    })
  }
  const linked = new Map<string, string>()
  for (const run of runs) {
    if (!selection.runs.has(run.id)) continue
    const id = uid()
    linked.set(run.id, id)
    copy.runs.push({ id, name: run.name, result: run.result, log: '', config: '', created: Date.now() })
  }
  if (linked.size) out.frozenRuns = copy.runs.map(({ id, name, result }) => ({ id, name, result }))
  out.blocks = draft.blocks.map((b, i) => {
    const item = newBlock(b.text, !!b.section)
    if (b.tex) item.tex = { before: b.tex.before, after: b.tex.after }
    if (b.source) item.source = location(b.source)
    if (b.extraSources?.length) item.extraSources = b.extraSources.map(location)
    if (b.referenceIds?.length) {
      if (b.referenceIds.some((id) => !bibliography.has(id) || !/^[a-f0-9]{64}$/.test(id)))
        throw Error('第 ' + (i + 1) + ' 段的引用书目缺失。')
      item.referenceIds = [...new Set(b.referenceIds)]
    }
    if (b.web) item.web = webLink(bibliography.get(b.web.id)!)
    if (b.figure || b.image) {
      const image = figures.get(i)
      if (!image || image.kind !== 'png') throw Error('第 ' + (i + 1) + ' 段插图缺失。')
      item.figure = true
      item.embedded = true
      item.image = { id: image.id, size: image.size, kind: 'png', name: 'figure-' + (i + 1) + '.png' }
    }
    attachResults(b, item, linked)
    return item
  })
  return copy
}
