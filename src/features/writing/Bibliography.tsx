import { useState, useSyncExternalStore } from 'react'
import { blockSources, currentDraft, type Project, type EditProject, type Source } from '../../shared/model'
import { workspaceStore as store } from '../workspace/useWorkspace'
import { RecoverOriginal, RecoverOriginals } from '../library/RecoverOriginal'
import { availableOriginals, missingOriginals, type OriginalRequest } from '../library/originals'
import { EditDraftReference } from './EditDraftReference'
import { references } from './shared'
import { VersionUpdates } from './VersionUpdates'
import { runIds } from './versionEvidence'

type Props = {
  project: Project
  edit: EditProject
  onClose: () => void
  editReference: (id: string) => void
  locate?: (s: Source) => void
}
function LocalOriginals({ project, missing }: { project: Project; missing: OriginalRequest[] }) {
  const workspace = useSyncExternalStore(store.subscribe, store.get).data
  if (!workspace) return null
  const local = availableOriginals(workspace, project.id, missing)
  if (local.size < 2) return null
  const found = missing.filter(({ source }) => local.has(source.paperId))
  return (
    <RecoverOriginals project={project} rows={found} key={found.map((r) => r.source.paperId).join(':')} />
  )
}

export function Bibliography({ project, edit, onClose, editReference, locate }: Props) {
  const d = currentDraft(project)
  const [updating, update] = useState(false)
  const refs = references(project, d)
  const frozenRuns = new Set(d.frozenRuns?.map((r) => r.id))
  const pinnedRuns = !!frozenRuns.size && d.blocks.some((b) => runIds(b).some((id) => frozenRuns.has(id)))
  const order = new Map(refs.map((ref, i) => [ref.id, i + 1]))
  const missing = missingOriginals(project, d).map((row) => ({
    ...row,
    order: order.get(row.source.paperId),
  }))
  const needed = new Map(missing.map((row) => [row.source.paperId, row]))
  const pinned = new Set(d.frozenPapers?.map((r) => r.id))
  const files = new Set(project.papers.map((p) => p.id))
  const anchors = new Map<string, Pick<Source, 'paperId' | 'page'>>()
  for (const block of d.blocks)
    for (const { paperId, page } of blockSources(block)) {
      if (!anchors.has(paperId)) anchors.set(paperId, { paperId, page })
    }
  const absent = Array.from(anchors.values()).filter((s) => !order.has(s.paperId))
  const visible = refs.map((ref) => ({ ref, row: needed.get(ref.id), anchor: anchors.get(ref.id) }))
  return (
    <>
      {!refs.length && !pinnedRuns && !absent.length && <div className="muted">正文还没有引用文献</div>}
      {missing.length > 1 && <LocalOriginals project={project} missing={missing} />}
      {visible.map(({ ref: f, row, anchor }, i) => (
        <div className="list-row" key={f.id}>
          <span className="fill cut" title={f.title}>
            [{i + 1}] {f.title || '题名待补'}
            <br />
            <span className="muted">
              {[f.authors || '作者待补', f.year || '年份待补', f.doi].filter(Boolean).join(' · ')}
            </span>
          </span>
          {row && <RecoverOriginal project={project} {...row} />}
          {f.url ? (
            <span className="muted">网页</span>
          ) : (
            anchor && (
              <EditDraftReference
                project={project}
                draft={d}
                source={anchor}
                label={f.title.trim() && f.authors.trim() && f.year.trim() ? '编辑书目' : '补全书目'}
                editLibrary={!pinned.has(f.id) && files.has(f.id) ? () => editReference(f.id) : undefined}
              />
            )
          )}
        </div>
      ))}
      {absent.map((source) => (
        <div className="list-row" key={source.paperId}>
          <span className="fill">书目缺失 · 第 {source.page} 页</span>
          <RecoverOriginal project={project} source={source} />
          <EditDraftReference project={project} draft={d} source={source} />
        </div>
      ))}
      {(pinnedRuns || refs.some((f) => !f.url && pinned.has(f.id))) && (
        <button className="btn" onClick={() => update(true)}>
          更新版本依据
        </button>
      )}
      {updating && (
        <VersionUpdates
          project={project}
          edit={edit}
          close={() => update(false)}
          done={onClose}
          open={locate}
        />
      )}
    </>
  )
}
