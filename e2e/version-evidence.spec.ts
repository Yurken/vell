import { expect, test, type Page, type Locator } from '@playwright/test'
import type { Workspace } from '../src/shared/model'

const button = (target: Page | Locator, name: string) => target.getByRole('button', { name, exact: true })
const nav = (page: Page, name: string) => page.locator('#left .nav').filter({ hasText: name }).first().click()
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
async function version(page: Page) {
  await button(page, '版本').click()
  await button(page, '保存当前版本').click()
  await page.keyboard.press('Escape')
}
async function original(page: Page) {
  await button(page, '版本').click()
  await button(page, '对照当前稿').click()
  const view = dialog(page, '文稿版本')
  await view.getByText(/查看原稿/).click()
  return view
}
async function updates(page: Page) {
  await button(page, '写作工具').click()
  await button(page, '书目').click()
  await button(page, '更新版本依据').click()
  return dialog(page, '更新版本依据')
}

test('历史书目独立于改名、移除和恢复，按原页核对后可以更新副本和撤销', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  const number = page.locator('.rd-pagenum')
  await number.fill('7')
  await number.press('Enter')
  const quote = '按需询问时间范围或筛选标准，'
  await page.locator('.rd-text span').filter({ hasText: quote }).first().selectText()
  await page.locator('.rd-selection').getByText('用于文稿').click()
  await button(page, '插入段落与引用').click()
  const cite = page.locator('.manuscript .cite')
  const initial = await cite.innerText()
  await version(page)
  await nav(page, '文献库')
  await button(page, '编辑文献信息').click()
  const metadata = dialog(page, '编辑文献信息')
  await metadata.getByLabel('标题').fill('校对后题名')
  await button(metadata, '保存').click()
  await button(page, '编辑文献信息').click()
  await button(page, '从项目移除').click()
  await button(page, '确认移除').click()
  await nav(page, '写作')
  const view = await original(page)
  await expect(view).toContainText('原文已移除')
  await expect(view.locator('.v-citation .quote')).toContainText(quote)
  await expect(view.locator('.change-new')).toContainText('校对后题名')
  await view.locator('.v-original .cite').click()
  await button(page, '恢复并定位').click()
  await expect(number).toHaveValue('7')
  await nav(page, '写作')
  await original(page)
  await expect(view).not.toContainText('原文已移除')
  await button(page, '恢复为副本').click()
  await expect(cite).toHaveText(initial)
  const refresh = await updates(page)
  await expect(refresh).toContainText('当前 · 校对后题名')
  await expect(button(refresh, '确认更新')).toBeDisabled()
  await refresh.getByRole('checkbox').check()
  await button(refresh, '确认更新 1 项').click()
  await expect(cite).toContainText('校对后题名')
  await button(page, '撤销依据更新').click()
  await expect(cite).toHaveText(initial)
  await button(page, '重做编辑').click()
  await expect(cite).toContainText('校对后题名')
  await original(page)
  await expect(view).toContainText('更新依据前')
  await expect(view.locator('.v-original .cite')).toHaveText(initial)
})

// Simulate a historical workspace in which an experiment has changed since a snapshot.
// Today's editor locks linked runs, so this case cannot be created through normal editing.
async function simulateOlderWorkspace(page: Page) {
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('vell-local')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction('state', 'readwrite')
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
          const store = tx.objectStore('state')
          const state = store.get('workspace')
          state.onsuccess = () => {
            const record = state.result
            const data = JSON.parse(record.data) as Workspace
            const p = data.projects.find((p) => p.id === data.active)!
            p.runs[0].result = 'acc=91%'
            p.runs[0].name = '新实验名'
            store.put({ ...record, data: JSON.stringify(data) }, 'workspace')
          }
        }
      }),
  )
  await page.reload()
}

test('实验原记录和现值可对照，恢复后仍保留旧值，切换前可查看影响和撤销', async ({ page }) => {
  await page.goto('/')
  await nav(page, '实验')
  await button(page, '记录实验').click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('实验名称').fill('基线')
  await modal.getByLabel('参数').fill('private-config')
  await modal.getByLabel('结果').fill('acc=81%')
  await button(page, '保存记录').click()
  await button(page, '基线 · 用于文稿').click()
  await button(page, '插入段落').click()
  await version(page)
  await simulateOlderWorkspace(page)
  const view = await original(page)
  const historic = view.locator('.v-run')
  await historic.locator('summary').click()
  await expect(historic).toContainText('版本记录 · acc=81%')
  await expect(historic).toContainText('当前记录 · 新实验名 · 已记录 · acc=91%')
  await expect(view).not.toContainText('private-config')
  await button(page, '恢复为副本').click()
  const restored = page.locator('.manuscript .v-run')
  await restored.locator('summary').click()
  await expect(restored).toContainText('版本记录 · acc=81%')
  const refresh = await updates(page)
  await expect(refresh).toContainText('第 1 段')
  await expect(refresh).toContainText('当前 · 新实验名 · acc=91%')
  await refresh.getByRole('checkbox').check()
  await button(refresh, '确认更新 1 项').click()
  await expect(page.locator('.manuscript .cite')).toContainText('实验 · 新实验名')
  await expect(page.getByLabel('段落正文')).toHaveValue(/81%/)
  await button(page, '撤销依据更新').click()
  await expect(restored).toContainText('版本实验 · 基线')
  await button(page, '重做编辑').click()
  await expect(page.locator('.manuscript .cite')).toContainText('实验 · 新实验名')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await original(page)
  await expect(view.locator('.v-run')).toContainText('版本记录 · acc=81%')
})
