import type { KeyboardEvent } from 'react'
import { expect, it, vi } from 'vitest'
import { activeResult, nextResult, resultKeyDown } from './resultNavigation'

const rows = ['blocked', 'a', 'unavailable', 'b'].map((id) => ({ id }))
const key = (row: (typeof rows)[number]) => row.id
const disabled = (row: (typeof rows)[number]) => row.id.length > 1

it('首次上下键从可用项两端开始，绕过禁用项，按原键而非旧位置移动', () => {
  expect(nextResult(rows, undefined, 1, key, disabled)).toBe(rows[1])
  expect(nextResult(rows, undefined, -1, key, disabled)).toBe(rows[3])
  expect(nextResult(rows, 'a', 1, key, disabled)).toBe(rows[3])
  expect(nextResult(rows, 'b', 1, key, disabled)).toBe(rows[1])
  expect(nextResult(rows, 'a', -1, key, disabled)).toBe(rows[3])
  expect(nextResult(rows, 'removed', -1, key, disabled)).toBe(rows[3])
  expect(nextResult(rows, 'a', 1, key, () => true)).toBeUndefined()
  expect(nextResult([], undefined, 1, key, disabled)).toBeUndefined()
})

it('回车只对新检索默认打开第一项，原选项失效或被禁用时不代选', () => {
  expect(activeResult(rows, undefined, key, disabled)).toBe(rows[1])
  expect(activeResult(rows.slice().reverse(), 'a', key, disabled)).toBe(rows[1])
  expect(activeResult(rows, 'blocked', key, disabled)).toBeUndefined()
  expect(activeResult(rows, 'removed', key, disabled)).toBeUndefined()
  expect(activeResult(rows, undefined, key, () => true)).toBeUndefined()
})

it('保留输入法和组合键，方向键能连续移动，长按回车只执行一次', () => {
  const move = vi.fn()
  const visit = vi.fn()
  const preventDefault = vi.fn()
  function press(name: string, props = {}) {
    const event = {
      key: name,
      nativeEvent: {},
      preventDefault,
      ...props,
    } as unknown as KeyboardEvent<HTMLInputElement>
    resultKeyDown(event, rows, 'a', key, move, visit, disabled)
  }
  for (const props of [
    { nativeEvent: { isComposing: true } },
    { keyCode: 229 },
    { altKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { metaKey: true },
    { defaultPrevented: true },
  ]) {
    press('Enter', props)
    press('ArrowDown', props)
  }
  press('Tab')
  expect(preventDefault).not.toHaveBeenCalled()
  press('ArrowDown', { repeat: true })
  press('Enter')
  press('Enter', { repeat: true })
  expect(move).toHaveBeenCalledExactlyOnceWith(rows[3], 3)
  expect(visit).toHaveBeenCalledExactlyOnceWith(rows[1])
})
