import { useState } from 'react'
import { Plus, Quote, Trash2 } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import { currentDraft, type Draft, type EditProject, type Project, type Source } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import type { PassageRange } from './passage'
import { Paragraph } from './Paragraph'
import { Figure } from './Figure'
import { BlockSources } from './BlockSources'
import { CitationDialog } from './CitationDialog'

type Props = {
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
  const selected = d.blocks.find((b) => b.id === manage)
  return (
    <>
      <article key={d.id} className="manuscript">
        <input
          aria-label="文稿标题"
          value={d.title}
          onChange={(e) =>
            update((x) => {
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
              onEdit={(text) =>
                update((x) => {
                  x.blocks[i].text = text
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
            {d.blocks.length > 1 && (
              <IconButton label="删除段落" className="delete-block" onClick={() => remove(b.id)}>
                <Trash2 />
              </IconButton>
            )}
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
      {selected && (
        <CitationDialog project={project} edit={edit} block={selected} close={() => show(undefined)} />
      )}
    </>
  )
}
