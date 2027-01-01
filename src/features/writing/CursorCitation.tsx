import { useMemo, useState, type ReactNode } from 'react'
import type { Draft, EditProject, Project, Source } from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import type { Insert } from './insert'
import { insertIssue } from './insertSources'
import { cursorAt, mainFile } from './texPosition'
import { readTexFile } from './texFiles'
import { sourceView } from './texWriter'
import { insertTexCitation, prepareTexCitation } from './texCitation'

type Props = {
  children: ReactNode
  project: Project
  draft: Draft
  source: Source
  insert: Insert
  edit: EditProject
  onClose: () => void
  onCited: (draftId: string, name: string, cursor: number) => void
  editPaper: () => void
}

function preview(p: Project, d: Draft, paperId: string, bibFile?: string) {
  try {
    const tex = cursorAt(d, d.cursor)?.tex
    if (!tex || !/\.tex$/i.test(tex.name)) throw Error('请先在目标 .tex 文件中放置光标，再从原文或笔记引用。')
    const fileName = tex.name
    const expected = fileName === mainFile(d) ? sourceView(p, d).text : readTexFile(d, fileName)
    const target = { paperId, fileName, expected, position: tex.end ?? tex.offset, bibFile }
    const { result, before, command, after, plan } = prepareTexCitation(p, d, target)
    return { target: { ...target, bibFile: result.bibFile }, before, command, after, plan: plan!, result }
  } catch (e) {
    return { error: e instanceof Error ? e.message : '请核对书目和引用位置。' }
  }
}

export function CursorCitation({ project, draft, source, insert, edit, onClose, onCited, editPaper, children }: Props) {
  const { paperId } = source
  const [opened] = useState({ project, draft })
  const [bibFile, choose] = useState<string>()
  const [error, setError] = useState('')
  const data = useMemo(
    () => preview(opened.project, opened.draft, paperId, bibFile),
    [opened, paperId, bibFile],
  )
  const { plan, result } = data
  const paper = project.papers.find((f) => f.id === paperId)
  const warning = error || insertIssue(project, insert, draft) || data.error
  function confirm() {
    if (!data.target) return
    try {
      let cursor: number | undefined
      edit((p) => {
        const d = p.drafts.find((d) => d.id === draft.id)
        const note = p.notes.find((n) => n.id === insert.noteId)
        if (
          p.id !== opened.project.id ||
          !d ||
          d.modified !== opened.draft.modified ||
          JSON.stringify(d.cursor) !== JSON.stringify(opened.draft.cursor) ||
          (insert.noteId && (!note?.source || anchorKey(note.source) !== anchorKey(source))) ||
          insertIssue(p, insert, d)
        )
          throw Error('原文或目标位置已变化，请重新选择。')
        cursor = insertTexCitation(p, d, data.target, data).cursor
      })
      if (cursor !== undefined) onCited(draft.id, data.target.fileName, cursor)
    } catch (e) {
      setError(e instanceof Error ? e.message : '插入失败，请重新选择。')
    }
  }
  return (
    <>
      {warning && (
        <p className="red" role="alert">
          {warning}
        </p>
      )}
      <div className="wi-insert-body">
        {children}
        {result && plan && (
          <>
            <div className="stack">
              <div className="row wrap">
                <strong>{result.fileName}</strong>
                <span className="muted">{result.merged ? '合并引用' : '只插入引用，不复制摘录或页码'}</span>
              </div>
              <div className="quote" aria-label="引用预览">
                {data.before}
                <strong>
                  <code>{data.command}</code>
                </strong>
                {data.after}
              </div>
            </div>
            {plan.files.length > 1 ? (
              <label>
                追加书目到
                <select className="field" value={result.bibFile} onChange={(e) => choose(e.target.value)}>
                  {plan.files.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
            ) : (
              !plan.record && (
                <span className="muted">
                  沿用 {result.bibFile} · {plan.entry.matchedBy === 'doi' ? 'DOI 一致' : '题名和年份一致'}
                </span>
              )
            )}
            {plan.record && (
              <details>
                <summary>
                  追加到 {result.bibFile} · {plan.entry.key}
                </summary>
                <div className="quote">
                  <code>{plan.record}</code>
                </div>
              </details>
            )}
          </>
        )}
      </div>
      <div className="actions">
        {paper && !draft.frozenPapers?.some((f) => f.id === paper.id) && (
          <button className="ghost" onClick={editPaper}>
            编辑书目
          </button>
        )}
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button className="btn primary" disabled={!!warning || !result} onClick={confirm}>
          {result?.added ? '添加书目并引用' : '插入引用'}
        </button>
      </div>
    </>
  )
}
