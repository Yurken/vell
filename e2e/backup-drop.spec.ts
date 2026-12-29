import { test, expect, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { createProject } from '../src/shared/model'
import { button } from './assistantFixture'
import { drop } from './dropFile'
import { setupShortcut } from './shortcutHost'

const preview = (p: Page) => p.getByRole('dialog', { name: '恢复预览', exact: true })
const body = (p: Page) => p.getByLabel('段落正文', { exact: true })
const project = (p: Page) => p.locator('#left .proj')
const confirm = (p: Page) => button(p, '确认恢复为副本')
function fixture() {
  const source = createProject('合作者')
  source.drafts[0].blocks[0].text = '独立稿件'
  source.view = 'write'
  source.tabs.push('write')
  const raw = JSON.stringify({
    version: 1,
    active: source.id,
    projects: [source],
    files: [],
    created: Date.now(),
  })
  const length = Buffer.alloc(4)
  length.writeUInt32LE(Buffer.byteLength(raw))
  const digest = createHash('sha256').update(raw).digest()
  return {
    raw,
    token: digest.toString('hex'),
    bytes: Buffer.concat([Buffer.from('VELL01\n'), length, digest, Buffer.from(raw)]),
  }
}

test('空白工作区拖入大写 .VELL 只预览，确认后增加独立项目并恢复编辑位置', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('开始写作')).toBeVisible()
  await drop(page, '研究.VELL', fixture().bytes)
  await expect(preview(page)).toContainText('合作者')
  await expect(project(page)).toHaveText('我的研究')
  await confirm(page).click()
  await expect(project(page)).toHaveText('合作者')
  await expect(body(page)).toHaveValue('独立稿件')
  await body(page).fill('合作者补充内容')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(body(page)).toHaveValue('合作者补充内容')
  await project(page).click()
  await expect(page.getByRole('dialog', { name: '项目', exact: true })).toContainText('我的研究')
})

test('混拖整批拒绝，冒名、损坏及取消不覆盖原稿，预览中不再接收新文件', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await body(page).fill('保留当前编辑')
  const { bytes } = fixture()
  await drop(page, '稿件.vell', bytes, true)
  await expect(page.locator('.toast')).toContainText('其他文件请逐个拖入')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const invalid of ['%PDF-1.7', bytes.subarray(0, bytes.length - 1)]) {
    await drop(page, '文件.vell', invalid)
    const failure = page.getByRole('dialog', { name: '备份与恢复', exact: true })
    await expect(failure.getByRole('alert')).toContainText('校验失败')
    await expect(confirm(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(body(page)).toHaveValue('保留当前编辑')
  }
  await drop(page, '文稿.vell', bytes)
  await expect(preview(page)).toBeVisible()
  await drop(page, '无关文件.md', '不应导入')
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(preview(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(body(page)).toHaveValue('保留当前编辑')
  await expect(project(page)).toHaveText('我的研究')
  await project(page).click()
  await expect(page.getByRole('dialog', { name: '项目', exact: true })).not.toContainText('合作者')
})

test('桌面拖入只调用一次原生预览，确认时核对文件指纹，写入失败可重试', async ({ page }) => {
  const { raw, token } = fixture()
  const path = '/documents/合作记录.vell'
  await setupShortcut(page)
  await page.getByText('开始写作').click()
  await body(page).fill('原工作区')
  await page.evaluate(
    ({ raw, token, path }) => {
      type Args = {
        path?: string
        dropId?: string
        token?: string
        revision?: number
        projectIndices?: number[]
      }
      const ipc = (
        window as unknown as {
          __TAURI_INTERNALS__: { invoke: (cmd: string, args: Args) => Promise<unknown> }
        }
      ).__TAURI_INTERNALS__
      const original = ipc.invoke.bind(ipc)
      const commands: string[] = []
      ipc.invoke = async (cmd, args) => {
        if (!['preview_backup', 'restore_backup', 'read_drop_file', 'plugin:dialog|open'].includes(cmd))
          return original(cmd, args)
        commands.push(cmd)
        sessionStorage.setItem('calls', JSON.stringify(commands))
        if (!args.dropId || args.path !== path) throw Error('非拖入文件')
        if (cmd === 'preview_backup') {
          sessionStorage.setItem('preview-id', args.dropId)
          return raw
        }
        if (sessionStorage.getItem('preview-id') !== args.dropId) throw Error('预览已失效')
        if (cmd !== 'restore_backup' || args.token !== token || args.projectIndices?.join() !== '0')
          throw Error('恢复范围错误')
        if (commands.length === 2) throw Error('恢复失败，请检查存储权限和可用空间。')
        return args.revision! + 1
      }
      window.dispatchEvent(
        new CustomEvent('test-desktop', {
          detail: { event: 'tauri://drag-drop', payload: { paths: [path], position: { x: 0, y: 0 } } },
        }),
      )
    },
    { raw, token, path },
  )
  const calls = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('calls') ?? '[]'))
  await expect(preview(page)).toContainText('合作者')
  expect(await calls()).toEqual(['preview_backup'])
  await confirm(page).click()
  await expect(preview(page).getByRole('alert')).toContainText('恢复失败')
  await expect(body(page)).toHaveValue('原工作区')
  await confirm(page).click()
  await expect(project(page)).toHaveText('合作者')
  await expect(body(page)).toHaveValue('独立稿件')
  expect(await calls()).toEqual(['preview_backup', 'restore_backup', 'restore_backup'])
})
