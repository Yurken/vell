import { useState } from 'react'
import type { Paper, Project, Source } from '../../shared/model'
import { Figure } from '../writing/Figure'
import { noteTitle } from '../notes/markdown'
import type { CellVersion } from './types'
import { changes, evidenceChanged, relatedBlocks, sameAnchor, validLocation } from './reviewHistory'
import type { Column } from './shared'

type EvidenceProps = { project: Project; version: CellVersion; paper: Paper; open?: (source: Source) => void }

export function CellEvidence({ project, version, paper, open }: EvidenceProps) {
  const [image, show] = useState(false)
  const { source, noteId } = version
  if (!source) return <span className="muted">未关联原文</span>
  const note = noteId ? project.notes.find((item) => item.id === noteId) : undefined
  const deleted = noteId ? project.deletedNotes?.find((row) => row.note.id === noteId) : undefined
  const linked = note || deleted?.note
  const caption = source.textRegion
    ? '文字标注'
    : source.rect
      ? '框选区域'
      : source.quote.trim()
        ? '原文'
        : '页码'
  return (
    <div className="lib-cell-source">
      <div className="row wrap">
        {open ? (
          <button
            className="cite"
            disabled={!validLocation(paper.id, source)}
            type="button"
            onClick={() => open(source)}
          >
            {caption} · 第 {source.page} 页
          </button>
        ) : (
          <span className="muted">
            {caption} · 第 {source.page} 页
          </span>
        )}
        {source.rect && !source.textRegion && source.paperId === paper.id && (
          <button type="button" className="link" onClick={() => show(!image)}>
            {image ? '收起原图' : '查看原图'}
          </button>
        )}
        {noteId && (
          <span className="cut muted" title={linked?.text}>
            {linked ? noteTitle(linked) : '原摘录不可用'}
            {deleted ? ' · 已删除' : note && !sameAnchor(note.source, source) ? ' · 出处已变更' : ''}
          </span>
        )}
      </div>
      {source.quote && <blockquote className="lib-quote">{source.quote}</blockquote>}
      {image && source.rect && source.paperId === paper.id && <Figure source={source} />}
    </div>
  )
}

export function CellImpact({
  project,
  paper,
  field,
  base,
  next,
  open,
}: Omit<EvidenceProps, 'version'> & {
  field: Column
  base: CellVersion
  next: CellVersion
}) {
  const { direct, same } = relatedBlocks(project, paper.id, field, base.source)
  return (
    <section className="lib-cell-impact">
      <strong>确认变更</strong>
      <span className="muted">{changes(base, next).join('、')}</span>
      {base.source && evidenceChanged(base, next) && (
        <>
          <span>原有依据</span>
          <CellEvidence project={project} paper={paper} version={base} open={open} />
        </>
      )}
      {base.text && base.text !== next.text && <p>原内容 · {base.text}</p>}
      {base.paragraph !== undefined && base.paragraph !== next.paragraph && (
        <p>原综述段落将保留在修改记录中。</p>
      )}
      {base.selected && !next.selected && <p>此项将移出综述预览。</p>}
      {direct.length > 0 && (
        <div>
          已写入的段落保留原文与出处。
          <ul>
            {direct.map((row, i) => (
              <li key={i}>{row}</li>
            ))}
          </ul>
        </div>
      )}
      {same.length > 0 && (
        <details>
          <summary>引用同一原文的其他段落 · {same.length}</summary>
          <ul>
            {same.map((row, i) => (
              <li key={i}>{row}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
