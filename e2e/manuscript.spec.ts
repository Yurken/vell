import { test, expect, type Page } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import { readFile } from 'node:fs/promises'
const click = (p: Page, n: string) => p.getByRole('button', { name: n, exact: true }).click()
const input = (p: Page) => p.getByLabel('选择要导入的文稿')
const source = {
  name: 'paper.tex',
  mimeType: 'application/x-tex',
  buffer: Buffer.from(
    '\\documentclass{ctexart}\n\\title{研究记录}\n\\begin{document}\n\\maketitle\n\\section{摘要}\n方法和样本。\n\n\\section{结果}\n变量 x < y & z。\n\\end{document}',
  ),
}
test('导入 LaTeX、提取摘要用于投稿、导出 Word 后可再次预览与导入，原稿保留', async ({ page: p }) => {
  await p.goto('/')
  await p.getByText('开始写作').click()
  await p.getByLabel('段落正文').fill('原来的手稿')
  await click(p, '文稿')
  await input(p).setInputFiles(source)
  const preview = p.getByRole('dialog', { name: '导入文稿' })
  await expect(preview).toContainText('2 个章节')
  await click(p, '取消')
  await expect(p.getByLabel('段落正文')).toHaveValue('原来的手稿')
  await input(p).setInputFiles(source)
  await click(p, '导入为新文稿')
  await click(p, '按段落编辑')
  await expect(p.getByLabel('文稿标题')).toHaveValue('研究记录')
  await expect(p.getByLabel('章节标题')).toHaveCount(2)
  await click(p, '导出文稿')
  const ready = p.waitForEvent('download')
  await click(p, 'Word 文稿（.docx）')
  const download = await ready
  expect(download.suggestedFilename()).toMatch(/\.docx$/)
  const doc = await readFile(await download.path())
  const xml = strFromU8(unzipSync(doc)['word/document.xml'])
  expect(xml).toContain('方法和样本。')
  expect(xml).toContain('x &lt; y &amp; z')
  expect(xml).not.toContain('原来的手稿')
  await p.locator('#left').getByText('投稿', { exact: true }).click()
  await click(p, '新建投稿')
  await p.getByLabel('期刊或会议').fill('研究会议')
  await click(p, '保存投稿')
  await click(p, '投稿材料')
  await click(p, '从正文提取')
  await expect(p.getByLabel('摘要内容')).toHaveValue('方法和样本。')
  await click(p, '完成')
  await click(p, '打开文稿')
  await click(p, '文稿')
  await input(p).setInputFiles({
    name: 'reply.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: doc,
  })
  await expect(preview).toContainText('变量 x < y & z。')
  await preview.getByLabel('文稿标题').fill('返回稿')
  await click(p, '导入为新文稿')
  await expect(p.getByLabel('文稿标题')).toHaveValue('返回稿')
  await expect(p.getByLabel('章节标题')).toHaveCount(2)
  await click(p, '文稿')
  await expect(p.getByRole('dialog').locator('.list-row')).toHaveCount(3)
  await p.getByRole('dialog').locator('.list-row').first().click()
  await expect(p.getByLabel('段落正文')).toHaveValue('原来的手稿')
})
test('损坏的 Word 和非法编码不留文稿，失败后可重新选择', async ({ page: p }) => {
  await p.goto('/')
  await p.getByText('开始写作').click()
  await click(p, '文稿')
  await input(p).setInputFiles({
    name: 'bad.docx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('test'),
  })
  await expect(p.getByRole('alert')).toBeVisible()
  await input(p).setInputFiles({ name: 'bad.md', mimeType: 'text/markdown', buffer: Buffer.from([0xff]) })
  await expect(p.getByRole('alert')).toContainText('笔记中导入')
  await input(p).setInputFiles({ ...source, buffer: Buffer.from([0xff]) })
  await expect(p.getByRole('alert')).toContainText('UTF-8')
  await expect(p.getByRole('dialog').locator('.list-row')).toHaveCount(1)
  await input(p).setInputFiles(source)
  await expect(p.getByRole('dialog', { name: '导入文稿' })).toContainText('方法和样本。')
})
