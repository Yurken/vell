import { useRef } from 'react'
import { FileUp } from 'lucide-react'
import type { useDiscovery } from './useDiscovery'

export function ImportBibliography({
  records,
  pasted,
  setPasted,
  readFile,
  parse,
  progress,
  reset,
}: ReturnType<typeof useDiscovery>) {
  const file = useRef<HTMLInputElement>(null)
  return (
    <>
      <div className="row">
        <input
          hidden
          ref={file}
          type="file"
          aria-label="导入书目"
          accept=".ris,.bib,.bibtex,.json"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) {
              void readFile(f)
            }
            e.target.value = ''
          }}
        />
        <button className="btn" disabled={!!progress} onClick={() => file.current?.click()}>
          <FileUp />
          选择书目文件
        </button>
        {records && (
          <button className="ghost" onClick={reset}>
            重新粘贴
          </button>
        )}
      </div>
      {!records && (
        <div className="stack">
          <textarea
            data-focus
            className="field"
            rows={5}
            aria-label="书目内容"
            placeholder="粘贴 RIS、BibTeX 或 Zotero CSL JSON"
            disabled={!!progress}
            value={pasted}
            onChange={(e) => {
              setPasted(e.target.value)
              reset()
            }}
          />
          <div className="actions">
            <button
              className="btn primary"
              disabled={!pasted.trim() || !!progress}
              onClick={() => void parse(pasted)}
            >
              预览导入
            </button>
          </div>
        </div>
      )}
    </>
  )
}
