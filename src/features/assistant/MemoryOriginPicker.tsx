import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FileText, Link2, Link2Off, NotebookText, FlaskConical, Plus, Quote } from 'lucide-react'
import type { AssistantMemory, MemoryOrigin, MemoryRange, Project, Source } from '../../shared/model'
import { resultKeyDown } from '../../shared/resultNavigation'
import { ToolbarIcon, ToolbarText } from '../../shared/ToolbarButton'
import { Cite, TaskPanel } from '../../shared/ui'
import { hasResult } from '../experiments/comparisonData'
import { duplicateRunNames } from '../experiments/runNames'
import { noteTitle } from '../notes/markdown'
import { WebCitation } from '../web/WebCitation'
import type { Hit } from '../workspace/find'
import { linePosition } from '../writing/focusPassage'
import {
  maxMemorySources,
  maxSourceQuote,
  memoryOrigins,
  originRecord,
  originState,
  quoteParts,
  requestedOrigin,
  reviewSelection,
  sourceFieldNames,
  type OriginProject,
  type OriginRecord,
} from './memoryOrigin'

type Row = { kind: MemoryOrigin['kind']; id: string; title: string; text: string }
const key = (row: Pick<Row, 'kind' | 'id'>) => row.kind + ':' + row.id

function choices(p: OriginProject) {
  const names = duplicateRunNames(p.runs)
  const rows: Row[] = []
  for (const note of p.notes) {
    const text = note.text.trim() || note.source?.quote || note.web?.quote
    if (text?.trim()) rows.push({ kind: 'note', id: note.id, title: noteTitle(note), text })
  }
  for (const run of p.runs)
    if (hasResult(run))
      rows.push({ kind: 'run', id: run.id, title: names.get(run.id) ?? run.name, text: run.result })
  return rows
}

type Props = {
  project: OriginProject
  origin?: MemoryOrigin
  onChange: (value?: MemoryOrigin) => void
}

function OriginPicker({
  project,
  used,
  onChange,
  onClose,
}: Pick<Props, 'project' | 'onChange'> & {
  used: MemoryOrigin[]
  onClose: () => void
}) {
  const [query, search] = useState('')
  const [current, select] = useState<string>()
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const all = useMemo(() => {
    const skipped = new Set(used.map(key))
    return choices(project).filter((row) => !skipped.has(key(row)))
  }, [project, used])
  const term = query.trim().toLowerCase()
  const rows = term
    ? all.filter((row) => row.title.toLowerCase().includes(term) || row.text.toLowerCase().includes(term))
    : all
  const active = rows.findIndex((r) => key(r) === current)
  function choose(row: Row) {
    const record = originRecord(project, row)
    if (!record?.version) return
    onChange({ kind: row.kind, id: row.id, version: record.version })
    onClose()
  }
  return (
    <TaskPanel title="关联出处" onClose={onClose}>
      <input
        className="field"
        data-focus
        type="search"
        aria-label="搜索笔记或实验结果"
        placeholder="搜索笔记或实验结果"
        aria-controls={id}
        aria-activedescendant={active >= 0 ? id + '-' + active : undefined}
        value={query}
        onChange={(event) => {
          search(event.target.value)
          select(undefined)
          if (list.current) list.current.scrollTop = 0
        }}
        onKeyDown={(event) =>
          resultKeyDown(
            event,
            rows,
            current,
            key,
            (row, index) => {
              select(key(row))
              list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
            },
            choose,
          )
        }
      />
      <div ref={list} className="scroller results" id={id}>
        {rows.map((row, i) => (
          <button
            className="list-row memory-option"
            id={id + '-' + i}
            key={key(row)}
            aria-current={i === active ? 'location' : undefined}
            onClick={() => choose(row)}
          >
            {row.kind === 'note' ? <NotebookText /> : <FlaskConical />}
            <span className="fill">
              <span className="cut">{row.title}</span>
              <span className="muted cut">{row.text.slice(0, 240)}</span>
            </span>
          </button>
        ))}
        {!rows.length && (
          <p className="muted">
            {all.length
              ? '没有匹配的记录'
              : used.length
                ? '暂无其他笔记或实测结果'
                : '暂无可关联的笔记或实测结果'}
          </p>
        )}
      </div>
    </TaskPanel>
  )
}

type QuoteField = MemoryRange['field']

// Textareas represent CRLF as LF. Only translate a verified range for this version.
function selectionText(record: OriginRecord, field: QuoteField, origin?: MemoryOrigin) {
  const range = origin?.version === record.version ? origin.range : undefined
  const raw = record.parts[field] ?? ''
  const text = raw.replace(/\r\n?/g, '\n')
  if (field !== range?.field) return { field, text, quote: '' }
  const start = raw.slice(0, range.start).replace(/\r\n/g, '\n').length
  const end = start + raw.slice(range.start, range.end).replace(/\r\n/g, '\n').length
  return { field, text, selected: { start, end }, quote: text.slice(start, end) }
}

type QuoteProps = Props & { record: OriginRecord; onClose: () => void }

function QuotePicker({ project, record, origin, onChange, onClose }: QuoteProps) {
  const fields = (Object.keys(record.parts) as QuoteField[]).filter((key) => record.parts[key]?.trim())
  const [selection, setSelection] = useState(() => {
    const saved = origin?.range?.field
    // A new excerpt note has the same text as the original citation.
    const original = fields.find((key) => key !== 'text' && record.parts[key] === record.parts.text)
    return selectionText(record, saved && fields.includes(saved) ? saved : original ?? fields[0], origin)
  })
  const { text, field, selected } = selection
  const [quote, setQuote] = useState(selection.quote)
  const [issue, setIssue] = useState('')
  const source = useRef<HTMLTextAreaElement>(null)
  // Native readOnly disables caret navigation and Shift selection in desktop
  // WebViews. Block changes at beforeinput, keeping native text navigation.
  useLayoutEffect(() => {
    const field = source.current!
    const block = (event: Event) => event.preventDefault()
    field.addEventListener('beforeinput', block)
    if (selected) {
      field.setSelectionRange(selected.start, selected.end)
      if (field.scrollHeight > field.clientHeight)
        field.scrollTop = linePosition(field, selected.start) - field.clientHeight / 3
    }
    return () => field.removeEventListener('beforeinput', block)
  }, [selected, field])
  function select(text: string) {
    setIssue('')
    setQuote(text)
  }
  function switchField(key: QuoteField) {
    if (field === key) return
    const next = selectionText(record, key, origin)
    setSelection(next)
    select(next.quote)
  }
  function confirm() {
    try {
      const current = requestedOrigin(project, {
        ...(record.kind === 'note' ? { noteId: record.id } : { runId: record.id }),
        sourceQuote: quote,
        sourceField: field,
      })
      if (!current || current.version !== record.version) throw Error('出处已变化，请重新选择原文。')
      onChange(current)
      onClose()
    } catch (error) {
      setIssue(error instanceof Error ? error.message : '请重新选择原文。')
    }
  }
  const label = record.kind === 'run' ? '实测结果' : '笔记原文'
  return (
    <TaskPanel title="选择原文" onClose={onClose}>
      <span className="muted cut">
        {label} · {record.title}
      </span>
      {fields.length > 1 && (
        <div className="segments wrap" role="group" aria-label="摘录位置">
          {fields.map((key) => (
            <button key={key} aria-pressed={field === key} onClick={() => switchField(key)}>
              {sourceFieldNames[key]}
            </button>
          ))}
        </div>
      )}
      <textarea
        key={field}
        data-focus
        ref={source}
        aria-readonly="true"
        spellCheck={false}
        rows={8}
        className="quote memory-select"
        aria-label={label}
        value={text}
        onChange={(event) => {
          event.currentTarget.value = text
        }}
        onSelect={({ currentTarget: el }) => {
          if (el.selectionEnd - el.selectionStart > maxSourceQuote) {
            setQuote('')
            setIssue('请将选段缩短到 800 个字符以内。')
          } else select(el.value.slice(el.selectionStart, el.selectionEnd))
        }}
      />
      <textarea
        rows={3}
        className="field"
        aria-label="摘录原文"
        placeholder="在上方选中文字，或在这里输入原句"
        value={quote}
        onChange={(event) => select(event.target.value)}
      />
      {issue && <p role="alert">{issue}</p>}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button className="btn primary" disabled={!quote.trim()} onClick={confirm}>
          使用选段
        </button>
      </div>
    </TaskPanel>
  )
}

export function OriginEditor({
  project,
  origins,
  onChange,
}: {
  project: OriginProject
  origins: MemoryOrigin[]
  onChange: (origins: MemoryOrigin[]) => void
}) {
  const [editing, edit] = useState<number>()
  const list = useRef<HTMLDivElement>(null)
  const focus = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (focus.current === undefined) return
    const row = list.current?.children[Math.min(focus.current, Math.max(0, origins.length - 1))]
    const target = row?.querySelector<HTMLButtonElement>('.ghost')
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'center', inline: 'nearest' })
    focus.current = undefined
  }, [origins])
  function change(i: number, origin?: MemoryOrigin) {
    const next = origins.slice()
    if (origin) next[i] = origin
    else next.splice(i, 1)
    if (!origin || editing !== undefined) focus.current = i
    onChange(next)
  }
  const rows = origins.length ? origins : [undefined]
  return (
    <div ref={list} className="memory-origins">
      {rows.map((origin, i) => (
        <OriginRow
          key={origin ? key(origin) : 'empty'}
          project={project}
          origin={origin}
          onChange={(value) => change(i, value)}
          pick={() => edit(i)}
          add={
            origin && i === origins.length - 1 && origins.length < maxMemorySources
              ? () => edit(origins.length)
              : undefined
          }
          index={origins.length > 1 ? i + 1 : undefined}
        />
      ))}
      {origins.length > 1 && <p className="hint">任一出处变化后暂停使用。自动使用时不附带原文。</p>}
      {editing !== undefined && (
        <OriginPicker
          project={project}
          used={origins.filter((_, i) => i !== editing)}
          onClose={() => edit(undefined)}
          onChange={(value) => change(editing, value)}
        />
      )}
    </div>
  )
}

function OriginRow({
  project,
  origin,
  onChange,
  pick,
  add,
  index,
}: Props & {
  pick: () => void
  add?: () => void
  index?: number
}) {
  const [selecting, choose] = useState<OriginRecord>()
  const info = useMemo(() => origin && originState(project, origin), [project, origin])
  const record = info?.record
  const review = useMemo(
    () => record && origin && info?.status === 'changed' ? reviewSelection(record, origin) : undefined,
    [record, origin, info?.status],
  )
  const context = record && review && quoteParts(record, review.origin.range, true)
  const highlight = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const mark = highlight.current
    const box = mark?.parentElement
    if (!mark || !box) return
    const top = mark.getBoundingClientRect().top - box.getBoundingClientRect().top
    box.scrollTop += top - box.clientHeight / 3
  }, [review])
  const action = origin ? '更换出处' : '关联出处'
  const label = record ? record.hit.category + ' · ' + record.title : action
  return (
    <div className="memory-origin" role="group" aria-label={index ? '出处 ' + index : '记忆出处'}>
      <div className="row">
        <ToolbarText className="ghost" aria-label={action} title={label} onClick={pick}>
          <Link2 />
          <span className="cut">{label}</span>
        </ToolbarText>
        {record?.version && (
          <ToolbarIcon label={origin?.range ? '重新选择原文' : '选择原文'} onClick={() => choose(record)}>
            <Quote />
          </ToolbarIcon>
        )}
        {record && info.quote && (
          <ToolbarIcon
            label="关联整条记录"
            onClick={() => onChange({ kind: record.kind, id: record.id, version: record.version })}
          >
            <FileText />
          </ToolbarIcon>
        )}
        {origin && (
          <ToolbarIcon label="解除关联" onClick={() => onChange(undefined)}>
            <Link2Off />
          </ToolbarIcon>
        )}
        {add && (
          <ToolbarIcon label="添加出处" onClick={add}>
            <Plus />
          </ToolbarIcon>
        )}
      </div>
      {info?.status === 'missing' && (
        <p className="hint" role="status">
          出处已移除。请更换出处或解除关联。
        </p>
      )}
      {record && (
        <>
          <p className="quote" tabIndex={0}>
            {context ? (
              <>
                {context.prefix}
                <mark ref={highlight}>{context.quote}</mark>
                {context.suffix}
              </>
            ) : (
              info.quote ?? (record.text || '原记录已清空')
            )}
          </p>
          {info.status === 'changed' ? (
            <div className="row between wrap">
              <span className="hint" role="status">
                {review ? '原句仍在，请核对上下文。' : '出处已变化，核对前暂停使用。'}
              </span>
              {review ? (
                <button className="link" onClick={() => onChange(review.origin)}>
                  已核对，保留选段
                </button>
              ) : record.version && (
                <button
                  className="link"
                  onClick={() => onChange({ kind: record.kind, id: record.id, version: record.version })}
                >
                  {origin?.range ? '核对后关联整条记录' : '已核对当前版本'}
                </button>
              )}
            </div>
          ) : (
            !index && (
              <p className="hint">
                {info.quote
                  ? (origin?.range?.field === 'pdf' || origin?.range?.field === 'web'
                      ? sourceFieldNames[origin.range.field] + ' · '
                      : '') + '已关联选段，自动使用时不附带原文。'
                  : '出处变化后暂停使用。自动使用记忆时不会附带原文。'}
              </p>
            )
          )}
        </>
      )}
      {selecting && (
        <QuotePicker
          record={selecting}
          origin={review?.origin ?? (info?.quote ? origin : undefined)}
          project={project}
          onClose={() => choose(undefined)}
          onChange={onChange}
        />
      )}
    </div>
  )
}

type LinkProps = {
  project: Project
  pick?: (hit: Hit) => void
  openSource?: (source: Source) => void
}

export function OriginLinks({ memory, ...props }: LinkProps & { memory: AssistantMemory }) {
  return memoryOrigins(memory).map((origin) => (
    <OriginLink key={key(origin)} origin={origin} {...props} />
  ))
}

function OriginLink({
  project,
  origin,
  pick,
  openSource,
}: LinkProps & { origin: MemoryOrigin }) {
  const { record, status, quote, pdf } = originState(project, origin)
  if (!record) return <span className="hint">出处已移除 · 待核对</span>
  const label = record.hit.category + ' · ' + record.title
  const web = quote && origin.range?.field === 'web' ? project.notes.find((n) => n.id === origin.id)?.web : undefined
  return (
    <div className="memory-link">
      {pick ? (
        <ToolbarText
          className="link"
          title={label}
          aria-label={'查看出处 ' + label}
          onClick={() =>
            pick(
              quote && origin.range?.field === 'text'
                ? { ...record.hit, noteMatch: { id: record.id, start: origin.range.start, quote } }
                : quote && origin.range?.field === 'result'
                  ? { ...record.hit, runMatch: origin }
                  : record.hit,
            )
          }
        >
          <Link2 />
          <span className="cut">{label}</span>
        </ToolbarText>
      ) : (
        <span className="hint cut">{label}</span>
      )}
      {status === 'changed' && <span className="hint">出处已变化 · 待核对</span>}
      {quote && origin.range?.field === 'pdf' && !pdf && <span className="hint">原文不在当前文献库</span>}
      {pdf && openSource && <Cite project={project} source={pdf} onOpen={openSource} />}
      {web && <WebCitation source={web} />}
      {quote && (
        <details>
          <summary className="hint">{record.kind === 'note' ? '摘录原文' : '实测原文'}</summary>
          <p className="quote" tabIndex={0}>
            {quote}
          </p>
        </details>
      )}
    </div>
  )
}
