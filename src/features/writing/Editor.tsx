import { focusPassage } from './focusPassage'
import { DraftSources } from './DraftSources'
import { Manuscript } from './Manuscript'
import { SourceEditor } from './SourceEditor'
import { TexFilePanel, useTexFiles } from './TexFilePanel'
import { mainFile } from './texFiles'
import { FolderOpen } from 'lucide-react'
import { writeSource } from '../workspace/edits'
import { sourceView } from './texWriter'
import type { DraftHistory } from './history'
import { useDraftEditing } from './useDraftEditing'
import { lazy, Suspense, useLayoutEffect, useState } from 'react'
import { PassageControls } from './PassageControls'
import { validSelection, type PassageRange } from './passage'
import { BookOpen, ChevronDown, CodeXml, Download, History, Play, ListTree, Undo2, Redo2 } from 'lucide-react'
import {
  currentDraft,
  newBlock,
  type EditProject,
  type Project,
  type Source,
  type Draft,
  type Prepare,
} from '../../shared/model'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { Dialog } from '../../shared/ui'
import { DraftVersions } from './DraftVersions'
import type { Hit } from '../workspace/shared'
import { snapshot } from './shared'
import './editor.css'

const WritingActions = lazy(() => import('./WritingActions').then((m) => ({ default: m.WritingActions })))
const DraftManager = lazy(() => import('./DraftManager').then((m) => ({ default: m.DraftManager })))
const ExportDraft = lazy(() => import('./ExportDraft').then((m) => ({ default: m.ExportDraft })))
type Props = {
  texTarget?: Hit['texMatch']
  consumedTexTarget: () => void
  history: DraftHistory
  project: Project
  edit: EditProject
  openSource: (s: Source) => void
  notify: (text: string) => void
  prepare: Prepare
  pick: (hit: Hit) => void
  showSources: () => void
  compile: () => void
  compileBusy: boolean
  openRun: (id: string) => void
}
export function Editor({
  texTarget,
  consumedTexTarget,
  history,
  project,
  edit,
  openSource,
  notify,
  showSources,
  compile,
  compileBusy,
  openRun,
  prepare,
  pick,
}: Props) {
  const d = currentDraft(project)
  const [mode, setMode] = useState<{ id: string; source: boolean; position?: number }>()
  const source = d.cursor?.tex?.name === mainFile(d) || (mode?.id === d.id ? mode.source : !!d.tex)
  function openSourceEditor(position?: number) {
    setRange(undefined)
    setMode({ id: d.id, source: true, position })
  }
  const [range, setRange] = useState<PassageRange>()
  const nav = useTexFiles(d, edit, openSourceEditor, () => setRange(undefined))
  useLayoutEffect(() => {
    if (!texTarget) return
    consumedTexTarget()
    const { name, offset, length, tail } = texTarget
    if (name !== mainFile(d) && !d.texProject?.files.some((f) => f.name === name)) return
    const start = tail && d.tex ? sourceView(project, d).text.length - d.tex.tail.length : 0
    nav.go(name, start + offset, length)
  }, [texTarget, consumedTexTarget, nav, project, d])
  const activeBlock = d.blocks.find((block) => block.id === d.cursor?.blockId)
  const selection = activeBlock && validSelection(range, activeBlock)
  const [dialog, setDialog] = useState<
    'passage' | 'versions' | 'drafts' | 'actions' | 'export' | 'delete' | 'sources'
  >()
  const [target, setTarget] = useState<string>()
  const editing = useDraftEditing(project, edit, history, notify, () => setRange(undefined))
  const update = (fn: (draft: Draft) => void) => edit((p) => fn(currentDraft(p)))
  function openParagraphs() {
    update((r) => {
      if (r.cursor) delete r.cursor.tex
    })
    setMode({ id: d.id, source: false })
  }
  const add = (section: boolean) => {
    const block = newBlock('', section)
    update((r) => {
      const index = r.blocks.findIndex((b) => b.id === r.cursor?.blockId)
      r.blocks.splice(index < 0 ? r.blocks.length : index + 1, 0, block)
      r.cursor = { blockId: block.id, offset: 0 }
    })
    requestAnimationFrame(() => document.getElementById(block.id)?.scrollIntoView({ block: 'center' }))
  }
  return (
    <section
      ref={nav.holder}
      className="writing"
      onKeyDown={(e) => {
        if (!(e.target as HTMLElement).closest('.tex-files')) editing.keyDown(e)
      }}
      onPaste={(event) => {
        if (
          nav.file ||
          source ||
          !(event.target instanceof HTMLTextAreaElement) ||
          !event.target.closest('.manuscript')
        )
          return
        const text = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
        if (
          !/\\documentclass\b/.test(text) ||
          d.blocks.length !== 1 ||
          d.blocks[0].text ||
          d.blocks[0].image ||
          d.blocks[0].figure
        )
          return
        event.preventDefault()
        edit(writeSource(d.id, sourceView(project, d), text, 0, text.length))
        openSourceEditor(0)
      }}
    >
      <div className="row writebar">
        <ToolbarIcon label="文件和参考文献" aria-expanded={nav.shown} onClick={nav.toggle}>
          <FolderOpen />
        </ToolbarIcon>
        <button className="ghost" onClick={() => setDialog('drafts')}>
          文稿
          <ChevronDown />
        </button>
        <ToolbarIcon label="编译并预览" disabled={compileBusy} onClick={compile}>
          <Play />
        </ToolbarIcon>
        {d.texProject && (
          <button className="tex-current cut" onClick={nav.toggle} aria-label={'当前文件 ' + nav.name}>
            {nav.name}
          </button>
        )}
        <div className="fill" />
        {selection && (
          <button className="ghost" onClick={() => setDialog('passage')}>
            处理选区
          </button>
        )}
        <ToolbarIcon
          label={editing.undoLabel ?? '撤销编辑'}
          disabled={!editing.undoLabel}
          onClick={() => editing.travel('undo')}
        >
          <Undo2 />
        </ToolbarIcon>
        <ToolbarIcon label="重做编辑" disabled={!editing.redo} onClick={() => editing.travel('redo')}>
          <Redo2 />
        </ToolbarIcon>
        {!nav.file && (
          <ToolbarIcon
            label={source ? '按段落编辑' : '编辑 LaTeX 源码'}
            aria-pressed={source}
            onClick={() => {
              if (source) openParagraphs()
              else {
                const span = sourceView(project, d).spans.find((s) => s.id === d.cursor?.blockId)
                openSourceEditor(span ? span.start + (d.cursor?.offset ?? 0) : 0)
              }
            }}
          >
            <CodeXml />
          </ToolbarIcon>
        )}
        <ToolbarIcon label="写作工具" onClick={() => setDialog('actions')}>
          <ListTree />
        </ToolbarIcon>
        <ToolbarIcon label="版本" onClick={() => setDialog('versions')}>
          <History />
        </ToolbarIcon>
        <ToolbarIcon label="导出文稿" onClick={() => setDialog('export')}>
          <Download />
        </ToolbarIcon>
        <ToolbarIcon label="来源" onClick={() => (project.split ? setDialog('sources') : showSources())}>
          <BookOpen />
        </ToolbarIcon>
      </div>
      <div className="tex-workspace">
        {nav.shown && (
          <TexFilePanel key={d.id} nav={nav} project={project} edit={edit} notify={notify} pick={pick} />
        )}
        <div className="tex-content">
          {nav.file || source ? (
            <SourceEditor
              key={d.id + '/' + nav.name}
              file={nav.file}
              project={project}
              edit={edit}
              notify={notify}
              position={!nav.file && mode?.id === d.id ? mode.position : undefined}
              setRange={setRange}
            />
          ) : (
            <Manuscript
              key={d.id}
              openSourceEditor={openSourceEditor}
              {...{ project, editing, edit, openSource, openRun, pick, setRange, add }}
              remove={(id) => {
                setTarget(id)
                setDialog('delete')
              }}
            />
          )}
        </div>
      </div>
      <Suspense fallback={null}>
        {dialog === 'sources' && (
          <Dialog title="文稿来源" onClose={() => setDialog(undefined)}>
            <DraftSources
              edit={edit}
              project={project}
              openSource={(s) => {
                setDialog(undefined)
                openSource(s)
              }}
              openRun={(id) => {
                setDialog(undefined)
                openRun(id)
              }}
              pick={(hit) => {
                setDialog(undefined)
                pick(hit)
              }}
            />
          </Dialog>
        )}
        {dialog === 'delete' && (
          <Dialog title="删除这段内容？" onClose={() => setDialog(undefined)}>
            <p className="quote">{d.blocks.find((b) => b.id === target)?.text || '空白段落'}</p>
            <div className="actions">
              <button className="btn" onClick={() => setDialog(undefined)}>
                取消
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  update((x) => {
                    snapshot(x, project)
                    x.blocks = x.blocks.filter((b) => b.id !== target)
                    delete x.cursor
                    delete x.lastInsert
                    if (x.lastRewrite?.after.id === target) delete x.lastRewrite
                  })
                  setDialog(undefined)
                  notify('已保留删除前的版本')
                }}
              >
                删除段落
              </button>
            </div>
          </Dialog>
        )}
        {dialog === 'versions' && (
          <DraftVersions
            openSource={openSource}
            draft={d}
            project={project}
            edit={edit}
            notify={notify}
            pick={pick}
            onClose={() => setDialog(undefined)}
          />
        )}
        {dialog === 'drafts' && (
          <DraftManager
            project={project}
            edit={edit}
            close={(changed) => {
              setDialog(undefined)
              if (changed) setRange(undefined)
            }}
          />
        )}
        {dialog === 'passage' && selection && activeBlock && (
          <Dialog title="处理选区" onClose={() => setDialog(undefined)}>
            <PassageControls
              draft={d}
              block={activeBlock}
              selection={selection}
              prepare={prepare}
              onClose={() => setDialog(undefined)}
            />
          </Dialog>
        )}
        {dialog === 'actions' && (
          <WritingActions
            openSource={openSource}
            act={editing.act}
            selection={selection}
            project={project}
            edit={edit}
            prepare={prepare}
            onClose={() => setDialog(undefined)}
            show={(draft, id, span) => {
              setDialog(undefined)
              setRange(undefined)
              if (nav.file || source) openParagraphs()
              focusPassage(id, span, span && draft.blocks.find((b) => b.id === id)?.text)
            }}
          />
        )}
        {dialog === 'export' && (
          <ExportDraft project={project} draft={d} onClose={() => setDialog(undefined)} />
        )}
      </Suspense>
    </section>
  )
}
