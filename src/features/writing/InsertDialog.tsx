import { useImagePreview } from '../attachments/useImagePreview'
import { useMemo, useState } from 'react'
import { currentDraft, type EditProject, type Project } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { citationIssue } from './citationEdit'
import { BatchPreview, previewRows } from './BatchPreview'
import { readyForDraft, type Insert } from './shared'
import { MetadataDialog } from '../library/LibraryDialogs'
import { checkAnswerEvidence } from './answerEvidence'
import { InsertEvidence } from './InsertEvidence'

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
  const chosen = project.drafts.find((d) => d.id === draftId)
  const draft = chosen ?? currentDraft(project)
  const [after, setAfter] = useState(insert.target || draft.cursor?.blockId || draft.blocks.at(-1)!.id)
  const target = chosen?.blocks.find((b) => b.id === after)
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
  const answer = useMemo(() => checkAnswerEvidence(project, draft, insert), [project, draft, insert])
  const evidence = answer?.selected ?? {
    sources: insert.source ? [insert.source] : [],
    web: insert.web ?? (insert.noteId ? project.notes.find((n) => n.id === insert.noteId)?.web : undefined),
    runs: [],
  }
  const cited = !!(evidence.web || evidence.sources.length || evidence.runs.length)
  const [editing, changeMetadata] = useState<string>()
  const paper = project.papers.find((f) => f.id === editing)
  if (paper && !draft.frozenPapers?.some((f) => f.id === paper.id))
    return (
      <MetadataDialog
        paper={paper}
        onClose={() => changeMetadata(undefined)}
        save={(metadata) => {
          edit((p) => {
            const target = p.papers.find((f) => f.id === paper.id)
            if (target) Object.assign(target, metadata)
          })
          changeMetadata(undefined)
        }}
      />
    )
  return (
    <Dialog title="用于文稿" onClose={onClose}>
      {answer?.issue ? (
        <p className="red" role="alert">
          {answer.issue}
        </p>
      ) : (
        <InsertEvidence project={project} draft={draft} evidence={evidence} editPaper={changeMetadata} />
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
          value={chosen?.id ?? ''}
          onChange={(e) => {
            const next = project.drafts.find((d) => d.id === e.target.value)!
            setDraft(next.id)
            setAfter(next.cursor?.blockId ?? next.blocks.at(-1)!.id)
            setReviewedText(undefined)
          }}
        >
          {!chosen && (
            <option disabled value="">
              原文稿已删除，请重新选择
            </option>
          )}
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
            !!answer?.issue ||
            (!!insert.source && !project.papers.some((f) => f.id === insert.source?.paperId)) ||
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
                : cited
                  ? '插入段落与引用'
                  : '插入段落'}
        </button>
      </div>
    </Dialog>
  )
}
