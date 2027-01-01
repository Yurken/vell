import { expect, type Page } from '@playwright/test'
import { doi } from './metadataPaper'
import { button } from './assistantFixture'

export const linkedChapter =
  '已有研究\\cite{trial}。\n' +
  '分析样本和控制变量。\n'.repeat(64) +
  '重复实验\\citep[附录]{trial}。\n% \\cite{trial}\n\\nocite{trial}'
export const linkedBib =
  '@article{trial,title={Temporal Prediction},author={Grace Lee},year={2023},doi={' + doi + '}}'
export const linkedMain =
  '\\documentclass{article}\n\\title{预测研究}\n\\begin{document}\n\\input{eval}\n\\bibliography{refs}\n\\end{document}'

export async function linkManuscript(page: Page) {
  const nav = (name: string) => page.locator('#left .nav').filter({ hasText: name }).first().click()
  await nav('文献库')
  await button(page, '编辑文献信息').click()
  await page.getByLabel('DOI', { exact: true }).fill(doi)
  await button(page, '保存').click()
  await nav('写作')
  await button(page, '文稿').click()
  const files = [
    ['paper.tex', linkedMain],
    ['eval.tex', linkedChapter],
    ['refs.bib', linkedBib],
  ]
  await page.getByLabel('选择要导入的文稿').setInputFiles(
    files.map(([name, text]) => ({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from(text),
    })),
  )
  await button(page, '导入为新文稿').click()
  await expect(button(page, '打开原文 trial')).toBeVisible()
}

export async function selectedCitation(page: Page, text: string) {
  const chapter = page.getByLabel('eval.tex 源码', { exact: true })
  await expect(chapter).toHaveValue(linkedChapter)
  await expect
    .poll(() =>
      chapter.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd)),
    )
    .toBe(text)
  if (text.includes('附录')) {
    await expect.poll(() => chapter.evaluate((el) => el.closest('.scroller')!.scrollTop)).toBeGreaterThan(500)
  } else
    await expect.poll(() => chapter.evaluate((el) => el.closest('.scroller')!.scrollTop)).toBeLessThan(240)
}
