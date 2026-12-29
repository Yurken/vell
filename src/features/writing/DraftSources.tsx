import { BlockSources } from './BlockSources'
import { useCitations } from './useCitations'
import { currentDraft, type Project, type EditProject, type Source } from '../../shared/model'
import type { Hit } from '../workspace/shared'
type Props = {
  project: Project
  edit: EditProject
  openSource: (s: Source) => void
  openRun: (id: string) => void
  pick: (hit: Hit) => void
}
export function DraftSources({ project: p, edit, openSource, pick, openRun }: Props) {
  const citations = useCitations(p, currentDraft(p))
  const blocks = currentDraft(p).blocks.filter(
    (b) =>
      b.web ||
      b.source ||
      b.extraSources?.length ||
      b.referenceIds?.length ||
      b.noteId ||
      b.runId ||
      b.runIds?.length,
  )

  return (
    <div className="scroller side-list">
      {blocks.length === 0 && <p className="muted">当前文稿尚无引用</p>}
      {blocks.map((b) => (
        <div key={b.id} className="side-note stack">
          <p>{b.text}</p>
          <button
            className="link"
            onClick={() =>
              pick({
                tab: 'write',
                title: b.text,
                category: '引用',
                draftId: p.draftId,
                passage: { blockId: b.id, offset: 0, length: b.text.length },
              })
            }
          >
            定位段落
          </button>
          <BlockSources
            citations={citations}
            edit={edit}
            quotes
            b={b}
            project={p}
            openSource={openSource}
            openRun={openRun}
            pick={pick}
          />
        </div>
      ))}
    </div>
  )
}
