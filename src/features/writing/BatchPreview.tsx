import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import { duplicateRunNames } from '../experiments/runNames'
import { noteTitle } from '../notes/markdown'
import type { Draft, Project } from '../../shared/model'
import type { InsertItem } from './shared'
import { PdfEvidence, WebEvidence } from './InsertEvidence'
import { canAddFigure, insertEvidence, insertIssue, previewFigure } from './insertSources'

export type Row = InsertItem & { key: number }
export function previewRows(items?: InsertItem[]): Row[] | undefined {
  return items?.map((x, key) => ({
    ...x,
    key,
    figure: previewFigure(x),
  }))
}
export function BatchPreview({
  project,
  draft,
  items,
  change,
}: {
  project: Project
  draft: Draft
  items: Row[]
  change: (rows: Row[]) => void
}) {
  const papers = new Map([...project.papers, ...(draft.frozenPapers ?? [])].map((p) => [p.id, p.title]))
  const names = duplicateRunNames(project.runs)
  function move(i: number, offset: number) {
    const next = items.slice()
    const [item] = next.splice(i, 1)
    next.splice(i + offset, 0, item)
    change(next)
  }
  function patch(index: number, fields: Partial<InsertItem>) {
    change(items.map((item, i) => (i === index ? { ...item, ...fields } : item)))
  }
  return (
    <div className="stack">
      {items.map((item, i) => {
        const { sources, web } = insertEvidence(project, item)
        const count = sources.length + Number(!!web)
        const s = sources[0]
        const issue = insertIssue(project, item, draft)
        const note = project.notes.find((n) => n.id === item.noteId)
        const run = project.runs.find((r) => r.id === item.runId)
        const localName = run && !item.image && names.get(run.id)
        const label = s
          ? (papers.get(s.paperId) ?? '原件缺失') + ' · 第 ' + s.page + ' 页'
          : web
            ? '网页 · ' + web.title
            : localName
              ? '实验 · ' + localName
              : item.label || run?.name || (note && noteTitle(note)) || '资料'
        return (
          <div key={item.key}>
            <div className="row">
              <span className="muted fill cut" title={label}>
                {i + 1} · {label}
              </span>
              <IconButton label={'上移第 ' + (i + 1) + ' 段'} disabled={!i} onClick={() => move(i, -1)}>
                <ChevronUp />
              </IconButton>
              <IconButton
                label={'下移第 ' + (i + 1) + ' 段'}
                disabled={i === items.length - 1}
                onClick={() => move(i, 1)}
              >
                <ChevronDown />
              </IconButton>
              <IconButton
                label={'移出第 ' + (i + 1) + ' 段'}
                disabled={items.length < 2}
                onClick={() => change(items.filter((_, n) => n !== i))}
              >
                <X />
              </IconButton>
            </div>
            <textarea
              className="field"
              rows={3}
              aria-label={'第 ' + (i + 1) + ' 段预览'}
              value={item.text}
              onChange={(e) => patch(i, { text: e.target.value })}
            />
            {count > 1 && (
              <details>
                <summary>查看出处 · {count}</summary>
                <div className="stack">
                  {web && <WebEvidence web={web} />}
                  {sources.map((source, j) => (
                    <PdfEvidence key={j} source={source} title={papers.get(source.paperId)} />
                  ))}
                </div>
              </details>
            )}
            {count === 1 && web && web.quote !== item.text && (
              <details>
                <summary>查看网页摘录</summary>
                <blockquote className="quote">{web.quote}</blockquote>
              </details>
            )}
            {count === 1 && s?.quote && s.quote !== item.text && (
              <details>
                <summary>查看原文</summary>
                <blockquote className="quote">{s.quote}</blockquote>
              </details>
            )}
            {canAddFigure(item) && (
              <label className="row">
                <input
                  type="checkbox"
                  checked={item.figure}
                  onChange={(e) => patch(i, { figure: e.target.checked })}
                />
                附上框选图片
              </label>
            )}
            {issue && <p role="alert">{issue}</p>}
          </div>
        )
      })}
    </div>
  )
}
