import { WebCitation } from '../web/WebCitation'
import type { Hit } from '../workspace/shared'
import { BlockSources } from '../writing/BlockSources'
import { History, Settings2, SquarePen } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Cite, IconButton } from '../../shared/ui'
import {
  currentDraft,
  paperAt,
  type EditProject,
  type EditWorkspace,
  type Project,
  type Source,
  type Workspace,
} from '../../shared/model'
import type { Insert } from '../writing/shared'
import type { Mode, Assistant } from './useAssistant'
import { Composer } from './Composer'
import { Exchange } from './Exchange'
import { HistoryDialog } from './HistoryDialog'
import './side.css'

type Props = {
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
  const blocks = currentDraft(p).blocks.filter(
    (b) => b.web || b.source || b.noteId || b.runId || b.runIds?.length,
  )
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
    <aside id="right" aria-label="Vell 与资料">
      <nav className="panel-tabs">
        {tabs.map(([value, label]) => (
          <button key={value} aria-pressed={a.mode === value} onClick={() => a.setMode(value)}>
            {label}
          </button>
        ))}
        <div className="fill" />
        <div className="row assistant-actions">
          {a.mode === 'assist' && (
            <>
              <IconButton label="对话记录" disabled={!!a.running} onClick={() => setHistory(true)}>
                <History />
              </IconButton>
              <IconButton label="新对话" disabled={!!a.running} onClick={a.newConversation}>
                <SquarePen />
              </IconButton>
            </>
          )}
          <IconButton label="模型设置" onClick={configure}>
            <Settings2 />
          </IconButton>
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
              <div className="row">
                <button
                  className="link"
                  onClick={() => pick({ tab: 'notes', title: n.text, category: '笔记', noteId: n.id })}
                >
                  打开笔记
                </button>
                <button
                  className="link"
                  onClick={() =>
                    onInsert({ text: n.text || n.source?.quote || '', source: n.source, noteId: n.id })
                  }
                >
                  用于文稿
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {a.mode === 'sources' && (
        <div className="scroller side-list">
          {blocks.length === 0 && <p className="muted">当前文稿尚无引用</p>}
          {blocks.map((b) => (
            <div key={b.id} className="side-note stack">
              <p>{b.text}</p>
              <button
                className="link"
                onClick={() =>
                  pick({
                    tab: 'write',
                    title: b.text,
                    category: '引用',
                    draftId: p.draftId,
                    passage: { blockId: b.id, offset: 0, length: b.text.length },
                  })
                }
              >
                定位段落
              </button>
              {b.source?.quote && <blockquote className="quote">{b.source.quote}</blockquote>}
              <BlockSources b={b} project={p} openSource={openSource} openRun={openRun} pick={pick} />
            </div>
          ))}
        </div>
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
              workspace={workspace}
              update={update}
              project={p}
              edit={edit}
              assistant={a}
              settings={settings}
              configure={configure}
            />
          )}
          {history && <HistoryDialog project={p} assistant={a} onClose={() => setHistory(false)} />}
        </>
      )}
    </aside>
  )
}
