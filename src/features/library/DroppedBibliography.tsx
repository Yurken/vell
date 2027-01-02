import { TaskPanel } from '../../shared/ui'
import { DiscoveryResolution } from './DiscoveryResolution'
import { usePlanDiscovery } from './usePlanDiscovery'
import { Choices } from './DiscoveryChoices'
import type { LibraryProps } from './shared'
import { useBibliographyFile } from './useBibliographyFile'
import './library.css'

type Props = Pick<LibraryProps, 'project' | 'edit' | 'notify'> & {
  file: File
  close: (changed?: boolean) => void
}

export function DroppedBibliography({ file, close, ...props }: Props) {
  const preview = useBibliographyFile(file)
  const cancel = () => close()
  const plan = usePlanDiscovery({ ...props, onClose: cancel }, () => {})
  return (
    <TaskPanel title="导入书目" onClose={cancel}>
      <div className="cut" title={file.name}>
        {file.name}
      </div>
      <DiscoveryResolution plan={plan} {...props} />
      {preview?.records ? (
        <Choices
          {...props}
          key={props.project.id}
          local
          records={preview.records}
          resolve={plan.resolve}
          onCancel={cancel}
          onClose={() => close(true)}
        />
      ) : (
        <>
          {preview?.error ? (
            <div className="red" role="alert">
              {preview.error}
            </div>
          ) : (
            <div className="muted" role="status">
              正在读取书目…
            </div>
          )}
          <div className="actions">
            <button className="btn" onClick={cancel}>
              取消
            </button>
          </div>
        </>
      )}
    </TaskPanel>
  )
}
