import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import type { Project, Submission, Snapshot, Source, EditProject } from '../../shared/model'
import { download } from '../../shared/files'
import { Dialog } from '../../shared/ui'
import { Figure } from '../writing/Figure'
import { VersionChanges } from '../writing/VersionChanges'
import { SubmittedPdf } from './SubmittedPdf'
import { FrozenMaterials } from './FrozenMaterials'
import { PassageSources } from './PassageSources'
import { submittedContent, submittedMarkdown } from './citations'

export function SubmittedCopy({
  project,
  entry,
  edit,
  locked,
  copy,
  blockId,
  openSource,
  onClose,
}: {
  onClose: () => void
  project: Project
  edit: EditProject
  entry: Submission
  locked: boolean
  copy: Snapshot
  blockId?: string
  openSource: (s: Source) => void
}) {
  const anchor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!blockId) return
    const frame = requestAnimationFrame(() => anchor.current?.scrollIntoView({ block: 'center' }))
    return () => cancelAnimationFrame(frame)
  }, [blockId])
  const { paragraphs, references } = submittedContent(copy)
  const draft = project.drafts.find((d) => d.id === entry.draftId)
  const [compare, toggle] = useState(false)
  return (
    <Dialog title="送审稿" onClose={onClose}>
      <div className="stack sub-copy">
        <div className="row">
          <span className="muted fill">
            {copy.title} · {new Date(copy.created).toLocaleString('zh-CN')}
          </span>
          <button
            className="btn"
            onClick={() => download(copy.title + '-送审稿.md', submittedMarkdown(copy), 'text/markdown')}
          >
            <Download />
            导出 Markdown
          </button>
        </div>
        <FrozenMaterials entry={entry} />
        <SubmittedPdf project={project} entry={entry} copy={copy} edit={edit} locked={locked} />
        {draft && (
          <button className="ghost" aria-expanded={compare} onClick={() => toggle(!compare)}>
            {compare ? '收起修订对照' : '对照当前稿'}
          </button>
        )}
        {draft && compare && <VersionChanges draft={draft} project={project} copy={copy} />}
        {paragraphs.map((item) => {
          const { block: b, run: single, related } = item
          return (
            <div
              key={b.id}
              ref={blockId === b.id ? anchor : undefined}
              aria-current={blockId === b.id ? 'location' : undefined}
            >
              {b.figure && b.source?.rect && <Figure source={b.source} />}
              {b.section ? <h3>{b.text}</h3> : <p>{b.text}</p>}
              <PassageSources block={b} project={project} sources={item} openSource={openSource} />
              {(single ? [single, ...related] : related).map((run) => (
                <details key={run.id}>
                  <summary>实验 · {run.name}</summary>
                  <p>{run.result || '送审时未记录结果'}</p>
                </details>
              ))}
            </div>
          )
        })}
        {references.length > 0 && (
          <details>
            <summary>参考文献 · {references.length}</summary>
            {references.map((text, i) => (
              <p key={i}>{text}</p>
            ))}
          </details>
        )}
      </div>
    </Dialog>
  )
}
