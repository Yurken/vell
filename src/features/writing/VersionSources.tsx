import type { Project, Reference, Source, Run } from '../../shared/model'
import { Cite } from '../../shared/ui'
import { RecoverOriginal } from '../library/RecoverOriginal'
import { runKey, type SavedRun } from './versionEvidence'
import './versions.css'

type View = {
  project: Project
  openSource?: (s: Source) => void
  restoreAvailable?: boolean
}
type Citation = View & { source: Source; paper?: Reference; historic?: boolean; recover?: boolean }
export function VersionCitation({
  project,
  source,
  paper,
  historic,
  recover = true,
  openSource,
  restoreAvailable = true,
}: Citation) {
  const active = project.papers.find((f) => f.id === source.paperId)
  const removed = project.removedPapers?.find((f) => f.paper.id === source.paperId)
  const title = paper?.title || active?.title || removed?.paper.title || '原文'
  return (
    <div className="v-citation">
      <div className="row wrap">
        {openSource && (active || (removed && restoreAvailable)) ? (
          <Cite project={project} title={title} source={source} onOpen={openSource} />
        ) : (
          <span className="muted">
            {title} · 第 {source.page} 页{!active && ' · ' + (removed ? '原文已移除' : '原文缺失')}
          </span>
        )}
        {recover && restoreAvailable && openSource && !active && !removed && (
          <RecoverOriginal project={project} source={source} reference={paper} />
        )}
        {historic && !paper && <span className="muted">未保存当时书目</span>}
      </div>
      {source.quote ? (
        <blockquote className="quote">{source.quote}</blockquote>
      ) : (
        <span className="muted">{source.rect ? '仅有选区' : '仅有页码'}</span>
      )}
    </div>
  )
}

export type RunProps = View & {
  saved?: SavedRun
  current?: Run
  papers?: Reference[]
  openRun: (id: string) => void
}

export function VersionRun({
  project,
  saved,
  current,
  papers,
  openRun,
  openSource,
  restoreAvailable,
}: RunProps) {
  const differs = !!current && (!saved || runKey(saved) !== runKey(current))
  const state = !current
    ? '当前记录缺失'
    : !saved
      ? ''
      : differs
        ? '记录已变更'
        : current.status && current.status !== '已记录'
          ? '当前' + current.status
          : ''
  return (
    <details className="v-run">
      <summary>
        版本实验 · {saved?.name || '未保留记录'}
        {state ? ' · ' + state : ''}
      </summary>
      {saved && (
        <>
          <p>版本记录 · {saved.result || '无结果'}</p>
          {saved.source && (
            <VersionCitation
              project={project}
              source={saved.source}
              historic
              paper={papers?.find((f) => f.id === saved.source?.paperId)}
              openSource={openSource}
              restoreAvailable={restoreAvailable}
            />
          )}
        </>
      )}
      {current && (
        <>
          {differs && (
            <>
              <p>
                当前记录 · {current.name} · {current.status || '已记录'} · {current.result || '无结果'}
              </p>
              {current.source && (
                <VersionCitation
                  project={project}
                  source={current.source}
                  openSource={openSource}
                  restoreAvailable={restoreAvailable}
                />
              )}
              {!current.source && saved?.source && <span className="muted">当前未关联原文</span>}
            </>
          )}
          <button className="link" onClick={() => openRun(current.id)}>
            查看当前实验
          </button>
        </>
      )}
    </details>
  )
}
