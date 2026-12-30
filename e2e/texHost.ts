import type { Page } from '@playwright/test'
import { blankPaper } from './blankPaper'

// Only stand in for the two native IPC calls. Both clients must use the
// app's real grants, structured draft renderer, tool responses and PDF viewer.
export async function texHost(page: Page) {
  await page.evaluate((pdf) => {
    type Host = { invoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown> }
    const host = (window as unknown as { __TAURI_INTERNALS__: Host }).__TAURI_INTERNALS__
    const original = host.invoke.bind(host)
    host.invoke = async (cmd, args) => {
      if (cmd === 'compile_draft') {
        const draft = args.draft as { blocks: { text: string }[]; latex?: string }
        if (!draft.latex?.includes('12pt') || !draft.blocks.some((b) => b.text.includes('$x^2$')))
          throw Error('缺少结构化公式')
        const calls = Number(sessionStorage.getItem('compiles') ?? 0)
        sessionStorage.setItem('compiles', String(calls + 1))
        return { token: 'test-local-proof', warnings: ['测试排版提示'] }
      }
      if (cmd === 'read_compiled_pdf' && args.token === 'test-local-proof') return new Uint8Array(pdf).buffer
      return original(cmd, args)
    }
  }, Array.from(blankPaper()))
  return () => page.evaluate(() => Number(sessionStorage.getItem('compiles') ?? 0))
}
