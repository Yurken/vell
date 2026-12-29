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
import { Logo } from '../../shared/ui'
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

type Props = { children: ReactNode; policy?: PrivacyLock; theme: Theme }
export function LockBoundary({ policy, theme, children }: Props) {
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
  useEffect(() => {
    if (!desktop) return
    void invoke('set_tray_lock', { enabled, locked }).catch(() => {})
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
      const shortcut =
        e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey) && e.shiftKey && e.code === 'KeyL'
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
    const background = () => {
      if (blur && document.hidden) hide()
    }
    const events = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'input']
    if (ms) check()
    if (blur) window.addEventListener('blur', hide)
    document.addEventListener('visibilitychange', background)
    events.forEach((type) => window.addEventListener(type, activity, true))
    return () => {
      clearTimeout(timer)
      window.removeEventListener('blur', hide)
      document.removeEventListener('visibilitychange', background)
      events.forEach((type) => window.removeEventListener(type, activity, true))
    }
  }, [idle, blur, locked])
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
        <div className="row">
          <Logo />
          <strong>Vell</strong>
        </div>
        <button className="btn primary" disabled={busy} onClick={() => void confirm()}>
          <LockKeyhole />
          {busy ? '正在验证…' : '解锁工作区'}
        </button>
        {message && <p role="alert">{message}</p>}
      </div>
    </dialog>
  )
}
