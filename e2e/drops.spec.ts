import { expect, test, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const drop = (p: Page, name: string, data: string | Buffer, extra = false) =>
  p.evaluate(
    ({ name, data, extra }) => {
      const dt = new DataTransfer()
      dt.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name))
      if (extra) dt.items.add(new File(['pdf'], 'other.pdf'))
      for (const type of ['dragover', 'drop'])
        window.dispatchEvent(new DragEvent(type, { cancelable: true, bubbles: true, dataTransfer: dt }))
    },
    { name, data: Buffer.from(data).toString('base64'), extra },
  )

test.beforeEach(async ({ page: p }) => {
  await p.goto('/')
  await p.getByText('开始写作').click()
  await p.getByLabel('段落正文').fill('原稿仍在')
})
test('在写作中拖入书目先勾选，取消和返回均恢复编辑，重复项不能再次加入', async ({ page: p }) => {
  const bib = '@article{key, title={Early evidence}, author={Lee, Ann}, year={2019}, doi={10.1111/early}}'
  await drop(p, '样本.bib', bib)
  const modal = dialog(p, '导入书目')
  await expect(modal).toContainText('Early evidence')
  await modal.getByText('取消', { exact: true }).click()
  await expect(p.getByLabel('段落正文')).toHaveValue('原稿仍在')
  await drop(p, 'sample.BIBTEX', bib)
  await button(p, '加入项目 · 1').click()
  await expect(p.locator('.lib-entry')).toContainText('Early evidence')
  await button(p, '后退').click()
  await expect(p.getByLabel('段落正文')).toHaveValue('原稿仍在')
  await drop(
    p,
    'again.ris',
    'TY  - JOUR\nTI  - Early evidence\nAU  - Lee, Ann\nPY  - 2019\nDO  - 10.1111/early\nER  - ',
  )
  await expect(modal).toContainText('可加入 0 条')
})
test('同一份 Markdown 可保留到笔记或按章节另起文稿，拖入不同类型不部分提交', async ({ page: p }) => {
  const raw = '# 拟稿\n\n## 结论\n\n效应量较小。'
  await drop(p, 'article.md', raw, true)
  await expect(p.locator('.toast')).toContainText('其他文件请逐个拖入')
  await drop(p, 'article.md', raw)
  await expect(p.getByLabel('文件预览')).toHaveValue(raw)
  await drop(p, '实验.csv', 'name,score\nA,0')
  await button(p, '存为笔记').click()
  await expect(p.getByLabel('笔记内容')).toHaveValue(raw)
  await drop(p, 'article.md', raw)
  await button(p, '存为笔记').click()
  await expect(p.locator('.toast')).toHaveText('已打开相同笔记')
  await drop(p, 'article.mdown', raw)
  await button(p, '作为文稿').click()
  await button(p, '导入为新文稿').click()
  await expect(p.getByLabel('文稿标题')).toHaveValue('拟稿')
  await expect(p.getByLabel('章节标题')).toHaveValue('结论')
  await expect(p.getByLabel('段落正文')).toHaveValue('效应量较小。')
})
test('拖入 CSV 核对后才能保存，在原稿位置取消日志不产生实验', async ({ page: p }) => {
  await drop(p, '训练.txt', '记录 9\nloss 0.1')
  await button(p, '作为实验日志').click()
  await expect(dialog(p, '记录实验').getByLabel('实验名称')).toHaveValue('训练')
  await p.keyboard.press('Escape')
  await expect(p.getByLabel('段落正文')).toHaveValue('原稿仍在')
  await drop(p, '测量.csv', 'name,score\n对照实验,0')
  await expect(dialog(p, '导入实验记录')).toContainText('对照实验')
  await button(p, '导入 1 条').click()
  await expect(p.locator('#middle')).toContainText('对照实验')
  await expect(p.locator('#middle')).not.toContainText('训练')
  await button(p, '后退').click()
  await expect(p.getByLabel('段落正文')).toHaveValue('原稿仍在')
})
test('网页、截图只预览，关闭不跳转，Word 预览通过后才导入', async ({ page: p }) => {
  await drop(p, '本地.html', '<title>结果汇报</title><article><p>效应量</p></article>')
  await expect(dialog(p, '网页摘录').getByLabel('网页正文')).toHaveValue('效应量')
  await p.keyboard.press('Escape')
  await drop(p, '伪装.png', '<svg></svg>')
  await expect(p.locator('.toast')).toHaveText('图片格式和扩展名不符。')
  const image = await p.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await drop(p, '截图.PNG', Buffer.from(image, 'base64'))
  await expect(dialog(p, '快速摘录').getByAltText('截图预览')).toBeVisible()
  await p.keyboard.press('Escape')
  const word = zipSync({
    'word/document.xml': strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>同行意见原文</w:t></w:r></w:p></w:body></w:document>',
    ),
  })
  await drop(p, '意见.docx', Buffer.from(word))
  await expect(dialog(p, '导入文稿')).toContainText('同行意见原文')
  await button(p, '导入为新文稿').click()
  await expect(p.getByLabel('文稿标题')).toHaveValue('意见')
  await expect(p.getByLabel('段落正文')).toHaveValue('同行意见原文')
})
