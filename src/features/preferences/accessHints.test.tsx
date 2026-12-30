// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { emptyWorkspace } from '../../shared/model'
import { BackupDialog } from '../backup/BackupDialog'
import { McpSettings } from '../mcp/McpSettings'
import { SelectMenu } from '../../shared/SelectMenu'

let host: HTMLElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.body.appendChild(document.createElement('main'))
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function description(control: Element) {
  const id = control.getAttribute('aria-describedby')
  const hint = id && document.getElementById(id)
  if (!hint) throw Error('缺少操作提示')
  expect(hint.closest('details')).toBeNull()
  return hint.textContent
}

test('切换 MCP 读写权限时同步更新权限和私有记录说明', () => {
  act(() => {
    root.render(
      <>
        <SelectMenu />
        <McpSettings workspace={emptyWorkspace()} />
      </>,
    )
  })
  const access = host.querySelector<HTMLSelectElement>('[aria-label="访问权限"]')!
  const records = host.querySelector<HTMLInputElement>('input[type=checkbox]')!
  expect(description(access)).toContain('读取')
  expect(records.hasAttribute('aria-describedby')).toBe(false)
  act(() => {
    for (const key of ['ArrowDown', 'Enter']) {
      access.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    }
  })
  expect(access.value).toBe('write')
  expect(description(access)).toContain('立即保存')
  expect(description(records)).toContain('Git 和 Codex')
  expect(records.checked).toBe(false)
  act(() => {
    access.value = 'read'
    access.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(description(access)).not.toContain('立即保存')
  expect(records.hasAttribute('aria-describedby')).toBe(false)
})

test('展开或收起备份范围不隐藏加密提示，本地备份和上传均关联该提示', () => {
  vi.stubGlobal('isTauri', true)
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  act(() => root.render(<BackupDialog onClose={vi.fn()} />))
  const controls = (text: string) =>
    Array.from(host.querySelectorAll('button, summary, label')).find((el) => el.textContent === text)!
  const summary = controls('备份范围') as HTMLElement
  const details = summary.closest('details')!
  expect(details.open).toBe(false)
  const save = controls('创建备份')
  expect(description(save)).toContain('未加密')
  act(() => summary.click())
  expect(details.open).toBe(true)
  expect(details.textContent).toContain('代码快照')
  act(() => summary.click())
  expect(details.open).toBe(false)
  act(() => controls('本次使用 WebDAV').querySelector('input')!.click())
  expect(description(controls('上传备份…'))).toBe(description(save))
})
