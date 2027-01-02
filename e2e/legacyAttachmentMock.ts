import type { Page } from '@playwright/test'
import type { Legacy, Row } from '../src/features/backup/legacyShared'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

// The selected SQLite copy is synthetic. The project conversion, image reader,
// manuscript insertion and return to the run use the desktop implementation.
export async function mockLegacyAttachments(p: Page, fixture: (image: Row) => Legacy['rows']) {
  // Boot with IndexedDB before installing the migration-only desktop bridge.
  await p.locator('#shell').waitFor()
  const bytes = await readFile('src-tauri/icons/32x32.png')
  const id = createHash('sha256').update(bytes).digest('hex')

  const rows = fixture({
    id: 'one',
    experiment_id: 'base',
    attachmentId: id,
    attachmentSize: String(bytes.length),
    attachmentName: 'one.png',
    attachmentKind: 'png',
    label: '损失曲线',
  })
  await p.evaluate(
    ({ id, bytes, rows }) => {
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          invoke: async (
            cmd: string,
            a: {
              attachments: boolean
              pdfs: boolean
              text: string
              token: string
              revision: number
              data: string
            },
          ) => {
            if (cmd === 'plugin:dialog|open') return 'synthetic.db'
            if (cmd === 'export_text') {
              sessionStorage.setItem('rehearsal', a.text)
              return
            }
            if (cmd === 'preview_migration') {
              if (a.pdfs) throw Error('未授权读取 PDF')
              return {
                token: 'v' + a.attachments,
                edition: 'com.xiaoyan.desktop',
                bytes: 4096,
                counts: Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.length])),
                rows: a.attachments ? rows : { ...rows, experiment_attachments: [] },
              }
            }
            if (cmd !== 'apply_migration' || !a.attachments || a.pdfs || a.token !== 'vtrue')
              throw Error('未授权写入')
            const revision = a.revision + 1
            await new Promise<void>((resolve, reject) => {
              const req = indexedDB.open('vell-local', 1)
              req.onerror = () => reject(req.error)
              req.onsuccess = () => {
                const db = req.result
                const tx = db.transaction(['state', 'papers'], 'readwrite')
                tx.objectStore('papers').put(new Uint8Array(bytes), id)
                tx.objectStore('state').put({ data: a.data, revision }, 'workspace')
                tx.oncomplete = () => {
                  db.close()
                  resolve()
                }
                tx.onabort = () => reject(tx.error)
              }
            })
            Object.assign(window, { isTauri: false })
            return revision
          },
        },
      })
    },
    { id, bytes: [...bytes], rows },
  )
}
