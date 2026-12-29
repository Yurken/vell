import { test, expect, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { createProject } from '../src/shared/model'
import { drop } from './dropFile'
import { projectArchive } from './projectArchive'
import { blankPaper } from './blankPaper'
import { button, project } from './assistantFixture'

function file(tag: string, name = tag + '.pdf') {
  const buffer = blankPaper(tag)
  return { name, mimeType: 'application/pdf', buffer }
}
const hash = (tag: string) => createHash('sha256').update(blankPaper(tag)).digest('hex')
async function prepare(p: Page, local: string[] = []) {
  await p.goto('/')
  await expect(p.getByText('开始写作')).toBeVisible()
  for (const t of local) {
    await p
      .locator('input[accept*="pdf" i]')
      .first()
      .setInputFiles(file(t, '本机备注-' + t + '.pdf'))
    await expect(p.locator('.rd-page canvas').first()).toBeVisible()
    await expect.poll(async () => (await project(p)).papers.some((p) => p.id === hash(t))).toBeTruthy()
  }
  const source = createProject('外部文稿')
  source.view = 'write'
  source.tabs.push('write')
  const d = source.drafts[0]
  d.title = '手稿'
  const [a, b] = ['alpha', 'bravo'].map((tag) => ({ paperId: hash(tag), page: 1, quote: '' }))
  d.blocks = [
    { id: 'first', text: '保留这段文字', source: a, extraSources: [b] },
    { id: 'second', text: '再次引用第一篇', source: a },
  ]
  d.frozenPapers = [a, b].map(({ paperId }, i) => ({
    id: paperId,
    title: '冻结论文' + (i + 1),
    year: '2024',
    authors: '作者',
    doi: '',
  }))
  await drop(p, '稿件.vell', projectArchive(source).bytes)
  await button(p, '确认恢复为副本').click()
  await expect(p.getByLabel('段落正文').first()).toHaveValue('保留这段文字')
}
const cites = (p: Page) => p.locator('.paragraph .cite')
const recover = (p: Page) => p.getByRole('dialog', { name: '补入原件' })
const missing = (p: Page) => cites(p).filter({ hasText: '补入原件' })
async function bibliography(p: Page) {
  await button(p, '写作工具').click()
  await button(p, '书目').click()
}
async function localFile(p: Page, id: string, tag: string) {
  await p.evaluate(
    ([id, encoded]) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('vell-local')
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction('papers', 'readwrite')
          tx.objectStore('papers').put(
            Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0)),
            id,
          )
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
          db.close()
        }
        req.onerror = () => reject(req.error)
      }),
    [id, blankPaper(tag).toString('base64')],
  )
}

test('同名不同版不能补入，改名同一文件恢复所有关联，保留另一篇缺件和稿件位置', async ({ page: p }) => {
  await prepare(p)
  const before = await project(p)
  await expect(missing(p)).toHaveCount(3)
  await cites(p).last().click()
  await expect(recover(p)).toContainText('冻结论文1')
  await button(p, '取消').click()
  await expect(missing(p)).toHaveCount(3)
  await cites(p).first().click()
  const input = recover(p).getByLabel('选择引用原件')
  await input.setInputFiles(file('bravo', '冻结论文1.pdf'))
  await expect(recover(p).getByRole('alert')).toContainText('校验失败')
  expect((await project(p)).papers).toEqual([])
  await input.setInputFiles(file('alpha', '任意名字.pdf'))
  await expect(recover(p)).toHaveCount(0)
  await expect(missing(p)).toHaveCount(1)
  await expect(missing(p)).toContainText('冻结论文2')
  const saved = await project(p)
  expect(saved.drafts[0].blocks).toEqual(before.drafts[0].blocks)
  expect(saved.drafts[0].frozenPapers).toEqual(before.drafts[0].frozenPapers)
  expect(saved.papers).toHaveLength(1)
  expect(saved.papers[0]).toMatchObject({ title: '冻结论文1', id: hash('alpha'), authors: '作者' })
  await p.reload()
  await expect(missing(p)).toHaveCount(1)
  await cites(p).last().click()
  await expect(p.locator('.rd-page canvas').first()).toBeVisible()
})

test('书目一次补齐本机已有文件，遇到损坏不部分写入，可重试，补回时不带另一项目的文件名和笔记', async ({
  page: p,
}) => {
  await prepare(p, ['alpha', 'bravo'])
  await localFile(p, hash('bravo'), 'alpha')
  await bibliography(p)
  await button(p, '从本机补入 2 份原件').click()
  const modal = recover(p)
  await expect(modal).toContainText('我的研究')
  await button(p, '补入 2 份原件').click()
  await expect(modal.getByRole('alert')).toContainText('校验失败')
  expect((await project(p)).papers).toHaveLength(0)
  await localFile(p, hash('bravo'), 'bravo')
  await button(p, '补入 2 份原件').click()
  await expect(modal).toHaveCount(0)
  await expect(p.getByRole('dialog', { name: '写作工具' })).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(missing(p)).toHaveCount(0)
  const saved = await project(p)
  expect(saved.papers.map((f) => f.title)).toEqual(['冻结论文1', '冻结论文2'])
  expect(JSON.stringify(saved)).not.toContain('本机备注')
  await p.reload()
  await expect(cites(p)).toHaveCount(3)
  await expect(missing(p)).toHaveCount(0)
})

test('只按本机同一文件匹配，取消不带入，确认不切换当前文稿', async ({ page: p }) => {
  await prepare(p, ['bravo'])
  await cites(p).first().click()
  await expect(button(p, '从本机补入')).toHaveCount(0)
  await p.keyboard.press('Escape')
  await cites(p).nth(1).click()
  await expect(button(p, '从本机补入')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(missing(p)).toHaveCount(3)
  await cites(p).nth(1).click()
  await button(p, '从本机补入').click()
  await expect(missing(p)).toHaveCount(2)
  expect((await project(p)).view).toBe('write')
  expect((await project(p)).papers[0].title).toBe('冻结论文2')
})

test('证据图和未记录日期的时间线保留引用题名，补回原件后筛选不跳走也不制造原句', async ({ page: p }) => {
  await prepare(p, ['alpha'])
  await p.locator('#left .nav').filter({ hasText: '证据关系' }).first().click()
  const list = p.locator('.relation-list')
  const body = p.locator('.relation-body')
  await expect(list).toContainText('冻结论文2')
  await list.getByRole('button', { name: /冻结论文1/ }).click()
  await expect(body).not.toContainText('冻结论文2')
  await button(p, '时间线').click()
  await expect(body).toContainText('时间未记录')
  await expect(body).toContainText('冻结论文1')
  await button(p, '关系图').click()
  const first = body.locator('.cite').first()
  await expect(first).toContainText('补入原件')
  await first.click()
  await button(p, '从本机补入').click()
  await expect(first).toContainText('冻结论文1')
  await expect(first).not.toContainText('补入原件')
  await expect(body).not.toContainText('冻结论文2')
  await expect(body).toContainText('页码引用')
  await expect(body.getByRole('button', { name: /核对引用/ })).toHaveCount(0)
  await first.click()
  await expect(p.locator('.rd-page canvas').first()).toBeVisible()
})
