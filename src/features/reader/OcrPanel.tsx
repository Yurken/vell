import { isTauri } from '@tauri-apps/api/core'
import { ScanText } from 'lucide-react'
import { useOcr, type OcrProps } from './useOcr'

export function OcrPanel(props: OcrProps) {
  const { prepare, action, disabled } = props
  const { language, setLanguage, text, change, error, pending, stop, start, ask, accept } = useOcr(props)
  if (!isTauri()) return null
  return (
    <div className="stack">
      {text === undefined && (
        <div className="row wrap">
          <select
            className="field fill"
            aria-label="识别语言"
            disabled={pending || disabled}
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          >
            <option value="auto">自动选择语言</option>
            <option value="zh-Hans">简体中文</option>
            <option value="zh-Hant">繁体中文</option>
            <option value="en">英语</option>
          </select>
          {pending ? (
            <button className="btn" onClick={stop}>
              停止等待
            </button>
          ) : (
            <button className="btn" disabled={disabled} onClick={() => void start()}>
              <ScanText />
              本机识字
            </button>
          )}
        </div>
      )}
      {pending && (
        <span className="muted" role="status">
          正在本机识别，首次加载可能需要几十秒。
        </span>
      )}
      {error && <span role="alert">{error}</span>}
      {text !== undefined && (
        <>
          <label>
            识别结果
            <textarea
              className="field"
              rows={4}
              value={text}
              disabled={disabled}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <div className="row wrap">
            <button className="ghost" disabled={disabled} onClick={() => change(undefined)}>
              舍弃
            </button>
            {prepare && (
              <>
                <button className="ghost" disabled={!text.trim() || disabled} onClick={() => ask(true)}>
                  翻译文字
                </button>
                <button className="ghost" disabled={!text.trim() || disabled} onClick={() => ask(false)}>
                  询问 Vell
                </button>
              </>
            )}
            <div className="fill" />
            <button className="btn" disabled={!text.trim() || disabled} onClick={accept}>
              {action}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
