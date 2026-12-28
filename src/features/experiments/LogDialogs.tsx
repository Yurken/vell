import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import { parseRunSheet } from './shared'
import type { useLogImport } from './useLogImport'

type Logs = ReturnType<typeof useLogImport>

export function LogDialogs({ logs }: { logs: Logs }) {
  if (logs.paste) return <PasteDialog close={() => logs.setPaste(false)} preview={logs.preview} />
  if (logs.problem)
    return (
      <Dialog title="读取日志失败" onClose={logs.closeProblem}>
        <span role="alert">{logs.problem.message}</span>
        <div className="actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              logs.closeProblem()
              logs.fileInput.current?.click()
            }}
          >
            重新选择文件
          </button>
          <button type="button" className="btn primary" onClick={logs.retryRead}>
            重试读取
          </button>
        </div>
      </Dialog>
    )
  return null
}

function PasteDialog({ close, preview }: { close: () => void; preview: Logs['preview'] }) {
  const [text, setText] = useState('')
  const [format, setFormat] = useState('auto')
  const [error, setError] = useState('')
  function parse() {
    try {
      const tsv = format === 'auto' ? text.trimStart().split(/\r?\n/, 1)[0].includes('\t') : format === 'tsv'
      if (new Blob([text]).size > 2 * 1024 * 1024) throw new Error('单次最多粘贴 2 MiB 文本。')
      if (text.includes('\0') || text.includes('\ufffd')) throw new Error('请检查表格中的无效字符。')
      preview(parseRunSheet('粘贴记录.' + (tsv ? 'tsv' : 'csv'), text, 'review'))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法解析实验表格。')
    }
  }
  return (
    <Dialog title="粘贴实验表格" onClose={close}>
      <textarea
        aria-label="实验表格内容"
        className="field exp-paste"
        data-focus
        rows={8}
        placeholder="粘贴带表头的 CSV 或电子表格选区"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setError('')
        }}
      />
      {error && (
        <span role="alert" className="red">
          {error}
        </span>
      )}
      <div className="row">
        <select
          className="field fill"
          aria-label="分隔符"
          value={format}
          onChange={(e) => {
            setFormat(e.target.value)
            setError('')
          }}
        >
          <option value="auto">自动识别</option>
          <option value="tsv">制表符 · TSV</option>
          <option value="csv">逗号 · CSV</option>
        </select>
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={!text.trim()} onClick={parse}>
          预览导入
        </button>
      </div>
    </Dialog>
  )
}
