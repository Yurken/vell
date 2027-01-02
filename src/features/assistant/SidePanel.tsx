import { TaskSlot } from '../../shared/TaskArea'
import type { ToolAccess } from '../tools/Tools'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { dragRegion } from '../workspace/useWindowChrome'
import { WebCitation } from '../web/WebCitation'
import { noteTitle } from '../notes/markdown'
import { notePayload } from '../notes/recovery'
import type { Hit } from '../workspace/shared'
import { DraftSources } from '../writing/DraftSources'
import {
  FilePenLine,
  History,
  NotebookText,
  PanelRightClose,
  SquareArrowOutUpRight,
  SquarePen,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Cite } from '../../shared/ui'
import {
  paperAt,
  type EditProject,
  type EditWorkspace,
  type Place,
  type Project,
  type Source,
  type Tab,
  type Workspace,
} from '../../shared/model'
import type { Insert } from '../writing/shared'
import type { ChatDrop } from '../imports/useDrops'
import type { Assistant } from './useAssistant'
import type { ModelSwitch } from './useModelSwitch'
import { panelLabels } from './panelTabs'
import { mixedModels } from './shared'
import { Composer } from './Composer'
import { useRightAssistant } from '../codex/session'
import { CodexNav } from '../codex/CodexNav'
import type { RunInput } from '../experiments/shared'
import { Exchange } from './Exchange'
import './side.css'
const ContextPanel = lazy(() => import('./ContextPanel'))
const CodexPanel = lazy(() => import('../codex/CodexPanel'))
const HistoryDialog = lazy(() => import('./HistoryDialog').then((m) => ({ default: m.HistoryDialog })))

type Props = {
  models: ModelSwitch
  skills: ToolAccess
  rightToggle: ReactNode
  detached: boolean
  panelVisible: boolean
  closePanel: () => void
  toggleWindow: () => void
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
  openRun: (id: string) => void
  record: (r: RunInput) => void
  pick: (hit: Hit) => void
  resume: (place: Place) => void
}
export function SidePanel({
  models,
  skills,
  rightToggle,
  detached,
  panelVisible,
  closePanel,
  toggleWindow,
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
  openRun,
  record,
  pick,
  resume,
}: Props) {
  const paper = a.mode === 'notes' && paperAt(p)
  const notes = paper ? p.notes.filter((n) => n.source?.paperId === paper.id) : p.notes
  const scopes: Partial<Record<Tab, string>> = {
    notes: p.noteId,
    mindmap: p.mindMapId,
    write: p.draftId,
    evidence: p.evidenceFilter,
  }
  const [history, setHistory] = useState(false)
  const codex = useRightAssistant().mode === 'codex'
  const session = a.archive ?? p.sessionId
  const messages = p.messages.filter((m) => (m.sessionId ?? 'legacy') === session)
  const mixed = mixedModels(messages)
  const log = useRef<HTMLDivElement>(null)
  const drag = detached ? {} : dragRegion
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [messages.length, a.running?.answer, a.running?.tools?.length, a.drawingPreview, a.progress, a.mode, session])
  return (
    <aside
      id="right"
      aria-label={codex ? 'Codex 与资料' : 'Vell 与资料'}
      data-chat-drop={!codex && a.mode === 'assist' ? '' : undefined}
    >
      {codex && a.mode === 'assist' ? (
        <CodexNav assistant={a} detached={detached} close={closePanel} toggleWindow={toggleWindow} />
      ) : (
        <nav className="panel-tabs" aria-label="右栏功能" {...drag}>
          {a.tabs.map((value) => (
            <button key={value} aria-pressed={a.mode === value} onClick={() => a.setMode(value)}>
              {codex && value === 'assist' ? 'Codex' : panelLabels[value]}
            </button>
          ))}
          <div className="fill" {...drag} />
          <div className="row assistant-actions" {...drag}>
            {!codex && a.mode === 'assist' && (
              <>
                <ToolbarIcon label="任务记录" disabled={!!a.running} onClick={() => setHistory(true)}>
                  <History />
                </ToolbarIcon>
                <ToolbarIcon label="新会话" disabled={!!a.running} onClick={a.newConversation}>
                  <SquarePen />
                </ToolbarIcon>
              </>
            )}
            <ToolbarIcon label={detached ? '收回右栏' : '独立窗口'} onClick={toggleWindow}>
              {detached ? <PanelRightClose /> : <SquareArrowOutUpRight />}
            </ToolbarIcon>
            {rightToggle}
          </div>
        </nav>
      )}
      <TaskSlot />
      {a.mode === 'notes' && (
        <div key={p.view} className="scroller side-list">
          {notes.length === 0 && <p className="muted">暂无摘录</p>}
          {notes.map((n) => (
            <div key={n.id} className="side-note stack">
              {n.title?.trim() && <strong className="cut">{n.title}</strong>}
              <p>{n.text || n.source?.quote}</p>
              {n.web && <WebCitation source={n.web} />}
              {n.source && <Cite project={p} source={n.source} onOpen={openSource} />}
              {n.premises?.map(({ source, scope }, i) => (
                <div key={i}>
                  <Cite project={p} source={source} title={'前提 ' + (i + 1)} onOpen={openSource} />
                  <p>{source.quote}</p>
                  {scope && <p className="muted">适用范围 · {scope}</p>}
                </div>
              ))}
              <div className="row reply-actions" role="group" aria-label="摘录操作">
                <ToolbarIcon
                  label="打开笔记"
                  onClick={() => pick({ tab: 'notes', title: noteTitle(n), category: '笔记', noteId: n.id })}
                >
                  <NotebookText />
                </ToolbarIcon>
                <ToolbarIcon
                  label="用于文稿"
                  onClick={() => onInsert(notePayload([n]))}
                >
                  <FilePenLine />
                </ToolbarIcon>
              </div>
            </div>
          ))}
        </div>
      )}
      {a.mode === 'sources' && (
        <DraftSources
          key={p.draftId}
          project={p}
          edit={edit}
          openRun={openRun}
          openSource={openSource}
          pick={pick}
        />
      )}
      {a.mode !== 'assist' && a.mode !== 'notes' && a.mode !== 'sources' && (
        <Suspense fallback={null}>
          <ContextPanel
            key={[p.id, p.view, a.mode, scopes[p.view]].join(':')}
            mode={a.mode}
            project={p}
            openSource={openSource}
            pick={pick}
            resume={resume}
          />
        </Suspense>
      )}
      {codex && (
        <Suspense fallback={null}>
          <CodexPanel project={p} assistant={a} record={record} pick={pick} panelVisible={panelVisible} />
        </Suspense>
      )}
      {!codex && a.mode === 'assist' && (
        <>
          <div className="scroller fill side-list" ref={log}>
            {messages.map((m) => (
              <Exchange
                key={m.id}
                showModel={mixed || (!!m.busy && !!models.next)}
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
              <span className="muted">历史会话</span>
              <button className="btn" onClick={() => a.setArchive(undefined)}>
                返回当前会话
              </button>
            </div>
          ) : (
            <Composer
              pick={pick}
              openSource={openSource}
              models={models}
              actions={skills}
              key={p.sessionId}
              drop={drop}
              workspace={workspace}
              update={update}
              project={p}
              edit={edit}
              assistant={a}
              settings={settings}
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
