import { useEffect, useRef, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { ScanText } from 'lucide-react'
import type { Prepare } from '../../shared/model'
import { recognize, type Input } from './ocr'

type Props = {
  image: Input
  append: (text: string) => void
  action: string
  prepare?: Prepare
  close: () => void
  disabled?: boolean
}
export function OcrPanel({ image, append, action, prepare, close, disabled }: Props) {
  const [language, setLanguage] = useState('auto')
  const [text, set] = useState<string>()
  const [error, fail] = useState('')
  const [pending, wait] = useState(false)
  const task = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => task.current?.abort(), [])
  if (!isTauri()) return null
  function stop() {
    task.current?.abort()
    task.current = undefined
    wait(false)
  }
  async function start() {
    if (task.current || disabled) return
    const controller = new AbortController()
    task.current = controller
    wait(true)
    fail('')
    try {
      const result = await recognize(image, language, controller.signal)
      if (!controller.signal.aborted) set(result)
    } catch (e) {
      if (!controller.signal.aborted)
        fail(typeof e === 'string' ? e : e instanceof Error ? e.message : '识别失败，请重新选择区域。')
    } finally {
      if (task.current === controller) stop()
    }
  }
  function ask(translate: boolean) {
    if (!prepare || !text?.trim()) return
    const source = image instanceof File ? undefined : image.source
    const label = source ? '框选识别 · 第 ' + source.page + ' 页' : '截图识别'
    close()
    prepare({
      prompt: translate ? '翻译识别文本，保留文献编号、数值和单位。' : '解释识别文本，标明可能的识别错误。',
      materials: [{ label, source, text: text.trim() }],
    })
  }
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
            <textarea className="field" rows={4} value={text} onChange={(e) => set(e.target.value)} />
          </label>
          <div className="row wrap">
            <button className="ghost" onClick={() => set(undefined)}>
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
            <button
              className="btn"
              disabled={!text.trim() || disabled}
              onClick={() => {
                append(text.trim())
                set(undefined)
              }}
            >
              {action}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
