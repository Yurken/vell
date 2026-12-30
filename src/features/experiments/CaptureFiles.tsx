import { useState } from 'react'
import { HelpDetails, WarningNote } from '../../shared/ui'
import { captureLimit, filesPerCapture, fileSize, projectLimit, type Listing } from './snapshotData'

type Props = {
  listing: Listing
  used: number
  cancel: () => void
  choose: () => void
  read: (paths: string[]) => void
  busy: boolean
}

export function CaptureFiles({ listing, used, choose, read, cancel, busy }: Props) {
  const [query, setQuery] = useState('')
  const [paths, setPaths] = useState<string[]>([])
  const files = listing.files.filter((f) => f.path.toLowerCase().includes(query.toLowerCase()))
  const size = listing.files.reduce((n, item) => (paths.includes(item.path) ? n + item.size : n), 0)
  const error =
    paths.length > filesPerCapture || size > captureLimit
      ? '每份快照最多 40 个文件，共 1 MiB。'
      : size + used > projectLimit
        ? '本项目快照总量将超过 8 MiB，请减少文件。'
        : ''
  return (
    <>
      <div className="row">
        <input
          className="field fill"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="筛选文件"
          placeholder="筛选文件"
        />
        <button className="btn" disabled={busy} onClick={choose}>
          更换目录
        </button>
      </div>
      <div className="exp-code-checks">
        {files.map(({ path, size }) => (
          <label key={path} className="list-row">
            <input
              type="checkbox"
              checked={paths.includes(path)}
              aria-label={path}
              onChange={(e) =>
                setPaths(e.target.checked ? [...paths, path] : paths.filter((p) => p !== path))
              }
            />
            <span className="fill cut" title={path}>
              {path}
            </span>
            <span className="muted">{fileSize(size)}</span>
          </label>
        ))}
        {!files.length && (
          <div className="empty">{query ? '没有匹配的文件' : '此目录没有可保存的文本文件'}</div>
        )}
      </div>
      <HelpDetails summary={listing.skipped ? listing.skipped + ' 项已排除 · 查看筛选规则' : '文件筛选规则'}>
        排除隐藏项、链接、依赖目录、疑似凭据及超过 128 KiB 的文件。
      </HelpDetails>
      {listing.truncated && <WarningNote title="达到扫描上限。">请选择更小的子目录。</WarningNote>}
      {error && (
        <div className="red" role="alert">
          {error}
        </div>
      )}
      <div className="actions">
        <span className="muted fill">
          已选 {paths.length} 项 · {fileSize(size)}
        </span>
        <button className="btn" disabled={busy} onClick={cancel}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={busy || !paths.length || !!error}
          onClick={() => read(paths)}
        >
          预览所选文件
        </button>
      </div>
    </>
  )
}
