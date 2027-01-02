import { useState } from 'react'
import type { AssistantMaterial, EditProject, Prepare, Project, Submission, Source } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import type { Comment } from './shared'
import { ReviewRunDetails } from './ReviewRun'
import { useReviewTracking } from './useReviewTracking'
import { TrackingConfirmation } from './TrackingConfirmation'
import { MetricReplyAccess } from './MetricReplyAccess'
import { ConditionDialog } from './ConditionDialog'
import { ReviewConsent } from './ReviewConsent'
import { ReviewMatches } from './ReviewMatches'
import { recordsFor, reviewTarget, associate, reviewMaterials, type RecordItem } from './reviewEvidence'
import { requestedFields } from './reviewConditions'
import './reviewEvidence.css'

type Props = {
  project: Project
  entry: Submission
  comment: Comment
  edit: EditProject
  pick: (hit: Hit) => void
  openSource: (s: Source) => void
  prepare: Prepare
  supplement: () => void
  experiments: () => void
  close: () => void
}

export function ReviewEvidenceDialog({
  project,
  entry,
  comment,
  edit,
  pick,
  openSource,
  prepare,
  supplement,
  experiments,
  close,
}: Props) {
  const [initial] = useState(project)
  const [target] = useState(() => reviewTarget(project, entry, comment))
  const tracking = useReviewTracking(project, target, edit, () => {
    close()
    experiments()
  })
  const [records] = useState(() => recordsFor(project, entry, comment))
  const [query, filter] = useState('')
  const [all, showAll] = useState(false)
  const [run, selectRun] = useState<RecordItem>()
  const [paragraph, selectParagraph] = useState<RecordItem>()
  const [preview, view] = useState<string>()
  const [conditions, cite] = useState(false)
  const [consent, request] = useState<AssistantMaterial[]>()
  const [error, fail] = useState(false)
  const record = preview && project.runs.find((r) => r.id === preview)
  const chosen = [run, paragraph].filter((r): r is RecordItem => !!r)
  const changes = chosen.filter((item) => !item.linked)
  const replacements = changes
    .filter((item) => (item.kind === '实验' ? comment.runId : comment.blockId))
    .map((item) => item.kind)
  const fields = requestedFields(comment.text).map(([, label]) => label)
  const search = query.trim() || comment.text
  function link() {
    let saved = false
    edit((p) => {
      saved = associate(p, target, changes)
    })
    if (saved) close()
    else fail(true)
  }
  function jump(row: RecordItem) {
    close()
    pick({
      tab: 'write',
      category: '文稿',
      title: row.title,
      draftId: entry.draftId,
      passage: { blockId: row.id, offset: 0, length: row.text.length },
    })
  }
  return (
    <TaskPanel placement="wide" title="核对材料" onClose={close}>
      <blockquote className="sub-text sub-request">{comment.text}</blockquote>
      <div className="row">
        <input
          type="search"
          className="field fill"
          aria-label="筛选核对材料"
          data-focus
          placeholder="按意见匹配，可输入关键词"
          value={query}
          onChange={(e) => {
            filter(e.target.value)
            showAll(false)
          }}
        />
        <button className="btn" aria-pressed={all} onClick={() => showAll(!all)}>
          {all ? '仅看匹配' : '查看全部'}
        </button>
      </div>
      {!!fields.length && <span className="muted sub-fields">意见涉及 · {fields.join('、')}</span>}
      <div className="sub-records scroller">
        <ReviewMatches
          key={'runs' + search}
          kind="实验"
          rows={records.runs}
          query={search}
          all={all}
          selected={run}
          choose={selectRun}
          track={comment.resolved || tracking.stale ? undefined : tracking.start}
          open={(item) => view(item.id)}
        />
        <ReviewMatches
          key={'blocks' + search}
          kind="段落"
          rows={records.paragraphs}
          query={search}
          all={all}
          selected={paragraph}
          choose={selectParagraph}
          open={jump}
        />
      </div>
      {!!(changes.length && (replacements.length || comment.resolved)) && (
        <span className="hint">
          {!!replacements.length && <strong>将替换已关联的{replacements.join('和')}。</strong>}
          {comment.resolved ? '意见将重新标为待回复。' : ''}
        </span>
      )}
      {(error || tracking.stale) && (
        <span role="alert" className="red">
          意见或材料已变更，请重新核对。
        </span>
      )}
      <div className="actions sub-evidence-actions">
        {!comment.resolved && (
          <button
            className="ghost"
            onClick={() => {
              close()
              supplement()
            }}
          >
            补充实验
          </button>
        )}
        <div className="fill" />
        {paragraph?.metric && (
          <MetricReplyAccess
            key={paragraph.id}
            project={initial}
            entry={entry}
            comment={comment}
            target={target}
            blockId={paragraph.id}
            edit={edit}
            openSource={openSource}
            done={close}
          />
        )}
        {!!run?.conditions?.length && (
          <button className="btn" onClick={() => cite(true)}>
            引用条件
          </button>
        )}
        <button className="btn" onClick={() => request(reviewMaterials(comment, chosen))}>
          选择核对资料
        </button>
        <button className="btn primary" disabled={!changes.length || error} onClick={link}>
          确认关联
        </button>
      </div>
      {tracking.offer && (
        <TrackingConfirmation offer={tracking.offer} close={tracking.close} confirm={tracking.confirm} />
      )}
      {conditions && run && (
        <ConditionDialog
          selection={{ target, run, paragraph }}
          comment={comment}
          edit={edit}
          cancel={() => cite(false)}
          done={close}
        />
      )}
      {record && (
        <ReviewRunDetails
          project={project}
          run={record}
          openSource={(s) => {
            close()
            openSource(s)
          }}
          close={() => view(undefined)}
        />
      )}
      {consent && (
        <ReviewConsent
          materials={consent}
          cancel={() => request(undefined)}
          prepare={(data) => prepare({ ...data, onAccepted: close })}
        />
      )}
    </TaskPanel>
  )
}
