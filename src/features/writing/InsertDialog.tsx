import { useImagePreview } from '../attachments/useImagePreview'
import { useMemo, useState } from 'react'
import type { EditProject, Project } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import './insertDialog.css'
import { useInsertTarget } from './useInsertTarget'
import { blockPreview } from './figureRules'
import { duplicateRunNames } from '../experiments/runNames'
import { BatchPreview, previewRows } from './BatchPreview'
import { readyForDraft, type Insert } from './shared'
import { MetadataDialog } from '../library/LibraryDialogs'
import { checkAnswerEvidence } from './answerEvidence'
import { CursorCitation } from './CursorCitation'
import { mainFile } from './texPosition'
import { InsertEvidence, PdfEvidence } from './InsertEvidence'
import {
  batchIssue,
  canAttach,
  canAddFigure,
  previewFigure,
  insertEvidence,
  insertIssue,
} from './insertSources'

type Props = {
  project: Project
  edit: EditProject
  insert: Insert
  onCited: (draftId: string, name: string, cursor: number) => void
  apply: (item: Insert, after: string) => void
  onClose: () => void
}
export function InsertDialog({ project, edit, insert, apply, onCited, onClose }: Props) {
  const preview = useImagePreview(insert.image)
  const [items, change] = useState(() => previewRows(insert.items))
  const [figure, setFigure] = useState(() => previewFigure(insert))
  const [text, setText] = useState(insert.text)
  const {
    projectId,
    chosen,
    draft,
    after,
    target,
    attach,
    attachOnly,
    attachTo,
    choose,
    issue,
    stale,
    reviewed,
    reviewedText,
    setReviewedText,
  } = useInsertTarget(project, insert)
  const answer = useMemo(() => checkAnswerEvidence(project, draft, insert), [project, draft, insert])
  const item = { ...insert, runId: insert.run?.id }
  const evidence = answer?.selected ?? insertEvidence(project, item)
  const cursorSource =
    canAttach(insert) &&
    insert.source &&
    !insert.extraSources?.length &&
    !insert.fromAnswer &&
    !insert.target &&
    insert.baseline === undefined &&
    !canAddFigure(insert) &&
    chosen?.texProject?.files.some((f) => /\.bib$/i.test(f.name))
      ? insert.source
      : undefined
  const [atCursor, setAtCursor] = useState(
    () =>
      !!(
        cursorSource &&
        draft.cursor?.tex &&
        /\.tex$/i.test(draft.cursor.tex.name) &&
        (draft.cursor.tex.name !== mainFile(draft) || !insert.text)
      ),
  )
  const citing = atCursor && cursorSource && project.id === projectId ? cursorSource : undefined
  const warning =
    answer?.issue ||
    batchIssue(insert) ||
    (!items && !answer && insertIssue(project, item, draft)) ||
    (!attach && issue)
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
  const modes = canAttach(insert) && (
    <div className="segments">
      <button
        aria-pressed={!citing && !attach}
        onClick={() => {
          setAtCursor(false)
          attachOnly(false)
        }}
      >
        插入新段落
      </button>
      <button
        aria-pressed={!citing && attach}
        onClick={() => {
          setAtCursor(false)
          attachOnly(true)
        }}
      >
        引用到已有段落
      </button>
      {cursorSource && (
        <button aria-pressed={!!citing} onClick={() => setAtCursor(true)}>
          在光标处引用
        </button>
      )}
    </div>
  )
  const documents = (
    <label>
      目标文稿
      <select
        className="field"
        value={chosen?.id ?? ''}
        onChange={(e) => {
          const next = project.drafts.find((d) => d.id === e.target.value)!
          choose(next)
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
  )
  if (citing)
    return (
      <TaskPanel title="用于文稿" onClose={onClose}>
        <CursorCitation
          key={draft.id}
          project={project}
          draft={draft}
          edit={edit}
          source={citing}
          insert={insert}
          onClose={onClose}
          onCited={onCited}
          editPaper={() => changeMetadata(citing.paperId)}
        >
          <PdfEvidence source={citing} title={project.papers.find((f) => f.id === citing.paperId)?.title} />
          {modes}
          {documents}
        </CursorCitation>
      </TaskPanel>
    )
  return (
    <TaskPanel title="用于文稿" onClose={onClose}>
      {warning && (
        <p className="red" role="alert">
          {warning}
        </p>
      )}
      <div className="wi-insert-body">
        {!answer?.issue && !items && (
          <InsertEvidence project={project} draft={draft} evidence={evidence} editPaper={changeMetadata} />
        )}
        {modes}
        {!attach && canAddFigure(insert) && (
          <label className="row">
            <input type="checkbox" checked={figure} onChange={(e) => setFigure(e.target.checked)} />
            附上框选图片
          </label>
        )}
        {insert.run && (
          <div className={attach ? 'quote' : undefined}>
            实验 · {duplicateRunNames(project.runs).get(insert.run.id) ?? insert.run.name}
            {insert.image && ' · ' + (insert.run.status ?? '已记录')}
            {attach && <div>{insert.run.result}</div>}
          </div>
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
        {documents}
        <label>
          {attach ? '目标段落' : '插入位置'}
          <select
            className="field"
            value={target ? after : ''}
            onChange={(e) => {
              choose(draft, e.target.value)
            }}
          >
            {!target && (
              <option disabled value="">
                原段落已删除，请重新选择
              </option>
            )}
            {draft.blocks.map((b, i) => (
              <option key={b.id} value={b.id}>
                第 {i + 1} 段{!attach && '后'} · {blockPreview(b, 36)}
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
            {issue && issue !== warning && <span className="muted">{issue}</span>}
          </>
        ) : items ? (
          <BatchPreview project={project} draft={draft} items={items} change={change} />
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
      </div>
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={
            !!issue ||
            (!attach && (items ? !readyForDraft(project, items, draft) : !text.trim())) ||
            !target ||
            !!warning ||
            (!!insert.image && !preview?.src) ||
            (stale && !reviewed)
          }
          onClick={() =>
            apply(
              {
                ...insert,
                projectId,
                attachTo,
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
    </TaskPanel>
  )
}
