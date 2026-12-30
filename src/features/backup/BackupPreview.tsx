import { ManuscriptDestination } from './ManuscriptDestination'
import { inventory } from './shared'
import { LegacyGrouping, LegacyReview } from './LegacyReview'
import type { useBackup } from './useBackup'
import { BackupProjects } from './BackupProjects'
import { size, summary } from './backupSummary'
const labels: Record<string, string> = {
  research_interests: '主题',
  papers: '文献',
  paper_notes: '批注',
  paper_corpus: '摘录',
  knowledge_notes: '笔记',
  wiki_pages: 'Wiki 页面',
  wiki_page_revisions: 'Wiki 版本',
  wiki_page_links: '页面链接',
  surveys: '综述',
  writing_drafts: '文稿',
  writing_versions: '文稿版本',
  experiment_records: '实验',
  experiment_attachments: '实验附件',
  experiment_snapshots: '实验快照',
  submissions: '投稿',
  paper_versions: '投稿版本',
  review_rounds: '审稿轮次',
  review_comments: '审稿意见',
  submission_checklist: '投稿清单项',
}

export function BackupPreview({ backup: b }: { backup: ReturnType<typeof useBackup> }) {
  const p = b.preview
  const selection = b.restoreSelection
  if (!p) return null
  if (p.manuscript && selection)
    return (
      <ManuscriptDestination
        base={p.base}
        manuscript={p.manuscript}
        projectName={p.projects[0].name}
        busy={!!b.busy}
        disabled={!!selection.error || !selection.selected.size}
        back={b.back}
        apply={b.apply}
      />
    )
  const files = selection?.files ?? inventory(p.projects)
  const cannotRestore = selection && (!selection.selected.size || !!selection.error)
  const counts = p?.legacy
    ? Object.entries(labels)
        .filter(([t]) => p.legacy!.counts[t] > 0)
        .map(([t, name]) => name + ' ' + p.legacy!.counts[t])
        .join('　') || '没有可导入的资料'
    : ''
  return (
    <>
      <div className="stack backup-overview">
        {p.created !== undefined && (
          <div className="muted">备份时间 · {new Date(p.created).toLocaleString()}</div>
        )}
        {p.legacy && (
          <>
            <strong>
              {p.legacy.title} · {size(p.legacy.bytes)} · 可导入 {p.legacy.mapped} 条记录
            </strong>
            <div className="muted">{counts}</div>
            <LegacyGrouping report={p.legacy} change={b.regroup} busy={!!b.busy} />
          </>
        )}
        {selection ? (
          <BackupProjects selection={selection} busy={!!b.busy} restore />
        ) : (
          p.projects.map((project) => (
            <div key={project.id}>
              <strong>{project.name}</strong>
              <div className="muted">{summary(project, !!p.legacy)}</div>
            </div>
          ))
        )}
        {p.legacy && (
          <LegacyReview
            report={p.legacy}
            counts={counts}
            summary={p.projects.map((x) => x.name + ' · ' + summary(x, true)).join('\n')}
          />
        )}
        {p.legacy?.issues.map((item) => <div key={item}>{item}</div>)}
        {p.legacy && (
          <div className="hint">
            {!!p.legacy.counts.wiki_pages && 'Wiki 页面转为笔记。'}
            {!!p.legacy.counts.surveys && '综述转为文稿。'}
            旧版设置、对话、索引和代码会话留在原处。
          </div>
        )}
      </div>
      <div className="field-group">
        <strong>
          {selection?.selected.size ?? p.projects.length} 个项目副本
          {p.draft && ' · 原件已在本机核对'}
          {files.length ? ' · 原件去重后 ' + size(files.reduce((n, f) => n + f.size, 0)) : ''}
        </strong>
        <p className="hint">保留现有项目和本机设置。</p>
      </div>
      <div className="actions">
        <button className="btn" disabled={!!b.busy} onClick={b.back}>
          返回
        </button>
        <button
          className="btn primary"
          disabled={!!b.busy || cannotRestore || p.legacy?.mapped === 0}
          onClick={() => b.apply()}
        >
          {p.legacy ? '确认导入副本' : '确认恢复为副本'}
        </button>
      </div>
    </>
  )
}
