import { ToolbarIcon } from '../../shared/ToolbarButton'
import { FileInput, FolderOpen, FolderSync, GitBranch, Terminal, Unlink } from 'lucide-react'
import { useState } from 'react'
import { TaskPanel, WarningNote } from '../../shared/ui'
import type { CodeFile } from '../../shared/model'
import { fileSize } from './snapshotData'
import { useCodeSnapshot } from './useCodeSnapshot'
import type { useExperimentDirectory } from './useExperimentDirectory'

type Props = {
  local: ReturnType<typeof useExperimentDirectory>
  importLog: (file: CodeFile) => void
  openGit: () => void
}

export function DirectoryBar({ local, importLog, openGit }: Props) {
  const { desktop, directory, perform, busy, error } = local
  const logs = useCodeSnapshot()
  const [query, setQuery] = useState('')
  if (!desktop) return null
  const files = logs.listing?.files.filter((file) => file.path.toLowerCase().includes(query.toLowerCase()))
  return (
    <>
      <div className="row wrap exp-directory">
        {directory ? (
          <>
            <button
              className="ghost exp-folder"
              onClick={() => perform('files')}
              disabled={busy}
              title={'打开本机目录 · ' + directory.name}
            >
              <FolderOpen />
              <span className="cut">{directory.name}</span>
            </button>
            <ToolbarIcon label="打开终端" onClick={() => perform('terminal')} disabled={busy}>
              <Terminal />
            </ToolbarIcon>
            <ToolbarIcon label="管理 Git 仓库" onClick={openGit} disabled={busy}>
              <GitBranch />
            </ToolbarIcon>
            <ToolbarIcon
              label="目录日志"
              disabled={busy}
              onClick={() => {
                setQuery('')
                logs.list(directory, true)
              }}
            >
              <FileInput />
            </ToolbarIcon>
            <span className="fill" />
            <ToolbarIcon label="更换关联目录" disabled={busy} onClick={() => perform('bind')}>
              <FolderSync />
            </ToolbarIcon>
            {!directory.automatic && (
              <ToolbarIcon label="解除目录关联" disabled={busy} onClick={() => perform('forget')}>
                <Unlink />
              </ToolbarIcon>
            )}
          </>
        ) : (
          <button className="ghost" disabled={busy} onClick={() => perform('bind')}>
            <FolderOpen />
            关联本机代码目录
          </button>
        )}
      </div>
      {error && (
        <div role="alert" className="red">
          {error}
        </div>
      )}
      {(logs.listing || logs.busy || logs.error) && (
        <TaskPanel title="导入目录日志" onClose={logs.cancel}>
          {logs.listing && (
            <>
              <input
                className="field"
                aria-label="筛选日志"
                placeholder="筛选日志"
                data-focus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="exp-code-checks">
                {files?.map((file) => (
                  <button
                    className="list-row"
                    key={file.path}
                    aria-label={file.path}
                    onClick={() => logs.read([file.path], importLog)}
                  >
                    <span className="fill cut">{file.path}</span>
                    <span className="muted">{fileSize(file.size)}</span>
                  </button>
                ))}
                {!files?.length && <div className="empty">没有匹配的日志</div>}
              </div>
              <p className="hint">仅显示通过检查且不超过 128 KiB 的 TXT、LOG、CSV 和 TSV。</p>
              {logs.listing.truncated && <WarningNote title="达到扫描上限。">请选择更小的目录。</WarningNote>}
            </>
          )}
          {logs.error && (
            <div role="alert" className="red">
              {logs.error}
            </div>
          )}
          {logs.busy && <div role="status">{logs.busy}</div>}
        </TaskPanel>
      )}
    </>
  )
}
