import { useLayoutEffect, useRef, useState } from 'react'
import { Mic, MicOff } from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { useLatest } from '../../shared/useLatest'
import { askOnce } from '../actions/approval'
import type { Project } from '../../shared/model'
import type { Chat } from './useChat'

type Recognition = {
  lang: string
  start: () => void
  abort: () => void
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void
  onerror: () => void
  onend: () => void
}
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}

// The WebView owns device access and transcription. Never give MCP callers a
// recording control or place recorded audio in a Vell project or Codex thread.
export function Dictation({ project, chat }: { project: Project; chat: Chat }) {
  const platform = window as SpeechWindow
  const Speech = platform.SpeechRecognition ?? platform.webkitSpeechRecognition
  const [listening, setListening] = useState(false)
  const live = useRef<Recognition | undefined>(undefined)
  const current = useLatest(chat)
  function abort() {
    const recognition = live.current
    live.current = undefined
    recognition?.abort()
    setListening(false)
  }
  const guard = useRef(new AbortController())
  useLayoutEffect(() => {
    guard.current = new AbortController()
    window.addEventListener('vell-cover', abort)
    window.addEventListener('pagehide', abort)
    const hide = () => {
      if (document.hidden) abort()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      guard.current.abort()
      window.removeEventListener('vell-cover', abort)
      window.removeEventListener('pagehide', abort)
      document.removeEventListener('visibilitychange', hide)
      abort()
    }
  }, [])
  if (!Speech) return null
  async function start() {
    if (live.current) return abort()
    if (!Speech || chat.busy) return
    const signal = guard.current.signal
    const allowed = await askOnce(
      {
        origin: 'Codex',
        projectId: project.id,
        project: project.name,
        title: '语音输入',
        description:
          '使用系统语音识别。根据设备设置，音频可能交由在线语音服务处理。识别出的文本会填入草稿，由你确认后发送。',
        fields: [],
        button: '开始听写',
      },
      signal,
    )
    if (!allowed || signal.aborted) return
    const fail = () => current.current.setError('语音输入不可用，请检查麦克风和系统语音识别权限。')
    try {
      const recognition = new Speech()
      live.current = recognition
      recognition.lang = 'zh-CN'
      recognition.onresult = (e) => {
        if (recognition !== live.current) return
        const text = e.results[0]?.[0]?.transcript.trim()
        const c = current.current
        if (text) c.edit(c.prompt + text)
      }
      recognition.onend = () => {
        if (live.current === recognition) {
          live.current = undefined
          setListening(false)
        }
      }
      recognition.onerror = () => {
        if (live.current === recognition) {
          fail()
          recognition.onend()
        }
      }
      setListening(true)
      recognition.start()
    } catch {
      abort()
      fail()
    }
  }
  return (
    <ToolbarIcon
      label={listening ? '取消听写' : '语音输入'}
      aria-pressed={listening}
      onClick={() => void start()}
    >
      {listening ? <MicOff className="red" /> : <Mic />}
    </ToolbarIcon>
  )
}
