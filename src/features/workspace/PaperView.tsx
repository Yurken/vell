import { useState } from 'react'
import { Reader } from '../reader/Reader'
import { ReaderLinks } from '../reader/ReaderLinks'
import { StoredStudies } from '../reader/StudySession'
import { type EditProject, type Project, type Paper, type Prepare, type Source } from '../../shared/model'
import { usePaperBytes } from './usePapers'
import { label, type Hit } from './shared'

export function PaperView({
  paper,
  project,
  edit,
  onAsk,
  onMore,
  onInsert,
  onClip,
  onText,
  onBack,
  pick,
  studyId,
  consumedStudy,
  prepare,
  split = false,
}: {
  paper: Paper
  project: Project
  edit: EditProject
  onAsk: (s: Source) => void
  onMore?: (s: Source) => void
  onInsert: (s: Source, text?: string) => void
  onClip: (s: Source, text?: string) => void
  onText: (s: string) => void
  onBack?: () => void
  pick?: (hit: Hit) => void
  studyId?: string
  consumedStudy?: () => void
  prepare?: Prepare
  split?: boolean
}) {
  const data = usePaperBytes(paper.id)
  const [links, setLinks] = useState<{ page: number; count: number }>()
  const update = (fields: Partial<Paper>) =>
    edit((p) => {
      const preview = split ? p.split : p.peek
      if (preview?.paperId === paper.id) {
        Object.assign(preview, fields)
        if (fields.page) {
          delete preview.focus
          if (!split) delete p.focus
        }
        return
      }
      if (split || p.view !== 'pdf:' + paper.id) return
      const target = p.papers.find((f) => f.id === paper.id)
      if (!target) return
      Object.assign(target, fields)
      if (fields.page) delete p.focus
    })
  if (!data?.bytes)
    return (
      <div className="empty">
        {data?.error || '正在打开文献…'}
        {data?.error && (
          <StoredStudies
            key={paper.id}
            paperId={paper.id}
            studies={paper.studies}
            page={paper.page}
            studyId={studyId}
            consumedStudy={consumedStudy}
          />
        )}
        {data?.error && onBack && (
          <button className="btn" onClick={onBack}>
            {split ? '结束分屏' : '返回'}
          </button>
        )}
      </div>
    )
  return (
    <>
      <Reader
        studies={paper.studies}
        studyId={studyId}
        consumedStudy={consumedStudy}
        deleteStudy={(id) =>
          edit((p) => {
            const target = p.papers.find((row) => row.id === paper.id)
            if (target?.studies) target.studies = target.studies.filter((entry) => entry.id !== id)
          })
        }
        onReferences={pick ? (page, count) => setLinks({ page, count }) : undefined}
        paperId={paper.id}
        title={paper.title}
        prepare={prepare}
        spread={paper.spread}
        onSpread={(spread) => update({ spread })}
        split={split}
        remarkSide={paper.remarkSide}
        onRemarkSide={(side) =>
          edit((p) => {
            const target = p.papers.find((x) => x.id === paper.id)
            if (target) target.remarkSide = side
          })
        }
        data={data.bytes}
        {...{
          annotations: paper.annotations,
          onAnnotations: (next: Paper['annotations']) =>
            edit((p) => {
              const f = p.papers.find((x) => x.id === paper.id)
              if (f) f.annotations = next
            }),
          excerpts: project.notes.flatMap((n) => (n.source?.paperId === paper.id ? [n.source] : [])),
        }}
        page={paper.page}
        zoom={paper.zoom}
        scroll={paper.scroll}
        focus={split ? project.split?.focus : project.focus}
        onScrollChange={(scroll) => {
          if (Math.abs(paper.scroll - scroll) > 0.001) update({ scroll })
        }}
        onPage={(page) => update({ page, scroll: 0 })}
        onZoom={(zoom) => update({ zoom })}
        onClip={onClip}
        onAsk={onAsk}
        onMore={onMore}
        onInsert={onInsert}
        onText={onText}
        onBack={onBack}
        backLabel={
          split
            ? '结束分屏'
            : project.returnTo
              ? '返回' + (project.returnTo === 'write' ? '文稿' : label(project, project.returnTo))
              : undefined
        }
      />
      {links && pick && (
        <ReaderLinks
          {...links}
          project={project}
          paperId={paper.id}
          pick={pick}
          close={() => setLinks(undefined)}
        />
      )}
    </>
  )
}
