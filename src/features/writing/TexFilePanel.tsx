import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  FileCode2,
  FilePlus2,
  FileSearch,
  FileText,
  FileUp,
  Search,
  X,
  ArrowUpRight,
  Quote,
  Trash2,
  Check,
} from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import {
  currentDraft,
  paperTab,
  type Draft,
  type EditProject,
  type Project,
  type TexFile,
} from '../../shared/model'
import type { Hit } from '../workspace/find'
import { revealTexPosition } from './focusPassage'
import { writeTexPosition } from '../workspace/edits'
import {
  addTexFiles,
  mainFile,
  texCursor,
  readTexFiles,
  texExtensions,
  texFileList,
  updateTexFile,
  importTexProject,
} from './texFiles'
import { addManuscript } from './importText'
import { referenceIndexForTex, texPaperIndex, type TexReference } from './texReferences'
import { canCite, insertTexCitation } from './texCitation'
import { sourceView } from './texWriter'
import './texFiles.css'

type Position = { top: number; at?: number; end?: number; backward?: boolean; modified?: number }
export function useTexFiles(
  d: Draft,
  edit: EditProject,
  openSource: (at?: number) => void,
  clear: () => void,
) {
  const [panel, setPanel] = useState<{ id: string; shown: boolean }>()
  const [selected, select] = useState<{ id: string; name: string; offset?: number; length?: number }>()
  const handled = useRef<typeof selected>(undefined)
  const holder = useRef<HTMLElement>(null)
  const positions = useRef(new Map<string, Position>())
  const last = useRef<{ id: string; key: string; index: number } | undefined>(undefined)
  function locate(row: TexReference) {
    const prior = last.current
    const index = prior?.id === d.id && prior.key === row.key ? (prior.index + 1) % row.uses.length : 0
    last.current = { id: d.id, key: row.key, index }
    const at = row.uses[index]
    go(at.file, at.offset, at.length)
  }
  const file = d.texProject?.files.find((f) => f.name === d.cursor?.tex?.name)
  const name = file?.name ?? mainFile(d)
  const shown = panel?.id === d.id ? panel.shown : !!d.texProject?.files.length
  const toggle = () => {
    if (!shown && holder.current && holder.current.clientWidth < 610)
      holder.current.closest('.scroller')?.scrollTo(0, 0)
    setPanel({ id: d.id, shown: !shown })
  }
  function go(next: string, offset?: number, length?: number) {
    const pane = holder.current?.closest<HTMLElement>('.scroller')
    const field = holder.current?.querySelector<HTMLTextAreaElement>('.tex-source')
    if (pane)
      positions.current.set(d.id + '/' + name, {
        top: pane.scrollTop,
        at: field?.selectionStart,
        end: field?.selectionEnd,
        backward: field?.selectionDirection === 'backward',
        modified: d.modified,
      })
    clear()
    if (next === mainFile(d) && (offset !== undefined || d.texProject)) openSource(offset)
    const previous = positions.current.get(d.id + '/' + next)
    const at = offset ?? previous?.at ?? 0
    const end = offset === undefined && previous?.modified === d.modified ? previous?.end : undefined
    edit(
      writeTexPosition(
        d.id,
        texCursor(d, {
          name: next,
          offset: at,
          ...(end && end > at && { end, backward: previous?.backward }),
        }),
      ),
    )
    select({ id: d.id, name: next, offset, length })
    if (holder.current && holder.current.clientWidth < 610) setPanel({ id: d.id, shown: false })
  }
  useLayoutEffect(() => {
    if (!selected || selected === handled.current || selected.id !== d.id || selected.name !== name) return
    handled.current = selected
    const pane = holder.current?.closest<HTMLElement>('.scroller')
    const field = holder.current?.querySelector<HTMLTextAreaElement>('.tex-source')
    if (!pane) return
    const previous = positions.current.get(d.id + '/' + name)
    const at = Math.min(field?.value.length ?? 0, selected.offset ?? previous?.at ?? 0)
    if (field) {
      field.focus({ preventScroll: true })
      const target = field.value
        .slice(at, at + 350)
        .match(/^(?:@[a-z]+\s*[{(][^,\n]+|\\[a-zA-Z]+\*?(?:\[[^\]]*\]){0,2}\{[^{}]*\})/i)?.[0]
      field.setSelectionRange(
        at,
        selected.offset === undefined
          ? previous?.modified === d.modified
            ? (previous?.end ?? at)
            : at
          : at + (selected.length ?? target?.length ?? 0),
        selected.offset === undefined && previous?.backward ? 'backward' : 'forward',
      )
    }
    if (selected.offset !== undefined && field) revealTexPosition(field, at)
    else pane.scrollTop = previous?.top ?? 0
  }, [selected, d.id, d.modified, name])
  return { holder, shown, toggle, name, file, go, locate }
}
type Props = {
  project: Project
  edit: EditProject
  pick: (hit: Hit) => void
  nav: ReturnType<typeof useTexFiles>
  notify: (s: string) => void
}

export function TexFilePanel({ project, edit, nav, notify, pick }: Props) {
  const d = currentDraft(project)
  const input = useRef<HTMLInputElement>(null)
  const [adding, add] = useState(false)
  const [filename, setName] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [searching, search] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, more] = useState(60)
  const [removing, confirm] = useState<TexFile>()
  // Cursor and scroll changes should not reparse every chapter and bibliography.
  const { papers, removedPapers } = project
  const library = useMemo(() => texPaperIndex(papers), [papers])
  const { id, title, blocks, tex, texProject, frozenPapers, versions } = d
  const deferred = useDeferredValue(
    useMemo(
      () => ({ id, title, blocks, tex, texProject, frozenPapers, versions }),
      [id, title, blocks, tex, texProject, frozenPapers, versions],
    ),
  )
  const { entries, warnings } = useMemo(
    () => referenceIndexForTex({ papers, removedPapers }, deferred, false, library),
    [papers, removedPapers, deferred, library],
  )
  const term = query.trim().toLowerCase()
  const filtered = useMemo(
    () =>
      term
        ? entries.filter((r) =>
            [r.key, r.authors, r.title, r.year, r.doi, r.file].join(' ').toLowerCase().includes(term),
          )
        : entries,
    [term, entries],
  )
  function original(entry: TexReference) {
    // A deferred search result can still be visible while the .bib is being edited.
    const fresh = referenceIndexForTex(project, d).entries.find(
      (r) => r.file === entry.file && r.key === entry.key,
    )
    if (!fresh?.paperId || fresh.paperId !== entry.paperId) return notify('书目或原文已变化，请重新选择。')
    pick({ tab: paperTab(fresh.paperId), title: fresh.title, category: '文献' })
  }
  function cite(entry: TexReference) {
    const input = nav.holder.current?.querySelector<HTMLTextAreaElement>('.tex-source')
    const view = input ? undefined : sourceView(project, d)
    const block = view?.spans.find((s) => s.id === d.cursor?.blockId)
    const position =
      input?.selectionEnd ?? (block && d.cursor && block.start + (d.cursor.end ?? d.cursor.offset))
    if (position === undefined) return notify('请先将光标放在正文中。')
    const expected = input?.value ?? view!.text
    const fileName = nav.name
    try {
      let cursor: number | undefined
      edit((p) => {
        if (p.draftId !== d.id || p.id !== project.id) return
        cursor = insertTexCitation(p, currentDraft(p), {
          fileName,
          citationKey: entry.key,
          entry,
          expected,
          position,
        }).cursor
      })
      if (cursor !== undefined) nav.go(fileName, cursor, 0)
    } catch (e) {
      notify(e instanceof Error ? e.message : '未能插入引用。')
    }
  }
  function append(files: TexFile[]) {
    let added = false
    try {
      edit((p) => {
        if (p.draftId !== d.id || p.id !== project.id) return
        addTexFiles(currentDraft(p), files)
        added = true
      })
      if (!added) return
      fail('')
      add(false)
      setName('')
      nav.go(files[0].name)
    } catch (e) {
      fail(e instanceof Error ? e.message : '未能添加文件。')
    }
  }
  async function load(files: File[]) {
    wait(true)
    try {
      const data = await readTexFiles(files)
      if (
        data.some((f) => /^[^/]+\.tex$/i.test(f.name) && /(?:^|\n)\s*\\documentclass\b/.test(f.text)) &&
        !d.texProject &&
        !d.tex &&
        d.blocks.length === 1 &&
        !d.blocks[0].text &&
        !d.blocks[0].image &&
        !d.blocks[0].figure
      ) {
        const preview = importTexProject(data)
        edit((p) => {
          if (p.id === project.id && p.draftId === d.id)
            addManuscript(p, preview, preview.title || preview.texProject!.main.replace(/\.tex$/i, ''))
        })
      } else append(data)
    } catch (e) {
      fail(e instanceof Error ? e.message : '未能读取文件。')
    } finally {
      wait(false)
    }
  }
  function remove() {
    const file = nav.file
    if (!file || removing?.name !== file.name || removing.text !== file.text) return
    edit((p) => {
      if (p.draftId === d.id) updateTexFile(currentDraft(p), file.name, undefined, file.text)
    })
    nav.go(mainFile(d))
    confirm(undefined)
    notify('已移除 ' + file.name + '，可撤销')
  }
  return (
    <aside className="tex-files" aria-label="LaTeX 文件和参考文献">
      <div className="tex-file-group">
        <div className="row tex-group-head">
          <strong className="fill">文件</strong>
          <input
            type="file"
            hidden
            accept={texExtensions}
            multiple
            ref={input}
            aria-label="添加 LaTeX 文件"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              e.target.value = ''
              if (files.length) void load(files)
            }}
          />
          <ToolbarIcon
            label="新建源文件"
            onClick={() => {
              add(!adding)
              fail('')
            }}
          >
            <FilePlus2 />
          </ToolbarIcon>
          <ToolbarIcon label="添加已有文件" disabled={busy} onClick={() => input.current?.click()}>
            <FileUp />
          </ToolbarIcon>
          {nav.file && (
            <ToolbarIcon label="移除当前文件" onClick={() => confirm(nav.file)}>
              <Trash2 />
            </ToolbarIcon>
          )}
        </div>
        {nav.file && removing === nav.file && (
          <div className="row tex-inline">
            <span className="cut fill">移除 {nav.file.name}？</span>
            <ToolbarIcon label="取消移除" onClick={() => confirm(undefined)}>
              <X />
            </ToolbarIcon>
            <ToolbarIcon label="确认移除文件" onClick={remove}>
              <Check />
            </ToolbarIcon>
          </div>
        )}
        {adding && (
          <form
            className="row tex-inline"
            onSubmit={(e) => {
              e.preventDefault()
              append([{ name: filename.trim(), text: '' }])
            }}
          >
            <input
              className="fill"
              aria-label="文件名"
              placeholder="chapter.tex 或 refs.bib"
              autoFocus
              value={filename}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  add(false)
                  fail('')
                }
              }}
            />
            <ToolbarIcon label="创建文件" type="submit" disabled={!filename.trim()}>
              <Check />
            </ToolbarIcon>
          </form>
        )}
        {error && (
          <p role="alert" className="red">
            {error}
          </p>
        )}
        <div className="tex-list">
          {texFileList(d).map((f) => (
            <button
              type="button"
              className="tex-file row"
              key={f.name}
              aria-label={f.name}
              aria-current={f.name === nav.name ? 'true' : undefined}
              onClick={() => nav.go(f.name)}
            >
              {f.main ? <FileText /> : /\.bib$/i.test(f.name) ? <BookOpen /> : <FileCode2 />}
              <span className="cut fill">{f.name}</span>
              {f.main && <small>主文件</small>}
            </button>
          ))}
        </div>
      </div>
      <div className="tex-refs">
        <div className="row tex-group-head">
          <strong>参考文献</strong>
          <span className="muted fill">{entries.length}</span>
          <ToolbarIcon
            label={searching ? '关闭书目搜索' : '搜索参考文献'}
            onClick={() => {
              search(!searching)
              setQuery('')
            }}
          >
            {searching ? <X /> : <Search />}
          </ToolbarIcon>
        </div>
        {searching && (
          <div className="tex-inline">
            <input
              autoFocus
              aria-label="筛选参考文献"
              placeholder="标题、作者、引用键"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  search(false)
                  setQuery('')
                }
              }}
            />
          </div>
        )}
        <div className="tex-list">
          {warnings.map((w) => (
            <p className="red" key={w} role="alert">
              {w}
            </p>
          ))}
          {!filtered.length && (
            <p className="muted">{query ? '无匹配的文献' : '添加 .bib 文件或在文稿中插入引用'}</p>
          )}
          {filtered.slice(0, limit).map((r, i) => (
            <div key={r.file + '/' + r.key + '/' + i} className="tex-ref">
              <button
                className="tex-ref-entry"
                aria-label={'查看书目 ' + r.key}
                onClick={() => nav.go(r.file, r.offset)}
              >
                <span className={'cut tex-ref-key' + (r.missing || r.duplicate ? ' red' : '')}>
                  {r.key}
                  {r.duplicate ? ' · 重复' : ''}
                </span>
                <span className="tex-ref-title">{r.title || '未填写标题'}</span>
                {(r.authors || r.year) && (
                  <span className="muted cut">{[r.year, r.authors].filter(Boolean).join(' · ')}</span>
                )}
              </button>
              <div className="tex-ref-actions row">
                {r.uses.length > 0 && (
                  <button
                    className="tex-ref-use"
                    aria-label={'定位引用 ' + r.key}
                    onClick={() => nav.locate(r)}
                  >
                    {r.uses.length}
                    <ArrowUpRight />
                  </button>
                )}
                {r.paperId && (
                  <ToolbarIcon
                    label={'打开原文 ' + r.key}
                    title={
                      r.matchedBy === 'source'
                        ? '打开原文'
                        : '打开原文 · ' + (r.matchedBy === 'doi' ? 'DOI 一致' : '题名和年份一致')
                    }
                    onClick={() => original(r)}
                  >
                    <FileSearch />
                  </ToolbarIcon>
                )}
                {/\.tex$/i.test(nav.name) && canCite(r) && (
                  <ToolbarIcon label={'插入引用 ' + r.key} onClick={() => cite(r)}>
                    <Quote />
                  </ToolbarIcon>
                )}
              </div>
            </div>
          ))}
          {filtered.length > limit && (
            <button className="ghost" onClick={() => more(limit + 60)}>
              显示更多
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}
