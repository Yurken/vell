import { expect, test, type Page, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const button = (target: Page | Locator, name: string) => target.getByRole('button', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const files = (page: Page) => page.getByRole('region', { name: '实验附件' })
const fileInput = (page: Page) => page.getByLabel('选择实验附件')
const stay = async (page: Page) => {
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await button(page, '基线').click()
}
const invalid = { name: '无效图.png', mimeType: 'image/png', buffer: Buffer.from('not an image') }
async function picture(page: Page, name: string, kind = 'png') {
  const mimeType = 'image/' + kind
  const data = await page.evaluate((mime) => {
    const canvas = document.createElement('canvas')
    canvas.width = 182
    canvas.height = 96
    const c = canvas.getContext('2d')!
    c.fillStyle = '#225577'
    c.fillRect(0, 0, 182, 96)
    return canvas.toDataURL(mime).split(',')[1]
  }, mimeType)
  return { name, mimeType, buffer: Buffer.from(data, 'base64') }
}

async function create(page: Page, failed = false) {
  await page.goto('/')
  await page.locator('#left').getByText('实验', { exact: true }).click()
  await button(page, '记录实验').click()
  await page.getByLabel('实验名称').fill('基线')
  if (failed) await page.getByLabel('实验状态').selectOption('失败')
  else await page.getByLabel('结果', { exact: true }).fill('acc=85%')
  await button(page, '保存记录').click()
  await button(page, '基线').click()
}

test('多选附件过滤重复和损坏文件，编辑并刷新后可预览、翻页、另存，模型材料无附件', async ({ page }) => {
  await create(page)
  const image = await picture(page, '私人曲线.jpg', 'jpeg')
  const pdf = {
    name: '私人报告.pdf',
    mimeType: 'application/pdf',
    buffer: await readFile(resolve('docs/vell-research-plan.pdf')),
  }
  const picked = page.waitForEvent('filechooser')
  await button(page, '添加附件').click()
  await (await picked).setFiles([image, { ...image, name: '重复.jpg' }, invalid, pdf])
  await expect(files(page)).toContainText('附件 · 2')
  await expect(files(page).getByRole('alert')).toContainText('相同文件')
  await expect(files(page).getByRole('alert')).toContainText('无效图.png')
  await button(page, '编辑').click()
  await dialog(page, '编辑实验').getByLabel('参数').fill('seed=9')
  await button(page, '保存记录').click()
  await stay(page)
  await expect(files(page)).toContainText('附件 · 2')
  await button(page, '预览 私人曲线.png').click()
  const preview = dialog(page, '附件预览')
  await expect(preview.getByRole('img', { name: '私人曲线.png' })).toBeVisible()
  const dimensions = await preview
    .locator('img')
    .evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])
  expect(dimensions).toEqual([182, 96])
  const saving = page.waitForEvent('download')
  await button(preview, '另存附件').click()
  const saved = await saving
  expect(saved.suggestedFilename()).toBe('私人曲线.png')
  expect((await readFile(await saved.path())).subarray(1, 4).toString()).toBe('PNG')
  await button(preview, '关闭').click()
  await button(page, '预览 私人报告.pdf').click()
  await expect(preview.locator('canvas')).toBeVisible()
  await expect(button(preview, '插图入稿')).toHaveCount(0)
  await button(preview, '下一页').click()
  await expect(preview.getByLabel('附件页码')).toHaveValue('2')
  await preview.getByLabel('附件页码').fill('7')
  await preview.getByLabel('附件页码').press('Enter')
  await expect(preview.getByLabel('来源页 · 第 7 页')).toContainText('按需询问时间范围')
  await button(preview, '关闭').click()
  await button(page, '分析实验').click()
  await button(page, '本次资料').click()
  const scope = dialog(page, '本次资料')
  await expect(scope).toContainText('seed=9')
  await expect(scope).not.toContainText('私人')
})

test('更换失败保护原件，解除关联需确认，取消和刷新都不丢附件', async ({ page }) => {
  await create(page)
  const name = '复杂名称-'.repeat(8) + '图.png'
  await fileInput(page).setInputFiles(await picture(page, name))
  await expect(files(page)).toContainText(name)
  await page.setViewportSize({ width: 390, height: 700 })
  expect(await files(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  const choose = page.waitForEvent('filechooser')
  await button(page, '更换 ' + name).click()
  await (await choose).setFiles(invalid)
  await button(page, '确认更换').click()
  await expect(files(page).getByRole('alert')).toContainText('无效图.png')
  await expect(files(page)).toContainText(name)
  const replace = page.waitForEvent('filechooser')
  await button(page, '更换 ' + name).click()
  await (await replace).setFiles(resolve('docs/vell-research-plan.pdf'))
  await button(page, '确认更换').click()
  const pdf = 'vell-research-plan.pdf'
  await expect(files(page)).toContainText(pdf)
  await expect(files(page)).not.toContainText(name)
  await button(page, '预览 ' + pdf).click()
  const preview = dialog(page, '附件预览')
  await expect(preview.locator('canvas')).toBeVisible()
  expect(await preview.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await button(preview, '关闭').click()
  await button(page, '解除关联 ' + pdf).click()
  const confirm = dialog(page, '解除附件关联？')
  await expect(confirm).toContainText('已插入文稿或送审稿的插图不受影响')
  await button(confirm, '取消').click()
  await expect(files(page)).toContainText(pdf)
  await page.setViewportSize({ width: 1440, height: 900 })
  await stay(page)
  await button(page, '解除关联 ' + pdf).click()
  await button(page, '确认解除').click()
  await expect(files(page)).not.toContainText(pdf)
  await stay(page)
  await expect(files(page)).not.toContainText(pdf)
})

test('从稿件追溯运行时仅能读取或另存附件', async ({ page }) => {
  await create(page)
  await fileInput(page).setInputFiles(await picture(page, '对照.png'))
  await expect(files(page)).toContainText('对照.png')
  await button(dialog(page, '运行记录'), '用于文稿').click()
  await button(page, '插入段落').click()
  await page.locator('.manuscript .cite').filter({ hasText: '实验 · 基线' }).click()
  await expect(files(page)).toContainText('对照.png')
  await expect(button(dialog(page, '运行记录'), '编辑')).toHaveCount(0)
  await expect(files(page).getByRole('button', { name: /添加附件|更换|解除关联|插图入稿/ })).toHaveCount(0)
  await button(page, '预览 对照.png').click()
  await expect(dialog(page, '附件预览').locator('img')).toBeVisible()
  await expect(button(page, '另存附件')).toBeVisible()
  await expect(button(page, '插图入稿')).toHaveCount(0)
})

test('失败记录保留原图，复跑和复制的记录不沿用旧附件', async ({ page }) => {
  await create(page, true)
  await fileInput(page).setInputFiles(await picture(page, '失败原因.png'))
  await expect(files(page)).toContainText('失败')
  await expect(button(page, '插图入稿 失败原因.png')).toBeVisible()
  await button(page, '计划复跑').click()
  await button(page, '保存记录').click()
  await button(page, '基线 · 复跑').click()
  await expect(files(page)).not.toContainText('失败原因.png')
  await button(dialog(page, '运行记录'), '基线').click()
  await expect(files(page)).toContainText('失败原因.png')
  await button(page, '复制记录').click()
  await button(page, '保存记录').click()
  await button(page, '基线 副本').click()
  await expect(files(page)).not.toContainText('失败原因.png')
})

test('文件校验失败可重试，不会移除实验记录的关联', async ({ page }) => {
  await create(page)
  await fileInput(page).setInputFiles(await picture(page, '校验.png'))
  await expect(files(page)).toContainText('校验.png')
  // Only the PNG from this test exists in the isolated browser context.
  const damage = (restore?: number[]) =>
    page.evaluate(
      (data) =>
        new Promise<number[]>((resolve, reject) => {
          const opening = indexedDB.open('vell-local')
          opening.onsuccess = () => {
            const db = opening.result
            const tx = db.transaction('papers', 'readwrite')
            const cursor = tx.objectStore('papers').openCursor()
            let previous: number[] = []
            cursor.onsuccess = () => {
              const item = cursor.result
              if (!item) return reject(Error('未找到合成附件'))
              previous = Array.from(item.value as Uint8Array)
              item.update(new Uint8Array(data ?? [1, 2, 3]))
            }
            tx.oncomplete = () => {
              db.close()
              resolve(previous)
            }
            tx.onerror = () => reject(tx.error)
          }
        }),
      restore,
    )
  const png = await damage()
  await button(page, '预览 校验.png').click()
  const preview = dialog(page, '附件预览')
  await expect(preview.getByRole('alert')).toContainText('附件校验失败')
  await damage(png)
  await button(preview, '重试').click()
  await expect(preview.locator('img')).toBeVisible()
  await button(preview, '关闭').click()
  await expect(files(page)).toContainText('校验.png')
})

test('PDF 附件按预览页入库，重开不重复，移除可恢复标注，实验不自动引用', async ({ page }) => {
  const nav = (name: string) => page.locator('#left .nav').filter({ hasText: name }).first().click()
  await create(page)
  await fileInput(page).setInputFiles(resolve('docs/vell-research-plan.pdf'))
  await button(page, '预览 vell-research-plan.pdf').click()
  const preview = dialog(page, '附件预览')
  await preview.getByLabel('附件页码').fill('7')
  await preview.getByLabel('附件页码').press('Enter')
  await expect(preview.getByLabel('来源页 · 第 7 页')).toContainText('按需询问时间范围')
  await button(preview, '加入文献库').click()
  await expect(dialog(page, '运行记录')).toHaveCount(0)
  await expect(page.locator('.rd-pagenum')).toHaveValue('7')
  await page.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准，' }).first().selectText()
  await page.locator('.rd-selection').getByText('高亮', { exact: true }).click()
  await expect(page.locator('.rd-annotation button')).toBeVisible()
  await nav('实验')
  await button(page, '基线').click()
  await expect(dialog(page, '运行记录').locator('.cite')).toHaveCount(0)
  await button(page, '打开文献 vell-research-plan.pdf').click()
  await expect(page.locator('.rd-pagenum')).toHaveValue('7')
  await nav('文献库')
  await expect(page.locator('.lib-entry')).toHaveCount(1)
  await button(page, '编辑文献信息').click()
  await button(page, '从项目移除').click()
  await button(page, '确认移除').click()
  await nav('实验')
  await button(page, '基线').click()
  await button(page, '恢复到文献库 vell-research-plan.pdf').click()
  await expect(page.locator('.rd-pagenum')).toHaveValue('7')
  await expect(page.locator('.rd-annotation button')).toBeVisible()
})
