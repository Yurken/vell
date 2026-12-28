import { Figure } from './Figure'
import { WritingActions } from './WritingActions'
import { CompileDialog } from './CompileDialog'
import { RunLink } from '../experiments/RunPreview'
import { useLayoutEffect, useRef, useState } from 'react'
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
  type Block,
  type Draft,
  type Prepare,
} from '../../shared/model'
import { Cite, Dialog, IconButton } from '../../shared/ui'
import { ExportDraft } from './ExportDraft'
import { asTex, snapshot, restoreDraft, undo } from './shared'
import './editor.css'

function Paragraph({
  b,
  onEdit,
  onCaret,
  restore,
}: {
  b: Block
  onEdit: (t: string) => void
  onCaret: (n: number) => void
  restore?: number
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const initial = useRef(restore)
  useLayoutEffect(() => {
    const t = ref.current!
    const resize = () => {
      t.style.height = 'auto'
      t.style.height = t.scrollHeight + 2 + 'px'
    }
    resize()
    const obs = new ResizeObserver(resize)
    obs.observe(t.parentElement!)
    return () => obs.disconnect()
  }, [b.text])
  useLayoutEffect(() => {
    const t = ref.current!
    if (initial.current !== undefined) {
      t.focus({ preventScroll: true })
      t.setSelectionRange(initial.current, initial.current)
    }
  }, [])
  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label={b.section ? '章节标题' : '段落正文'}
      placeholder={b.section ? '章节标题' : '开始写作…'}
      value={b.text}
      onChange={(e) => onEdit(e.target.value)}
      onSelect={(e) => onCaret(e.currentTarget.selectionStart)}
      onFocus={(e) => onCaret(e.currentTarget.selectionStart)}
    />
  )
}

type Props = {
  project: Project
  edit: EditProject
  openSource: (s: Source) => void
  notify: (text: string) => void
  prepare: Prepare
  showSources: () => void
  openRun: (id: string) => void
}
export function Editor({ project, edit, openSource, notify, showSources, openRun, prepare }: Props) {
  const d = currentDraft(project)
  const [dialog, setDialog] = useState<'versions' | 'drafts' | 'actions' | 'export' | 'compile' | 'delete'>()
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
                    if (x.lastInsert?.id === b.id || x.lastInsert?.batch?.some((item) => item.id === b.id))
                      delete x.lastInsert
                  })
                }
                onCaret={(offset) => {
                  if (d.cursor?.blockId !== b.id || d.cursor.offset !== offset)
                    update((x) => {
                      x.cursor = { blockId: b.id, offset }
                    })
                }}
              />
              {b.source && <Cite project={project} source={b.source} onOpen={openSource} />}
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
        <Dialog title="文稿版本" onClose={() => setDialog(undefined)}>
          <button
            className="btn"
            onClick={() => {
              update((x) => snapshot(x, project))
              notify('已保存当前版本')
            }}
          >
            保存当前版本
          </button>
          {d.versions.map((v) => (
            <div className="list-row" key={v.id}>
              <span className="fill cut">
                {v.title} · {new Date(v.created).toLocaleString()}
              </span>
              <button
                className="btn"
                onClick={() => {
                  edit((p) => {
                    const next = restoreDraft(v)
                    p.drafts.unshift(next)
                    p.draftId = next.id
                  })
                  setDialog(undefined)
                }}
              >
                恢复为副本
              </button>
            </div>
          ))}
        </Dialog>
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
      {dialog === 'actions' && (
        <WritingActions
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
