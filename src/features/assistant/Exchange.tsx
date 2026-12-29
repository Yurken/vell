import { completeAnswer } from './answerPlan'
import { lazy, Suspense, useRef, useState } from 'react'
import { PlanAction } from './PlanAction'
import { UnsentQuestion } from './QuestionHandoff'
import { MemoryEditor } from './Memory'
import { usageLabel } from './shared'
import { Bookmark, Check, FilePenLine, NotebookPen, RotateCcw } from 'lucide-react'
import { StudyAction } from './StudyAction'
import { AnswerSources, SourceChoice } from './AnswerSources'
import { IconButton, Logo } from '../../shared/ui'
import type { WebExcerpt, EditProject, Message, Project, Source } from '../../shared/model'
import type { Insert } from '../writing/shared'
import type { Hit } from '../workspace/shared'
import type { Assistant } from './useAssistant'

const MaterialReview = lazy(() =>
  import('../submission/MaterialReview').then((m) => ({ default: m.MaterialReview })),
)
const PassageReview = lazy(() =>
  import('../writing/PassageReview').then((m) => ({ default: m.PassageReview })),
)
const MatrixAnswer = lazy(() => import('../library/MatrixReview'))
const ReplyAction = lazy(() => import('../submission/ReplyPreview').then((m) => ({ default: m.ReplyAction })))
type Props = {
  message: Message
  project: Project
  edit: EditProject
  assistant: Assistant
  pick: (hit: Hit) => void
  openSource: (s: Source) => void
  onNote: (text: string, source?: Source, web?: WebExcerpt) => void
  onInsert: (item: Insert) => void
}

export function Exchange(props: Props) {
  if (props.message.unsent) return <UnsentQuestion message={props.message} assistant={props.assistant} />
  return <SentExchange {...props} />
}

function SentExchange({
  message: m,
  project: p,
  openSource,
  edit,
  assistant: a,
  pick,
  onNote,
  onInsert,
}: Props) {
  const answer = useRef<HTMLParagraphElement>(null)
  const [saving, setSaving] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  type Action = 'note' | 'proposal' | 'write'
  const [choosing, setChoosing] = useState<Action>()
  function accept(action: Action, source?: Source, web?: WebExcerpt) {
    setChoosing(undefined)
    if (m.busy || m.error) return
    if (action === 'note') onNote(m.answer, source, web)
    if (action === 'write') onInsert({ text: m.answer, source, web })
    if (action === 'proposal' && m.proposal)
      onInsert({ ...m.proposal, proposalId: m.proposal.id, source, web })
  }
  function choose(action: Action) {
    if (m.materialSources?.length || m.webChoices?.length) setChoosing(action)
    else accept(action, action === 'proposal' ? m.proposal?.source : m.source, m.web)
  }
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
        {!m.busy && (m.model || m.usage) && (
          <span
            className="cut muted chat-usage"
            title={[m.model, m.usage && m.usage.calls + ' 次调用', usageLabel(m.usage)]
              .filter(Boolean)
              .join(' · ')}
          >
            {usageLabel(m.usage)}
          </span>
        )}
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
      <p ref={answer}>{m.answer}</p>
      <AnswerSources project={p} message={m} openSource={openSource} />
      {choosing && (m.materialSources?.length || m.webChoices?.length) && (
        <SourceChoice
          project={p}
          choices={m.materialSources ?? []}
          pages={m.webChoices}
          onClose={() => setChoosing(undefined)}
          onChoose={(source, web) => accept(choosing, source, web)}
        />
      )}
      {completeAnswer(m) && m.submissionTarget && (
        <Suspense fallback={null}>
          <MaterialReview project={p} edit={edit} pick={pick} answer={m.answer} target={m.submissionTarget} />
        </Suspense>
      )}
      {completeAnswer(m) && m.replyTarget && (
        <Suspense fallback={null}>
          <ReplyAction project={p} edit={edit} pick={pick} message={m} />
        </Suspense>
      )}
      {m.matrix && !m.busy && !m.error && (
        <Suspense fallback={null}>
          <MatrixAnswer message={m} edit={edit} project={p} pick={pick} />
        </Suspense>
      )}
      {m.study && <StudyAction message={m} project={p} edit={edit} pick={pick} openSource={openSource} />}
      {m.error && (
        <p className="red" role="alert">
          {m.error}
        </p>
      )}
      {m.proposal && !m.busy && !m.error && (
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
              <button className="btn primary" onClick={() => choose('proposal')}>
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
      {!m.busy &&
        !m.error &&
        m.passage &&
        (m.answer || m.proposal?.status === 'pending') &&
        (m.passage.applied ? (
          <span className="row muted">
            <Check />
            已修改文稿
          </span>
        ) : (
          <div className="row wrap">
            <button className="btn primary" onClick={() => setReviewing(true)}>
              查看修改
            </button>
            <span className="muted">{m.passage.action}</span>
            {reviewing && (
              <Suspense fallback={null}>
                <PassageReview
                  project={p}
                  message={m}
                  edit={edit}
                  pick={pick}
                  openSource={openSource}
                  passage={m.passage}
                  onClose={() => setReviewing(false)}
                />
              </Suspense>
            )}
          </div>
        ))}
      {!m.busy && (
        <div className="row wrap reply-actions">
          <IconButton label="重试" disabled={!!a.running} onClick={() => a.retry(m)}>
            <RotateCcw />
          </IconButton>
          {completeAnswer(m) && (
            <>
              <button className="btn" onClick={() => choose('write')}>
                <FilePenLine />
                用于文稿
              </button>
              <button className="btn" onClick={() => choose('note')}>
                <NotebookPen />
                存为笔记
              </button>
              <PlanAction message={m} project={p} answer={answer} edit={edit} pick={pick} />
              <IconButton label="存为项目记忆" onClick={() => setSaving(true)}>
                <Bookmark />
              </IconButton>
              {saving && <MemoryEditor edit={edit} initial={m.answer} onClose={() => setSaving(false)} />}
            </>
          )}
        </div>
      )}
    </div>
  )
}
