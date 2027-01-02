import { TaskArea } from '../../shared/TaskArea'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { SelectMenu } from '../../shared/SelectMenu'

// Keep React's portal target stable when moving between documents. This keeps
// the live composer, scroll positions, skill selection and in-progress edits.
export function PanelHost({ popup, children }: { popup?: Window; children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null)
  const [host] = useState(() => document.createElement('div'))
  useLayoutEffect(() => {
    const home = slot.current!
    const target = popup?.document ?? document
    const dialogs = Array.from(host.querySelectorAll<HTMLDialogElement>('dialog[open]'))
    host.className = 'panel-host'
    const parent = popup ? target.body : home
    parent.append(host)
    for (const dialog of dialogs) {
      if (!dialog.matches(':modal')) {
        dialog.close()
        dialog.showModal()
      }
    }
    if (popup && !dialogs.length) {
      popup.focus()
      host.querySelector<HTMLElement>('#question, .context-list .field')?.focus({ preventScroll: true })
    }
    // WebKit clears event listeners on nodes still owned by a closing window.
    // Move the portal back before it tears down the document.
    const reclaim = () => home.append(host)
    popup?.addEventListener('pagehide', reclaim)
    return () => {
      popup?.removeEventListener('pagehide', reclaim)
      host.remove()
    }
  }, [host, popup])

  // A confirmation in the main window (e.g. granting access to a project)
  // still blocks panel actions when the panel is in another document.
  useLayoutEffect(() => {
    if (!popup) return
    const shell = slot.current?.closest<HTMLElement>('#shell')
    const sync = () => {
      const mainDialog = !!document.querySelector('dialog[open]')
      if (mainDialog && !host.inert) window.focus()
      host.inert = mainDialog
      if (shell) shell.inert = !mainDialog && !!host.querySelector('dialog[open]')
    }
    const observer = new MutationObserver(sync)
    for (const body of [document.body, popup.document.body]) {
      observer.observe(body, { childList: true, subtree: true, attributeFilter: ['open'] })
    }
    sync()
    return () => {
      observer.disconnect()
      host.inert = false
      if (shell) shell.inert = false
    }
  }, [host, popup])

  return (
    <>
      <div ref={slot} className="panel-slot" />
      {createPortal(<TaskArea>{children}</TaskArea>, host)}
      {popup && <SelectMenu owner={popup.document} />}
    </>
  )
}
