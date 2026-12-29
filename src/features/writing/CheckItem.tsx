import type { Draft, Project } from '../../shared/model'
import { RecoverOriginal } from '../library/RecoverOriginal'
import type { CitationRepair } from '../tools/citationFindings'
import type { Hit } from '../workspace/shared'
import { EditDraftReference } from './EditDraftReference'
import { RestoreQuote } from './RestoreQuote'

type Actions = CitationRepair & { project: Project; draft: Draft; blockId: string; onSaved: () => void }

export function CitationActions({
  project,
  draft,
  blockId,
  source,
  frozen,
  original,
  metadata,
  excerpt,
  onSaved,
}: Actions) {
  return (
    <>
      {original && (
        <RecoverOriginal project={project} source={source} reference={frozen} onRecovered={onSaved} />
      )}
      {metadata && <EditDraftReference project={project} draft={draft} source={source} onSaved={onSaved} />}
      {excerpt && (
        <RestoreQuote project={project} draft={draft} blockId={blockId} source={source} onSaved={onSaved} />
      )}
    </>
  )
}

type Props = { item: Hit; current?: Hit; open: () => void; actions?: Actions }

export function CheckItem({ item, current, open, actions }: Props) {
  const button = (
    <button
      type="button"
      className={'list-row check-item' + (actions ? ' fill' : '')}
      title={item.title}
      aria-current={item === current || undefined}
      data-focus={item === current ? '' : undefined}
      onClick={open}
    >
      <span className="fill cut">{item.title}</span>
      <span className="muted">{item.category}</span>
    </button>
  )
  return actions ? (
    <div className="row" role="group" aria-label={item.title + ' · ' + item.category}>
      {button}
      <CitationActions {...actions} />
    </div>
  ) : (
    button
  )
}
