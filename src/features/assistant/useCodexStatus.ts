import { invoke, isTauri } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'

type Status = {
  installed: boolean
  loggedIn: boolean
  authMode?: string
  models: string[]
  defaultModel?: string
}

function signedIn(status: Status) {
  return (
    status.installed && status.loggedIn && (status.authMode === 'chatgpt' || status.authMode === 'apiKey')
  )
}

export function codexSummary(status: Status) {
  if (!status.installed) return '未检测到 Codex CLI，请先安装并登录。'
  if (!signedIn(status)) return '请在终端运行 codex login，登录后重新检测。'
  if (status.authMode === 'chatgpt') return '已通过 ChatGPT 登录'
  return '使用 Codex CLI 管理的 API 密钥'
}

// Probe only after explicit remote access. Reopen and refresh both invalidate stale replies.
export function useCodexStatus(enabled: boolean) {
  const [check, setCheck] = useState(0)
  const [state, setState] = useState<{ status?: Status; note: string }>()
  useEffect(() => {
    setState(undefined)
    if (!enabled || !isTauri()) return
    let current = true
    void invoke<Status>('codex_status')
      .then((status) => {
        if (current) setState({ status, note: codexSummary(status) })
      })
      .catch((e) => {
        if (current)
          setState({
            note:
              typeof e === 'string' && /^[\u4e00-\u9fff][^\r\n]{1,180}$/u.test(e)
                ? e
                : '无法检测 Codex CLI，请确认安装后重新检测。',
          })
      })
    return () => {
      current = false
    }
  }, [enabled, check])
  const supported = enabled && isTauri()
  return {
    ready: supported && !!state?.status && signedIn(state.status),
    status: supported ? state?.status : undefined,
    note: supported ? state?.note || '正在检测 Codex CLI…' : '请在桌面版连接 Codex CLI。',
    refresh:
      supported && state
        ? () => {
            setState(undefined)
            setCheck((n) => n + 1)
          }
        : undefined,
  }
}
