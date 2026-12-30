import { lazy, Suspense, useState } from 'react'
import { writeDraft } from '../workspace/edits'
import type { DraftEditing } from './useDraftEditing'
import { StructureDialog } from './StructureDialog'
import { Plus, Quote, Ellipsis } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import { currentDraft, type EditProject, type Project, type Source } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import type { PassageRange } from './passage'
import { texLayout } from './texWriter'
import { equationLabels, texParagraph } from './texSyntax'
import { focusPassage } from './focusPassage'
import { Paragraph } from './Paragraph'
import { Figure } from './Figure'
import { canCite } from './figureRules'
import { BlockSources } from './BlockSources'
import { useCitations } from './useCitations'

const CitationDialog = lazy(() => import('./CitationDialog').then((m) => ({ default: m.CitationDialog })))
type Props = {
  editing: DraftEditing
  project: Project
  edit: EditProject
  setRange: (s: PassageRange | undefined) => void
  openSource: (source: Source) => void
  openRun: (id: string) => void
  pick: (hit: Hit) => void
  add: (section: boolean) => void
  remove: (id: string) => void
}
export function Manuscript({
  project,
  editing,
  edit,
  setRange,
  openSource,
  openRun,
  pick,
  add,
  remove,
}: Props) {
  const d = currentDraft(project)
  const citations = useCitations(project, d)
  const layout = texLayout(project, d)
  const labels = equationLabels(d.blocks)
  const cursor =
    d.cursor?.end !== undefined && d.cursor.selectionAt !== (d.modified ?? 0)
      ? { blockId: d.cursor.blockId, offset: d.cursor.offset }
      : d.cursor
  const [manage, show] = useState<string>()
  const [menu, choose] = useState<string>()
  const active = d.blocks.find((b) => b.id === menu)
  const selected = d.blocks.find((b) => b.id === manage)
  return (
    <>
      <article key={d.id} className="manuscript tex" aria-label="LaTeX 文稿">
        <div className="tex-generated">{layout.preamble}</div>
        <div className="tex-field">
          <span>{'\\title{'}</span>
          <input
            aria-label="文稿标题"
            value={d.title}
            onChange={(e) => edit(writeDraft(d.id, { title: e.target.value }))}
            onBlur={(e) => {
              if (!e.target.value.trim()) edit(writeDraft(d.id, { title: '未命名文稿' }))
            }}
          />
          <span>{'}'}</span>
        </div>
        <div className="tex-generated tex-opening">{layout.opening}</div>
        {d.blocks.map((b, index) => {
          const { graphics, citations: commands } = layout.blocks[index]
          const { issue } = texParagraph(b, labels)
          return (
            <div
              id={b.id}
              key={b.id}
              className={'paragraph' + (b.section ? ' section' : '')}
              onKeyDown={(e) => {
                if (
                  !e.nativeEvent.isComposing &&
                  (e.metaKey || e.ctrlKey) &&
                  e.altKey &&
                  e.code === 'KeyC' &&
                  canCite(b)
                ) {
                  e.preventDefault()
                  show(b.id)
                }
              }}
            >
              {(b.figure || b.image) && <Figure block={b} />}
              {graphics && <div className="tex-generated">{graphics.trim()}</div>}
              <div className={b.section ? 'tex-field' : undefined}>
                {b.section && <span>{'\\section{'}</span>}
                <Paragraph
                  b={b}
                  restore={cursor?.blockId === b.id ? cursor : undefined}
                  onEdit={(text, end) => edit(writeDraft(d.id, { blockId: b.id, text, offset: end }))}
                  onCaret={(offset, end, backward) => {
                    setRange(
                      end > offset ? { blockId: b.id, baseline: b.text, start: offset, end } : undefined,
                    )
                    if (
                      d.cursor?.blockId !== b.id ||
                      d.cursor.offset !== offset ||
                      (d.cursor.end ?? offset) !== end ||
                      (end > offset && !!d.cursor.backward !== backward)
                    )
                      edit(writeDraft(d.id, { blockId: b.id, offset, end, backward }))
                  }}
                />
                {b.section && <span>{'}'}</span>}
              </div>
              {commands && <div className="tex-generated">{commands}</div>}
              {issue && (
                <button className="link tex-issue" onClick={() => focusPassage(b.id)}>
                  第 {index + 1} 段 · {issue}
                </button>
              )}
              <BlockSources
                citations={citations}
                edit={edit}
                b={b}
                project={project}
                openSource={openSource}
                openRun={openRun}
                pick={pick}
              />
              {canCite(b) && (
                <IconButton label="管理段落引用" className="block-citations" onClick={() => show(b.id)}>
                  <Quote />
                </IconButton>
              )}
              <IconButton label="段落操作" className="delete-block" onClick={() => choose(b.id)}>
                <Ellipsis />
              </IconButton>
            </div>
          )
        })}
        <div className="row">
          <button className="ghost" onClick={() => add(false)}>
            <Plus />
            段落
          </button>
          <button className="ghost" onClick={() => add(true)}>
            <Plus />
            章节
          </button>
        </div>
        {layout.bibliography.length > 0 && (
          <div className="tex-generated tex-bibliography">{layout.bibliography.join('\n')}</div>
        )}
        <div className="tex-generated">{layout.end}</div>
      </article>
      {active && (
        <StructureDialog
          block={active}
          draft={d}
          act={editing.act}
          close={() => choose(undefined)}
          remove={() => remove(active.id)}
        />
      )}
      {selected && (
        <Suspense fallback={null}>
          <CitationDialog project={project} edit={edit} block={selected} close={() => show(undefined)} />
        </Suspense>
      )}
    </>
  )
}
