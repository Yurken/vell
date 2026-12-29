import { openSkill } from './openSkill'
import { expect, test, type Page } from '@playwright/test'
import { expectNote } from './noteEditor'
import { createHash } from 'node:crypto'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const nav = (page: Page, name: string) => page.locator('#left .nav').filter({ hasText: name }).first().click()

// Two blank pages in an isolated Playwright context. No application paths or user files.
function syntheticPdf() {
  let raw = '%PDF-1.7\n'
  const offsets: number[] = []
  const sheet = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << >>'
  for (const body of [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    sheet,
    sheet,
  ]) {
    offsets.push(raw.length)
    raw += offsets.length + ' 0 obj\n' + body + '\nendobj\n'
  }
  const start = raw.length
  raw += 'xref\n0 5\n0000000000 65535 f \n'
  for (const n of offsets) raw += String(n).padStart(10, '0') + ' 00000 n \n'
  return Buffer.from(raw + 'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF')
}

async function desktopFixture(page: Page) {
  const bytes = syntheticPdf()
  const id = createHash('sha256').update(bytes).digest('hex')
  await page.evaluate(
    ({ id, bytes }) => {
      // Only the native database picker and atomic commit are mocks. All conversion,
      // navigation and PDF rendering use the same application as the desktop build.
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          async invoke(
            command: string,
            args: { pdfs: boolean; token: string; data: string; revision: number },
          ) {
            if (command === 'plugin:dialog|open') return 'synthetic.db'
            if (command === 'preview_migration') {
              const rows = {
                research_interests: [
                  { id: 'a', topic: '检索' },
                  { id: 'b', topic: '召回', parent_id: 'a' },
                ],
                papers: [
                  {
                    id: 'doc',
                    title: '召回方法',
                    research_interest_id: 'b',
                    venue: '合成期刊',
                    ...(args.pdfs
                      ? { pdfId: id, pdfSize: String(bytes.length), pdfName: '合成.pdf' }
                      : { issue: 'skipped' }),
                  },
                  { id: 'other', title: '候选文献', research_interest_id: 'a', issue: 'missing' },
                ],
                paper_notes: [
                  {
                    id: 'm',
                    paper_id: 'doc',
                    page: '2',
                    style: 'underline',
                    highlight_color: 'green',
                    content: '复核召回率',
                    highlight_text: '合成引文',
                    highlight_positions: '[{"x":0.1,"y":0.3,"w":0.35,"h":0.04}]',
                  },
                ],
                wiki_pages: [
                  {
                    id: 'one',
                    title: '方案索引',
                    content: '转到 [[details|细节]]',
                    slug: 'overview',
                    research_interest_id: 'a',
                  },
                  {
                    id: 'two',
                    title: '研究细节',
                    content: '合成实验条件',
                    slug: 'details',
                    research_interest_id: 'a',
                  },
                ],
                wiki_page_revisions: [
                  {
                    id: 'r',
                    page_id: 'two',
                    title: '研究细节',
                    content: '较早实验条件',
                    revision_number: '1',
                  },
                ],
                wiki_page_links: [
                  { id: 'l', from_page_id: 'one', to_page_id: 'two', target_slug: 'details' },
                ],
                surveys: [{ id: 's', query: '检索综述', markdown: '# 检索综述\n\n保留的综述正文' }],
              }
              const counts = Object.fromEntries(
                Object.entries(rows).map(([k, entries]) => [k, entries.length]),
              )
              return {
                edition: 'com.researchcopilot.desktop',
                token: 'preview-' + args.pdfs,
                bytes: 8192,
                rows,
                counts,
              }
            }
            if (command !== 'apply_migration' || !args.pdfs || args.token !== 'preview-true')
              throw Error('未经确认的写入')
            document.body.dataset.committed = 'yes'
            const state = JSON.parse(args.data)
            if (state.projects.length !== 2 || state.active === state.projects[0].id)
              throw Error('旧项目未保留')
            const revision = args.revision + 1
            await new Promise<void>((resolve, reject) => {
              const open = indexedDB.open('vell-local', 1)
              open.onerror = () => reject(open.error)
              open.onsuccess = () => {
                const db = open.result
                const tx = db.transaction(['papers', 'state'], 'readwrite')
                tx.objectStore('papers').put(new Uint8Array(bytes), id)
                tx.objectStore('state').put({ revision, data: args.data }, 'workspace')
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
    { bytes: Array.from(bytes), id },
  )
}

test('旧库先预览再导入副本，保留主题、Wiki 版本和综述，并可从历史批注继续写作', async ({ page }) => {
  await page.goto('/')
  await page.locator('#shell').waitFor()
  await desktopFixture(page)
  await openSkill(page, '备份与恢复')
  await button(page, '选择小妍数据库').click()
  const dialog = page.getByRole('dialog', { name: '试迁移预览' })
  await expect(dialog).toContainText('0 份 PDF · 2 条候选书目')
  await expect(dialog).toContainText('保留为独立笔记')
  await button(page, '返回').click()
  await page.getByLabel(/读取数据库旁/).check()
  await button(page, '选择小妍数据库').click()
  await expect(dialog).toContainText('可导入 10 条记录')
  await expect(dialog).toContainText('2 个主题 · 1 份 PDF · 1 条候选书目')
  await expect(dialog).toContainText('旧库未保存最后阅读页')
  await expect(page.locator('body')).not.toHaveAttribute('data-committed', 'yes')
  await expect(page.locator('#left .proj')).toHaveText('我的研究')
  await button(page, '确认导入副本').click()
  await expect(page.locator('#left .proj')).toContainText('试迁移')
  await page.reload()
  await nav(page, '笔记')
  await page.locator('.nt-item').filter({ hasText: '方案索引' }).click()
  await page.getByLabel('笔记标题', { exact: true }).focus()
  await page.locator('.nt-live .nt-wiki').filter({ hasText: '细节' }).click()
  await expectNote(page, /合成实验条件/)
  await button(page, '笔记版本').click()
  await expect(page.getByLabel('版本预览')).toContainText('较早实验条件')
  await page.keyboard.press('Escape')
  await nav(page, '写作')
  await expect(page.getByLabel('段落正文')).toHaveValue('保留的综述正文')
  await nav(page, '文献库')
  await button(page, '文献主题').click()
  await button(page, '检索 / 召回').click()
  await expect(page.locator('.lib-entry')).toHaveCount(1)
  await page.locator('.lib-open').filter({ hasText: '召回方法' }).click()
  await button(page, '阅读备注').click()
  const remarks = page.locator('.rd-remarks')
  await remarks.locator('.rd-remark-anchor').click()
  await expect(page.locator('.rd-pagenum')).toHaveValue('2')
  await expect(page.locator('.rd-annotation[data-shape=underline][data-ink=green] span')).toBeVisible()
  await remarks.getByRole('button', { name: '用于文稿' }).click()
  await button(page, '插入段落与引用').click()
  await expect(page.locator('.paragraph .cite')).toContainText('第 2 页')
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.locator('.paragraph .cite')).toContainText('第 2 页')
})
