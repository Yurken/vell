import type { Project, Run } from '../../shared/model'
import { required } from './packageFormat'

export type PackageOptions = { originals?: boolean; reviews?: boolean; details?: boolean }
export const originalLimit = 160 * 1024 ** 2

function hasDetails(r: Run) {
  return !!(
    r.config ||
    r.environment ||
    r.group ||
    r.seed ||
    r.sampleCount !== undefined ||
    r.revision ||
    r.dataVersion ||
    r.reported ||
    r.interpretation ||
    r.failure ||
    (r.status === '失败' && r.result)
  )
}

// Counts, checkboxes, README and serialized fields all refer to this same scope.
// Older callers pass a boolean which only grants access to PDF originals.
export function packageScope(project: Project, options: PackageOptions | boolean) {
  const { papers, candidates = [], notes, drafts, runs } = project
  const request = typeof options === 'boolean' ? { originals: options } : options
  let bytes = 0
  let annotations = 0
  let screening = 0
  let figures = 0
  for (const paper of papers) {
    bytes += paper.size
    annotations += paper.annotations?.length ?? 0
    if (paper.screening || paper.screeningHistory?.length) screening++
  }
  for (const entry of candidates) if (entry.screening || entry.screeningHistory?.length) screening++
  for (const draft of drafts) for (const b of draft.blocks) if (b.figure || b.image) figures++
  const experiments = runs.filter(hasDetails).length
  const classification = !!(project.topics?.length || project.paperVersions?.length)
  const originals = request.originals === true && papers.length > 0
  const reviews = request.reviews === true && annotations + screening > 0
  const details = request.details === true && experiments > 0
  // Required files, SHA256SUMS, optional bibliography groups, notes, three
  // documents per manuscript, embedded figures and selected full PDFs.
  const count =
    required.length +
    1 +
    Number(classification) +
    notes.length +
    drafts.length * 3 +
    figures +
    (originals ? papers.length : 0)
  const summary = [
    papers.length + ' 篇文献',
    ...(candidates.length ? [candidates.length + ' 条候选书目'] : []),
    notes.length + ' 条笔记',
    runs.length + ' 次实验',
    drafts.length + ' 篇文稿',
    ...(figures ? [figures + ' 张插图'] : []),
  ].join(' · ')
  const optional = [
    originals && papers.length + ' 份 PDF 原件',
    reviews && annotations && annotations + ' 条标注',
    reviews && screening && screening + ' 篇文献的筛选记录',
    details && experiments + ' 次实验的复现或失败记录',
  ]
    .filter(Boolean)
    .join(' · ')
  return {
    originals,
    reviews,
    details,
    classification,
    bytes,
    annotations,
    screening,
    experiments,
    figures,
    count,
    summary,
    optional,
  }
}

export type PackageScope = ReturnType<typeof packageScope>
