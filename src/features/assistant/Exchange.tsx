import { resumable, receiptLabel } from './checkpoints'
import { useAnswerActions } from './useAnswerActions'
import { modelLabel } from './profiles'
import { completeAnswer } from './answerPlan'
import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { PlanAction } from './PlanAction'
import { UnsentQuestion } from './QuestionHandoff'
import { MemoryEditor, MemoryPauseButton } from './Memory'
import { OriginLinks } from './MemoryOriginPicker'
import { needsReview } from './memoryOrigin'
import { turnMemories } from './turnMemories'
import { screened } from './projectRecords'
import { materialStates, readingProgress } from './readingProgress'
import { usageLabel } from './shared'
import { Bookmark, Check, FilePenLine, NotebookPen, RotateCcw } from 'lucide-react'
import { StudyAction } from './StudyAction'
import { AnswerSources, SourceChoice } from './AnswerSources'
import { AnswerMarkdown } from './AnswerMarkdown'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { Wordmark } from '../../shared/ui'
import type { WebExcerpt, EditProject, Message, Project, Source } from '../../shared/model'
import type { Insert } from '../writing/shared'
import type { Hit } from '../workspace/shared'
import type { Assistant } from './useAssistant'

const EvidencePicker = lazy(() => import('./EvidencePicker'))
const PartialDiagram = lazy(() => import('../plots/DiagramSvg').then((m) => ({ default: m.DiagramSvg })))
const VisualAction = lazy(() => import('./VisualAction'))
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
  showModel: boolean
  project: Project
  edit: EditProject
  assistant: Assistant
  pick: (hit: Hit) => void
  openSource: (s: Source) => void
  onNote: (text: string, source?: Source, web?: WebExcerpt) => void
  onInsert: (item: Insert) => void
}

// Tick only the label. Redrawing a large SVG or reparsing the reply on each tick is expensive.
function RequestTime({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const seconds = Math.floor((now - since) / 1000)
  if (seconds < 1) return null
  return (
    <span className="cut muted chat-usage" role="timer">
      本轮用时 {seconds >= 60 && Math.floor(seconds / 60) + ' 分 '}
      {seconds % 60} 秒
    </span>
  )
}

export function Exchange(props: Props) {
  if (props.message.unsent) return <UnsentQuestion message={props.message} assistant={props.assistant} />
  if (props.message.study) return <StudyTask {...props} />
  return <SentExchange {...props} />
}

function StudyTask({ message, project, edit, pick, openSource }: Props) {
  const answer = useRef<HTMLDivElement>(null)
  const { coverage, busy, error } = message
  return (
    <div className="exchange" role="group" aria-label="文献研读任务">
      <div className="row wrap">
        <strong className="fill">{message.question}</strong>
        {busy && message.created && <RequestTime since={message.created} />}
        {coverage && (
          <span className="muted">
            已读 {coverage.pages.length} / {coverage.total} 页
          </span>
        )}
      </div>
      {busy && <span role="status">{message.tools?.at(-1) || '正在研读…'}</span>}
      {error && <p role="alert">{error}</p>}
      <StudyAction message={message} project={project} pick={pick} openSource={openSource} />
      {message.answer && !busy && (
        <details>
          <summary>{error ? '查看未保存的输出' : '查看研读结果'}</summary>
          <div ref={answer}>
            <AnswerMarkdown text={message.answer} />
          </div>
        </details>
      )}
      <div className="row wrap">
        <span className="muted fill">
          {[modelLabel(message), usageLabel(message.usage)].filter(Boolean).join(' · ')}
        </span>
        <PlanAction message={message} project={project} answer={answer} edit={edit} pick={pick} />
      </div>
    </div>
  )
}

function MaterialList({
  message: { materialLabels, coverage },
  manual,
  ...links
}: Pick<Props, 'message' | 'project' | 'pick' | 'openSource'> & {
  manual: ReturnType<typeof turnMemories>['manual']
}) {
  if (!materialLabels?.length) return null
  const progress = coverage?.order && readingProgress(coverage)
  const states = coverage?.order && materialStates(coverage)
  const scope = progress && progress.total < materialLabels.length ? '文字' : ''
  return (
    <details className="task-stats">
      <summary>
        本轮资料 · {materialLabels.length}
        {progress && ` · ${scope}已读完 ${progress.complete}/${progress.total}`}
      </summary>
      {materialLabels.map((label, i) => {
        const item = manual.get(i)
        return (
          <Fragment key={i}>
            <p className="row">
              <span className="fill scope-label">{label}</span>
              {states?.has(i) && <span>{states.get(i)}</span>}
            </p>
            {item ? (
              <>
                <span className="memory-content">{screened(item.text)}</span>
                {item.origin && <OriginLinks memory={item} {...links} />}
              </>
            ) : manual.has(i) && <span>这条记忆已修改或删除</span>}
          </Fragment>
        )
      })}
    </details>
  )
}

function SentExchange({
  message: m,
  showModel,
  project: p,
  openSource,
  edit,
  assistant: a,
  pick,
  onNote,
  onInsert,
}: Props) {
  const answer = useRef<HTMLDivElement>(null)
  const drawing = m.busy && a.drawingPreview?.id === m.id ? a.drawingPreview : undefined
  const [saving, setSaving] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const { choose, choosing, close, note, insert } = useAnswerActions(m, onNote, onInsert)
  const { manual, automatic } = turnMemories(p, m)
  return (
    <div className="exchange">
      {m.coverage ? <strong>{m.question}</strong> : <p className="question">{m.question}</p>}
      <MaterialList message={m} project={p} manual={manual} pick={pick} openSource={openSource} />
      {(!!m.memoryRefs?.length || !!m.skippedMemories || !!m.conflictingMemories) && (
        <details>
          <summary>
            本轮长期记忆 · {m.memoryRefs?.length ?? 0}
            {m.skippedMemories ? ' · 已跳过 ' + m.skippedMemories : ''}
            {m.conflictingMemories ? ' · 数值分歧 ' + m.conflictingMemories : ''}
          </summary>
          {m.memoryRefs?.map(({ id }, i) => {
            const item = automatic[i]
            if (!item) return <p key={id}>这条记忆已修改或删除</p>
            const current = !a.archive && m.sessionId === p.sessionId
            return (
              <div className="row" key={id}>
                <div className="fill">
                  <span className="memory-content">{item.text}</span>
                  {item.origin && <OriginLinks project={p} memory={item} pick={pick} openSource={openSource} />}
                  {current && item.paused && <span className="muted">本会话已暂停</span>}
                </div>
                {current && !a.running && item.recall && !needsReview(p, item) && (
                  <MemoryPauseButton
                    memory={item}
                    label={'本轮记忆 · ' + (i + 1)}
                    onPause={a.toggleMemoryPause}
                  />
                )}
              </div>
            )
          })}
          {!!m.skippedMemories && <p className="hint">受本轮上下文容量限制，部分记忆未发送。</p>}
          {!!m.conflictingMemories && (
            <p className="hint">数值不一致，本轮跳过了 {m.conflictingMemories} 条记忆。可在「长期记忆」中核对。</p>
          )}
        </details>
      )}
      <div className="row answer-name">
        <Wordmark />
        {showModel && m.model && (
          <span className="cut muted answer-model" title={modelLabel(m)}>
            {modelLabel(m)}
          </span>
        )}
        {m.busy && m.created != null && <RequestTime since={m.created} />}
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
      {m.coverage && !m.coverage.order && (
        <details className="task-stats">
          <summary>
            已读取 {m.coverage.pages.length} / {m.coverage.total} 项资料
          </summary>
          <p>仅统计已完整读取的资料。</p>
        </details>
      )}
      {m.tools?.length && (
        <details>
          <summary>工具记录 · {m.tools.length}</summary>
          {m.tools.map((s, i) => {
            const detail = m.toolDetails?.find((t) => t.index === i)
            return (
              <div key={i} className="tool-entry">
                <p>{s}</p>
                {detail && (
                  <span>
                    {detail.name} ·{' '}
                    {
                      {
                        complete: '完成',
                        failed: '未完成',
                        cancelled: '已取消',
                        interactive: '等待操作',
                        skipped: '已跳过',
                      }[detail.status]
                    }{' '}
                    · {detail.ms < 1000 ? detail.ms + ' ms' : (detail.ms / 1000).toFixed(1) + ' s'}
                  </span>
                )}
              </div>
            )
          })}
        </details>
      )}
      {drawing && (
        <div className="drawing-progress-preview">
          <p className="muted" role="status">
            {drawing.part ? '已收到第 ' + drawing.part + ' 批' : '已收到完整草图'} ·{' '}
            {drawing.diagram.nodes.length} 个元素 · {drawing.diagram.edges.length} 条连线
          </p>
          {(drawing.background || p.view !== 'plots') && (
            <button className="btn" onClick={() => a.backgroundDrawing(false)}>
              查看绘制
            </button>
          )}
          {p.view !== 'plots' && (
            <Suspense fallback={null}>
              <PartialDiagram diagram={drawing.diagram} />
            </Suspense>
          )}
        </div>
      )}
      {m.busy && !drawing && (a.progress || !m.answer) && (
        <p role="status" className="muted">
          {a.progress ? '正在' + a.progress + '…' : m.tools?.length ? '正在整理查阅结果…' : '正在执行任务…'}
        </p>
      )}
      {m.answer && <AnswerMarkdown ref={answer} text={m.answer} />}
      {!m.busy &&
        !m.error &&
        m.visuals?.map((proposal) =>
          proposal.kind === 'diagram' && a.drawingPreview?.id === m.id ? (
            a.drawingPreview.background || p.view !== 'plots' ? (
              <button key={proposal.kind} className="btn" onClick={() => a.backgroundDrawing(false)}>
                查看草图
              </button>
            ) : (
              <p key={proposal.kind} className="muted">
                草图已显示在主画布上，确认后即可编辑。
              </p>
            )
          ) : (
            <Suspense key={proposal.kind} fallback={<p>{proposal.input.title}</p>}>
              <VisualAction proposal={proposal} message={m} project={p} edit={edit} pick={pick} />
            </Suspense>
          ),
        )}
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
      {!!m.receipts?.length && (
        <details open={!!m.error}>
          <summary>操作进度 · {m.receipts.length}</summary>
          {m.receipts.map((r) => (
            <p key={r.key}>{receiptLabel(r)}</p>
          ))}
        </details>
      )}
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
          <ToolbarIcon
            label={resumable(p, m) ? '继续未完成的任务' : '用作任务说明'}
            disabled={!!a.running}
            onClick={() => a.retry(m)}
          >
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
              {saving && <MemoryEditor project={p} edit={edit} initial={m.answer} onClose={() => setSaving(false)} />}
            </>
          )}
        </div>
      )}
    </div>
  )
}
