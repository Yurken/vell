import { lazy, Suspense, useState } from 'react'
import { markTyping } from './history'
import type { DraftEditing } from './useDraftEditing'
import { StructureDialog } from './StructureDialog'
import { Plus, Quote, Ellipsis } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import { currentDraft, type Draft, type EditProject, type Project, type Source } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import type { PassageRange } from './passage'
import { Paragraph } from './Paragraph'
import { Figure } from './Figure'
import { BlockSources } from './BlockSources'

const CitationDialog = lazy(() => import('./CitationDialog').then((m) => ({ default: m.CitationDialog })))
type Props = {
  editing: DraftEditing
  project: Project
  edit: EditProject
  update: (change: (d: Draft) => void) => void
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
  update,
  setRange,
  openSource,
  openRun,
  pick,
  add,
  remove,
}: Props) {
  const d = currentDraft(project)
  const [manage, show] = useState<string>()
  const [menu, choose] = useState<string>()
  const active = d.blocks.find((b) => b.id === menu)
  const selected = d.blocks.find((b) => b.id === manage)
  return (
    <>
      <article key={d.id} className="manuscript">
        <input
          aria-label="文稿标题"
          value={d.title}
          onChange={(e) =>
            update((x) => {
              markTyping(x, 'title', 0, 0)
              x.title = e.target.value
            })
          }
          onBlur={(e) => {
            if (!e.target.value.trim())
              update((x) => {
                x.title = '未命名文稿'
              })
          }}
        />
        {d.blocks.map((b, i) => (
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
                !b.section &&
                b.text.trim()
              ) {
                e.preventDefault()
                show(b.id)
              }
            }}
          >
            {b.figure && b.source?.rect && <Figure source={b.source} />}
            <Paragraph
              b={b}
              restore={d.cursor?.blockId === b.id ? d.cursor.offset : undefined}
              onEdit={(text, end) =>
                update((x) => {
                  markTyping(x, b.id, x.cursor?.blockId === b.id ? x.cursor.offset : 0, end)
                  x.blocks[i].text = text
                  x.cursor = { blockId: b.id, offset: end }
                  if (x.lastRewrite?.after.id === b.id) delete x.lastRewrite
                  if (x.lastInsert?.id === b.id || x.lastInsert?.batch?.some((item) => item.id === b.id))
                    delete x.lastInsert
                })
              }
              onCaret={(offset, end) => {
                setRange(end > offset ? { blockId: b.id, baseline: b.text, start: offset, end } : undefined)
                if (d.cursor?.blockId !== b.id || d.cursor.offset !== offset)
                  update((x) => {
                    x.cursor = { blockId: b.id, offset }
                  })
              }}
            />
            <BlockSources b={b} project={project} openSource={openSource} openRun={openRun} pick={pick} />
            {!b.section && !!b.text.trim() && (
              <IconButton label="管理段落引用" className="block-citations" onClick={() => show(b.id)}>
                <Quote />
              </IconButton>
            )}
            <IconButton label="段落操作" className="delete-block" onClick={() => choose(b.id)}>
              <Ellipsis />
            </IconButton>
          </div>
        ))}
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
