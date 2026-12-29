import type { Page } from '@playwright/test'

type Shortcut = { event: string; payload?: string }
export const fire = (page: Page, event: string, payload?: string) =>
  page.evaluate((detail) => window.dispatchEvent(new CustomEvent('test-desktop', { detail })), {
    event,
    payload,
  })
export async function setupShortcut(page: Page, { reloadWorkspace = false } = {}) {
  await page.addInitScript((reloadWorkspace) => {
    let counter = 0
    const handlers = new Map<number, (e: Shortcut) => void>()
    const events = new Map<number, string>()
    window.addEventListener('test-desktop', (e) => {
      const item = (e as CustomEvent<Shortcut>).detail
      for (const [id, event] of events) if (event === item.event) handlers.get(id)?.(item)
    })
    Object.assign(window, {
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback(cb: (e: Shortcut) => void) {
          handlers.set(++counter, cb)
          return counter
        },
        unregisterCallback(id: number) {
          handlers.delete(id)
        },
        async invoke(
          cmd: string,
          args: { event: string; handler: number; eventId: number; data: string; revision: number },
        ) {
          if (cmd === 'plugin:event|listen') {
            events.set(args.handler, args.event)
            return args.handler
          }
          if (cmd === 'plugin:event|unlisten') {
            events.delete(args.eventId)
            return
          }
          if (cmd === 'load_workspace') {
            window.dispatchEvent(new Event('test-workspace-start'))
            return { revision: 0, data: reloadWorkspace ? sessionStorage.getItem('saved') : null }
          }
          if (cmd === 'save_workspace') {
            sessionStorage.setItem('saved', args.data)
            return args.revision + 1
          }
          if (cmd === 'set_capture_shortcut') {
            if (sessionStorage.getItem('reject-shortcut')) {
              sessionStorage.removeItem('reject-shortcut')
              throw new Error('registration failed')
            }
            sessionStorage.setItem('registered', JSON.stringify(args))
            return
          }
          if (cmd === 'start_assistant') sessionStorage.setItem('model', 'called')
        },
      },
    })
  }, reloadWorkspace)
  await page.goto('/')
}
