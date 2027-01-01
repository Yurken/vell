import type { Page } from '@playwright/test'

// Stand in for the desktop embedding endpoint only. Project access, approval,
// ranking, the local index and the assistant/MCP dispatchers run in Vell.
export async function localSearchModel(page: Page) {
  await page.evaluate(() => {
    localStorage.setItem('vell-search-local', JSON.stringify({ model: 'local-test', port: '11434' }))
    type Bridge = {
      invoke: (name: string, data: { input: string[]; model: string; port: number }) => Promise<unknown>
    }
    const api = (window as unknown as { __TAURI_INTERNALS__: Bridge }).__TAURI_INTERNALS__
    const original = api.invoke.bind(api)
    api.invoke = async (name, data) => {
      if (name !== 'local_embeddings') return original(name, data)
      const log = JSON.parse(sessionStorage.getItem('test-local-requests') ?? '[]')
      sessionStorage.setItem('test-local-requests', JSON.stringify([...log, data]))
      if (data.port !== 11434 || data.model !== 'local-test') throw Error('未授权的服务')
      return data.input.map((s) => (/批量|mini-batch/i.test(s) ? [0, 1] : [1, 0]))
    }
  })
}
export const localSearchRequests = (page: Page) =>
  page.evaluate(
    () => JSON.parse(sessionStorage.getItem('test-local-requests') ?? '[]') as { input: string[] }[],
  )
