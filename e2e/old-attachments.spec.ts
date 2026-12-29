import { openSkill } from './openSkill'
import { test, expect, type Page } from '@playwright/test'
import { mockLegacyAttachments } from './legacyAttachmentMock'
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const nav = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()
test('试迁移单独授权实验附件，导出问题清单，确认后从旧实验图继续写作', async ({ page: p }) => {
  await p.goto('/')
  await mockLegacyAttachments(p, (row) => ({
    experiment_records: [{ id: 'base', title: '测试回合', notes: '不应输出日志', result: '原指标' }],
    experiment_attachments: [
      row,
      { ...row, id: 'copy' },
      { id: 'bad', experiment_id: 'base', label: '缺失文件', attachmentIssue: 'missing' },
    ],
  }))
  await openSkill(p, '备份与恢复')
  await btn(p, '选择小妍数据库').click()
  await expect(p.getByRole('dialog')).toContainText('3 份实验附件留在旧库')
  await btn(p, '返回').click()
  await p.getByLabel(/experiment_attachments/).check()
  await btn(p, '选择小妍数据库').click()
  await p.getByText('实验附件 · 可导入 1 / 3').click()
  await p.getByLabel('只看未导入项').check()
  await expect(p.getByRole('dialog')).toContainText('缺失文件')
  await expect(p.getByRole('dialog')).toContainText('与同一实验的附件重复')
  await btn(p, '导出核对清单').click()
  const report = await p.evaluate(() => sessionStorage.getItem('rehearsal'))
  expect(report).toContain('文件缺失或不可读')
  expect(report).not.toMatch(/不应输出日志|synthetic.db|原指标/)
  await btn(p, '确认导入副本').click()
  await expect(p.locator('#left .proj')).toContainText('试迁移')
  await p.reload()
  await nav(p, '实验')
  await btn(p, '测试回合').click()
  await btn(p, '插图入稿 损失曲线.png').click()
  await btn(p, '插入图片').click()
  await expect(p.locator('.manuscript img')).toBeVisible()
  await expect(p.getByLabel('段落正文')).toHaveValue('损失曲线')
})
