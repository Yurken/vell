import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { button, project } from './assistantFixture'
import { drop } from './dropFile'
import type { Archive } from '../src/features/backup/shared'

const click = (p: Page, label: string) => button(p, label).click()
const nav = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()
const inspect = (bytes: Buffer) =>
  JSON.parse(bytes.subarray(43, 43 + bytes.readUInt32LE(7)).toString()) as Archive
async function download(p: Page, label: string) {
  const ready = p.waitForEvent('download')
  await click(p, label)
  const file = await ready
  return readFile(await file.path())
}
async function options(p: Page) {
  await click(p, '导出文稿')
  await click(p, '可编辑文稿（.vell）')
  const dialog = p.getByRole('dialog', { name: '可编辑文稿' })
  await expect(dialog).toBeVisible()
  return dialog
}
async function restore(target: Page, file: Buffer) {
  await drop(target, '文稿.vell', file)
  await expect(target.getByRole('dialog', { name: '恢复预览' })).toBeVisible()
  await click(target, '确认恢复为副本')
  await expect(target.getByRole('dialog')).toHaveCount(0)
}

test('不带整篇 PDF 也能把框选图和书目交到另一工作区，改写重启后可再次导出，勾选原件时可回查', async ({
  page: p,
  browser,
}) => {
  await p.goto('/')
  await expect(p.getByText('开始写作')).toBeVisible()
  await p.keyboard.press('Alt+Shift+v')
  await p.getByRole('dialog').locator('input[type=file]').setInputFiles('src-tauri/icons/128x128.png')
  await p.getByLabel('截图标题').fill('观测点地图')
  await p.getByLabel('摘录内容').fill('图 1　北区三处采样点')
  await click(p, '存为笔记')
  await expect(p.getByLabel('笔记内容')).toHaveValue('图 1　北区三处采样点')
  await click(p, '用于文稿')
  await click(p, '插入段落与引用')
  await p.getByLabel('文稿标题').fill('采样说明')
  await expect(p.getByAltText(/原文插图/)).toBeVisible()
  const before = await project(p)
  const first = await options(p)
  await expect(first).toContainText('1 条书目 · 1 幅插图')
  await expect(first.getByRole('checkbox')).not.toBeChecked()
  await first.getByRole('checkbox').check()
  await click(p, '返回')
  await click(p, '可编辑文稿（.vell）')
  await expect(first.getByRole('checkbox')).not.toBeChecked()
  const plain = await download(p, '保存副本')
  const info = inspect(plain)
  expect(info.files.map((x) => x.kind)).toEqual(['png'])
  expect(info.projects[0].notes).toEqual([])
  expect(info.projects[0].papers).toEqual([])
  expect(info.projects[0].drafts[0].blocks[0]).toMatchObject({
    figure: true,
    embedded: true,
    source: { page: 1, quote: '' },
  })
  const dialog = await options(p)
  await dialog.getByRole('checkbox').check()
  const full = await download(p, '保存副本')
  expect(inspect(full).files).toHaveLength(2)
  expect((await project(p)).drafts).toEqual(before.drafts)
  const target = await browser.newPage()
  try {
    await target.goto(p.url())
    await target.getByText('开始写作').click()
    await target.getByLabel('段落正文').fill('已有工作')
    await restore(target, plain)
    const body = target.getByLabel('段落正文')
    await expect(body).toHaveValue('图 1　北区三处采样点')
    await expect(target.getByAltText(/嵌入插图/)).toBeVisible()
    await expect(target.locator('.paragraph .cite')).toContainText('补入原件')
    await body.fill('图 1　更新地点')
    await expect(target.locator('.save-state')).toHaveText('已保存到本机')
    await target.reload()
    await expect(body).toHaveValue('图 1　更新地点')
    await expect(target.getByAltText(/嵌入插图/)).toBeVisible()
    await click(target, '导出文稿')
    const word = unzipSync(await download(target, 'Word 文稿（.docx）'))
    expect(strFromU8(word['word/document.xml'])).toContain('更新地点')
    expect(Object.keys(word).some((x) => x.startsWith('word/media/'))).toBe(true)
    await restore(target, full)
    await expect(body).toHaveValue('图 1　北区三处采样点')
    await target.locator('.paragraph .cite').click()
    await expect(target.locator('.rd-page canvas')).toBeVisible()
  } finally {
    await target.close()
  }
})

test('只带稿件所用的插图，实验名称与结果需勾选，配置、附件原名与日志留在原项目', async ({ page: p }) => {
  await p.goto('/')
  await nav(p, '实验')
  await click(p, '记录实验')
  const d = p.getByRole('dialog')
  await d.getByLabel('实验名称').fill('第二次测量')
  await d.getByLabel('参数').fill('private-settings')
  await d.getByLabel('结果').fill('均值 3.1')
  await d.getByLabel('运行日志').fill('private-trace')
  await click(p, '保存记录')
  await click(p, '第二次测量')
  await p.getByLabel('选择实验附件').setInputFiles('src-tauri/icons/32x32.png')
  await click(p, '插图入稿 32x32.png')
  await d.getByLabel('图题').fill('图 1　误差分布')
  await click(p, '插入图片')
  await expect(p.getByAltText(/实验插图/)).toBeVisible()
  const initial = await options(p)
  await expect(initial.getByLabel('第二次测量')).not.toBeChecked()
  const image = inspect(await download(p, '保存副本'))
  expect(image.files).toHaveLength(1)
  expect(JSON.stringify(image)).not.toMatch(/均值 3.1|第二次测量|private-|32x32.png/)
  const dialog = await options(p)
  await dialog.getByLabel('第二次测量').check()
  const full = await download(p, '保存副本')
  const restored = inspect(full)
  expect(JSON.stringify(restored)).not.toMatch(/private-|32x32.png/)
  expect(restored.projects[0].runs[0]).toMatchObject({ name: '第二次测量', result: '均值 3.1' })
  await restore(p, full)
  await expect(p.getByAltText(/嵌入插图/)).toBeVisible()
  await p.locator('.paragraph summary').filter({ hasText: '第二次测量' }).click()
  await expect(p.locator('.paragraph')).toContainText('均值 3.1')
  const caption = p.getByLabel('段落正文')
  await caption.fill('')
  await caption.press('Control+Alt+c')
  const cites = p.getByRole('dialog', { name: '段落引用' })
  await expect(cites).toContainText('插图')
  await cites.getByRole('button', { name: /移除实验引用 · 第二次测量/ }).click()
  await click(p, '保存引用')
  await expect(p.locator('.paragraph')).not.toContainText('第二次测量')
  await expect(p.getByAltText(/嵌入插图/)).toBeVisible()
  await click(p, '撤销修改')
  await expect(p.locator('.paragraph')).toContainText('第二次测量')
  await expect(caption).toHaveValue('')
})

test('桌面保存文稿副本取消或失败时保留选择，重试只交付确认的内容', async ({ page: p }) => {
  await p.goto('/')
  await p.getByText('开始写作').click()
  await p.getByLabel('段落正文').fill('交给同事核对的正文')
  await p.locator('input[accept*="pdf" i]').first().setInputFiles('docs/vell-research-plan.pdf')
  await p.locator('.rd-pagenum').fill('7')
  await p.locator('.rd-pagenum').press('Enter')
  await p.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准，' }).first().selectText()
  await p.locator('.rd-popup').getByText('用于文稿').click()
  await click(p, '引用到已有段落')
  await click(p, '添加引用')
  await expect(p.locator('.paragraph .cite')).toHaveCount(1)
  const dialog = await options(p)
  const checkbox = dialog.getByRole('checkbox')
  await checkbox.check()
  await p.evaluate(() => {
    const saved: object[] = []
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(cmd: string, args: { manifest: string; figures: Record<string, string> }) {
          if (cmd !== 'export_backup') throw Error(cmd)
          saved.push({ manifest: JSON.parse(args.manifest), figures: args.figures })
          sessionStorage.setItem('attempts', JSON.stringify(saved))
          if (saved.length === 2) throw '请另存为新文件。'
          if (saved.length === 3) Object.assign(window, { isTauri: false })
          return saved.length === 3
        },
      },
    })
  })
  await click(p, '保存副本')
  await expect(checkbox).toBeEnabled()
  await expect(checkbox).toBeChecked()
  await click(p, '保存副本')
  await expect(dialog.getByRole('alert')).toContainText('请另存为新文件')
  await expect(checkbox).toBeChecked()
  await checkbox.uncheck()
  await click(p, '保存副本')
  await expect(dialog).toHaveCount(0)
  const payloads = await p.evaluate(
    () => JSON.parse(sessionStorage.getItem('attempts')!) as { manifest: Archive; figures: object }[],
  )
  expect(payloads.map((m) => m.manifest.files.length)).toEqual([1, 1, 0])
  for (const { manifest, figures } of payloads) {
    expect(figures).toEqual({})
    expect(JSON.stringify(manifest)).not.toContain('按需询问时间范围或筛选标准')
    expect(manifest.projects[0].drafts[0].blocks[0].extraSources).toEqual([
      expect.objectContaining({ page: 7, quote: '' }),
    ])
  }
  await expect(p.getByLabel('段落正文')).toHaveValue('交给同事核对的正文')
})
