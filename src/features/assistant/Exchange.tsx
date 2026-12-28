import { Check, FilePenLine, NotebookPen, RotateCcw } from 'lucide-react'
import { Cite, IconButton, Logo } from '../../shared/ui'
import type { EditProject, Message, Project, Source } from '../../shared/model'
import type { Insert } from '../writing/shared'
import type { Assistant } from './useAssistant'

type Props = {
  message: Message
  project: Project
  edit: EditProject
  assistant: Assistant
  openSource: (s: Source) => void
  onNote: (text: string, source?: Source) => void
  onInsert: (item: Insert) => void
}

export function Exchange({
  message: m,
  project: p,
  openSource,
  edit,
  assistant: a,
  onNote,
  onInsert,
}: Props) {
  return (
    <div className="exchange">
      <p className="question">{m.question}</p>
      {m.materialLabels?.length && (
        <details>
          <summary>本轮资料 · {m.materialLabels.length}</summary>
          {m.materialLabels.map((label, i) => (
            <p key={i}>{label}</p>
          ))}
        </details>
      )}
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
      {!m.busy && (
        <div className="row wrap">
          <IconButton label="重试" disabled={!!a.running} onClick={() => a.retry(m)}>
            <RotateCcw />
          </IconButton>
          {m.answer && (
            <>
              <button className="btn" onClick={() => onInsert({ text: m.answer, source: m.source })}>
                <FilePenLine />
                用于文稿
              </button>
              <button className="btn" onClick={() => onNote(m.answer, m.source)}>
                <NotebookPen />
                存为笔记
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
