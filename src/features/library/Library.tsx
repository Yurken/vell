import { useMemo, useState } from 'react'
import { ChevronsLeft, Columns2, Download, FileText, Pencil, Plus, Quote, Search } from 'lucide-react'
import { paperTab, type Paper } from '../../shared/model'
import { download } from '../../shared/files'
import { Cite, IconButton, Title } from '../../shared/ui'
import { MetadataDialog, ComparisonDialog } from './LibraryDialogs'
import {
  columns,
  keys,
  filterPapers,
  groupExcerpts,
  exportMatrix,
  tagsOf,
  effectiveSelection,
  updateCell,
  type EditCell,
  type Extract,
  type LibraryProps,
} from './shared'
import './library.css'

function Matrix({
  papers,
  excerpts,
  controls,
}: {
  papers: Paper[]
  excerpts: Map<string, Extract[]>
  controls: LibraryProps
}) {
  const { go, edit, notify, onImport, openSource, onInsert, project } = controls
  const [cell, setCell] = useState<EditCell>()
  return (
    <>
      <Title
        actions={
          <>
            <button className="btn" onClick={() => go('papers')}>
              <ChevronsLeft />
              选择文献
            </button>
            {!!papers.length && (
              <button
                className="btn"
                onClick={() => download(project.name + '-文献对比.md', exportMatrix(papers), 'text/markdown')}
              >
                <Download />
                导出 Markdown
              </button>
            )}
          </>
        }
      >
        文献对比
      </Title>
      {!papers.length ? (
        <div className="empty">
          <button className="btn primary" onClick={onImport}>
            <Plus />
            导入 PDF
          </button>
        </div>
      ) : (
        <div className="lib-overflow">
          <table className="lib-table">
            <thead>
              <tr>
                <th>文献</th>
                {keys.map((k) => (
                  <th key={k}>{columns[k]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {papers.map((paper) => (
                <tr key={paper.id}>
                  <th scope="row">
                    <button className="lib-open" onClick={() => go(paperTab(paper.id))}>
                      {paper.title}
                    </button>
                    {(paper.authors || paper.year) && (
                      <div className="lib-meta">
                        {[paper.authors, paper.year].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </th>
                  {keys.map((field) => {
                    const source = paper.evidence?.[field]
                    return (
                      <td key={field}>
                        <button
                          className={'lib-cell' + (paper[field] ? '' : ' muted')}
                          aria-label={'编辑' + columns[field] + ' · ' + paper.title}
                          onClick={() => setCell({ paper, field })}
                        >
                          {paper[field] || '待填写'}
                          <Pencil aria-hidden />
                        </button>
                        {source && (
                          <div className="row lib-source">
                            <button className="cite" title={source.quote} onClick={() => openSource(source)}>
                              第 {source.page} 页
                            </button>
                            <IconButton label="引用原文到文稿" onClick={() => onInsert(source)}>
                              <Quote />
                            </IconButton>
                          </div>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cell && (
        <ComparisonDialog
          cell={cell}
          excerpts={excerpts.get(cell.paper.id) ?? []}
          onClose={() => setCell(undefined)}
          save={(text, source) => {
            edit((p) => {
              const paper = p.papers.find((item) => item.id === cell.paper.id)
              if (paper) updateCell(paper, cell.field, text, source)
            })
            setCell(undefined)
            notify('已更新' + columns[cell.field])
          }}
        />
      )}
    </>
  )
}

function Excerpts({
  notes,
  project,
  openSource,
  onInsert,
}: Pick<LibraryProps, 'project' | 'openSource' | 'onInsert'> & {
  notes: Extract[]
}) {
  return (
    <details className="lib-excerpts">
      <summary>{notes.length} 条摘录</summary>
      {notes.map((note) => (
        <div className="lib-excerpt" key={note.id}>
          <p>{note.text}</p>
          <div className="row">
            <Cite project={project} source={note.source} onOpen={openSource} />
            <button className="btn" onClick={() => onInsert(note.source)}>
              <Quote />
              用于文稿
            </button>
          </div>
        </div>
      ))}
    </details>
  )
}

export function Library(props: LibraryProps) {
  const { project, go, edit, onImport, notify, openSource, onInsert } = props
  const { papers, filter } = project
  const [editing, setEditing] = useState<Paper>()
  const excerpts = useMemo(() => groupExcerpts(project.notes), [project.notes])
  const selected = effectiveSelection(project)
  const matches = useMemo(() => filterPapers(papers, excerpts, filter), [papers, excerpts, filter])
  const setFilter = (value: string) =>
    edit((p) => {
      p.filter = value
    })
  function toggle(id: string) {
    edit((p) => {
      const ids = effectiveSelection(p)
      if (ids.has(id)) ids.delete(id)
      else ids.add(id)
      p.comparisonIds = [...ids]
    })
  }
  function compare() {
    if (!selected.size && filter.trim())
      edit((p) => {
        p.comparisonIds = matches.map((paper) => paper.id)
      })
    go('matrix')
  }
  if (project.view === 'matrix') {
    const rows = selected.size ? papers.filter((p) => selected.has(p.id)) : papers
    return (
      <div className="page lib-root">
        <Matrix key={project.id} papers={rows} excerpts={excerpts} controls={props} />
      </div>
    )
  }
  return (
    <div className="page lib-root">
      <Title
        actions={
          <>
            {!!papers.length && (
              <button className="btn" disabled={!matches.length && !selected.size} onClick={compare}>
                <Columns2 />
                对比文献{selected.size ? ' · ' + selected.size : ''}
              </button>
            )}
            <button className="btn primary" onClick={onImport}>
              <Plus />
              导入 PDF
            </button>
          </>
        }
      >
        文献库
      </Title>
      {!papers.length ? (
        <div className="empty">将 PDF 拖入此处</div>
      ) : (
        <>
          <div className="row lib-controls">
            <label className="row lib-search fill">
              <Search aria-hidden />
              <input
                type="search"
                className="field"
                aria-label="筛选文献"
                placeholder="搜索标题、作者、标签或摘录"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
            <span className="muted">{matches.length} 篇</span>
            {selected.size > 0 && (
              <button
                className="btn"
                onClick={() =>
                  edit((p) => {
                    p.comparisonIds = []
                  })
                }
              >
                清除选择
              </button>
            )}
          </div>
          {!matches.length && (
            <div className="empty">
              未找到文献{' '}
              <button className="btn" onClick={() => setFilter('')}>
                清除筛选
              </button>
            </div>
          )}
          {matches.map((paper) => {
            const notes = excerpts.get(paper.id)
            const meta = [paper.authors, paper.year, paper.doi].filter(Boolean).join(' · ')
            return (
              <div className="list-row lib-entry" key={paper.id}>
                <input
                  className="lib-select"
                  type="checkbox"
                  aria-label={'选择 ' + paper.title}
                  checked={selected.has(paper.id)}
                  onChange={() => toggle(paper.id)}
                />
                <FileText className="lib-file" aria-hidden />
                <div className="fill">
                  <button className="lib-open" onClick={() => go(paperTab(paper.id))}>
                    {paper.title}
                  </button>
                  {meta && <div className="lib-meta">{meta}</div>}
                  {!!paper.tags && (
                    <div className="lib-tags">
                      {tagsOf(paper.tags).map((tag) => (
                        <button key={tag} onClick={() => setFilter(tag)}>
                          {tag}
                        </button>
                      ))}
                    </div>
                  )}
                  {notes && (
                    <Excerpts notes={notes} project={project} openSource={openSource} onInsert={onInsert} />
                  )}
                </div>
                <span className="lib-meta lib-progress">第 {paper.page} 页</span>
                <IconButton label="编辑文献信息" onClick={() => setEditing(paper)}>
                  <Pencil />
                </IconButton>
              </div>
            )
          })}
        </>
      )}
      {editing && (
        <MetadataDialog
          paper={editing}
          onClose={() => setEditing(undefined)}
          save={(metadata) => {
            edit((p) => {
              const paper = p.papers.find((f) => f.id === editing.id)
              if (paper) Object.assign(paper, metadata)
            })
            setEditing(undefined)
            notify('已更新文献信息')
          }}
        />
      )}
    </div>
  )
}
