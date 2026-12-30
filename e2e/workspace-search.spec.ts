import { test, expect, type Locator, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import { expectNote } from './noteEditor'
import type { Workspace } from '../src/shared/model'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const local = (p: Page) => p.getByRole('dialog', { name: '搜索项目' })
const all = (p: Page) => p.getByRole('dialog', { name: '搜索全部项目' })
const row = (p: Page, text: string) => all(p).locator('.list-row').filter({ hasText: text })
const save = (p: Page) => expect(p.locator('#left .save-state')).toHaveText('已保存到本机')
const back = (p: Page) => button(p, '返回原项目').click()
const selection = (locator: Locator) =>
  locator.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))

// Two projects share one local PDF. The remaining records are synthetic,
// including private-only markers that must never match the wider search.
async function projects(page: Page) {
  await page.goto('/')
  await expect(page.getByText(/打开示例文献/)).toBeVisible()
  await page.keyboard.press('Control+k')
  await expect(local(page)).toBeVisible()
  await expect(button(page, '全部项目')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await save(page)
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('vell-local')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const db = req.result,
            tx = db.transaction('state', 'readwrite'),
            store = tx.objectStore('state')
          tx.onabort = () => reject(tx.error)
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          const get = store.get('workspace')
          get.onsuccess = () => {
            const w = JSON.parse(get.result.data) as Workspace
            const start = w.projects[0]
            start.name = '原课题'
            start.view = 'write'
            start.tabs.push('write')
            start.drafts[0].title = '原项目文稿'
            start.drafts[0].blocks[0].text = '保留这段原始文字'
            const target = structuredClone(start)
            target.id = 'second'
            target.name = '光谱研究'
            target.sessionId = 'second-session'
            target.papers[0].title = '光谱测量技术'
            target.drafts[0].title = '实验报告'
            target.drafts[0].blocks = [
              { id: 'intro', text: '背景介绍' },
              { id: 'matched', text: '这段内容讨论荧光强度的变化。' },
            ]
            target.notes = Array.from({ length: 32 }, (_, i) => ({
              id: 'note-' + i,
              text: '荧光笔记第' + (i + 1) + '条',
              modified: 1200 - i,
            }))
            target.runs = [
              {
                id: 'run',
                name: '测量实验',
                result: '荧光增幅 12%',
                log: '隐私字段-日志',
                config: '隐私字段-参数',
                created: 123,
              },
            ]
            target.plans = [
              {
                id: 'plan',
                kind: '任务',
                date: '',
                done: false,
                versions: [{ text: '对照组采样', created: 2, sources: [] }],
              },
            ]
            target.messages = [{ id: 'msg', created: 1, question: '隐私字段-提问', answer: '隐私字段-对话' }]
            target.submissions = [
              {
                id: 'submission',
                venue: '光学期刊',
                draftId: target.draftId,
                status: '准备中',
                deadline: '',
                comments: [],
              },
            ]
            w.projects.push(target)
            store.put({ revision: get.result.revision + 1, data: JSON.stringify(w) }, 'workspace')
          }
        }
      }),
  )
  await page.reload()
  await expect(page.getByLabel('段落正文')).toHaveValue('保留这段原始文字')
}

async function search(page: Page, query = '') {
  await page.keyboard.press('Control+k')
  await expect(local(page).getByRole('searchbox')).toBeFocused()
  if (query) await local(page).getByRole('searchbox').fill(query)
  await button(local(page), '全部项目').click()
  await expect(all(page).getByRole('searchbox')).toHaveValue(query)
}

test('跨项目定位光标后返回，复原搜索结果、滚动位置和原稿选区', async ({ page }) => {
  await projects(page)
  const body = page.getByLabel('段落正文', { exact: true })
  await body.fill('请保留这段原始文字')
  for (let i = 0; i < 4; i++) await body.press('Shift+ArrowLeft')
  await expect.poll(() => selection(body)).toBe('原始文字')
  await search(page, '荧光')
  const match = row(page, '荧光强度')
  await expect(match).toContainText('光谱研究')
  await expect(button(all(page), '核对所选资料')).toHaveCount(0)
  await expect(button(all(page), '批量入稿')).toHaveCount(0)
  await match.click()
  await expect(page.getByLabel('文稿标题', { exact: true })).toHaveValue('实验报告')
  await expect.poll(() => selection(body.last())).toBe('荧光')
  await back(page)
  await expect(all(page).getByRole('searchbox')).toHaveValue('荧光')
  await expect(all(page).locator('.search-entry[aria-current="location"]')).toContainText('荧光强度')
  await expect(match).toBeInViewport()
  await expect
    .poll(() =>
      all(page)
        .locator('.results')
        .evaluate((el) => el.scrollTop),
    )
    .toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('文稿标题', { exact: true })).toHaveValue('原项目文稿')
  await expect.poll(() => selection(body)).toBe('原始文字')
  await expect(body).toHaveValue('请保留这段原始文字')
  await page.keyboard.press('Control+k')
  await expect(local(page).getByRole('searchbox')).toHaveValue('')
  await local(page).getByRole('searchbox').fill('荧光')
  await expect(local(page)).toContainText('未找到匹配的资料')
})

test('跨项目搜索只检索本机资料，能从实验、笔记、计划与原件续搜', async ({ page }) => {
  await projects(page)
  const external: string[] = []
  page.on('request', (req) => {
    if (new URL(req.url()).origin !== new URL(page.url()).origin && /^https?:/.test(req.url()))
      external.push(req.url())
  })
  await search(page, '隐私字段')
  const field = all(page).getByRole('searchbox')
  await expect(all(page)).toContainText('未找到匹配的资料')
  await field.fill('增幅')
  await row(page, '测量实验').click()
  const details = page.getByRole('dialog', { name: '运行记录' })
  await expect(details).toContainText('荧光增幅 12%')
  await button(details, '返回原项目').click()
  await expect(field).toHaveValue('增幅')
  await field.fill('笔记第17条')
  await expect(row(page, '荧光笔记第17条')).toBeVisible()
  await field.press('Enter')
  await expectNote(page, '荧光笔记第17条')
  await back(page)
  await field.fill('对照组采样')
  await row(page, '对照组采样').click()
  const plans = page.getByRole('region', { name: '研究计划' })
  await expect(plans.locator('[data-plan="plan"]')).toContainText('对照组采样')
  await back(page)
  await field.fill('光谱测量技术')
  await row(page, '光谱测量技术').click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await back(page)
  await expect(field).toHaveValue('光谱测量技术')
  await field.fill('光学期刊')
  await row(page, '光学期刊').click()
  await expect(page.locator('#left .nav[aria-current="page"]')).toContainText('投稿')
  await back(page)
  await button(all(page), '当前项目').click()
  await expect(local(page).getByRole('searchbox')).toHaveValue('光学期刊')
  await expect(local(page)).toContainText('未找到匹配的资料')
  expect(external).toEqual([])
})

test('本机 PDF 正在导入时不能按回车或点击命中项切换项目', async ({ page }) => {
  await projects(page)
  await page.evaluate(() => {
    const original = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = function () {
      if (this.name !== 'pending.pdf') return original.call(this)
      return new Promise<ArrayBuffer>((resolve) =>
        window.addEventListener('finish-import', () => resolve(new ArrayBuffer(0)), { once: true }),
      )
    }
  })
  await page
    .locator('input[type=file][accept*="pdf" i]')
    .first()
    .setInputFiles({ name: 'pending.pdf', mimeType: 'application/pdf', buffer: Buffer.from('test') })
  await expect(page.locator('#left .save-state')).toHaveText('正在导入…')
  await search(page, '光谱研究')
  await expect(row(page, '光谱研究')).toBeDisabled()
  await all(page).getByRole('searchbox').press('Enter')
  await expect(all(page)).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('finish-import')))
  await expect(row(page, '光谱研究')).toBeEnabled()
  await row(page, '光谱研究').click()
  await expect(page.locator('#left .proj')).toContainText('光谱研究')
  await back(page)
  await expect(all(page).getByRole('searchbox')).toHaveValue('光谱研究')
})

test('模型任务未结束时锁定跨项目跳转，停止后解除限制', async ({ page }) => {
  await projects(page)
  await openModelSettings(page)
  const settings = page.getByRole('dialog')
  await settings.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await settings.getByLabel('模型', { exact: true }).fill('mock')
  await button(settings, '保存设置').click()
  // Mock the desktop command at the boundary. No request leaves the page.
  await page.evaluate(() => {
    let finish = () => {}
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback: () => 1,
        unregisterCallback: () => {},
        async invoke(name: string) {
          if (name === 'start_assistant')
            return new Promise<void>((resolve) => {
              finish = resolve
            })
          if (name === 'stop_assistant') {
            finish()
            return
          }
          throw Error(name)
        },
      },
    })
  })
  const prompt = page.getByLabel('Vell 任务说明', { exact: true })
  await prompt.fill('仅模拟本地任务')
  await prompt.press('Enter')
  await expect(button(page, '停止')).toBeVisible()
  await search(page, '光谱研究')
  await expect(row(page, '光谱研究')).toBeDisabled()
  await all(page).getByRole('searchbox').press('Enter')
  await expect(all(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, '停止').click()
  await expect(page.getByText('任务已停止')).toBeVisible()
  await search(page, '光谱研究')
  await expect(row(page, '光谱研究')).toBeEnabled()
})
