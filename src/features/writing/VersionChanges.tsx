import type { Project, Draft, Snapshot } from '../../shared/model'
import { download } from '../../shared/files'
import { changeReport, changes } from './changes'
import './versions.css'

export function VersionChanges({
  project,
  draft,
  copy,
  locate,
}: {
  project: Project
  draft: Draft
  copy: Snapshot
  locate?: (id: string) => void
}) {
  const rows = changes(copy, project, draft)
  if (!rows.length) return <p className="muted">正文与可比的书目、实验记录未见差异。</p>
  return (
    <div className="changes-body">
      <div className="row">
        <strong className="fill">{rows.length} 处变化</strong>
        <button
          className="ghost"
          onClick={() =>
            download(draft.title + '-修订对照.tex', changeReport(draft.title, rows), 'application/x-tex')
          }
        >
          导出修订对照
        </button>
      </div>
      {rows.map(({ label, before, after, blockId }, i) => (
        <div key={i} className="change-pair">
          <div className="row">
            <span className="muted fill">{label}</span>
            {blockId && locate && (
              <button className="link" onClick={() => locate(blockId)}>
                定位当前段落
              </button>
            )}
          </div>
          {before !== undefined && (
            <div className="change-old">
              <span aria-label="原稿">−</span>
              <p>{before || '（空）'}</p>
            </div>
          )}
          {after !== undefined && (
            <div className="change-new">
              <span aria-label="当前稿">+</span>
              <p>{after || '（空）'}</p>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
