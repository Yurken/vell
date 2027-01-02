import { useMemo, useState, type ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import type { EditProject, Note, Project, Source } from '../../shared/model'
import { keyOf } from './links'
import { noteTitle } from './markdown'
import { changePremise, premiseIssue, sameExcerpt, undoPremiseChange, type PremiseChange } from './premises'
import type { NotesProps } from './shared'
import './premises.css'

type Choice = { note: Note; source: Source; label: string; page: number }
type Target = { note: Note; selection?: never } | { selection: Source; note?: never }

function choices(p: Project, note?: Note, selection?: Source): Choice[] {
  if (selection) {
    const rows: Choice[] = []
    for (const n of p.notes) {
      if (n.source?.paperId !== selection.paperId || premiseIssue(n, selection)) continue
      const title = noteTitle(n)
      const label = title === n.source.quote ? title : title + ' · ' + n.source.quote
      const row = { note: n, source: selection, label, page: n.source.page }
      if (n.id === p.noteId) rows.unshift(row)
      else rows.push(row)
    }
    return rows
  }
  const paper = p.papers.find((f) => f.id === note?.source?.paperId)
  if (!note || !paper) return []
  const rows: Choice[] = []
  const pages = new Map<number, Source[]>()
  const offer = (source: Source) => {
    if (premiseIssue(note, source)) return
    const seen = pages.get(source.page) ?? []
    if (seen.some((s) => sameExcerpt(s, source))) return
    seen.push(source)
    pages.set(source.page, seen)
    rows.push({ note, source, label: source.quote, page: source.page })
  }
  for (const other of p.notes) {
    if (other.source?.paperId !== paper.id) continue
    offer(other.source)
    for (const item of other.premises ?? []) offer(item.source)
  }
  for (const mark of paper.annotations ?? []) offer(mark.source)
  return rows.sort((a, b) => a.page - b.page || (a.source.start ?? 0) - (b.source.start ?? 0))
}

export function usePremiseChange(edit: EditProject) {
  const [error, setError] = useState('')
  const [last, remember] = useState<{ note: Note; modified: number; page: number }>()
  function change(note: Note, input: Omit<PremiseChange, 'noteId' | 'expectedModified'>) {
    try {
      edit((p) => {
        const { modified, page } = changePremise(p, {
          ...input,
          noteId: note.id,
          expectedModified: note.modified,
        })
        remember({ note, modified, page })
      })
      setError('')
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : '未能保存前提。')
      return false
    }
  }
  function undo() {
    if (!last) return
    try {
      edit((p) => undoPremiseChange(p, last.note, last.modified))
      remember(undefined)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '未能撤销。')
    }
  }
  return { error, change, last, undo }
}

type PickerProps = Target & {
  project: Project
  add: (note: Note, source: Source) => void
  close: () => void
  children?: ReactNode
}

export function PremisePicker({ project, note, selection, close, add, children }: PickerProps) {
  const rows = useMemo(() => choices(project, note, selection), [project, note, selection])
  const [term, search] = useState('')
  const query = keyOf(term)
  const filtered = query ? rows.filter((r) => keyOf(r.label + ' 第 ' + r.page + ' 页').includes(query)) : rows
  const label = selection ? '选择主张笔记' : '选择前提原文'
  return (
    <section
      aria-label={label}
      className="nt-premise-picker"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          close()
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const options = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input, .list-row'))
          const i = options.indexOf(e.target as HTMLElement)
          options[(i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length]?.focus()
        }
      }}
    >
      {selection && (
        <div className="row nt-premise-selection">
          <span className="muted">前提 · 第 {selection.page} 页</span>
          <span className="cut">{selection.quote}</span>
        </div>
      )}
      <div className="row nt-premise-search">
        {rows.length > 0 ? (
          <input
            className="fill"
            autoFocus
            aria-label={selection ? '搜索主张笔记' : '搜索前提原文'}
            placeholder={selection ? '选择要关联的笔记' : '搜索本文的摘录、标注或页码'}
            value={term}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && filtered.length === 1)
                add(filtered[0].note, filtered[0].source)
            }}
          />
        ) : (
          <span className="fill muted">
            {selection ? '没有可关联的其他摘录笔记' : '暂无可关联的摘录或标注'}
          </span>
        )}
        {children}
        <ToolbarIcon label="取消关联前提" onClick={close} autoFocus={!rows.length}>
          <X />
        </ToolbarIcon>
      </div>
      <div className="nt-premise-options scroller">
        {filtered.map(({ note, source, label, page }, i) => (
          <button className="list-row" key={i} onClick={() => add(note, source)}>
            <span className="muted">第 {page} 页</span>
            <span>{label}</span>
          </button>
        ))}
        {!!rows.length && !filtered.length && <span className="muted">没有匹配项</span>}
      </div>
    </section>
  )
}

type ReaderProps = Pick<NotesProps, 'project' | 'edit'> & {
  selection: Source
  close: () => void
  pick?: NotesProps['pick']
}

export function ReaderPremise({ project, edit, selection, close, pick }: ReaderProps) {
  const { error, change, last, undo } = usePremiseChange(edit)
  const saved = last && project.notes.find((n) => n.id === last.note.id && n.modified === last.modified)
  return (
    <div className="nt-reader-premise">
      {saved ? (
        <div className="row nt-premise-result" role="status">
          <Check size={14} />
          <span className="cut fill">已关联至 {noteTitle(saved)}</span>
          {pick && (
            <button
              className="link"
              onClick={() =>
                pick({ tab: 'notes', noteId: saved.id, category: '笔记', title: noteTitle(saved) })
              }
            >
              查看笔记
            </button>
          )}
          <button className="link" onClick={undo}>
            撤销
          </button>
          <ToolbarIcon label="收起前提关联" onClick={close}>
            <X />
          </ToolbarIcon>
        </div>
      ) : (
        <PremisePicker
          selection={selection}
          project={project}
          close={close}
          add={(note, source) => change(note, { action: 'add', source })}
        />
      )}
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
    </div>
  )
}
