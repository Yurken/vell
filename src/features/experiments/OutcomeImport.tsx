import { useState } from 'react'
import type { RunInput } from './shared'
import OutcomeDialog from './OutcomeDialog'

export function OutcomeImport({ onApply }: { onApply: (patch: Partial<RunInput>) => void }) {
  const [open, show] = useState(false)
  return (
    <>
      <div className="row">
        <button type="button" className="ghost" onClick={() => show(true)}>
          从结果表填入
        </button>
      </div>
      {open && <OutcomeDialog close={() => show(false)} apply={onApply} />}
    </>
  )
}
