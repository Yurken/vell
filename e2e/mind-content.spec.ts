import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('节点备注、标签、图片和文本附件重启后仍可查看', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await button('思维导图').click()
  await page.getByLabel('导图名称').fill('模型评估')
  await button('新建导图').click()
  await button('节点内容').click()
  const panel = page.locator('.mm-content-panel')
  const note = panel.getByLabel('节点备注')
  const tag = panel.getByRole('textbox', { name: '添加标签' })
  const topic = page.locator('.me-tpc.selected')
  await note.fill('对照消融实验')
  await tag.fill('基线')
  await tag.press('Enter')
  await expect(topic).toContainText('#基线')
  await panel.locator('summary').filter({ hasText: '图片' }).click()
  await panel.locator('input[type=file][aria-label="选择图片"]').setInputFiles({
    name: 'result.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGM08UhmgAEmBiQAABUHAONmK6DvAAAAAElFTkSuQmCC',
      'base64',
    ),
  })
  await expect(topic.locator('.mm-node-picture')).toBeVisible()
  await panel.locator('summary').filter({ hasText: '附件' }).click()
  await panel.locator('input[type=file][aria-label="选择附件"]').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('样本数 128'),
  })
  await expect(panel.locator('pre')).toHaveText('样本数 128')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(topic.locator('.text')).toHaveText('模型评估')
  await expect(topic.locator('.mm-node-picture')).toHaveJSProperty('naturalWidth', 4)
  await expect(topic).toContainText('#基线')
  await button('节点内容').click()
  await expect(note).toHaveValue('对照消融实验')
  await panel.locator('summary').filter({ hasText: '附件' }).click()
  await expect(panel.locator('pre')).toHaveText('样本数 128')
})

test('科研插画可撤销替换，与公式一同进入放映和 PNG', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await button('思维导图').click()
  await page.getByLabel('导图名称').fill('阅读计划')
  await button('新建导图').click()
  await button('节点内容').click()
  const group = (hasText: string) => page.locator('.mm-content-panel summary').filter({ hasText })
  await group('公式').click()
  await page.getByLabel('LaTeX 公式').fill('x^2')
  await group('插画').click()
  await button('文献堆叠').click()
  const img = page.locator('.me-tpc .mm-node-picture')
  await expect(img).toHaveJSProperty('naturalWidth', 480)
  const src = await img.getAttribute('src')
  await button('实验烧瓶').click()
  await button('取消').click()
  expect((await img.getAttribute('src')) === src).toBe(true)
  await button('关系图谱').click()
  await button('确认替换').click()
  expect((await img.getAttribute('src')) === src).toBe(false)
  await button('撤销').click()
  expect((await img.getAttribute('src')) === src).toBe(true)
  await button('演示导图').click()
  await button('开始演示').click()
  const player = page.getByRole('dialog', { name: '导图放映' })
  await expect(player.locator('math')).toBeVisible()
  await expect(player.locator('.vp-picture')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await button('导出导图').click()
  const dl = page.waitForEvent('download')
  await button('导出 PNG 图片').click()
  const png = await readFile(await (await dl).path())
  const pixels = await page.evaluate(
    async (bytes) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!
      ctx.drawImage(image, 0, 0)
      const { data } = ctx.getImageData(0, 0, image.width, image.height)
      image.close()
      // Count coral pixels from the book cover to catch exports that omit the local image.
      let count = 0
      for (let i = 0; i < data.length; i += 4)
        if (data[i] > 235 && data[i + 1] > 135 && data[i + 1] < 148 && data[i + 2] > 108 && data[i + 2] < 124)
          count++
      return count
    },
    [...png],
  )
  expect(pixels).toBeGreaterThan(50)
})

test('导图内容连同插画和演示风格随项目备份恢复到另一工作区', async ({ page, browser }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await button('思维导图').click()
  await page.getByLabel('导图名称').fill('模型结构')
  await button('新建导图').click()
  await button('节点内容').click()
  await page.getByLabel('节点备注').fill('消息聚合')
  await page.locator('.mm-content-panel summary').filter({ hasText: '插画' }).click()
  await button('关系图谱').click()
  await button('演示导图').click()
  await button('松径').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await button('设置').click()
  await button('备份与恢复').click()
  const download = page.waitForEvent('download')
  await button('创建备份').click()
  const archive = await readFile(await (await download).path())
  const other = await browser.newPage()
  try {
    await other.goto(page.url())
    const click = (name: string) => other.getByRole('button', { name, exact: true }).click()
    await click('设置')
    await click('备份与恢复')
    await other
      .getByLabel('选择备份文件')
      .setInputFiles({ name: 'demo.vell', mimeType: 'application/octet-stream', buffer: archive })
    await expect(other.getByRole('dialog', { name: '恢复预览' })).toContainText('1 张思维导图')
    await click('确认恢复为副本')
    await expect(other.locator('.me-root .mm-node-picture')).toHaveJSProperty('naturalWidth', 480)
    await click('节点内容')
    await expect(other.getByLabel('节点备注')).toHaveValue('消息聚合')
    await click('演示导图')
    await expect(other.getByRole('button', { name: '松径', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  } finally {
    await other.close()
  }
})
