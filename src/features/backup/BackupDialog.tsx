import { Archive, ArchiveRestore, Database } from 'lucide-react'
import type { Project } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { inventory } from './shared'
import { useBackup } from './useBackup'
import { DraftPicker } from './DraftPicker'
import { LegacyReview } from './LegacyReview'
import { WebDavPanel } from './WebDavPanel'

function size(bytes: number) {
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MiB' : Math.ceil(bytes / 1024) + ' KiB'
}

function summary(p: Project, migration: boolean) {
  const drafts = migration ? p.drafts.filter((d) => d.id.startsWith('xy-')).length : p.drafts.length
  const files = migration
    ? [
        `${p.topics?.length ?? 0} 个主题`,
        `${p.papers.length} 份 PDF`,
        `${p.candidates?.length ?? 0} 条候选书目`,
      ]
    : [`${p.papers.length} 篇文献`, `${p.submissions.filter((s) => s.submittedPdf).length} 份送审 PDF`]
  const attachments = p.runs.reduce((n, r) => n + (r.attachments?.length ?? 0), 0)
  return [
    ...files,
    ...(attachments ? [attachments + ' 个实验附件'] : []),
    `${p.notes.length} 条笔记`,
    `${drafts} 篇文稿`,
    `${p.runs.length} 条实验`,
    `${p.submissions.length} 次投稿`,
  ].join(' · ')
}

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

export function BackupDialog({ onClose }: { onClose: () => void }) {
  const b = useBackup(onClose)
  const p = b.preview
  const files = p ? inventory(p.projects) : []
  const counts = p?.legacy
    ? Object.entries(labels)
        .filter(([t]) => p.legacy!.counts[t] > 0)
        .map(([t, name]) => name + ' ' + p.legacy!.counts[t])
        .join('　') || '没有可导入的资料'
    : ''
  return (
    <Dialog
      title={b.drafts.draft ? '恢复工作区草稿' : p?.legacy ? '试迁移预览' : p ? '恢复预览' : '备份与恢复'}
      onClose={b.close}
    >
      {b.drafts.draft ? (
        <DraftPicker
          draft={b.drafts.draft}
          busy={!!b.busy}
          verify={b.drafts.verify}
          cancel={b.drafts.cancel}
        />
      ) : p ? (
        <>
          <div className="stack" style={{ maxHeight: '46vh', overflow: 'auto', overflowWrap: 'anywhere' }}>
            {p.created !== undefined && (
              <div className="muted">备份时间 · {new Date(p.created).toLocaleString()}</div>
            )}
            {p.legacy && (
              <>
                <strong>
                  {p.legacy.title} · {size(p.legacy.bytes)} · 可导入 {p.legacy.mapped} 条记录
                </strong>
                <div className="muted">{counts}</div>
              </>
            )}
            {p.projects.map((project) => (
              <div key={project.id}>
                <strong>{project.name}</strong>
                <div className="muted">{summary(project, !!p.legacy)}</div>
              </div>
            ))}
            {p.legacy && (
              <LegacyReview
                report={p.legacy}
                counts={counts}
                summary={p.projects.map((x) => summary(x, true)).join('\n')}
              />
            )}
            {p.legacy?.issues.map((item) => <div key={item}>{item}</div>)}
            {p.legacy && (
              <div className="muted">
                {!!p.legacy.counts.wiki_pages && 'Wiki 页面转为笔记。'}
                {!!p.legacy.counts.surveys && '综述转为文稿。'}
                旧版设置、对话、索引和代码会话留在原处。
              </div>
            )}
          </div>
          <div>
            {p.projects.length} 个项目副本
            {p.draft && ' · 原件已在本机核对'}
            {files.length ? ' · 原件去重后 ' + size(files.reduce((n, f) => n + f.size, 0)) : ''}
            。保留现有项目和本机设置。
          </div>
          <div className="actions">
            <button className="btn" disabled={!!b.busy} onClick={b.back}>
              返回
            </button>
            <button className="btn primary" disabled={!!b.busy || p.legacy?.mapped === 0} onClick={b.apply}>
              {p.legacy ? '确认导入副本' : '确认恢复为副本'}
            </button>
          </div>
        </>
      ) : (
        <>
          <div>
            备份包含全部项目、文献与送审
            PDF、实验附件、代码快照、项目记忆和对话，不含模型设置和密钥。文件未加密，请妥善保管。
          </div>
          <div className="row">
            <button className="btn primary" disabled={!!b.busy} onClick={b.save}>
              <Archive />
              创建备份
            </button>
            <button
              className="btn"
              disabled={!!b.busy}
              onClick={() => (b.desktop ? void b.read() : b.input.current?.click())}
            >
              <ArchiveRestore />
              选择备份
            </button>
            <button className="btn" disabled={!!b.busy} onClick={() => b.drafts.input.current?.click()}>
              恢复草稿
            </button>
            <input
              hidden
              ref={b.drafts.input}
              type="file"
              accept=".json"
              aria-label="选择工作区草稿"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (file) void b.drafts.read(file)
              }}
            />
            <input
              ref={b.input}
              hidden
              type="file"
              accept=".vell"
              aria-label="选择备份文件"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void b.read(file)
              }}
            />
          </div>
          {b.desktop && (
            <>
              <div className="sep" />
              <strong>小妍试迁移</strong>
              <div>关闭小妍后，选择 research_copilot.db 或 xiaoyan.db 副本。只读检查，确认后导入新项目。</div>
              <label className="row">
                <input
                  type="checkbox"
                  disabled={!!b.busy}
                  checked={b.pdfs}
                  onChange={(e) => b.setPdfs(e.target.checked)}
                />
                读取数据库旁 papers 文件夹中的关联 PDF
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  disabled={!!b.busy}
                  checked={b.attachments}
                  onChange={(e) => b.setAttachments(e.target.checked)}
                />
                同时读取 experiment_attachments 文件夹中的实验附件
              </label>
              <div className="row">
                <button className="btn" disabled={!!b.busy} onClick={b.migrate}>
                  <Database />
                  选择小妍数据库
                </button>
              </div>
              <div className="sep" />
              <WebDavPanel busy={!!b.busy} upload={b.upload} list={b.list} preview={b.remote} />
            </>
          )}
        </>
      )}
      {(b.busy || b.notice) && (
        <div className="muted" role="status">
          {b.busy || b.notice}
        </div>
      )}
      {b.error && <div role="alert">{b.error}</div>}
    </Dialog>
  )
}
