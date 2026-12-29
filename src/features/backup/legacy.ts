import { createProject, emptyWorkspace } from '../../shared/model'
import { importAttachments } from './legacyAttachments'
import { importKnowledge } from './knowledgeImport'
import { importNotes } from './legacyAnnotations'
import { importLibrary } from './legacyLibrary'
import { date, key, type Legacy } from './legacyShared'
import { importWriting } from './legacyWriting'
import { manifest } from './shared'
import { legacyPapers } from './legacyBibliography'
import { groupedReports, legacyGroups } from './legacyGroups'

export type { Legacy } from './legacyShared'

// Count source rows, not objects created by conversion (e.g. one mark per line,
// an extra draft for each submission, and an empty default draft).
const direct = [
  'research_interests',
  'papers',
  'knowledge_notes',
  'paper_notes',
  'paper_corpus',
  'experiment_records',
  'experiment_snapshots',
  'writing_drafts',
  'writing_versions',
  'submissions',
  'paper_versions',
  'review_rounds',
  'review_comments',
  'submission_checklist',
]

export function convertLegacy({ rows, counts, edition }: Legacy, papers = legacyPapers(rows.papers)) {
  const project = createProject('小妍 · 试迁移')
  const issues: string[] = []
  const library = importLibrary(project, rows, issues)
  importNotes(project, rows, library, issues)
  const runs = new Map<string, string>()
  for (const row of rows.experiment_records ?? []) {
    runs.set(row.id, row.title)
    project.runs.push({
      id: key('run', row),
      name: row.title || '未命名实验',
      created: date(row),
      config: row.config || '',
      result: row.result || '',
      log: row.notes || '',
    })
  }
  for (const row of rows.experiment_snapshots ?? []) {
    project.runs.push({
      id: key('snapshot', row),
      name: [runs.get(row.experiment_id), '快照', row.title].filter(Boolean).join(' · '),
      created: date(row),
      config: row.config_snapshot || '',
      result: row.result_snapshot || '',
      log: row.notes_snapshot || '',
    })
  }
  const orphan = importWriting(project, rows, issues, papers)
  if (orphan) issues.push(orphan + ' 条历史版本、清单、审稿轮次或意见缺少所属记录，留在旧库。')
  if (counts.submissions) issues.push('投稿另建文稿，沿用历史版本，不推断送审时的引文关系。')
  if (counts.writing_drafts) issues.push('保留原始 TeX、书目及附属文件清单。旧稿插图未核验，留在旧库。')
  const attachments = importAttachments(project, rows, counts.experiment_attachments ?? 0, issues)
  const knowledge = importKnowledge(project, rows, issues)
  const mapped =
    direct.reduce((total, table) => total + (rows[table]?.length ?? 0), 0) -
    orphan +
    knowledge +
    attachments.added
  const source = edition === 'com.xiaoyan.desktop' ? '小妍独立版' : '小妍主版'
  // Require the new project to be recoverable before offering a copy.
  manifest({ ...emptyWorkspace(), projects: [project], active: project.id })
  return { project, issues, mapped, source, attachments: attachments.report }
}

export function legacyPlan(report: Legacy, byTopic?: boolean) {
  const split = legacyGroups(report.rows)
  const canSplit =
    split.roots > 0 && split.roots <= 128 && (split.roots > 1 || !!Object.keys(split.unassigned.rows).length)
  const grouped = canSplit && (byTopic ?? split.roots > 1)
  const papers = legacyPapers(report.rows.papers)
  const groups = grouped ? groupedReports(report, split) : [{ report, name: '' }]
  const results = groups.map((item) => {
    const result = convertLegacy(item.report, papers)
    if (item.name) result.project.name = item.name
    return result
  })
  const projects = results.map(({ project }) => project)
  const active = projects[0].id
  if (grouped) manifest({ projects, active })
  const issues = [
    ...new Set(
      results.flatMap(({ project, issues }) =>
        issues.map((text) => (grouped && /^(?:\d|已识别)/.test(text) ? project.name + ' · ' + text : text)),
      ),
    ),
  ]
  if (grouped && Object.keys(split.unassigned.rows).length)
    issues.unshift('未分组项目保留无明确主题的材料、实验和投稿记录。')
  if (split.roots > 128) issues.unshift('顶层主题超过 128 个，保留在同一项目。')
  return {
    projects,
    active,
    legacy: {
      canSplit,
      grouped,
      title: results[0].source,
      counts: report.counts,
      bytes: report.bytes,
      mapped: results.reduce((n, r) => n + r.mapped, 0),
      attachments: results.flatMap((r) => r.attachments),
      issues,
    },
  }
}
