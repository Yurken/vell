// @vitest-environment jsdom
import { act } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SelectMenu } from './SelectMenu'
import { ToolbarIcon } from './ToolbarButton'

let frame: HTMLIFrameElement
let root: ReturnType<typeof createRoot>
let owner: Document

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot(document.createElement('div'))
  // An iframe provides a separate DOM realm, just like a same-origin window.
  frame = document.body.appendChild(document.createElement('iframe'))
  owner = frame.contentDocument!
  Object.defineProperty(owner.defaultView!, 'innerWidth', { value: 240 })
})

afterEach(() => {
  act(() => root.unmount())
  frame.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('子窗口下拉菜单在本窗口定位，保留分组、键盘和鼠标选择', () => {
  const change = vi.fn()
  const view = owner.defaultView!
  act(() => {
    root.render(
      <>
        <SelectMenu />
        <SelectMenu owner={owner} />
        {createPortal(
          <select onChange={change}>
            <option>默认</option>
            <optgroup label="已停用" disabled>
              <option>旧模型</option>
            </optgroup>
            <option>新模型</option>
          </select>,
          owner.body,
        )}
      </>,
    )
  })
  const field = owner.querySelector('select')!
  field.getBoundingClientRect = () => new DOMRect(0, 0, 300, 20)
  act(() => field.click())
  const menu = owner.querySelector<HTMLElement>('[role=listbox]')!
  expect(document.querySelector('[role=listbox]')).toBeNull()
  expect(menu.style.minWidth).toBe('224px')
  expect(menu.querySelector('.select-group')?.textContent).toBe('已停用')
  expect(owner.activeElement).toBe(field)
  act(() => {
    for (const key of ['ArrowDown', 'Enter'])
      field.dispatchEvent(new view.KeyboardEvent('keydown', { key, bubbles: true }))
  })
  expect(field.value).toBe('新模型')
  act(() => field.click())
  act(() => owner.querySelector<HTMLElement>('[role=option] span')!.click())
  expect(field.value).toBe('默认')
  expect(change).toHaveBeenCalledTimes(2)
  act(() => field.click())
  act(() => {
    window.dispatchEvent(new Event('vell-cover'))
  })
  expect(owner.querySelector('[role=listbox]')).toBeNull()
  expect(field.hasAttribute('aria-expanded')).toBe(false)
})

test.each(['分离', '停靠'])('%s后原有下拉框能在目标窗口重新打开，旧菜单自动关闭', async (action) => {
  const [from, to] = action === '分离' ? [document, owner] : [owner, document]
  const panel = from.body.appendChild(from.createElement('div'))
  try {
    act(() => {
      root.render(
        <>
          <SelectMenu />
          <SelectMenu owner={owner} />
          {createPortal(
            <select>
              <option>甲</option>
              <option>乙</option>
            </select>,
            panel,
          )}
        </>,
      )
    })
    const field = panel.querySelector('select')!
    act(() => field.click())
    expect(from.querySelector('[role=listbox]')).toBeTruthy()
    await act(async () => { to.body.append(panel) })
    expect(from.querySelector('[role=listbox]')).toBeNull()
    act(() => field.click())
    act(() => to.querySelectorAll<HTMLElement>('[role=option]')[1].click())
    expect(field.value).toBe('乙')
  } finally {
    panel.remove()
  }
})

test('提示置于子窗口当前弹窗，按子窗口宽度定位并响应缩放', () => {
  vi.useFakeTimers()
  const view = owner.defaultView!
  act(() => {
    root.render(
      createPortal(
        <dialog open>
          <ToolbarIcon label="返回" />
        </dialog>,
        owner.body,
      ),
    )
  })
  const button = owner.querySelector('button')!
  button.getBoundingClientRect = () => new DOMRect(220, 0, 40, 20)
  act(() => {
    button.dispatchEvent(new view.MouseEvent('pointerover', { bubbles: true }))
  })
  act(() => {
    vi.advanceTimersByTime(500)
  })
  expect(document.querySelector('[role=tooltip]')).toBeNull()
  expect(owner.querySelector<HTMLElement>('dialog [role=tooltip]')?.style.left).toBe('232px')
  act(() => {
    view.dispatchEvent(new view.Event('resize'))
  })
  expect(owner.querySelector('[role=tooltip]')).toBeNull()
})
