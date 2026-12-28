import type { Venue } from '../venues/types'
import { VenuePicker } from './VenuePicker'
import { FrozenMaterials } from './FrozenMaterials'
import { WebCitation } from '../web/WebCitation'
import { VersionChanges } from '../writing/VersionChanges'
import { SubmittedPdf } from './SubmittedPdf'
import type { EditProject } from '../../shared/model'
import { Figure } from '../writing/Figure'
import { useState } from 'react'
import { Download } from 'lucide-react'
import type { Project, Submission, Snapshot, Source } from '../../shared/model'
import { download } from '../../shared/files'
import { Cite, Dialog } from '../../shared/ui'
import { statuses, submittedContent, submittedMarkdown } from './shared'

type SubmissionFields = Pick<Submission, 'venueUrl' | 'venue' | 'deadline' | 'draftId' | 'status'>
type CommonProps = { onClose: () => void }

export function SubmissionDialog({
  project,
  initial,
  selection,
  edit,
  onSave,
  onClose,
}: CommonProps & {
  project: Project
  initial?: Submission
  selection?: Venue
  edit: EditProject
  onSave: (values: SubmissionFields) => void
}) {
  const [fields, setFields] = useState<SubmissionFields>({
    venue: initial?.venue ?? selection?.name ?? '',
    venueUrl: initial?.venueUrl ?? selection?.url,
    deadline: initial?.deadline ?? selection?.deadline ?? '',
    draftId: initial?.draftId ?? project.draftId,
    status: initial?.status ?? '准备中',
  })
  return (
    <Dialog title={initial ? '编辑投稿' : '新建投稿'} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (fields.venue.trim()) onSave({ ...fields, venue: fields.venue.trim() })
        }}
      >
        <label>
          期刊或会议
          <input
            className="field"
            required
            data-focus
            value={fields.venue}
            onChange={(e) => setFields({ ...fields, venue: e.target.value, venueUrl: undefined })}
          />
        </label>
        <VenuePicker
          project={project}
          edit={edit}
          value={fields.venueUrl}
          choose={(v) => setFields({ ...fields, venue: v.name, venueUrl: v.url, deadline: v.deadline ?? '' })}
        />
        <label>
          文稿
          <select
            className="field"
            value={fields.draftId}
            disabled={!!initial?.snapshot || !!initial?.comments.length}
            onChange={(e) => setFields({ ...fields, draftId: e.target.value })}
          >
            {project.drafts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title || '未命名文稿'}
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <label className="fill">
            截止时间
            <input
              className="field"
              type="date"
              value={fields.deadline}
              onChange={(e) => setFields({ ...fields, deadline: e.target.value })}
            />
          </label>
          <label className="fill">
            状态
            <select
              className="field"
              value={fields.status}
              onChange={(e) => setFields({ ...fields, status: e.target.value as Submission['status'] })}
            >
              {statuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" disabled={!fields.venue.trim()}>
            保存投稿
          </button>
        </div>
      </form>
    </Dialog>
  )
}

export function CommentDialog({
  text = '',
  onClose,
  onSave,
}: CommonProps & {
  text?: string
  onSave: (value: string) => void
}) {
  const [value, setValue] = useState(text)
  return (
    <Dialog title={text ? '编辑审稿意见' : '添加审稿意见'} onClose={onClose}>
      <div className="stack">
        <textarea
          data-focus
          className="field"
          rows={7}
          aria-label="审稿意见原文"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <div className="actions">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" onClick={() => onSave(value.trim())} disabled={!value.trim()}>
            保存意见
          </button>
        </div>
      </div>
    </Dialog>
  )
}

export function SubmittedCopy({
  project,
  entry,
  edit,
  locked,
  copy,
  openSource,
  onClose,
}: CommonProps & {
  project: Project
  edit: EditProject
  entry: Submission
  locked: boolean
  copy: Snapshot
  openSource: (s: Source) => void
}) {
  const { paragraphs, references } = submittedContent(copy)
  const draft = project.drafts.find((d) => d.id === entry.draftId)
  const [compare, toggle] = useState(false)
  const files = new Map(project.papers.map((p) => [p.id, p]))
  return (
    <Dialog title="送审稿" onClose={onClose}>
      <div className="stack sub-copy">
        <div className="row">
          <span className="muted fill">
            {copy.title} · {new Date(copy.created).toLocaleString('zh-CN')}
          </span>
          <button
            className="btn"
            onClick={() => download(copy.title + '-送审稿.md', submittedMarkdown(copy), 'text/markdown')}
          >
            <Download />
            导出 Markdown
          </button>
        </div>
        <FrozenMaterials entry={entry} />
        <SubmittedPdf project={project} entry={entry} copy={copy} edit={edit} locked={locked} />
        {draft && (
          <button className="ghost" aria-expanded={compare} onClick={() => toggle(!compare)}>
            {compare ? '收起修订对照' : '对照当前稿'}
          </button>
        )}
        {draft && compare && <VersionChanges draft={draft} project={project} copy={copy} />}
        {paragraphs.map(({ block: b, paper, run: single, related }) => {
          const file = b.source && files.get(b.source.paperId)
          return (
            <div key={b.id}>
              {b.figure && b.source?.rect && <Figure source={b.source} />}
              {b.section ? <h3>{b.text}</h3> : <p>{b.text}</p>}
              {b.web && <WebCitation source={b.web} />}
              {b.source &&
                (file || project.removedPapers?.some((item) => item.paper.id === b.source?.paperId) ? (
                  <Cite
                    project={project}
                    title={paper?.title || '原文'}
                    source={b.source}
                    onOpen={openSource}
                  />
                ) : (
                  <span className="muted" title={b.source.quote}>
                    {paper?.title || '原文'} · 第 {b.source.page} 页
                  </span>
                ))}
              {(single ? [single, ...related] : related).map((run) => (
                <details key={run.id}>
                  <summary>实验 · {run.name}</summary>
                  <p>{run.result || '送审时未记录结果'}</p>
                </details>
              ))}
            </div>
          )
        })}
        {references.length > 0 && (
          <details>
            <summary>参考文献 · {references.length}</summary>
            {references.map((text, i) => (
              <p key={i}>{text}</p>
            ))}
          </details>
        )}
      </div>
    </Dialog>
  )
}
