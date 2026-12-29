import type { Page } from '@playwright/test'

export const drop = (p: Page, name: string, data: string | Buffer, extra = false) =>
  p.evaluate(
    ({ name, data, extra }) => {
      const dt = new DataTransfer()
      dt.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name))
      if (extra) dt.items.add(new File(['pdf'], 'other.pdf'))
      for (const type of ['dragover', 'drop'])
        window.dispatchEvent(new DragEvent(type, { cancelable: true, bubbles: true, dataTransfer: dt }))
    },
    { name, data: Buffer.from(data).toString('base64'), extra },
  )
