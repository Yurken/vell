import { useImagePreview } from '../attachments/useImagePreview'
import { useState } from 'react'
import { currentDraft, type Project } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { citationIssue } from './citationEdit'
import { BatchPreview, previewRows } from './BatchPreview'
import { readyForDraft, references, type Insert } from './shared'
import { MetadataDialog } from '../library/LibraryDialogs'
import { citationKeys } from '../library/keys'
import type { EditProject } from '../../shared/model'

type Props = {
  project: Project
  edit: EditProject
  insert: Insert
  apply: (item: Insert, after: string) => void
  onClose: () => void
}
export function InsertDialog({ project, edit, insert, apply, onClose }: Props) {
  const preview = useImagePreview(insert.image)
  const [items, change] = useState(() => previewRows(insert.items))
  const [figure, setFigure] = useState(!!insert.source?.rect && !insert.source.textRegion)
  const [text, setText] = useState(insert.text)
  const [draftId, setDraft] = useState(insert.draftId || project.draftId)
  const draft = project.drafts.find((d) => d.id === draftId) ?? currentDraft(project)
  const [after, setAfter] = useState(insert.target || draft.cursor?.blockId || draft.blocks.at(-1)!.id)
  const target = draft.blocks.find((b) => b.id === after)
  const [attach, attachOnly] = useState(
    () =>
      !!(
        project.split &&
        insert.source &&
        !items &&
        !insert.proposalId &&
        !insert.text &&
        !insert.source.rect &&
        target?.text.trim() &&
        !target.section
      ),
  )
  const issue = attach && insert.source ? citationIssue(target, insert.source) : ''
  const stale =
    insert.baseline !== undefined &&
    (draft.id !== insert.draftId || !target || insert.baseline !== target.text || insert.target !== after)
  const [reviewedText, setReviewedText] = useState<string>()
  const reviewed = !!target && reviewedText === target.text
  const web = insert.web ?? (insert.noteId && project.notes.find((n) => n.id === insert.noteId)?.web)
  const paper = project.papers.find((f) => f.id === insert.source?.paperId)
  const [editing, changeMetadata] = useState(false)
  const frozen = draft.frozenPapers?.find((f) => f.id === paper?.id)
  const entry = frozen ?? paper
  const refs = references(project, draft)
  const existing = entry && refs.find((f) => f.id === entry.id)
  const key = entry && citationKeys(existing ? refs : [...refs, entry]).get(entry.id)
  if (editing && paper && !frozen)
    return (
      <MetadataDialog
        paper={paper}
        onClose={() => changeMetadata(false)}
        save={(metadata) => {
          edit((p) => {
            const target = p.papers.find((f) => f.id === paper.id)
            if (target) Object.assign(target, metadata)
          })
          changeMetadata(false)
        }}
      />
    )
  return (
    <Dialog title="用于文稿" onClose={onClose}>
      {web && (
        <div className="quote">
          网页 · {web.title} · {web.accessed}
        </div>
      )}
      {insert.source && (
        <div className="quote">
          <div>
            {insert.source.quote ||
              (insert.source.textRegion ? '文字标注' : insert.source.rect ? '原文框选' : '页码引用')}
          </div>
          <span className="muted">
            {entry?.title} · 第 {insert.source.page} 页
          </span>
        </div>
      )}
      {entry && (
        <div className="row wrap">
          <span className="muted">
            {existing ? '沿用引用' : '新增引用'} · <code>{key}</code>
            {entry.bibKey && entry.bibKey !== key ? '（已调整重复或无效的键）' : ''}
          </span>
          {frozen ? (
            <span className="muted">沿用该版本书目</span>
          ) : (
            <button className="ghost" onClick={() => changeMetadata(true)}>
              {entry.authors && entry.year ? '编辑书目' : '补全书目'}
            </button>
          )}
        </div>
      )}
      {insert.source && !insert.proposalId && !items && (
        <div className="segments">
          <button aria-pressed={!attach} onClick={() => attachOnly(false)}>
            插入新段落
          </button>
          <button aria-pressed={attach} onClick={() => attachOnly(true)}>
            引用到已有段落
          </button>
        </div>
      )}
      {!attach && insert.source?.rect && !insert.source.textRegion && (
        <label className="row">
          <input type="checkbox" checked={figure} onChange={(e) => setFigure(e.target.checked)} />
          附上框选图片
        </label>
      )}
      {insert.run && (
        <p>
          实验 · {insert.run.name}
          {insert.image && ' · ' + (insert.run.status ?? '已记录')}
        </p>
      )}
      {insert.image &&
        (preview?.src ? (
          <img
            src={preview.src}
            style={{ maxWidth: '100%', maxHeight: '26vh', objectFit: 'contain' }}
            alt={insert.image.name}
          />
        ) : preview?.error ? (
          <p role="alert">{preview.error}</p>
        ) : (
          <span className="muted">正在读取插图…</span>
        ))}
      <label>
        目标文稿
        <select
          className="field"
          value={draft.id}
          onChange={(e) => {
            const next = project.drafts.find((d) => d.id === e.target.value)!
            setDraft(next.id)
            setAfter(next.cursor?.blockId ?? next.blocks.at(-1)!.id)
            setReviewedText(undefined)
          }}
        >
          {project.drafts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        {attach ? '目标段落' : '插入位置'}
        <select
          className="field"
          value={target ? after : ''}
          onChange={(e) => {
            setAfter(e.target.value)
            setReviewedText(undefined)
          }}
        >
          {!target && (
            <option disabled value="">
              原段落已删除，请重新选择
            </option>
          )}
          {draft.blocks.map((b, i) => (
            <option key={b.id} value={b.id}>
              第 {i + 1} 段{!attach && '后'} · {b.text.slice(0, 36) || '空白段落'}
            </option>
          ))}
        </select>
      </label>
      {stale && target && (
        <div className="stack">
          <p>插入位置或内容已有变化</p>
          <p className="quote">{target.text}</p>
          <label className="row">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewedText(e.target.checked ? target.text : undefined)}
            />
            已核对当前段落
          </label>
        </div>
      )}
      {attach ? (
        <>
          {target?.text && <p className="quote">{target.text}</p>}
          {issue && <span className="muted">{issue}</span>}
        </>
      ) : items ? (
        <BatchPreview project={project} items={items} change={change} />
      ) : (
        <label>
          {insert.image ? '图题' : '段落预览'}
          <textarea
            data-focus
            className="field"
            rows={insert.image ? 2 : 5}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
      )}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={
            (attach ? !!issue : items ? !readyForDraft(project, items) : !text.trim()) ||
            !target ||
            (!!insert.source && !paper) ||
            (!!insert.image &&
              (!preview?.src ||
                !readyForDraft(project, [{ image: insert.image, runId: insert.run?.id, text }]))) ||
            (stale && !reviewed)
          }
          onClick={() =>
            apply(
              {
                ...insert,
                attachTo: attach ? target : undefined,
                items,
                figure,
                text,
                draftId: draft.id,
                reviewedText,
              },
              after,
            )
          }
        >
          {insert.image
            ? '插入图片'
            : attach
              ? '添加引用'
              : items
                ? '插入 ' + items.length + ' 个段落'
                : paper || web
                  ? '插入段落与引用'
                  : '插入段落'}
        </button>
      </div>
    </Dialog>
  )
}
