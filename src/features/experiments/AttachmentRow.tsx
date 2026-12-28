import { Download, FileImage, FileText, ImagePlus, Replace, Unlink } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Attachment } from '../../shared/model'
import { IconButton } from '../../shared/ui'
import { fileSize } from './snapshotData'

type Props = {
  file: Attachment
  disabled: boolean
  preview: () => void
  insert?: (file: Attachment) => void
  library: ReactNode
  save: () => void
  replace?: () => void
  unlink?: () => void
}

export function AttachmentRow({ file, disabled, preview, insert, library, save, replace, unlink }: Props) {
  return (
    <div className="row exp-attachment">
      <button
        className="row fill"
        aria-label={'预览 ' + file.name}
        title={file.name}
        disabled={disabled}
        onClick={preview}
      >
        {file.kind === 'png' ? <FileImage /> : <FileText />}
        <span className="fill">
          <span className="cut">{file.name}</span>
          <span className="muted">
            {file.kind.toUpperCase()} · {fileSize(file.size)}
          </span>
        </span>
      </button>
      {file.kind === 'png' && insert && (
        <IconButton label={'插图入稿 ' + file.name} disabled={disabled} onClick={() => insert(file)}>
          <ImagePlus />
        </IconButton>
      )}
      {library}
      <IconButton label={'另存 ' + file.name} disabled={disabled} onClick={save}>
        <Download />
      </IconButton>
      {replace && (
        <IconButton label={'更换 ' + file.name} disabled={disabled} onClick={replace}>
          <Replace />
        </IconButton>
      )}
      {unlink && (
        <IconButton label={'解除关联 ' + file.name} disabled={disabled} onClick={unlink}>
          <Unlink />
        </IconButton>
      )}
    </div>
  )
}
