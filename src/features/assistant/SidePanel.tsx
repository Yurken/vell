import { ToolbarIcon } from '../../shared/ToolbarButton'
import { dragRegion } from '../workspace/useWindowChrome'
import { WebCitation } from '../web/WebCitation'
import type { Hit } from '../workspace/shared'
import { DraftSources } from '../writing/DraftSources'
import { FilePenLine, History, NotebookText, Settings2, SquarePen } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Cite } from '../../shared/ui'
import {
  paperAt,
  type EditProject,
  type EditWorkspace,
  type Project,
  type Source,
  type Workspace,
} from '../../shared/model'
import type { Insert } from '../writing/shared'
import type { ChatDrop } from '../imports/useDrops'
import type { Mode, Assistant } from './useAssistant'
import { Composer } from './Composer'
import { Exchange } from './Exchange'
import './side.css'
const HistoryDialog = lazy(() => import('./HistoryDialog').then((m) => ({ default: m.HistoryDialog })))

type Props = {
  drop: ChatDrop
  workspace: Workspace
  update: EditWorkspace
  project: Project
  edit: EditProject
  assistant: Assistant
  openSource: (s: Source) => void
  onNote: (text: string, source?: Source, web?: import('../../shared/model').WebExcerpt) => void
  onInsert: (item: Insert) => void
  settings: Workspace['settings']
  configure: () => void
  openRun: (id: string) => void
  pick: (hit: Hit) => void
}
export function SidePanel({
  drop,
  project: p,
  workspace,
  update,
  assistant: a,
  edit,
  onNote,
  onInsert,
  openSource,
  settings,
  configure,
  openRun,
  pick,
}: Props) {
  const paper = paperAt(p)
  const notes = p.notes.filter((n) => !paper || n.source?.paperId === paper.id)
  const [history, setHistory] = useState(false)
  const session = a.archive ?? p.sessionId
  const messages = p.messages.filter((m) => (m.sessionId ?? 'legacy') === session)
  const log = useRef<HTMLDivElement>(null)
  const tabs: [Mode, string][] = [
    ['assist', 'Vell'],
    ['notes', '摘录'],
    ['sources', '来源'],
  ]
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [messages.length, a.running?.answer, a.mode, session])
  return (
    <aside id="right" aria-label="Vell 与资料" data-chat-drop={a.mode === 'assist' ? '' : undefined}>
      <nav className="panel-tabs" {...dragRegion}>
        {tabs.map(([value, label]) => (
          <button key={value} aria-pressed={a.mode === value} onClick={() => a.setMode(value)}>
            {label}
          </button>
        ))}
        <div className="fill" {...dragRegion} />
        <div className="row assistant-actions" {...dragRegion}>
          {a.mode === 'assist' && (
            <>
              <ToolbarIcon label="对话记录" disabled={!!a.running} onClick={() => setHistory(true)}>
                <History />
              </ToolbarIcon>
              <ToolbarIcon label="新对话" disabled={!!a.running} onClick={a.newConversation}>
                <SquarePen />
              </ToolbarIcon>
            </>
          )}
          <ToolbarIcon label="模型设置" onClick={configure}>
            <Settings2 />
          </ToolbarIcon>
        </div>
      </nav>
      {a.mode === 'notes' && (
        <div className="scroller side-list">
          {notes.length === 0 && <p className="muted">暂无摘录</p>}
          {notes.map((n) => (
            <div key={n.id} className="side-note stack">
              <p>{n.text || n.source?.quote}</p>
              {n.web && <WebCitation source={n.web} />}
              {n.source && <Cite project={p} source={n.source} onOpen={openSource} />}
              <div className="row reply-actions" role="group" aria-label="摘录操作">
                <ToolbarIcon
                  label="打开笔记"
                  onClick={() => pick({ tab: 'notes', title: n.text, category: '笔记', noteId: n.id })}
                >
                  <NotebookText />
                </ToolbarIcon>
                <ToolbarIcon
                  label="用于文稿"
                  onClick={() =>
                    onInsert({ text: n.text || n.source?.quote || '', source: n.source, noteId: n.id })
                  }
                >
                  <FilePenLine />
                </ToolbarIcon>
              </div>
            </div>
          ))}
        </div>
      )}
      {a.mode === 'sources' && (
        <DraftSources project={p} edit={edit} openRun={openRun} openSource={openSource} pick={pick} />
      )}
      {a.mode === 'assist' && (
        <>
          <div className="scroller fill side-list" ref={log}>
            {!messages.length && !a.ready && (
              <button className="btn" onClick={configure}>
                <Settings2 />
                连接模型
              </button>
            )}

            {messages.map((m) => (
              <Exchange
                key={m.id}
                message={m}
                pick={pick}
                project={p}
                edit={edit}
                assistant={a}
                openSource={openSource}
                onNote={onNote}
                onInsert={onInsert}
              />
            ))}
          </div>
          {a.archive ? (
            <div className="row between archived">
              <span className="muted">历史对话</span>
              <button className="btn" onClick={() => a.setArchive(undefined)}>
                返回当前对话
              </button>
            </div>
          ) : (
            <Composer
              key={p.sessionId}
              drop={drop}
              workspace={workspace}
              update={update}
              project={p}
              edit={edit}
              assistant={a}
              settings={settings}
              configure={configure}
            />
          )}
          {history && (
            <Suspense fallback={null}>
              <HistoryDialog project={p} assistant={a} onClose={() => setHistory(false)} />
            </Suspense>
          )}
        </>
      )}
    </aside>
  )
}
