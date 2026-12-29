import { useAnswerActions } from './useAnswerActions'
import { modelLabel } from './profiles'
import { completeAnswer } from './answerPlan'
import { lazy, Suspense, useRef, useState } from 'react'
import { PlanAction } from './PlanAction'
import { UnsentQuestion } from './QuestionHandoff'
import { MemoryEditor } from './Memory'
import { usageLabel } from './shared'
import { Bookmark, Check, FilePenLine, NotebookPen, RotateCcw } from 'lucide-react'
import { StudyAction } from './StudyAction'
import { AnswerSources, SourceChoice } from './AnswerSources'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { Logo } from '../../shared/ui'
import type { WebExcerpt, EditProject, Message, Project, Source } from '../../shared/model'
import type { Insert } from '../writing/shared'
import type { Hit } from '../workspace/shared'
import type { Assistant } from './useAssistant'

const EvidencePicker = lazy(() => import('./EvidencePicker'))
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
  const { choose, choosing, close, note, insert } = useAnswerActions(m, onNote, onInsert)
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
            title={[modelLabel(m), m.usage && m.usage.calls + ' 次调用', usageLabel(m.usage)]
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
      <AnswerSources
        project={p}
        message={m}
        openSource={openSource}
        openRun={(runId) => pick({ tab: 'experiments', category: '实验', title: '运行记录', runId })}
      />
      {choosing === 'note' && (
        <SourceChoice
          project={p}
          choices={m.materialSources ?? (m.source ? [m.source] : [])}
          pages={m.webChoices ?? (m.web ? [m.web] : [])}
          onClose={close}
          onChoose={note}
        />
      )}
      {choosing && choosing !== 'note' && (
        <Suspense fallback={null}>
          <EvidencePicker project={p} message={m} close={close} accept={insert} />
        </Suspense>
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
      {m.matrix && !m.busy && (
        <Suspense fallback={null}>
          <MatrixAnswer
            prepare={a.running ? undefined : a.prepare}
            message={m}
            edit={edit}
            project={p}
            pick={pick}
          />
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
        <div className="row wrap reply-actions" role="group" aria-label="回复操作">
          <ToolbarIcon label="重试" disabled={!!a.running} onClick={() => a.retry(m)}>
            <RotateCcw />
          </ToolbarIcon>
          {completeAnswer(m) && (
            <>
              <ToolbarIcon label="用于文稿" onClick={() => choose('write')}>
                <FilePenLine />
              </ToolbarIcon>
              <ToolbarIcon label="存为笔记" onClick={() => choose('note')}>
                <NotebookPen />
              </ToolbarIcon>
              <PlanAction message={m} project={p} answer={answer} edit={edit} pick={pick} />
              <ToolbarIcon label="存为项目记忆" onClick={() => setSaving(true)}>
                <Bookmark />
              </ToolbarIcon>
              {saving && <MemoryEditor edit={edit} initial={m.answer} onClose={() => setSaving(false)} />}
            </>
          )}
        </div>
      )}
    </div>
  )
}
