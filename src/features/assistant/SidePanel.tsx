import { RunLink } from '../experiments/RunPreview'
import { ArrowUp, BookOpen, Check, FilePenLine, NotebookPen, Settings2, Square, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Cite, IconButton, Logo } from '../../shared/ui'
import {
  currentDraft,
  paperAt,
  type EditProject,
  type Project,
  type Source,
  type Workspace,
} from '../../shared/model'
import type { Insert } from '../writing/shared'
import type { Mode, useAssistant } from './useAssistant'
import './side.css'

type Props = {
  project: Project
  edit: EditProject
  assistant: ReturnType<typeof useAssistant>
  openSource: (s: Source) => void
  onNote: (text: string, source?: Source) => void
  onInsert: (item: Insert) => void
  settings: Workspace['settings']
  configure: () => void
  openRun: (id: string) => void
}
export function SidePanel({
  project: p,
  assistant: a,
  edit,
  onNote,
  onInsert,
  openSource,
  settings,
  configure,
  openRun,
}: Props) {
  const paper = paperAt(p)
  const notes = p.notes.filter((n) => !paper || n.source?.paperId === paper.id)
  const blocks = currentDraft(p).blocks.filter((b) => b.source || b.runId)
  const log = useRef<HTMLDivElement>(null)
  const tabs: [Mode, string][] = [
    ['assist', 'Vell'],
    ['notes', '摘录'],
    ['sources', '来源'],
  ]
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [p.messages.length, a.running?.answer, a.mode])
  return (
    <aside id="right" aria-label="Vell 与资料">
      <nav className="panel-tabs">
        {tabs.map(([value, label]) => (
          <button key={value} aria-pressed={a.mode === value} onClick={() => a.setMode(value)}>
            {label}
          </button>
        ))}
        <div className="fill" />
        <IconButton label="模型设置" onClick={configure}>
          <Settings2 />
        </IconButton>
      </nav>
      {a.mode === 'notes' && (
        <div className="scroller side-list">
          {notes.length === 0 && <p className="muted">暂无摘录</p>}
          {notes.map((n) => (
            <div key={n.id} className="side-note stack">
              <p>{n.text || n.source?.quote}</p>
              {n.source && <Cite project={p} source={n.source} onOpen={openSource} />}
              <button className="link" onClick={() => onInsert({ text: n.text, source: n.source })}>
                用于文稿
              </button>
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
              {b.source?.quote && <blockquote className="quote">{b.source.quote}</blockquote>}
              {b.source && <Cite project={p} source={b.source} onOpen={openSource} />}
              {b.runId && <RunLink project={p} runId={b.runId} openRun={openRun} />}
            </div>
          ))}
        </div>
      )}
      {a.mode === 'assist' && (
        <>
          <div className="scroller fill side-list" ref={log}>
            {!p.messages.length && !a.ready && (
              <button className="btn" onClick={configure}>
                <Settings2 />
                连接模型
              </button>
            )}
            {p.messages.map((m) => (
              <div key={m.id} className="exchange">
                <p className="question">{m.question}</p>
                <div className="row answer-name">
                  <Logo />
                  Vell
                </div>
                {m.tools?.length && (
                  <details>
                    <summary>工具记录 · {m.tools.length}</summary>
                    {m.tools.map((s, i) => (
                      <p key={i}>{s}</p>
                    ))}
                  </details>
                )}
                {m.busy && !m.answer && <p className="muted">正在等待模型回复…</p>}
                <p>{m.answer}</p>
                {m.source && <Cite project={p} source={m.source} onOpen={openSource} />}
                {m.error && (
                  <p className="red" role="alert">
                    {m.error}
                  </p>
                )}
                {m.proposal && !m.busy && (
                  <div className="proposal stack">
                    <p className="quote">{m.proposal.text}</p>
                    {m.proposal.status === 'pending' ? (
                      <div className="actions">
                        <button
                          className="btn"
                          onClick={() =>
                            edit((d) => {
                              d.messages.find((x) => x.id === m.id)!.proposal!.status = 'declined'
                            })
                          }
                        >
                          拒绝
                        </button>
                        <button
                          className="btn primary"
                          onClick={() => onInsert({ ...m.proposal!, proposalId: m.proposal!.id })}
                        >
                          预览插入
                        </button>
                      </div>
                    ) : (
                      <span className="row muted">
                        <Check />
                        {m.proposal.status === 'applied' ? '已采纳' : '已拒绝'}
                      </span>
                    )}
                  </div>
                )}
                {!m.busy && m.answer && (
                  <div className="row wrap">
                    <button className="btn" onClick={() => onInsert({ text: m.answer, source: m.source })}>
                      <FilePenLine />
                      用于文稿
                    </button>
                    <button className="btn" onClick={() => onNote(m.answer, m.source)}>
                      <NotebookPen />
                      存为笔记
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="composer">
            {a.active && (
              <div className="row selected-quote">
                <div className="cut fill">{a.active.quote}</div>
                <IconButton label="取消选区" onClick={a.clearSelection}>
                  <X />
                </IconButton>
              </div>
            )}
            {paper && (settings.tools !== false || a.active) && (
              <label className="row scope">
                <input type="checkbox" checked={a.include} onChange={(e) => a.setInclude(e.target.checked)} />
                <BookOpen />
                {a.active ? '仅选区' : '当前文献 · 第 ' + paper.page + ' 页'}
              </label>
            )}
            <textarea
              id="question"
              rows={3}
              aria-label="询问 Vell"
              placeholder="询问 Vell…"
              value={a.prompt}
              onChange={(e) => a.setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void a.send()
                }
              }}
            />
            <div className="row">
              <button className="model cut" onClick={configure} title={settings.baseUrl}>
                {settings.model || '选择模型'}
              </button>
              <div className="fill" />
              {a.running ? (
                <IconButton label="停止" onClick={a.stop}>
                  <Square />
                </IconButton>
              ) : (
                <IconButton label="发送" className="send" disabled={!a.prompt.trim()} onClick={a.send}>
                  <ArrowUp />
                </IconButton>
              )}
            </div>
          </div>
        </>
      )}
    </aside>
  )
}
