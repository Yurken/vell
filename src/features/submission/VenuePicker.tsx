import { createPortal } from 'react-dom'
import { useState } from 'react'
import type { DirectoryProps } from '../venues/useVenueDirectory'
import { VenueDirectory } from '../venues/VenueDirectory'

export function VenuePicker({
  project,
  edit,
  choose,
  value,
}: Omit<DirectoryProps, 'onClose'> & { value?: string }) {
  const [show, open] = useState(false)
  return (
    <>
      <div className="row">
        <button type="button" className="ghost" onClick={() => open(true)}>
          从刊会目录选择
        </button>
        {value && (
          <input
            className="field fill"
            aria-label="刊会来源"
            readOnly
            value={value}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
      </div>
      {show &&
        createPortal(
          <div onSubmit={(e) => e.stopPropagation()}>
            <VenueDirectory
              project={project}
              edit={edit}
              choose={(v) => {
                open(false)
                choose(v)
              }}
              onClose={() => open(false)}
            />
          </div>,
          document.body,
        )}
    </>
  )
}
