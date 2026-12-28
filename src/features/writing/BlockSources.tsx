import type { Block, Project, Source } from '../../shared/model'
import { WebCitation } from '../web/WebCitation'
import { Cite } from '../../shared/ui'
import { RunLink, RunLinks } from '../experiments/RunPreview'
import type { Hit } from '../workspace/shared'
import { noteTitle } from '../notes/markdown'

type Props = {
  b: Block
  project: Project
  openSource: (s: Source) => void
  openRun: (id: string) => void
  pick: (h: Hit) => void
}
export function BlockSources({ b, project, openSource, openRun, pick }: Props) {
  const note = b.noteId && project.notes.find((n) => n.id === b.noteId)
  return (
    <>
      {b.web && <WebCitation source={b.web} />}
      {b.source && <Cite project={project} source={b.source} onOpen={openSource} />}
      {!!b.runIds?.length && <RunLinks project={project} runIds={b.runIds} openRun={openRun} />}
      {b.runId && <RunLink project={project} runId={b.runId} openRun={openRun} />}
      {note ? (
        <button
          className="ghost cut block-note"
          title={noteTitle(note)}
          onClick={() => pick({ tab: 'notes', category: '笔记', title: noteTitle(note), noteId: note.id })}
        >
          笔记 · {noteTitle(note)}
        </button>
      ) : (
        b.noteId && <span className="muted">关联笔记已删除</span>
      )}
    </>
  )
}
