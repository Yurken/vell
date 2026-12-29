import { useRef } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { Cite, IconButton } from '../../shared/ui'
import type { Paper } from '../../shared/model'
import { columns, type LibraryProps } from './shared'
import { CellEvidence } from './CellEvidence'
import { updateReview } from './surveyFindings'
import type { SurveyRow } from './surveyUsage'
import type { useSurveyPreview } from './useSurveyPreview'

type Props = {
  row: SurveyRow
  controls: LibraryProps
  paper: Paper
  review: ReturnType<typeof useSurveyPreview>
}
export function SurveyPreviewRow({ row, controls, paper, review }: Props) {
  const { project, edit, pick } = controls
  const { uses, finding, number } = row
  const { text, field, source, noteId, paperId } = finding
  const selected = review.checked(row)
  const expanded = !!review.view.expanded?.has(row.key)
  const primary = uses.find((use) => !use.changes.length) ?? uses[0]
  const editing = useRef(false)
  const update = (change: { selected?: boolean; paragraph?: string }, checkpoint = true) =>
    edit((p) => updateReview(p, paperId, field, change, checkpoint))
  const changes = [...new Set(uses.flatMap((u) => u.changes))]
  return (
    <section className="survey-item stack" aria-label={'综述项 ' + number}>
      <div className="row">
        {!uses.length && (
          <input
            type="checkbox"
            aria-label={'采用第 ' + number + ' 项'}
            checked={selected}
            onChange={(e) => review.toggle(row, e.target.checked)}
          />
        )}
        <span className="muted">{columns[field]}</span>
        <Cite project={project} source={source} onOpen={review.open} />
        <div className="fill" />
        {text !== paper[field] && (
          <IconButton label="恢复表格内容" onClick={() => update({ paragraph: undefined })}>
            <RotateCcw />
          </IconButton>
        )}
        <IconButton label="移出预览" onClick={() => update({ selected: false })}>
          <X />
        </IconButton>
      </div>
      <textarea
        className="field"
        rows={3}
        aria-label={'第 ' + number + ' 段'}
        value={text}
        onFocus={() => review.setEditing(row.key)}
        onBlur={() => {
          review.setEditing(undefined)
          editing.current = false
        }}
        onChange={(e) => {
          update({ paragraph: e.target.value }, !editing.current)
          editing.current = true
        }}
      />
      {uses.length > 0 && (
        <div className="row wrap">
          <span>{row.status === '已写入' ? row.status : changes.join(' · ')}</span>
          {pick && (
            <button type="button" className="link" onClick={() => review.visit(primary)}>
              查看第 {primary.index + 1} 段
            </button>
          )}
          {uses.length > 1 && <span className="muted">共 {uses.length} 处</span>}
          {selected && <span className="muted">另写一段</span>}
        </div>
      )}
      <details
        className="lib-excerpts"
        open={expanded}
        onToggle={(e) => review.expand(row.key, e.currentTarget.open)}
      >
        <summary>{uses.length ? '对照原段与出处' : '核对原句'}</summary>
        {expanded && (
          <div className="stack survey-check">
            <CellEvidence
              project={project}
              paper={paper}
              version={{ text, source, noteId }}
              open={review.open}
            />
            {uses.map(({ block, index, section, changes }, i) => (
              <div key={block.id} className="stack">
                <div className="row">
                  <strong className="cut fill">
                    {section ?? '文稿'} · 第 {index + 1} 段
                  </strong>
                  {pick && (
                    <button className="link" onClick={() => review.visit(uses[i])}>
                      定位原段
                    </button>
                  )}
                </div>
                {uses.length > 1 && !!changes.length && <span className="muted">{changes.join(' · ')}</span>}
                <p className="quote">{block.text || '空段落'}</p>
                <CellEvidence
                  project={project}
                  paper={paper}
                  version={{ text: block.text, source: block.source, noteId: block.noteId }}
                  open={review.open}
                />
              </div>
            ))}
            {!!uses.length && !row.duplicate && (
              <label className="row">
                <input
                  type="checkbox"
                  checked={selected}
                  onChange={(e) => review.toggle(row, e.target.checked)}
                />
                保留原段，另写一段
              </label>
            )}
          </div>
        )}
      </details>
    </section>
  )
}
