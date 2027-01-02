import { test, expect, type Locator, type Page } from '@playwright/test'
import type { Workspace } from '../src/shared/model'

const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const saved = (p: Page) => expect(p.locator('#left .save-state')).toHaveText('已保存到本机')
const oldQuote = '按需询问时间范围或筛选标准，'
const newQuote = '为什么选这个参数？'

// The example PDF stays accessible for source navigation. Only the second
// scenario uses synthetic paper IDs to exercise paging without importing PDFs.
async function preview(page: Page, large = false) {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await saved(page)
  await page.evaluate(
    ({ large, oldQuote, newQuote }) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('vell-local')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('state', 'readwrite')
          tx.onabort = () => reject(tx.error)
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          const store = tx.objectStore('state')
          const read = store.get('workspace')
          read.onsuccess = () => {
            const workspace = JSON.parse(read.result.data) as Workspace
            const project = workspace.projects.find((p) => p.id === workspace.active)!
            const paper = project.papers[0]
            const source = { paperId: paper.id, page: 7, quote: oldQuote }
            const review = { checked: true, selected: true, modified: 2 }
            const draft = project.drafts[0]
            draft.title = '总稿'
            if (large) {
              project.papers = Array.from({ length: 121 }, (_, i) => {
                const id = i ? String(i).padStart(64, '0') : paper.id
                return {
                  ...paper,
                  id,
                  title: '调研文献 ' + String(i + 1).padStart(3, '0'),
                  result: '实验结果 ' + (i + 1),
                  evidence: { result: { ...source, paperId: id } },
                  checks: { result: review },
                }
              })
            } else {
              paper.method = '方法一'
              paper.dataset = '数据集二'
              paper.result = '新结果'
              paper.evidence = {
                method: source,
                dataset: source,
                result: { paperId: paper.id, page: 8, quote: newQuote },
              }
              paper.checks = { method: review, dataset: review, result: review }
              draft.blocks = [
                { id: 'related', text: '相关工作', section: true },
                {
                  id: 'method',
                  text: '人工重写',
                  surveyText: '方法一',
                  matrixCell: { paperId: paper.id, field: 'method' },
                  source,
                },
                {
                  id: 'result',
                  text: '旧结果',
                  surveyText: '旧结果',
                  matrixCell: { paperId: paper.id, field: 'result' },
                  source,
                },
                { id: 'discussion', text: '讨论', section: true },
                { id: 'body', text: '已有讨论' },
              ]
              project.drafts.push({
                id: 'other',
                title: '另稿',
                blocks: [{ id: 'intro', text: '引言' }],
                versions: [],
              })
              project.draftId = 'other'
            }
            project.comparisonIds = project.papers.map((p) => p.id)
            project.view = 'matrix'
            if (!project.tabs.includes('matrix')) project.tabs.push('matrix')
            store.put({ revision: read.result.revision + 1, data: JSON.stringify(workspace) }, 'workspace')
          }
        }
      }),
    { large, oldQuote, newQuote },
  )
  await page.reload()
  if (large) await page.setViewportSize({ width: 900, height: 600 })
  await button(page, large ? '综述预览 · 121' : '综述预览 · 3').click()
  return page.getByRole('dialog', { name: '综述预览' })
}

test('综述续写回到原稿、核对变动前后的出处，只将选中段落插到节末并整批撤销', async ({ page }) => {
  const dialog = await preview(page)
  const draft = dialog.getByLabel('目标文稿')
  await expect(draft.locator('option:checked')).toHaveText('总稿')
  await draft.selectOption('other')
  await expect(dialog).toContainText('已选 3 / 3')
  await draft.selectOption({ label: '总稿' })
  const placement = dialog.getByLabel('写入位置')
  await placement.selectOption('related')
  await expect(dialog).toContainText('文稿已改')
  await expect(dialog).toContainText('对比项已改')
  await expect(dialog).toContainText('出处已改')
  await expect(dialog).toContainText('已选 1 / 3')
  await expect(dialog.getByLabel('采用第 2 项')).toBeChecked()
  const filter = dialog.getByLabel('筛选综述项')
  await filter.fill('数据集二')
  const paragraph = dialog.getByLabel('第 2 段', { exact: true })
  await paragraph.fill('补充数据')
  await expect(paragraph).toBeFocused()
  await paragraph.pressSequentially(' 2')
  await filter.clear()
  await button(dialog, '查看第 2 段').click()
  const body = page.getByLabel('段落正文', { exact: true })
  await expect(body.first()).toHaveValue('人工重写')
  await expect(body.first()).toBeFocused()
  await button(page, '后退').click()
  await expect(placement).toHaveValue('related')
  const change = dialog.getByRole('region', { name: '综述项 3' })
  await change.getByText('对照原段与出处').click()
  await expect(change.locator('blockquote')).toHaveText([newQuote, oldQuote])
  await change.getByLabel('保留原段，另写一段').check()
  await button(change, '原文 · 第 7 页').click()
  await expect(page.locator('.rd-pagenum')).toHaveValue('7')
  await button(page, '后退').click()
  await expect(placement).toHaveValue('related')
  await expect(dialog).toContainText('已选 2 / 3')
  await expect(change.locator('blockquote')).toHaveText([newQuote, oldQuote])
  await button(dialog, '写入章节 · 2 段').click()
  const paragraphs = page.locator('.manuscript textarea')
  const texts = () => paragraphs.evaluateAll((nodes) => nodes.map((el) => (el as HTMLTextAreaElement).value))
  await expect(body.nth(2)).toBeFocused()
  await expect
    .poll(texts)
    .toEqual(['相关工作', '人工重写', '旧结果', '补充数据 2', '新结果', '讨论', '已有讨论'])
  await expect(page.locator('.paragraph .cite')).toHaveCount(4)
  await saved(page)
  await page.reload()
  await button(page, '撤销插入').click()
  await expect.poll(texts).toEqual(['相关工作', '人工重写', '旧结果', '讨论', '已有讨论'])
  await expect(page.locator('.paragraph .cite')).toHaveCount(2)
})

test('小窗口跨页筛选保留选择，新建章节与正文可一并撤销', async ({ page }) => {
  const dialog = await preview(page, true)
  const items = dialog.locator('.survey-item')
  await expect(items).toHaveCount(50)
  const pager = dialog.getByLabel('综述页码')
  await pager.fill('3')
  await pager.press('Enter')
  await expect(items).toHaveCount(21)
  await dialog.getByLabel('采用第 121 项', { exact: true }).uncheck()
  const query = dialog.getByLabel('筛选综述项')
  await query.fill('调研文献 001')
  await expect(items).toHaveCount(1)
  await expect(dialog).toContainText('已选 120 / 121')
  await query.clear()
  await expect(items).toHaveCount(50)
  await dialog.getByLabel('写入位置').selectOption('new')
  const submit = button(dialog, '创建文稿 · 120 段')
  await expect(submit).toBeDisabled()
  await dialog.getByLabel('新章节标题').fill('近期进展')
  await expect(submit).toBeInViewport()
  expect(
    await dialog.locator('.task-body').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  await submit.click()
  await expect(page.getByLabel('章节标题', { exact: true })).toHaveValue('近期进展')
  const body = page.getByLabel('段落正文', { exact: true })
  await expect(body).toHaveCount(120)
  await expect(body.last()).toHaveValue('实验结果 120')
  await button(page, '撤销插入').click()
  await expect(body).toHaveCount(1)
  await expect(body).toHaveValue('')
  await expect(page.getByLabel('章节标题', { exact: true })).toHaveCount(0)
})
