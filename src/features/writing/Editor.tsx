import { Figure } from './Figure'
import { WritingActions } from './WritingActions'
import { CompileDialog } from './CompileDialog'
import { RunLink, RunLinks } from '../experiments/RunPreview'
import { useState } from 'react'
import { Paragraph } from './Paragraph'
import { PassageControls } from './PassageControls'
import { canUndoChange, undoChange, validSelection, type PassageRange } from './passage'
import {
  BookOpen,
  ChevronDown,
  Download,
  History,
  Plus,
  Printer,
  ListTree,
  Trash2,
  Undo2,
} from 'lucide-react'
import {
  currentDraft,
  newBlock,
  newDraft,
  type EditProject,
  type Project,
  type Source,
  type Draft,
  type Prepare,
} from '../../shared/model'
import { Cite, Dialog, IconButton } from '../../shared/ui'
import { ExportDraft } from './ExportDraft'
import { VersionDialog } from './VersionDialog'
import type { Hit } from '../workspace/shared'
import { asTex, snapshot, undo } from './shared'
import './editor.css'

type Props = {
  project: Project
  edit: EditProject
  openSource: (s: Source) => void
  notify: (text: string) => void
  prepare: Prepare
  pick: (hit: Hit) => void
  showSources: () => void
  openRun: (id: string) => void
}
export function Editor({ project, edit, openSource, notify, showSources, openRun, prepare, pick }: Props) {
  const d = currentDraft(project)
  const [range, setRange] = useState<PassageRange>()
  const activeBlock = d.blocks.find((block) => block.id === d.cursor?.blockId)
  const selection = activeBlock && validSelection(range, activeBlock)
  const [dialog, setDialog] = useState<
    'passage' | 'versions' | 'drafts' | 'actions' | 'export' | 'compile' | 'delete'
  >()
  const [target, setTarget] = useState<string>()
  const [code, setCode] = useState(false)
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
    <section className="writing">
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
        {canUndoChange(d) && (
          <IconButton
            label="撤销修改"
            onClick={() => {
              edit((p) => undoChange(currentDraft(p), p.messages))
              setRange(undefined)
            }}
          >
            <Undo2 />
          </IconButton>
        )}
        {d.lastInsert && (
          <IconButton label="撤销插入" onClick={() => update(undo)}>
            <Undo2 />
          </IconButton>
        )}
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
        <button className="btn" onClick={showSources}>
          <BookOpen />
          来源
        </button>
      </div>
      {code ? (
        <pre className="tex">{asTex(project, d)}</pre>
      ) : (
        <article key={d.id} className="manuscript">
          <input
            aria-label="文稿标题"
            value={d.title}
            onChange={(e) =>
              update((x) => {
                x.title = e.target.value
              })
            }
            onBlur={(e) => {
              if (!e.target.value.trim())
                update((x) => {
                  x.title = '未命名文稿'
                })
            }}
          />
          {d.blocks.map((b, i) => (
            <div id={b.id} key={b.id} className={'paragraph' + (b.section ? ' section' : '')}>
              {b.figure && b.source?.rect && <Figure source={b.source} />}
              <Paragraph
                b={b}
                restore={d.cursor?.blockId === b.id ? d.cursor.offset : undefined}
                onEdit={(text) =>
                  update((x) => {
                    x.blocks[i].text = text
                    if (x.lastRewrite?.after.id === b.id) delete x.lastRewrite
                    if (x.lastInsert?.id === b.id || x.lastInsert?.batch?.some((item) => item.id === b.id))
                      delete x.lastInsert
                  })
                }
                onCaret={(offset, end) => {
                  setRange(end > offset ? { blockId: b.id, baseline: b.text, start: offset, end } : undefined)
                  if (d.cursor?.blockId !== b.id || d.cursor.offset !== offset)
                    update((x) => {
                      x.cursor = { blockId: b.id, offset }
                    })
                }}
              />
              {b.source && <Cite project={project} source={b.source} onOpen={openSource} />}
              {!!b.runIds?.length && <RunLinks project={project} runIds={b.runIds} openRun={openRun} />}
              {b.runId && <RunLink project={project} runId={b.runId} openRun={openRun} />}
              {d.blocks.length > 1 && (
                <IconButton
                  label="删除段落"
                  className="delete-block"
                  onClick={() => {
                    setTarget(b.id)
                    setDialog('delete')
                  }}
                >
                  <Trash2 />
                </IconButton>
              )}
            </div>
          ))}
          <div className="row">
            <button className="ghost" onClick={() => add(false)}>
              <Plus />
              段落
            </button>
            <button className="ghost" onClick={() => add(true)}>
              <Plus />
              章节
            </button>
          </div>
        </article>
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
        <VersionDialog
          draft={d}
          project={project}
          edit={edit}
          notify={notify}
          pick={pick}
          onClose={() => setDialog(undefined)}
        />
      )}
      {dialog === 'drafts' && (
        <Dialog title="项目文稿" onClose={() => setDialog(undefined)}>
          {project.drafts.map((item) => (
            <button
              key={item.id}
              className="list-row"
              onClick={() => {
                edit((p) => {
                  p.draftId = item.id
                })
                setDialog(undefined)
              }}
            >
              <span className="cut">{item.title}</span>
            </button>
          ))}
          <button
            className="btn primary"
            onClick={() => {
              edit((p) => {
                const item = newDraft('新文稿 ' + (p.drafts.length + 1))
                p.drafts.push(item)
                p.draftId = item.id
              })
              setDialog(undefined)
              setCode(false)
            }}
          >
            <Plus />
            新建文稿
          </button>
        </Dialog>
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
          selection={selection}
          project={project}
          edit={edit}
          prepare={prepare}
          onClose={() => setDialog(undefined)}
          show={(_, id) => {
            setDialog(undefined)
            setCode(false)
            requestAnimationFrame(() => {
              if (!id) return
              const field = document.getElementById(id)?.querySelector('textarea')
              field?.focus({ preventScroll: true })
              field?.scrollIntoView({ block: 'center' })
            })
          }}
        />
      )}
      {dialog === 'compile' && (
        <CompileDialog project={project} draft={d} onClose={() => setDialog(undefined)} />
      )}
      {dialog === 'export' && (
        <ExportDraft project={project} draft={d} onClose={() => setDialog(undefined)} />
      )}
    </section>
  )
}
