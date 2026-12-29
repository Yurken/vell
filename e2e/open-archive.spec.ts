import { expect, test, type Page } from '@playwright/test'
import { createProject, type Workspace } from '../src/shared/model'
import { projectArchive } from './projectArchive'
import { fire, setupShortcut } from './shortcutHost'
import { button } from './assistantFixture'
import { drop } from './dropFile'

function fixture(title: string) {
  const p = createProject(title)
  p.tabs.push('write')
  p.view = 'write'
  const d = p.drafts[0]
  d.frozenPapers = []
  d.title = title
  d.blocks[0].text = '正文 · ' + title
  return p
}
const one = '/Users/research/完整稿.vell'
const two = 'C:\\资料\\同名稿.VELL'
const three = '/Users/research/审阅重开.vell'
const preview = (p: Page) => p.getByRole('dialog', { name: '导入文稿', exact: true })
const events = (p: Page) => p.evaluate(() => JSON.parse(sessionStorage.getItem('events') ?? '[]') as string[])
async function desktop(page: Page, initial: string[]) {
  const opens = [one, two, three].map((path, index) => {
    const project = fixture(['完整稿', '同名稿', '审阅重开'][index])
    const { raw, token } = projectArchive(project)
    return { path, raw, token }
  })
  await page.addInitScript(
    ({ opens, initial }) => {
      const queue = [...initial]
      window.addEventListener('queue-file', (e) => queue.push((e as CustomEvent<string>).detail))
      window.addEventListener(
        'test-workspace-start',
        () => {
          type Args = {
            path?: string
            token?: string
            revision?: number
            dropId?: string
            data?: string
            projectIndices?: number[]
          }
          const ipc = (
            window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: Args) => Promise<unknown> } }
          ).__TAURI_INTERNALS__
          const original = ipc.invoke.bind(ipc)
          const record: string[] = []
          const log = (value: string) => {
            record.push(value)
            sessionStorage.setItem('events', JSON.stringify(record))
          }
          let ticket = '',
            previewId = ''
          ipc.invoke = async (cmd, args) => {
            if (cmd === 'take_pending_backup') {
              ticket = queue.shift() ?? ''
              return ticket || null
            }
            if (cmd === 'preview_backup') {
              if (!args.path || args.path !== ticket || !args.dropId) throw Error('原件未授权')
              ticket = ''
              previewId = args.dropId
              log('preview:' + args.path)
              return opens.find((o) => o.path === args.path)!.raw
            }
            if (cmd === 'revoke_backup_preview') {
              if (args.dropId === previewId) {
                log('revoke')
                previewId = ''
              }
              return
            }
            if (cmd === 'restore_backup') {
              const item = opens.find((o) => o.path === args.path)
              if (
                !item ||
                args.dropId !== previewId ||
                item.token !== args.token ||
                args.projectIndices?.join() !== '0'
              )
                throw Error('来源已失效')
              log('restore:' + args.path)
              sessionStorage.setItem('restored', args.data!)
              return args.revision! + 1
            }
            return original(cmd, args)
          }
        },
        { once: true },
      )
    },
    { opens, initial },
  )
  await setupShortcut(page)
}
async function opened(p: Page, path: string) {
  await p.evaluate((value) => window.dispatchEvent(new CustomEvent('queue-file', { detail: value })), path)
  await fire(p, 'vell-open-archive', '/untrusted.vell')
}

test('启动时和使用中收到的单稿依次预览，取消撤销授权，选择已有项目后才写入', async ({ page: p }) => {
  await desktop(p, [one])
  await expect(preview(p)).toContainText('完整稿')
  await opened(p, two)
  await fire(p, 'vell-open-archive')
  await expect(preview(p)).toContainText('完整稿')
  expect(await events(p)).toEqual(['preview:' + one])
  await p.keyboard.press('Escape')
  await expect(preview(p)).toContainText('同名稿')
  expect(await events(p)).toEqual(['preview:' + one, 'revoke', 'preview:' + two])
  await preview(p).getByLabel('导入到').selectOption({ index: 1 })
  await button(p, '导入为新文稿').click()
  await expect(p.getByLabel('段落正文')).toHaveValue('正文 · 同名稿')
  const saved = await p.evaluate(() => JSON.parse(sessionStorage.getItem('restored')!) as Workspace)
  expect(saved.projects).toHaveLength(1)
  expect(saved.projects[0].drafts).toHaveLength(2)
  expect(saved.projects[0].name).toBe('我的研究')
  expect((await events(p)).filter((v) => v.startsWith('restore:'))).toEqual(['restore:' + two])
})

test('系统打开不能打断未保存的编辑，不信任事件参数，原位取消不写入', async ({ page: p }) => {
  await desktop(p, [])
  await p.getByText('开始写作').click()
  await p.getByLabel('段落正文').fill('工作中的原稿')
  await button(p, '写作工具').click()
  await button(p, '便签').click()
  await p.getByLabel('文稿便签').fill('会后检查')
  await opened(p, three)
  await expect(p.getByLabel('文稿便签')).toHaveValue('会后检查')
  expect(await events(p)).toEqual([])
  await p.keyboard.press('Escape')
  await expect(preview(p)).toContainText('审阅重开')
  await p.keyboard.press('Escape')
  await expect(p.getByLabel('段落正文')).toHaveValue('工作中的原稿')
  await expect.poll(() => events(p)).toEqual(['preview:' + three, 'revoke'])
})

test('普通项目即使带文稿标识也不能直接合入现有项目', async ({ page: p }) => {
  const source = fixture('普通备份')
  source.question = '还有项目研究问题'
  const archive = projectArchive(source, 'manuscript')
  await p.goto('/')
  await expect(p.getByText('开始写作')).toBeVisible()
  await drop(p, '普通.vell', archive.bytes)
  const restore = p.getByRole('dialog', { name: '恢复预览', exact: true })
  await expect(restore).toContainText('普通备份')
  await expect(restore.getByLabel('导入到')).toHaveCount(0)
  await expect(button(p, '确认恢复为副本')).toBeEnabled()
})
