import type { Candidate, Screening } from '../library/types'
import { copyBib } from '../library/bibMetadata'
import type { Paper, Project, Run, Source, WebExcerpt } from '../../shared/model'
import type { PackageScope } from './packageScope'

// Imported records may have extra fields. Serialize only defined parts of the
// editable record, including when the user opts into additional detail.
export function sourceFields(value?: Source) {
  if (!value) return
  const { paperId, page, quote, textRegion, start, end, rect } = value
  return {
    paperId,
    page,
    quote,
    textRegion,
    start,
    end,
    rect: rect && { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
  }
}
export function webFields(value?: WebExcerpt) {
  if (!value) return
  const { id, title, authors, year, doi, url, accessed, quote } = value
  return { id, title, authors, year, doi, url, accessed, quote }
}
function decision({ status, reason }: Screening) {
  return { status, reason }
}
function citation(entry: Candidate | Paper, scope: PackageScope) {
  const { id, title, authors, year, doi, bibKey, venue, tags, screening, screeningHistory } = entry
  return {
    id,
    title,
    authors,
    year,
    doi,
    bibKey,
    bib: copyBib(entry.bib),
    venue,
    tags,
    ...(scope.reviews && {
      screening: screening && decision(screening),
      screeningHistory: screeningHistory?.map(decision),
    }),
  }
}
export function paperFields(paper: Paper, scope: PackageScope, path: string) {
  const { method, dataset, result, evidence, annotations } = paper
  return {
    ...citation(paper, scope),
    method,
    dataset,
    result,
    file: scope.originals ? path : undefined,
    evidence: evidence && {
      method: sourceFields(evidence.method),
      dataset: sourceFields(evidence.dataset),
      result: sourceFields(evidence.result),
    },
    annotations: scope.reviews
      ? annotations?.map(({ id, source, note, kind, color }) => ({
          id,
          source: sourceFields(source),
          note,
          kind,
          color,
        }))
      : undefined,
  }
}
export function candidateFields(entry: Candidate, scope: PackageScope) {
  return { ...citation(entry, scope), abstract: entry.abstract }
}
export function groupFields(project: Project) {
  return {
    topics: project.topics?.map(({ id, name, parentId, entryIds }) => ({ id, name, parentId, entryIds })),
    versions: project.paperVersions?.map(({ a, b }) => ({ a, b })),
  }
}
export function runFields(run: Run, scope: PackageScope) {
  const { id, name, result, status, unit, source } = run
  return {
    id,
    name,
    status,
    unit,
    source: sourceFields(source),
    // In the editor a failed experiment uses this field for an interrupted
    // attempt, not an observed measurement.
    result: status === '失败' && !scope.details ? '' : result,
    ...(scope.details && {
      config: run.config,
      reported: run.reported,
      revision: run.revision,
      dataVersion: run.dataVersion,
      environment: run.environment,
      group: run.group,
      seed: run.seed,
      sampleCount: run.sampleCount,
      interpretation: run.interpretation,
      failure: run.failure,
    }),
  }
}
