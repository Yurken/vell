import { ToolbarIcon } from '../../shared/ToolbarButton'
import { menuEvents, type OpenMenu } from '../../shared/ContextMenu'
import { useState } from 'react'
import {
  ChevronDown,
  FilePlus2,
  ListFilter,
  Folder,
  Pencil,
  FilePenLine,
  FileText,
  BookOpen,
  Highlighter,
  NotebookPen,
} from 'lucide-react'
import { paperTab, type Paper } from '../../shared/model'
import { Cite } from '../../shared/ui'
import { accessLabel, hasPdf, statusLabels, statusOf, type Entry } from './records'
import { columns, keys, tagsOf, type LibraryProps, type Extract } from './shared'
import type { Candidate } from './types'
import type { TopicRow } from './topics'
import { firstPage } from './pagination'

export function EntryRow({
  entry,
  original,
  pages,
  notes,
  topics,
  versions,
  review,
  selected,
  openMenu,
  controls,
  toggle,
  screen,
  edit,
  pair,
}: {
  entry: Entry
  original: Entry
  pages?: number
  notes?: Extract[]
  topics?: TopicRow[]
  versions?: Paper[]
  review: (to: string) => void
  selected: boolean
  openMenu?: OpenMenu
  controls: LibraryProps
  toggle: () => void
  edit: () => void
  screen: () => void
  pair: (item: Candidate) => void
}) {
  const { project, openSource, onInsert, go } = controls
  const status = statusOf(entry)
  const [expanded, expand] = useState(false)
  const pdf = hasPdf(entry) ? entry : undefined
  const marks = pdf?.annotations?.length
  const studies = pdf?.studies?.length
  const tags = tagsOf(entry.tags)
  const folders = topics?.filter(
    (t) =>
      expanded ||
      ((topics.length > 1 || t.topic.id !== project.libraryTopic) && !/^_?pdfs?$/i.test(t.topic.name)),
  )
  const preview =
    pdf?.result ||
    pdf?.method ||
    pdf?.dataset ||
    entry.abstract ||
    notes?.[0]?.title?.trim() ||
    notes?.[0]?.text ||
    pdf?.annotations?.find((a) => a.note)?.note
  const source = pdf?.result
    ? '结果'
    : pdf?.method
      ? '方法'
      : pdf?.dataset
        ? '数据集'
        : entry.abstract
          ? ''
          : '笔记'
  const inferred =
    entry.title !== original.title ||
    entry.authors !== original.authors ||
    entry.year !== original.year ||
    (!!entry.venue && !original.venue) ||
    (!!entry.abstract && !original.abstract)
  const toggleDetails = () => expand(!expanded)
  const detailsLabel = expanded ? '收起详情' : '文献详情'
  const size =
    pdf &&
    (pdf.size >= 1024 ** 2 ? (pdf.size / 1024 ** 2).toFixed(1) + ' MB' : Math.ceil(pdf.size / 1024) + ' KB')
  const showFileName =
    pdf &&
    !entry.venue &&
    !entry.authors &&
    !entry.doi &&
    !entry.bibKey &&
    entry.title !== pdf.fileName.replace(/\.pdf$/i, '')
  const resume = pdf && pdf.page > 1
  return (
    <div
      className="list-row lib-entry"
      data-selected={selected}
      data-expanded={expanded}
      {...(openMenu && menuEvents(entry.id, openMenu))}
    >
      <input
        className="lib-select"
        type="checkbox"
        aria-label={'选择 ' + entry.title}
        aria-haspopup={openMenu ? 'menu' : undefined}
        checked={selected}
        disabled={status === 'excluded'}
        onChange={toggle}
      />
      <div className="lib-date">
        <span>{entry.year || (pdf ? <FileText aria-label="PDF" /> : <BookOpen aria-label="书目" />)}</span>
        {pdf ? (
          <button className="lib-resume" data-resume={resume} onClick={() => go(paperTab(entry.id))}>
            <span className="lib-read-label">
              阅读全文 · 第 {pdf.page} 页{pages ? '，共 ' + pages + ' 页' : ''}
            </span>
            <span aria-hidden>
              {resume
                ? pages && pages >= pdf.page
                  ? pdf.page + ' / ' + pages
                  : '第 ' + pdf.page + ' 页'
                : pages
                  ? pages + ' 页'
                  : 'PDF'}
            </span>
            {resume && pages && pdf.page <= pages && (
              <span aria-hidden className="lib-position">
                <i style={{ width: (100 * pdf.page) / pages + '%' }} />
              </span>
            )}
          </button>
        ) : (
          <span className="lib-access">{accessLabel(entry)}</span>
        )}
      </div>
      <div className="fill lib-content">
        <div className="lib-heading">
          <button
            className="lib-open"
            aria-expanded={pdf ? undefined : expanded}
            onClick={() => (pdf ? go(paperTab(entry.id)) : toggleDetails())}
          >
            {entry.title}
          </button>
          <div className="lib-row-tools">
            {!hasPdf(entry) && (
              <ToolbarIcon label="补充全文" onClick={() => pair(entry)}>
                <FilePlus2 />
              </ToolbarIcon>
            )}
            <ToolbarIcon
              className="lib-detail-toggle"
              label={detailsLabel}
              aria-expanded={expanded}
              onClick={toggleDetails}
            >
              <ChevronDown />
            </ToolbarIcon>
          </div>
        </div>
        <div className="lib-byline">
          <div className="lib-bib fill">
            {entry.venue && <span className="lib-venue">{entry.venue}</span>}
            {entry.authors && <span>{entry.authors.replace(/;\s*/g, ', ')}</span>}
            {!entry.venue && !entry.authors && (
              <span>{entry.doi || entry.bibKey || (showFileName ? pdf.fileName : size)}</span>
            )}
          </div>
          <div className="lib-row-tools">
            {status === 'pending' && project.libraryFilter !== 'pending' ? (
              <ToolbarIcon
                className="lib-secondary"
                label={statusLabels[status]}
                title="筛选文献"
                onClick={screen}
              >
                <ListFilter />
              </ToolbarIcon>
            ) : (
              <button className="ghost lib-screen" onClick={screen}>
                {statusLabels[status]}
                <ChevronDown />
              </button>
            )}
            <ToolbarIcon className="lib-secondary" label="编辑文献信息" onClick={edit}>
              <Pencil />
            </ToolbarIcon>
          </div>
        </div>
        {!expanded && preview && (
          <button className="lib-snippet" onClick={toggleDetails}>
            {source && <span>{source}</span>}
            {preview}
          </button>
        )}
        {expanded && (
          <div className="lib-detail">
            {!!entry.abstract && (
              <p className="lib-abstract">
                {original.abstract ? '摘要' : '摘要节选'}&ensp;{entry.abstract}
              </p>
            )}
            {pdf &&
              keys.map(
                (k) =>
                  pdf[k] && (
                    <p key={k}>
                      {columns[k]}&ensp;{pdf[k]}
                    </p>
                  ),
              )}
            {entry.doi && <div>DOI&ensp;{entry.doi}</div>}
            {entry.bibKey && <div>引用键&ensp;{entry.bibKey}</div>}
            {pdf && (
              <div className="lib-filename">
                {!showFileName && pdf.fileName + ' · '}
                {size}
              </div>
            )}
            {inferred && <div className="lib-origin">含本机识别信息，未写入书目</div>}
            {!pdf && !entry.doi && !entry.bibKey && !entry.abstract && <div>仅有书目，尚未关联全文。</div>}
          </div>
        )}
        {!!versions?.length && hasPdf(entry) && (
          <details className="lib-excerpts">
            <summary>相关版本 · {versions.length}</summary>
            <div className="lib-meta">
              当前 · {entry.fileName} · {entry.id.slice(0, 8)}
            </div>
            {versions.map((item) => (
              <div className="row" key={item.id}>
                <button className="link lib-peer fill" onClick={() => go(paperTab(item.id))}>
                  {[item.title, item.year, item.fileName, item.id.slice(0, 8)].filter(Boolean).join(' · ')}
                </button>
                <button className="ghost" onClick={() => review(item.id)}>
                  核对版本
                </button>
              </div>
            ))}
          </details>
        )}
        {(!!tags.length || !!folders?.length || !!marks || !!studies) && (
          <div className="lib-tags">
            {!!marks && (
              <span className="lib-tally">
                <Highlighter />
                {marks} 处标注
              </span>
            )}
            {!!studies && (
              <span className="lib-tally">
                <NotebookPen />
                {studies} 条研读
              </span>
            )}
            {folders?.map(({ topic, path }) => (
              <button
                key={'folder-' + topic.id}
                className="lib-entry-topic"
                title={path}
                aria-label={'查看主题 · ' + path}
                onClick={(e) => {
                  e.currentTarget.closest('#middle > .scroller')?.scrollTo(0, 0)
                  controls.edit((p) => {
                    p.libraryTopic = topic.id
                    firstPage(p)
                  })
                }}
              >
                <Folder />
                {topic.name}
              </button>
            ))}
            {tags.map((tag) => (
              <button
                key={tag}
                onClick={(e) => {
                  e.currentTarget.closest('#middle > .scroller')?.scrollTo(0, 0)
                  controls.edit((p) => {
                    p.filter = tag
                    firstPage(p)
                  })
                }}
              >
                {tag}
              </button>
            ))}
          </div>
        )}
        {entry.screening?.reason && (
          <div className="lib-meta">
            {status === 'excluded' ? '排除' : '纳入'}理由 · {entry.screening.reason}
          </div>
        )}
        {notes && (
          <details className="lib-excerpts">
            <summary>{notes.length} 条摘录</summary>
            {notes.map((note) => (
              <div className="lib-excerpt" key={note.id}>
                {note.title?.trim() && (
                  <p>
                    <strong>{note.title}</strong>
                  </p>
                )}
                <p>{note.text}</p>
                <div className="row">
                  <Cite project={project} source={note.source} onOpen={openSource} />
                  <ToolbarIcon label="用于文稿" onClick={() => onInsert(note.source)}>
                    <FilePenLine />
                  </ToolbarIcon>
                </div>
              </div>
            ))}
          </details>
        )}
      </div>
    </div>
  )
}
