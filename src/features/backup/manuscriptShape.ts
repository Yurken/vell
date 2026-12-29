import { blockSources, type Attachment, type Project, type Reference } from '../../shared/model'
import { publicAddress } from '../web/address'
import { sameBib, validBib } from '../library/bibMetadata'
import { validImageBlock } from '../writing/figureRules'
import { copyScope } from '../writing/manuscriptCopy'
import { anchor } from './guards'
import { validAttachment } from './inventory'
import { MAX_PDF } from './shared'

export const invalidManuscript = '文件不是独立的文稿副本，请重新导出。'
const pdfId = /^[a-f0-9]{64}$/

// decodeManifest validates the wire types but deliberately permits extensions.
// A single-draft workspace is not necessarily a manuscript export.
function only(fields: string) {
  const names = new Set(fields.split(' '))
  return (row: object) => Object.entries(row).every(([k, v]) => v === undefined || names.has(k))
}
const projectFields = only(
  'id name question papers notes runs submissions drafts draftId sessionId messages view tabs filter scrolls assistantHistory',
)
const draftFields = only('id title blocks versions frozenPapers frozenRuns')
const blockFields = only(
  'id text section source extraSources web figure embedded image runId runIds referenceIds',
)
const pageFields = only('paperId page quote rect textRegion')
const regionFields = only('x y w h')
const imageFields = only('id name kind size')
const refFields = only('id title authors year doi bibKey bib venue accessed url')
const webFields = only('id title authors year doi accessed url quote')
const paperFields = only(
  'id title fileName size page zoom scroll authors year doi tags method dataset result added bibKey bib venue',
)
const runFields = only('id name result created config log')
const frozenFields = only('id name result')
const webId = /^web:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

function check(ok: unknown): asserts ok {
  if (!ok) throw Error(invalidManuscript)
}

function filesFor(p: Project, refs: Map<string, Reference>) {
  const figures = new Map<number, Attachment>()
  const cited = new Set<string>()
  const draft = p.drafts[0]
  for (const [i, block] of draft.blocks.entries()) {
    check(blockFields(block) && typeof block.section === 'boolean')
    if (block.referenceIds !== undefined) {
      const ids = block.referenceIds
      check(Array.isArray(ids) && ids.length && new Set(ids).size === ids.length)
      for (const id of ids) {
        check(typeof id === 'string' && pdfId.test(id) && refs.has(id))
        cited.add(id)
      }
    }
    for (const s of blockSources(block)) {
      check(pageFields(s) && anchor(s) && pdfId.test(s.paperId) && s.quote === '')
      if (s.rect) check(regionFields(s.rect))
      cited.add(s.paperId)
    }
    if (block.web) {
      const w = block.web
      const ref = refs.get(w.id)
      check(
        ref &&
          webId.test(w.id) &&
          webFields(w) &&
          w.quote === '' &&
          w.title === ref.title &&
          w.authors === ref.authors &&
          w.year === ref.year &&
          w.doi === ref.doi &&
          w.url === (ref.url ?? '') &&
          w.accessed === (ref.accessed ?? ''),
      )
    }
    if (block.image || block.figure || block.embedded) {
      const img = block.image
      check(
        img &&
          block.embedded &&
          validImageBlock(block) &&
          imageFields(img) &&
          validAttachment(img) &&
          img.name === 'figure-' + (i + 1) + '.png',
      )
      figures.set(i, img)
    }
  }
  for (const [i, paper] of p.papers.entries()) {
    const ref = refs.get(paper.id)
    check(
      ref &&
        cited.has(paper.id) &&
        paperFields(paper) &&
        Number.isSafeInteger(paper.size) &&
        paper.size > 0 &&
        paper.size <= MAX_PDF &&
        paper.fileName === 'reference-' + (i + 1) + '.pdf' &&
        paper.page === 1 &&
        paper.scroll === 0 &&
        paper.zoom === 100 &&
        paper.method === '' &&
        paper.result === '' &&
        paper.dataset === '' &&
        paper.tags === '' &&
        paper.title === ref.title &&
        paper.authors === ref.authors &&
        paper.year === ref.year &&
        paper.doi === ref.doi &&
        paper.bibKey === ref.bibKey &&
        (paper.bib === undefined || validBib(paper.bib)) &&
        sameBib(ref.bib, paper.bib) &&
        paper.venue === ref.venue,
    )
  }
  return { figures, cited }
}

// The same strict subset is required both before and after copying. In
// particular a top-level kind flag never authorizes an additional file.
export function manuscriptShape(p: Project) {
  check(
    p.drafts.length === 1 &&
      projectFields(p) &&
      !p.assistantHistory &&
      p.question === '' &&
      p.view === 'write' &&
      p.tabs.length === 2 &&
      p.tabs[0] === 'home' &&
      p.tabs[1] === 'write' &&
      p.filter === '' &&
      !Object.keys(p.scrolls).length &&
      !p.notes.length &&
      !p.messages.length &&
      !p.submissions.length,
  )
  const d = p.drafts[0]
  const name = d.title.trim() || '未命名文稿'
  check(
    p.name === name ||
      (p.name.startsWith(name) && /^（副本(?: [1-9]\d*)?）$/u.test(p.name.slice(name.length))),
  )
  check(p.draftId === d.id && draftFields(d) && d.blocks.length && !d.versions.length && d.frozenPapers)
  const refs = new Map(d.frozenPapers.map((ref) => [ref.id, ref]))
  check(refs.size === d.frozenPapers.length)
  for (const ref of refs.values()) {
    check(
      refFields(ref) &&
        (ref.bib === undefined || validBib(ref.bib)) &&
        (webId.test(ref.id) || pdfId.test(ref.id)) &&
        (!ref.url || publicAddress(ref.url) === ref.url),
    )
  }
  const { cited, figures } = filesFor(p, refs)
  const scope = copyScope(p, d)
  check(
    scope.refs.length === refs.size &&
      scope.refs.every((ref) => refs.has(ref.id)) &&
      scope.pdfs.length === p.papers.length,
  )
  const results = d.frozenRuns ?? []
  check(!scope.missingRuns && scope.runs.length === p.runs.length && results.length === p.runs.length)
  for (const [i, r] of p.runs.entries()) {
    const frozen = results[i]
    check(
      runFields(r) &&
        frozenFields(frozen) &&
        Number.isFinite(r.created) &&
        r.config === '' &&
        r.log === '' &&
        r.id === scope.runs[i].id &&
        r.id === frozen.id &&
        r.name === frozen.name &&
        r.result === frozen.result,
    )
  }
  return { scope, cited, figures }
}
