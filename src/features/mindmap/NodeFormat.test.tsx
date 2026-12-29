// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { NodeFormat } from './NodeFormat'
import { paintFormat, validFormat, type NodeFormatting } from './format'

it('accepts only known, bounded formatting values from a project', () => {
  expect(
    validFormat({ shape: 'pill', fill: 'none', borderWidth: 3, color: '#123aEF', fontWeight: 600 }),
  ).toBe(true)
  for (const bad of [
    null,
    [],
    'bold',
    { shape: 'constructor' },
    { fill: 'url(https://example.invalid)' },
    { color: '#abc' },
    { font: 'system-ui' },
    { width: 900 },
    { width: 126.5 },
    { fontSize: 0 },
    { fontWeight: '700' },
    { borderWidth: -1 },
    { italic: 1 },
    { align: 'start' },
    { transform: 'rotate(30deg)' },
    { style: {} },
    { color: undefined },
  ])
    expect(validFormat(bad)).toBe(false)
})

it('replaces overrides without touching the live theme, selection, or source text', () => {
  const topic = document.createElement('div')
  topic.className = 'me-tpc selected'
  topic.style.backgroundColor = 'navy'
  topic.textContent = 'Vell'
  paintFormat(topic, {
    shape: 'rounded',
    fill: '#fffdee',
    fontSize: 20,
    italic: true,
    strike: true,
    underline: true,
    transform: 'uppercase',
    border: 'dashed',
    borderColor: '#222244',
    borderWidth: 3,
    width: 223,
  })
  const property = (key: string) => topic.style.getPropertyValue('--mm-node-' + key)
  expect(property('decoration')).toBe('underline line-through')
  expect(property('width')).toBe('223px')
  expect(property('border')).toBe('3px dashed #222244')
  expect(property('color')).toBe('#121621')
  paintFormat(topic, { fill: '#000000' })
  expect(property('color')).toBe('#ffffff')
  expect(property('border')).toBe('')
  expect(property('width')).toBe('')
  paintFormat(topic, undefined)
  expect(topic.dataset.mmFormat).toBeUndefined()
  expect(topic.getAttribute('style')).not.toContain('--mm-node-')
  expect(topic.style.backgroundColor).toBe('navy')
  expect(topic.className).toBe('me-tpc selected')
  expect(topic.textContent).toBe('Vell')
})

let root: ReturnType<typeof createRoot> | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

async function panel() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  const render = (format?: NodeFormatting) =>
    root!.render(<NodeFormat node={{ id: 'root', topic: 'Vell', format }} onChange={changed} />)
  const changed = vi.fn(render)
  await act(async () => render())
  const field = (label: string) => host.querySelector<HTMLInputElement>('[aria-label="' + label + '"]')!
  const click = (label: string) => act(async () => field(label).click())
  return { changed, field, click }
}

it('applies cumulative edits and removes the last override on reset', async () => {
  const { changed, click } = await panel()
  await click('胶囊')
  await click('无填充')
  await click('居中对齐')
  await click('加粗')
  await click('加粗')
  expect(changed).toHaveBeenLastCalledWith({ shape: 'pill', fill: 'none', align: 'center' })
  await click('重置节点样式')
  expect(changed).toHaveBeenLastCalledWith(undefined)
})

it('returns to adaptive width and theme colours without retaining stale fields', async () => {
  const { changed, field, click } = await panel()
  const choose = (label: string, value: string) =>
    act(async () => {
      const select = field(label)
      select.value = value
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
  await choose('节点宽度', 'fixed')
  await choose('边框样式', 'none')
  await click('边框色 #355eb8')
  expect(changed).toHaveBeenLastCalledWith({ width: 180, border: 'solid', borderColor: '#355eb8' })
  await choose('边框样式', '')
  expect(changed).toHaveBeenLastCalledWith({ width: 180 })
  await choose('节点宽度', 'auto')
  expect(changed).toHaveBeenLastCalledWith(undefined)
})

it('commits only the final native colour and accepts or cancels numeric edits', async () => {
  const { changed, field } = await panel()
  const input = field('自定义填充')
  input.value = '#445566'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  expect(changed).not.toHaveBeenCalled()
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(changed).toHaveBeenCalledTimes(1)
  const number = field('字号')
  number.focus()
  number.value = '24'
  number.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(changed).toHaveBeenCalledTimes(1)
  number.focus()
  number.value = '100'
  await act(async () => number.blur())
  expect(changed).toHaveBeenLastCalledWith({ fill: '#445566', fontSize: 72 })
})
