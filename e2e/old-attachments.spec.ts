import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const nav = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()
test('试迁移单独授权实验附件，导出问题清单，确认后从旧实验图继续写作', async ({ page: p }) => {
  await p.goto('/')
  await nav(p, '工具')
  const bytes = await readFile('src-tauri/icons/32x32.png')
  const id = createHash('sha256').update(bytes).digest('hex')
  await p.evaluate(
    ({ id, bytes }) => {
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
              const row = {
                id: 'one',
                experiment_id: 'base',
                attachmentId: id,
                attachmentSize: String(bytes.length),
                attachmentName: 'one.png',
                attachmentKind: 'png',
                label: '损失曲线',
              }
              return {
                token: 'v' + a.attachments,
                edition: 'com.xiaoyan.desktop',
                bytes: 4096,
                counts: { experiment_records: 1, experiment_attachments: 3 },
                rows: {
                  experiment_records: [
                    { id: 'base', title: '测试回合', notes: '不应输出日志', result: '原指标' },
                  ],
                  experiment_attachments: a.attachments
                    ? [
                        row,
                        { ...row, id: 'copy' },
                        { id: 'bad', experiment_id: 'base', label: '缺失文件', attachmentIssue: 'missing' },
                      ]
                    : [],
                },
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
    { id, bytes: [...bytes] },
  )
  await btn(p, '备份与恢复').click()
  await btn(p, '选择小妍数据库').click()
  await expect(p.getByRole('dialog')).toContainText('3 份实验附件留在旧库')
  await btn(p, '返回').click()
  await p.getByLabel(/experiment_attachments/).check()
  await btn(p, '选择小妍数据库').click()
  await p.getByText('实验附件 · 可导入 1 / 3').click()
  await p.getByLabel('只看未导入项').check()
  await expect(p.getByRole('dialog')).toContainText('缺失文件')
  await expect(p.getByRole('dialog')).toContainText('与同一实验的附件重复')
  await btn(p, '导出核对清单').click()
  const report = await p.evaluate(() => sessionStorage.getItem('rehearsal'))
  expect(report).toContain('文件缺失或不可读')
  expect(report).not.toMatch(/不应输出日志|synthetic.db|原指标/)
  await btn(p, '确认导入副本').click()
  await expect(p.locator('#left .proj')).toContainText('试迁移')
  await p.reload()
  await nav(p, '实验')
  await btn(p, '测试回合').click()
  await btn(p, '插图入稿 损失曲线.png').click()
  await btn(p, '插入图片').click()
  await expect(p.locator('.manuscript img')).toBeVisible()
  await expect(p.getByLabel('段落正文')).toHaveValue('损失曲线')
})
