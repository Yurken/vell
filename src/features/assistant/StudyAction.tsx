import { paperTab, type EditProject, type Message, type Project, type Source } from '../../shared/model'
import { rangeLabel, taskLabel } from '../reader/studyRecords'
import type { Hit } from '../workspace/shared'
import { completedStudy, keepStudy } from './studyScope'

type Props = {
  message: Message
  project: Project
  edit: EditProject
  pick: (hit: Hit) => void
  openSource: (s: Source) => void
}

export function StudyAction({ message, project, edit, pick, openSource }: Props) {
  const target = completedStudy(message)
  if (!target) return null
  const { paperId } = target
  const paper = project.papers.find((item) => item.id === paperId)
  if (!paper) {
    const removed = project.removedPapers?.some((item) => item.paper.id === paperId)
    return removed ? (
      <button className="link" onClick={() => openSource({ paperId, page: target.start, quote: '' })}>
        恢复已移除的文献
      </button>
    ) : (
      <p className="hint">
        原文献不在项目中，<strong>无法保留研读。</strong>
      </p>
    )
  }
  const saved = paper.studies?.some((item) => item.id === message.id)
  const label = [taskLabel(target), rangeLabel(target), paper.title].join(' · ')
  return (
    <div className="row wrap">
      {saved ? (
        <button
          className="btn"
          onClick={() =>
            pick({
              tab: paperTab(paperId),
              studyId: message.id,
              title: paper.title,
              category: '研读',
            })
          }
        >
          打开研读
        </button>
      ) : (
        <button className="btn primary" onClick={() => edit((p) => keepStudy(p, message.id))}>
          保留研读
        </button>
      )}
      <span className="muted fill cut" title={label}>
        {label}
      </span>
    </div>
  )
}
