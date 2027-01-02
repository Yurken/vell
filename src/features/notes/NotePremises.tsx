import { useRef, useState } from 'react'
import { BookOpen, Plus, Unlink } from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { Cite } from '../../shared/ui'
import type { Note } from '../../shared/model'
import type { NotesProps } from './shared'
import { PremisePicker, usePremiseChange } from './PremisePicker'
import { maxScope, textExcerpt } from './premises'

type Props = Pick<NotesProps, 'project' | 'edit' | 'openSource'> & { note: Note }

export function NotePremises({ note, project, edit, openSource }: Props) {
  const [adding, show] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const { error, change, last, undo } = usePremiseChange(edit)
  const { source, premises } = note
  if (!source) return null
  const active = textExcerpt(source) && !note.web && project.papers.some((p) => p.id === source.paperId)
  const removed =
    last?.modified === note.modified && (last.note.premises?.length ?? 0) > (premises?.length ?? 0)
  function close() {
    show(false)
    trigger.current?.focus({ preventScroll: true })
  }
  return (
    <>
      <div className="row nt-premise-heading">
        {!!premises?.length && <strong>主张原文</strong>}
        <Cite source={source} project={project} onOpen={openSource} />
        {active && (
          <button
            ref={trigger}
            className="ghost nt-add-premise"
            aria-expanded={adding}
            onClick={() => show(!adding)}
          >
            <Plus size={14} /> 关联前提
          </button>
        )}
      </div>
      {!!premises?.length && source.quote !== note.text.trim() && <blockquote>{source.quote}</blockquote>}
      {active && adding && (
        <PremisePicker
          note={note}
          project={project}
          close={close}
          add={(target, source) => {
            if (change(target, { action: 'add', source })) close()
          }}
        >
          <button className="ghost" onClick={() => openSource(source)}>
            <BookOpen size={14} /> 去 PDF 选取
          </button>
        </PremisePicker>
      )}
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
      {removed && (
        <div className="row nt-premise-result" role="status">
          <span className="muted">已解除第 {last.page} 页的前提关联</span>
          <button className="link" onClick={undo}>
            撤销
          </button>
        </div>
      )}
      {premises?.map(({ source, scope }, i) => (
        <section
          key={JSON.stringify([source.page, source.start, source.end, source.quote])}
          aria-label={'前提 ' + (i + 1)}
          className="nt-premise"
        >
          <div className="row nt-premise-heading">
            <strong>前提 {i + 1}</strong>
            <Cite source={source} project={project} onOpen={openSource} />
            <ToolbarIcon
              label={'解除前提 ' + (i + 1) + ' 的关联'}
              onClick={() => change(note, { action: 'remove', premiseNumber: i + 1 })}
            >
              <Unlink />
            </ToolbarIcon>
          </div>
          <blockquote>{source.quote}</blockquote>
          <label className="row nt-premise-scope">
            <span className="muted">适用范围</span>
            <textarea
              key={scope}
              rows={1}
              className="fill"
              aria-label={'前提 ' + (i + 1) + ' 的适用范围'}
              placeholder="添加说明"
              defaultValue={scope}
              maxLength={maxScope}
              onBlur={(e) => {
                const next = e.currentTarget.value.trim()
                if (next !== (scope ?? ''))
                  change(note, { action: 'edit', premiseNumber: i + 1, scope: next })
                e.currentTarget.value = next
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || !['Enter', 'Escape'].includes(e.key)) return
                e.preventDefault()
                e.stopPropagation()
                if (e.key === 'Escape') e.currentTarget.value = scope ?? ''
                e.currentTarget.blur()
              }}
            />
          </label>
        </section>
      ))}
    </>
  )
}
