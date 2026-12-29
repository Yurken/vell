import { expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { button } from './assistantFixture'
import type { Archive } from '../src/features/backup/shared'
const click = (p: Page, label: string) => button(p, label).click()
export const inspect = (bytes: Buffer) =>
  JSON.parse(bytes.subarray(43, 43 + bytes.readUInt32LE(7)).toString()) as Archive
export async function download(p: Page, label: string) {
  const ready = p.waitForEvent('download')
  await click(p, label)
  const file = await ready
  return readFile(await file.path())
}
export async function options(p: Page) {
  await click(p, '导出文稿')
  await click(p, '可编辑文稿（.vell）')
  const dialog = p.getByRole('dialog', { name: '可编辑文稿' })
  await expect(dialog).toBeVisible()
  return dialog
}
