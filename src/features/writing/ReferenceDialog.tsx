import { useState } from 'react'
import type { DraftReferenceProps } from './EditDraftReference'
import { CancelEdit, TaskPanel } from '../../shared/Dialog'
import { BibliographicFields } from '../library/BibliographicFields'
import { MetadataChoices } from '../library/MetadataChoices'
import { Recognition } from '../library/RecognizeMetadata'
import { draftReference, type ReferenceEdit } from './draftReference'
import { useReferenceEdit } from './useReferenceEdit'

type DialogProps = DraftReferenceProps & { base: ReferenceEdit; close: () => void }

function ReferenceDialog({ project, draft, base, close, onSaved, editLibrary }: DialogProps) {
  const [mode, show] = useState<'pdf' | 'library'>()
  const back = () => show(undefined)
  const { initial, form, proposals, dirty, update, save, valid, error } = useReferenceEdit(
    project,
    base,
    () => {
      close()
      onSaved?.()
    },
  )
  const paper = base.live && project.papers.find((p) => p.id === base.reference.id)
  return (
    <>
      <TaskPanel title="本稿书目" draft={form} baseline={initial} onClose={close}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            save()
          }}
        >
          <BibliographicFields form={form} change={update} />
          {(!!paper || !!proposals.length) && (
            <div className="row wrap">
              {!!proposals.length && (
                <button className="ghost" type="button" onClick={() => show('library')}>
                  对照文献库
                </button>
              )}
              {paper && (
                <button className="ghost" type="button" onClick={() => show('pdf')}>
                  离线识别书目
                </button>
              )}
              {editLibrary && paper && (
                <button
                  className="ghost"
                  type="button"
                  disabled={dirty}
                  onClick={() => {
                    close()
                    editLibrary()
                  }}
                >
                  编辑文献库条目
                </button>
              )}
            </div>
          )}
          {error && <span role="alert">{error}</span>}
          <div className="actions">
            <span className="fill cut muted" title={draft.title}>
              {draft.title}
            </span>
            <CancelEdit />
            <button type="submit" className="btn primary" disabled={!valid}>
              保存到本稿
            </button>
          </div>
        </form>
      </TaskPanel>
      {mode === 'library' && (
        <TaskPanel title="对照文献库" onClose={back}>
          <MetadataChoices
            items={proposals}
            form={form}
            apply={(patch) => {
              update(patch)
              back()
            }}
            close={back}
          />
        </TaskPanel>
      )}
      {mode === 'pdf' && paper && (
        <Recognition
          referenceOnly
          paper={paper}
          form={{ ...form, tags: '' }}
          apply={(patch) => {
            update(patch)
            back()
          }}
          close={back}
        />
      )}
    </>
  )
}

export default function OpenReference(props: DraftReferenceProps & { close: () => void }) {
  const [base] = useState(() => draftReference(props.project, props.draft, props.source.paperId))
  if (!base)
    return (
      <TaskPanel title="本稿书目" onClose={props.close}>
        <span role="alert">文稿或书目已变更，请重新核对。</span>
      </TaskPanel>
    )
  return <ReferenceDialog {...props} base={base} />
}
