import { Reader } from '../reader/Reader'
import { type EditProject, type Project, type Paper, type Source } from '../../shared/model'
import { usePaperBytes } from './usePapers'
import { label } from './shared'

export function PaperView({
  paper,
  project,
  edit,
  onAsk,
  onInsert,
  onClip,
  onText,
  onBack,
}: {
  paper: Paper
  project: Project
  edit: EditProject
  onAsk: (s: Source) => void
  onInsert: (s: Source) => void
  onClip: (s: Source) => void
  onText: (s: string) => void
  onBack?: () => void
}) {
  const data = usePaperBytes(paper.id)
  const update = (fields: Partial<Paper>) =>
    edit((p) => {
      const target = p.papers.find((f) => f.id === paper.id)
      if (!target) return
      Object.assign(target, fields)
      if (fields.page) delete p.focus
    })
  if (!data?.bytes) return <p className="empty">{data?.error || '正在打开文献…'}</p>
  return (
    <Reader
      paperId={paper.id}
      data={data.bytes}
      page={paper.page}
      zoom={paper.zoom}
      scroll={paper.scroll}
      focus={project.focus}
      onScrollChange={(scroll) => {
        if (Math.abs(paper.scroll - scroll) > 0.001) update({ scroll })
      }}
      onPage={(page) => update({ page, scroll: 0 })}
      onZoom={(zoom) => update({ zoom })}
      onClip={onClip}
      onAsk={onAsk}
      onInsert={onInsert}
      onText={onText}
      onBack={onBack}
      backLabel={
        project.returnTo
          ? '返回' + (project.returnTo === 'write' ? '文稿' : label(project, project.returnTo))
          : undefined
      }
    />
  )
}
