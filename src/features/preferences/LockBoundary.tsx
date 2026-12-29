import { syncCredentialLock } from '../assistant/credentials'
import { dragRegion } from '../workspace/useWindowChrome'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import {
  createContext,
  useEffect,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { LockKeyhole } from 'lucide-react'
import type { PrivacyLock, Theme } from '../../shared/model'
import { Wordmark } from '../../shared/ui'
import { errorText, verify } from './presence'
import './preferences.css'

const desktop = isTauri()
const LockAction = createContext<(() => void) | undefined>(undefined)
export const useLockAction = () => useContext(LockAction)
function cover() {
  document.documentElement.dataset.vellLocked = 'true'
  window.getSelection()?.removeAllRanges()
  window.dispatchEvent(new Event('vell-cover'))
}
function uncover() {
  delete document.documentElement.dataset.vellLocked
}

type Props = { children: ReactNode; policy?: PrivacyLock; theme: Theme; companion?: Window }
export function LockBoundary({ policy, theme, children, companion }: Props) {
  const [state, change] = useState<'cold' | 'hidden' | 'visible'>(policy ? 'cold' : 'visible')
  const locked = !!policy && state !== 'visible'
  const lock = () => {
    if (policy) {
      cover()
      change('hidden')
    }
  }
  const enabled = !!policy
  useLayoutEffect(() => {
    if (!enabled && state !== 'visible') {
      uncover()
      change('visible')
    }
  }, [enabled, state])
  useLayoutEffect(() => {
    if (!desktop) return
    syncCredentialLock(invoke<void>('set_tray_lock', { enabled, locked }))
  }, [enabled, locked])
  useEffect(() => {
    if (!desktop) return
    if (!enabled || locked) return
    let active = true
    const off = listen('vell-lock', () => {
      if (active) {
        cover()
        change('hidden')
      }
    })
    return () => {
      active = false
      void off.then((stop) => stop())
    }
  }, [enabled, locked])
  const idle = policy?.idleMinutes
  const blur = policy?.onBlur
  useLayoutEffect(() => {
    if (!locked) return
    cover()
    document.documentElement.dataset.theme =
      theme === 'system' ? (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') : theme
    function block(e: Event) {
      if (!(e.target instanceof Element && e.target.closest('dialog.privacy-gate'))) {
        e.preventDefault()
        e.stopImmediatePropagation()
      } else if (e instanceof KeyboardEvent) {
        e.stopPropagation()
        if (e.key === 'Escape') e.preventDefault()
      }
    }
    const events = ['keydown', 'keyup', 'copy', 'cut', 'paste', 'drop', 'contextmenu']
    events.forEach((type) => window.addEventListener(type, block, true))
    return () => {
      events.forEach((type) => window.removeEventListener(type, block, true))
      uncover()
    }
  }, [locked, theme])
  useLayoutEffect(() => {
    if (idle === undefined || locked) return
    let last = Date.now()
    let timer: number | undefined
    const ms = idle * 60000
    const hide = () => {
      cover()
      change('hidden')
    }
    function activity(e: Event) {
      const key = e.type === 'keydown' ? (e as KeyboardEvent) : undefined
      const shortcut = key && (key.metaKey || key.ctrlKey) && key.shiftKey && key.code === 'KeyL'
      if (shortcut || (ms && Date.now() - last >= ms)) {
        if (e.cancelable) e.preventDefault()
        e.stopImmediatePropagation()
        hide()
        return
      }
      last = Date.now()
    }
    function check() {
      const left = last + ms - Date.now()
      if (left <= 0) hide()
      else timer = window.setTimeout(check, left)
    }
    const views = companion ? [window, companion] : [window]
    let pendingBlur: number | undefined
    // Focus moves through a brief blur between the two windows. Lock only if
    // neither has focus once the browser has activated the destination.
    const lostFocus = () => {
      clearTimeout(pendingBlur)
      pendingBlur = window.setTimeout(() => {
        if (!companion || !views.some((view) => !view.closed && view.document.hasFocus())) hide()
      }, 60)
    }
    const background = () => {
      if (blur && views.every((view) => view.closed || view.document.hidden)) hide()
    }
    const events = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'input']
    if (ms) check()
    for (const view of views) {
      if (blur) view.addEventListener('blur', lostFocus)
      view.document.addEventListener('visibilitychange', background)
      events.forEach((type) => view.addEventListener(type, activity, true))
    }
    return () => {
      clearTimeout(timer)
      clearTimeout(pendingBlur)
      for (const view of views) {
        view.removeEventListener('blur', lostFocus)
        view.document?.removeEventListener('visibilitychange', background)
        events.forEach((type) => view.removeEventListener(type, activity, true))
      }
    }
  }, [idle, blur, locked, companion])
  return (
    <LockAction.Provider value={policy ? lock : undefined}>
      {(!locked || state !== 'cold') && children}
      {locked && <LockScreen unlock={() => change('visible')} />}
    </LockAction.Provider>
  )
}
function LockScreen({ unlock }: { unlock: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, wait] = useState(false)
  const [message, fail] = useState('')
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  async function confirm() {
    if (busy) return
    wait(true)
    fail('')
    try {
      await verify('unlock')
      unlock()
    } catch (e) {
      fail(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      className="privacy-gate"
      {...dragRegion}
      aria-label="Vell 已锁定"
      onCancel={(e) => e.preventDefault()}
    >
      <div className="stack">
        <Wordmark />
        <button className="btn primary" disabled={busy} onClick={() => void confirm()}>
          <LockKeyhole />
          {busy ? '正在验证…' : '解锁工作区'}
        </button>
        {message && <p role="alert">{message}</p>}
      </div>
    </dialog>
  )
}
