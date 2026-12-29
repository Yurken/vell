import { openSkill } from './openSkill'
import { test, expect, type Page, type Locator } from '@playwright/test'
import type { Legacy } from '../src/features/backup/legacyShared'

const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const nav = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()

async function mockOldDatabase(page: Page) {
  const rows: Legacy['rows'] = {
    submissions: [
      { id: 'a', title: '历史文稿', venue_name: '初刊', status: 'submitted' },
      { id: 'b', title: '另一篇论文', venue_name: '次刊', status: 'writing' },
    ],
    paper_versions: [{ id: 'v', submission_id: 'a', label: '二稿', content: '历史正文' }],
    review_rounds: [
      { id: 'r1', submission_id: 'a', round: '1', verdict: 'major_revision', received_at: '2025-03-14' },
      { id: 'r3', submission_id: 'a', round: '3', verdict: 'accept' },
      { id: 'r4', submission_id: 'b', round: '1', verdict: 'reject' },
      { id: 'orphan', submission_id: 'missing', round: '1', verdict: 'reject' },
    ],
    review_comments: [
      {
        id: 'c1',
        submission_id: 'a',
        round: '1',
        reviewer: 'R1',
        content: '补充对照实验',
        response: '已见旧稿附录',
        resolved: '1',
      },
      { id: 'c2', submission_id: 'a', round: '2', reviewer: 'R2', content: '报告标准差' },
      { id: 'c3', submission_id: 'a', content: '未标轮次的意见' },
      { id: 'c4', submission_id: 'b', round: '1', reviewer: 'R1', content: '另一篇意见' },
    ],
  }
  await page.evaluate((rows) => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        invoke: async (
          cmd: string,
          args: {
            token: string
            pdfs: boolean
            attachments: boolean
            revision: number
            data: string
            text: string
          },
        ) => {
          if (cmd === 'plugin:dialog|open') return 'synthetic.db'
          if (cmd === 'export_text') {
            sessionStorage.setItem('checklist', args.text)
            return
          }
          if (args.pdfs || args.attachments) throw Error('未授权额外读取')
          if (cmd === 'preview_migration')
            return {
              rows,
              counts: Object.fromEntries(Object.entries(rows).map(([key, items]) => [key, items.length])),
              edition: 'com.xiaoyan.desktop',
              token: 'rounds',
              bytes: 4000,
            }
          if (cmd !== 'apply_migration' || args.token !== 'rounds') throw Error('预览不符合条件')
          const revision = args.revision + 1
          await new Promise<void>((resolve, reject) => {
            const req = indexedDB.open('vell-local')
            req.onerror = () => reject(req.error)
            req.onsuccess = () => {
              const db = req.result
              const tx = db.transaction('state', 'readwrite')
              tx.objectStore('state').put({ data: args.data, revision }, 'workspace')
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
  }, rows)
}

test('按原投稿查历史轮次，单条复用、重开和返修均保留独立原件', async ({ page }) => {
  await page.goto('/')
  await page.locator('#shell').waitFor()
  await mockOldDatabase(page)
  await openSkill(page, '备份与恢复')
  await button(page, '选择小妍数据库').click()
  const preview = page.getByRole('dialog', { name: '试迁移预览' })
  await expect(preview).toContainText('可导入 10 条记录')
  await expect(preview).toContainText('审稿轮次 4')
  await expect(preview).toContainText('历史审稿 · 4 轮，4 条意见')
  await expect(preview).toContainText('未区分模拟审稿与正式审稿')
  await expect(preview).toContainText('缺少所属记录')
  await button(page, '导出核对清单').click()
  const checklist = await page.evaluate(() => sessionStorage.getItem('checklist'))
  expect(checklist).toContain('历史审稿 · 4 轮，4 条意见')
  expect(checklist).not.toMatch(/补充对照实验|已见旧稿附录|另一篇意见/)
  await button(page, '确认导入副本').click()
  await expect(page.locator('#left .proj')).toContainText('试迁移')
  await page.reload()
  await nav(page, '投稿')
  const entry = page.getByLabel('选择投稿')
  await expect(entry.locator('option:checked')).toHaveText('初刊 · 第 1 轮 · 已投稿')
  const reply = page.getByLabel('回复草稿')
  await expect(reply).toHaveCount(0)
  await expect(button(page, '保存送审稿')).toBeVisible()
  await button(page, '历史审稿').click()
  const history = page.getByRole('dialog', { name: '历史审稿' })
  const round = history.getByLabel('历史轮次')
  await expect(round).toHaveValue('3')
  await expect(history).toContainText('该轮未记录意见')
  await round.selectOption('0')
  await expect(history).toContainText('未标轮次的意见')
  await round.selectOption('2')
  await expect(history).toContainText('报告标准差')
  await expect(history).toContainText('未记录结论')
  await history.getByLabel('搜索历史审稿').fill('旧稿附录')
  await expect(round).toHaveValue('1')
  await expect(history).toContainText('建议大修')
  await expect(history).toContainText('2025-03-14')
  await expect(history).toContainText('原记录已处理')
  await expect(history).not.toContainText('另一篇意见')
  await button(history, '仅带入意见原文').click()
  await expect(history).toHaveCount(0)
  await expect(page.locator('.sub-reviews blockquote')).toHaveText('补充对照实验')
  await expect(reply).toHaveValue('')
  await reply.fill('本轮回复已修改')
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await button(page, '历史审稿').click()
  await expect(round).toHaveValue('1')
  await expect(history).toContainText('已见旧稿附录')
  await expect(history).not.toContainText('本轮回复已修改')
  await button(history, '查看本轮意见').click()
  await expect(reply).toHaveValue('本轮回复已修改')
  await expect(page.getByLabel('筛选意见').locator('option:checked')).toHaveText('全部 1')
  await button(page, '保存送审稿').click()
  await button(page.getByRole('dialog', { name: '送审稿' }), '关闭').click()
  await button(page, '新建返修轮次').click()
  await page.getByLabel('复制 1 条待回复意见及回复草稿').check()
  await button(page, '开始下一轮').click()
  await button(page, '历史审稿').click()
  await expect(button(history, '查看本轮意见')).toBeVisible()
  await round.selectOption('2')
  await button(history, '仅带入意见原文').click()
  await expect(page.locator('.sub-reviews blockquote')).toHaveText('报告标准差')
  await button(page, '上一轮').click()
  await expect(reply).not.toBeEditable()
  await button(page, '历史审稿').click()
  await round.selectOption('2')
  await expect(button(history, '仅带入意见原文')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await entry.selectOption({ label: '次刊 · 第 1 轮 · 准备中' })
  await button(page, '历史审稿').click()
  await expect(history).toContainText('另一篇意见')
  await expect(history).not.toContainText('补充对照实验')
})
