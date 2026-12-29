import type { SubmissionProps, useSubmission } from './useSubmission'
import { SubmissionBoard } from './SubmissionBoard'
import { Preparation } from './Preparation'
import { VenueDirectory } from '../venues/LazyDirectory'
import { SubmissionDialog, SubmittedCopy } from './SubmissionDialogs'
import { RoundDialog } from './RoundDialog'

type Props = { props: SubmissionProps; state: ReturnType<typeof useSubmission> }

export default function SubmissionOverlays({ props, state }: Props) {
  const { project, edit, pick, start, openSource } = props
  const {
    dialog,
    setDialog,
    selection,
    selectVenue,
    entry,
    draft,
    locked,
    external,
    close,
    select,
    save,
    startRound,
    ask,
  } = state
  return (
    <>
      {' '}
      {dialog === 'board' && (
        <SubmissionBoard
          project={project}
          close={close}
          select={(id) => {
            close()
            select(id)
          }}
        />
      )}
      {dialog === 'directory' && (
        <VenueDirectory
          project={project}
          edit={edit}
          handoff={{
            origin: 'submission',
            open(hit) {
              close()
              pick(hit)
            },
          }}
          onClose={close}
          choose={(v) => {
            selectVenue(v)
            setDialog('new')
          }}
        />
      )}
      {entry && (dialog === 'materials' || start?.submissionField) && (
        <Preparation
          key={entry.id + (start?.submissionField ?? '')}
          project={project}
          entry={entry}
          draft={draft}
          edit={edit}
          initial={start?.submissionField}
          close={() => {
            props.checks.clear()
            close()
          }}
          trail={props.checks}
          ask={ask}
        />
      )}
      {(dialog === 'new' || dialog === 'edit' || start?.venue) && (
        <SubmissionDialog
          edit={edit}
          selection={selection ?? start?.venue}
          project={project}
          initial={dialog === 'edit' ? entry : undefined}
          onClose={close}
          onSave={save}
        />
      )}
      {(dialog === 'copy' || external) && entry?.snapshot && (
        <SubmittedCopy
          project={project}
          key={entry.id}
          entry={entry}
          edit={edit}
          locked={locked}
          copy={entry.snapshot}
          blockId={external ? props.submittedBlockId : undefined}
          openSource={(source) => {
            close()
            openSource(source)
          }}
          onClose={close}
        />
      )}
      {(dialog === 'transfer' || dialog === 'revise') && entry && !locked && (
        <RoundDialog
          project={project}
          edit={edit}
          entry={entry}
          transfer={dialog === 'transfer'}
          submit={startRound}
          onClose={close}
        />
      )}
    </>
  )
}
