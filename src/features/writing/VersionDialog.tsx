import { useState } from 'react'
import {
  paperTab,
  type Source,
  type Draft,
  type Project,
  type EditProject,
  type Snapshot,
} from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { restoreDraft, snapshot } from './shared'
import { OriginalDraft } from './OriginalDraft'
import { VersionChanges } from './VersionChanges'
import type { Hit } from '../workspace/shared'

type Props = {
  project: Project
  draft: Draft
  edit: EditProject
  initial?: Snapshot
  openSource?: (source: Source) => void
  pick: (hit: Hit) => void
  onClose: () => void
  notify?: (text: string) => void
}
export function VersionDialog({ project, draft, edit, initial, pick, onClose, notify, openSource }: Props) {
  const [selected, choose] = useState(initial?.id)
  const [label, name] = useState('')
  const copy = draft.versions.find((v) => v.id === selected)
  const restore = (v: Snapshot) => {
    const next = restoreDraft(v)
    edit((p) => {
      p.drafts.unshift(next)
    })
    onClose()
    pick({
      tab: 'write',
      draftId: next.id,
      title: next.title,
      category: '恢复副本',
      passage: { blockId: next.blocks[0].id, offset: 0, length: 0 },
    })
  }
  const save = () => {
    edit((p) => {
      const current = p.drafts.find((d) => d.id === draft.id)
      if (!current) return
      snapshot(current, p)
      if (label.trim()) current.versions[0].label = label.trim()
    })
    name('')
    notify?.('已保存当前版本')
  }
  function locate(blockId: string) {
    onClose()
    pick({
      tab: 'write',
      draftId: draft.id,
      title: draft.title,
      category: '文稿',
      passage: { blockId, offset: 0, length: 0 },
    })
  }
  return (
    <TaskPanel title="文稿版本" onClose={onClose}>
      <div className="stack v-version">
        {copy ? (
          <>
            <div className="row">
              <button className="ghost" onClick={() => choose(undefined)}>
                全部版本
              </button>
              <span className="fill cut">{copy.label || copy.title}</span>
              <button className="btn" onClick={() => restore(copy)}>
                恢复为副本
              </button>
            </div>
            <OriginalDraft
              key={copy.id}
              project={project}
              copy={copy}
              restoreAvailable={!!openSource}
              openSource={(source) => {
                onClose()
                if (openSource) openSource(source)
                else pick({ tab: paperTab(source.paperId), title: copy.title, category: '文稿版本', source })
              }}
              openRun={(runId) => {
                onClose()
                pick({ tab: 'experiments', title: copy.title, category: '文稿版本', runId })
              }}
            />
            <VersionChanges project={project} draft={draft} copy={copy} locate={locate} />
          </>
        ) : (
          <>
            <div className="row">
              <input
                className="field fill"
                aria-label="版本名称"
                placeholder="版本名称（可选）"
                maxLength={96}
                value={label}
                onChange={(e) => name(e.target.value)}
              />
              <button className="btn" onClick={save}>
                保存当前版本
              </button>
            </div>
            {draft.versions.map((v, i) => (
              <div className="list-row" key={v.id}>
                <span className="fill cut" title={new Date(v.created).toLocaleString()}>
                  第 {draft.versions.length - i} 版 · {v.label || new Date(v.created).toLocaleString()}
                </span>
                <button className="ghost" onClick={() => choose(v.id)}>
                  对照当前稿
                </button>
                <button className="btn" onClick={() => restore(v)}>
                  恢复为副本
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    </TaskPanel>
  )
}
