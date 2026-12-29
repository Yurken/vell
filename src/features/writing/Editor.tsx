import { focusPassage } from './focusPassage'
import { DraftSources } from './DraftSources'
import { Manuscript } from './Manuscript'
import type { DraftHistory } from './history'
import { useDraftEditing } from './useDraftEditing'
import { lazy, Suspense, useState } from 'react'
import { PassageControls } from './PassageControls'
import { validSelection, type PassageRange } from './passage'
import { BookOpen, ChevronDown, Download, History, Printer, ListTree, Undo2, Redo2 } from 'lucide-react'
import {
  currentDraft,
  newBlock,
  type EditProject,
  type Project,
  type Source,
  type Draft,
  type Prepare,
} from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { DraftVersions } from './DraftVersions'
import type { Hit } from '../workspace/shared'
import { snapshot } from './shared'
import './editor.css'

const CompileDialog = lazy(() => import('./CompileDialog').then((m) => ({ default: m.CompileDialog })))
const WritingActions = lazy(() => import('./WritingActions').then((m) => ({ default: m.WritingActions })))
const DraftManager = lazy(() => import('./DraftManager').then((m) => ({ default: m.DraftManager })))
const ExportDraft = lazy(() => import('./ExportDraft').then((m) => ({ default: m.ExportDraft })))
const TexSource = lazy(() => import('./TexSource'))
type Props = {
  history: DraftHistory
  project: Project
  edit: EditProject
  openSource: (s: Source) => void
  notify: (text: string) => void
  prepare: Prepare
  pick: (hit: Hit) => void
  showSources: () => void
  openRun: (id: string) => void
}
export function Editor({
  history,
  project,
  edit,
  openSource,
  notify,
  showSources,
  openRun,
  prepare,
  pick,
}: Props) {
  const d = currentDraft(project)
  const [range, setRange] = useState<PassageRange>()
  const activeBlock = d.blocks.find((block) => block.id === d.cursor?.blockId)
  const selection = activeBlock && validSelection(range, activeBlock)
  const [dialog, setDialog] = useState<
    'passage' | 'versions' | 'drafts' | 'actions' | 'export' | 'compile' | 'delete' | 'sources'
  >()
  const [target, setTarget] = useState<string>()
  const [code, setCode] = useState(false)
  const editing = useDraftEditing(project, edit, history, notify, () => {
    setRange(undefined)
    setCode(false)
  })
  const update = (fn: (draft: Draft) => void) => edit((p) => fn(currentDraft(p)))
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
    <section className="writing" onKeyDown={editing.keyDown}>
      <div className="row writebar">
        <button className="ghost" onClick={() => setDialog('drafts')}>
          文稿
          <ChevronDown />
        </button>
        <div className="segments">
          <button aria-pressed={!code} onClick={() => setCode(false)}>
            正文
          </button>
          <button aria-pressed={code} onClick={() => setCode(true)}>
            LaTeX
          </button>
        </div>
        <div className="fill" />
        {!code && selection && (
          <button className="ghost" onClick={() => setDialog('passage')}>
            处理选区
          </button>
        )}
        <IconButton
          label={editing.undoLabel ?? '撤销编辑'}
          disabled={!editing.undoLabel}
          onClick={() => editing.travel('undo')}
        >
          <Undo2 />
        </IconButton>
        <IconButton label="重做编辑" disabled={!editing.redo} onClick={() => editing.travel('redo')}>
          <Redo2 />
        </IconButton>
        <IconButton label="写作工具" onClick={() => setDialog('actions')}>
          <ListTree />
        </IconButton>
        <IconButton label="版本" onClick={() => setDialog('versions')}>
          <History />
        </IconButton>
        <IconButton label="排版预览" onClick={() => setDialog('compile')}>
          <Printer />
        </IconButton>
        <IconButton label="导出文稿" onClick={() => setDialog('export')}>
          <Download />
        </IconButton>
        <button
          className="btn write-sources"
          aria-label="来源"
          title="来源"
          onClick={() => (project.split ? setDialog('sources') : showSources())}
        >
          <BookOpen />
          <span>来源</span>
        </button>
      </div>
      {code ? (
        <Suspense fallback={null}>
          <TexSource
            key={d.id}
            project={project}
            draft={d}
            edit={edit}
            done={(id) => {
              setRange(undefined)
              setCode(false)
              focusPassage(id)
            }}
          />
        </Suspense>
      ) : (
        <Manuscript
          key={d.id}
          {...{ project, editing, edit, openSource, openRun, pick, setRange, add }}
          remove={(id) => {
            setTarget(id)
            setDialog('delete')
          }}
        />
      )}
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
              if (changed) {
                setCode(false)
                setRange(undefined)
              }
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
              setCode(false)
              focusPassage(id, span, draft.blocks.find((b) => b.id === id)?.text)
            }}
          />
        )}
        {dialog === 'compile' && (
          <CompileDialog project={project} draft={d} onClose={() => setDialog(undefined)} />
        )}
        {dialog === 'export' && (
          <ExportDraft project={project} draft={d} onClose={() => setDialog(undefined)} />
        )}
      </Suspense>
    </section>
  )
}
