import { readerPosition } from './edits'
import { lazy, Suspense, useState } from 'react'
import { SourceCellAction } from '../library/SourceCellAction'
import { ReaderPremise } from '../notes/PremisePicker'
import { textExcerpt } from '../notes/premises'
import { Reader, type ReaderProps } from '../reader/Reader'
import { changeTranslations } from '../reader/lineTranslations'
import { ReaderLinks } from '../reader/ReaderLinks'
import { StoredStudies } from '../reader/StudySession'
import { type EditProject, type Project, type Paper, type Prepare, type Source } from '../../shared/model'
import { usePaperBytes } from './usePapers'
import { label, type Hit } from './shared'

const StudyExperiment = lazy(() =>
  import('../experiments/StudyExperiment').then((m) => ({ default: m.StudyExperiment })),
)
export function PaperContent({
  paper,
  project,
  edit,
  onAsk,
  onMore,
  onInsert,
  onClip,
  onUses,
  onBack,
  pick,
  studyId,
  studyPage,
  consumedStudy,
  prepare,
  figureModel,
  translationModel,
  studyRunner,
  split = false,
}: {
  paper: Paper
  project: Project
  edit: EditProject
  onAsk: (s: Source) => void
  onMore?: (s: Source) => void
  onInsert: ReaderProps['onInsert']
  onClip: ReaderProps['onClip']
  onUses?: ReaderProps['onUses']
  onBack?: () => void
  pick?: (hit: Hit) => void
  studyId?: string
  studyPage?: number
  consumedStudy?: () => void
  prepare?: Prepare
  figureModel?: ReaderProps['figureModel']
  translationModel?: ReaderProps['translationModel']
  studyRunner?: ReaderProps['studyRunner']
  split?: boolean
}) {
  const data = usePaperBytes(paper.id)
  const [links, setLinks] = useState<{ page: number; count: number }>()
  const update = (fields: Partial<Pick<Paper, 'scroll' | 'page' | 'zoom' | 'spread'>>) =>
    edit(readerPosition(paper.id, split, fields))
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
            studyPage={studyPage}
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
        key={project.id}
        figureModel={figureModel}
        translationModel={translationModel}
        studyRunner={studyRunner}
        lineTranslations={paper.lineTranslations}
        changeTranslations={(change) =>
          edit((p) => {
            const target = p.papers.find((row) => row.id === paper.id)
            if (target) changeTranslations(target, change)
          })
        }
        saveFigure={(record) =>
          edit((p) => {
            const target = p.papers.find((row) => row.id === paper.id)
            if (!target || record.paperId !== paper.id) return
            const records = (target.studies ??= [])
            const i = records.findIndex((r) => r.id === record.id)
            if (i < 0) records.push(record)
            else records[i] = record
          })
        }
        studies={paper.studies}
        studyId={studyId}
        consumedStudy={consumedStudy}
        studyPage={studyPage}
        studyUsage={(record) =>
          project.runs.filter(
            ({ fromStudy }) => fromStudy?.id === record.id && fromStudy.paperId === record.paperId,
          ).length
        }
        matrixAction={(source, text) => (
          <SourceCellAction project={project} edit={edit} source={source} text={text} />
        )}
        premiseAction={
          project.notes.some((n) => n.source?.paperId === paper.id && textExcerpt(n.source) && !n.web)
            ? (source, close) => (
                <ReaderPremise
                  key={JSON.stringify([source.page, source.start, source.end, source.quote])}
                  project={project}
                  edit={edit}
                  selection={source}
                  close={close}
                  pick={pick}
                />
              )
            : undefined
        }
        studyAction={
          pick &&
          ((record, page, close) => (
            <Suspense fallback={null}>
              <StudyExperiment
                project={project}
                edit={edit}
                record={record}
                page={page}
                open={(runId) => {
                  close()
                  pick({ runId, tab: 'experiments', title: paper.title, category: '实验' })
                }}
              />
            </Suspense>
          ))
        }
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
          excerpts: project.notes.flatMap((n) =>
            n.source?.paperId === paper.id ? [n.source, ...(n.premises ?? []).map((item) => item.source)] : [],
          ),
        }}
        page={paper.page}
        zoom={paper.zoom}
        scroll={paper.scroll}
        focus={split ? project.split?.focus : project.focus}
        onScrollChange={(page, scroll) => {
          if (page !== paper.page) update({ page, scroll })
          else if (Math.abs(paper.scroll - scroll) > 0.001) update({ scroll })
        }}
        onPage={(page) => update({ page, scroll: 0 })}
        onZoom={(zoom) => update({ zoom })}
        onClip={onClip}
        onAsk={onAsk}
        onMore={onMore}
        onInsert={onInsert}
        onUses={onUses}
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
