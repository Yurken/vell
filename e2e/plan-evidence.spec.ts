import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { Workspace } from '../src/shared/model'

const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
const plans = (p: Page) => p.getByRole('region', { name: '研究计划' })
const modal = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const nav = (page: Page, name: string) => page.locator('#left .nav').filter({ hasText: name }).first().click()
const words = (root: Page | Locator) =>
  root.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准' }).first()
const claim = '检索范围会影响样本构成'
const saved = (page: Page) => expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
const detail = (page: Page) => plans(page).locator('.relation-body')
const plan = (page: Page) => modal(page, '关联研究计划')

async function start(page: Page) {
  await page.goto('/')
  const pdf = await readFile('docs/vell-research-plan.pdf')
  await page
    .locator('input[accept*="pdf" i]')
    .first()
    .setInputFiles([
      { name: '来源甲.pdf', mimeType: 'application/pdf', buffer: pdf },
      {
        name: '来源乙.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.concat([pdf, Buffer.from('\n% Copy\n')]),
      },
    ])
  await expect(page.locator('.lib-entry')).toHaveCount(2)
  await nav(page, '项目概览')
  await button(plans(page), '添加计划').click()
  await page.getByLabel('计划内容').fill(claim)
  await button(page, '保存计划').click()
  await expect(detail(page)).toContainText(claim)
}

async function choosePaper(page: Page) {
  await button(plans(page), '查找依据').click()
  const discovery = modal(page, '发现文献')
  await expect(discovery.getByLabel('检索词')).toHaveValue(claim)
  await button(discovery, '项目全文').click()
  await discovery.getByLabel('筛选项目全文').fill('甲')
  await expect(discovery.locator('.list-row')).toHaveCount(1)
  await button(discovery, '来源甲').click()
  await expect(page.locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
}
async function evidence(page: Page, study?: Locator) {
  if (!study) {
    const n = page.getByLabel('页码', { exact: true })
    await n.fill('7')
    await n.press('Enter')
  }
  // Closing the plan can resize the sheet and replace its text layer.
  await words(study ?? page.locator('.rd-sheet[aria-busy=false]')).selectText()
  await button(study ?? page, '更多选区操作').click()
  await button(modal(page, '处理选区'), '添加到研究计划').click()
}
async function link(page: Page, role: '支持' | '反例') {
  const panel = plan(page)
  await expect(panel.locator('.prose')).toHaveText(claim)
  await expect(panel.locator('.quote')).toContainText('按需询问时间范围或筛选标准')
  await panel.getByLabel('证据关系').selectOption(role)
  await button(panel, '保存并返回计划').click()
  await expect(detail(page)).toContainText(claim)
  await expect(detail(page)).toContainText(role)
}

test('由假设查找项目全文和书目已有全文，两条同文异源的依据保留旧版并可回访', async ({ page }) => {
  await start(page)
  await choosePaper(page)
  await evidence(page)
  await link(page, '支持')
  await button(plans(page), '查找依据').click()
  const discovery = modal(page, '发现文献')
  await button(discovery, 'RIS / BibTeX / Zotero').click()
  await discovery.getByLabel('书目内容').fill('TY  - JOUR\nTI  - 来源乙\nER  -')
  await button(discovery, '预览导入').click()
  await expect(button(discovery, '打开全文')).toHaveCount(0)
  await button(discovery, '核对书目').click()
  const matches = modal(page, '选择匹配的项目文献')
  const options = matches.locator('.list-row')
  await expect(options).toHaveCount(1)
  await expect(options).toContainText('来源乙.pdf')
  await options.click()
  await expect(page.locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
  await evidence(page)
  await link(page, '反例')
  await saved(page)
  await page.reload()
  await expect(plans(page).locator('.relation-list button')).toHaveCount(1)
  const sources = detail(page).locator('.cite')
  await expect(sources).toHaveCount(2)
  await expect(sources.nth(0)).toContainText('来源甲')
  await expect(sources.nth(1)).toContainText('来源乙')
  await button(plans(page), '计划版本').click()
  const history = modal(page, '计划版本').locator('.stack')
  await expect(history).toHaveCount(3)
  await expect(history.nth(0)).toContainText('反例')
  await expect(history.nth(1)).not.toContainText('反例')
  await expect(history.nth(1).locator('.cite')).toHaveCount(1)
  await expect(history.nth(2).locator('.cite')).toHaveCount(0)
  await page.keyboard.press('Escape')
  for (const i of [0, 1]) {
    await sources.nth(i).click()
    await expect(page.getByLabel('页码', { exact: true })).toHaveValue('7')
    await expect(page.locator('.rd-marks span').first()).toBeInViewport()
    await button(page, '后退').click()
    await expect(sources).toHaveCount(2)
  }
})

test('取消后原文不再预选计划，手动关联与调整证据关系不会重复', async ({ page }) => {
  await start(page)
  await choosePaper(page)
  await evidence(page)
  await button(plan(page), '取消').click()
  await evidence(page)
  const target = page.getByLabel('目标计划')
  await expect(target).toHaveValue('')
  await target.selectOption({ index: 1 })
  await plan(page).getByLabel('证据关系').selectOption('支持')
  await button(plan(page), '关联依据').click()
  await expect(page.locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
  await evidence(page)
  await target.selectOption({ index: 1 })
  await expect(button(plan(page), '更新关系')).toBeDisabled()
  await plan(page).getByLabel('证据关系').selectOption('反例')
  await button(plan(page), '更新关系').click()
  await nav(page, '项目概览')
  await expect(detail(page).locator('.cite')).toHaveCount(1)
  await expect(detail(page)).toContainText('反例')
  await expect(detail(page)).not.toContainText('支持')
  await button(plans(page), '计划版本').click()
  const history = modal(page, '计划版本').locator('.stack')
  await expect(history).toHaveCount(3)
  await expect(history.nth(1)).toContainText('支持')
})

// Seed only a stored model response. The quote must come from the PDF layer.
async function seedStudy(page: Page) {
  await saved(page)
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('vell-local')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('state', 'readwrite')
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
          const store = tx.objectStore('state')
          const read = store.get('workspace')
          read.onsuccess = () => {
            const w = JSON.parse(read.result.data) as Workspace
            const project = w.projects.find((p) => p.id === w.active)!
            const paper = project.papers.find((f) => f.title === '来源甲')!
            paper.studies = [
              {
                paperId: paper.id,
                id: 'study',
                created: 1,
                task: '精读',
                start: 7,
                count: 1,
                text: '模型观点不可当作证据',
              },
            ]
            store.put({ revision: read.result.revision + 1, data: JSON.stringify(w) }, 'workspace')
          }
        }
      }),
  )
  await page.reload()
}

test('研读对照只允许关联 PDF 原句，取消发现或切换项目不会沿用目标', async ({ page }) => {
  await start(page)
  await seedStudy(page)
  await choosePaper(page)
  await page.locator('#left .proj').click()
  await page.getByLabel('项目名称').fill('无关项目')
  await button(page, '新建项目').click()
  await expect(page.locator('#left .proj')).toContainText('无关项目')
  await page.locator('#left .proj').click()
  await button(modal(page, '项目'), '我的研究').click()
  await evidence(page)
  await expect(page.getByLabel('目标计划')).toHaveValue('')
  await button(modal(page, '添加计划'), '取消').click()
  await nav(page, '项目概览')
  await button(plans(page), '查找依据').click()
  await button(modal(page, '发现文献'), '关闭').click()
  await page.locator('#left [data-kind="pdf"]').filter({ hasText: '来源甲' }).click()
  await evidence(page)
  await expect(page.getByLabel('目标计划')).toHaveValue('')
  await button(modal(page, '添加计划'), '取消').click()
  await nav(page, '项目概览')
  await choosePaper(page)
  await button(page, '研读文献').click()
  await page.getByRole('button', { name: /已保留/ }).click()
  await modal(page, '研读记录').getByRole('button', { name: /精读/ }).click()
  const study = modal(page, '研读对照')
  await expect(words(study)).toBeVisible()
  await study.locator('.rd-study-body').selectText()
  await expect(study.locator('.rd-selection')).toHaveCount(0)
  await evidence(page, study)
  await link(page, '支持')
  await expect(detail(page).locator('.cite')).toHaveAttribute('title', /按需询问时间范围或筛选标准/)
  await expect(detail(page)).not.toContainText('模型观点不可当作证据')
})
