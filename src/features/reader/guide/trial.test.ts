// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { Trial } from './Trial'
import { knownOperation, runTrial, samples } from './trialOps'

it('十种算子的示例可逐格追溯到输入或注意力权重', () => {
  const expected = {
    embedding: [
      [0, 1],
      [1, -1],
      [1, 0],
    ],
    add: [
      [1.1, 2.2, 3.3],
      [2.9, 1.3, 2.2],
    ],
    concat: [
      [1, 2, 5],
      [3, 4, 6],
    ],
    linear: [
      [2, 3.1],
      [0.5, -0.9],
    ],
    attention: [
      [1.20333628, 1],
      [1, 0.79666372],
    ],
    gate: [
      [0.7, 1.7],
      [2.4, 0.3],
    ],
    mean_pool: [[1, 2, 5 / 3]],
    layer_norm: [
      [-1.2247357, 0, 1.2247357],
      [-1.2247357, 1.2247357, 0],
    ],
    relu: [
      [0, 2, 0],
      [3, 0, 1],
    ],
    softmax: [
      [0.09003057, 0.24472847, 0.66524096],
      [0.09003057, 0.66524096, 0.24472847],
    ],
  }
  expect(Object.keys(samples).sort()).toEqual(Object.keys(expected).sort())
  for (const op of Object.keys(samples)) {
    if (!knownOperation(op)) throw Error(op)
    const { fields, output } = runTrial(op)
    const ids = fields.flatMap(({ cells }) => cells.flat().map((cell) => cell.id))
    if (output?.P) ids.push(...output.P.flat().map((cell) => cell.id))
    expect(output?.Y.length).toBe(expected[op].length)
    output!.Y.forEach((row, i) => {
      expect(row.length).toBe(expected[op][i].length)
      row.forEach((cell, j) => {
        expect(cell.value, op + cell.id).toBeCloseTo(expected[op][i][j], 6)
        expect(cell.derivation).toContain(cell.id)
        expect(cell.sources.length).toBeGreaterThan(0)
        expect(ids).toEqual(expect.arrayContaining(cell.sources))
      })
    })
  }
})

it('注意力可分别核对权重分布、对应输入行和输出通道', () => {
  const { P, Y } = runTrial('attention', { 'Q[1,0]': '10000' }).output!
  for (const row of P!) expect(row.reduce((total, cell) => total + cell.value, 0)).toBeCloseTo(1)
  const weight = P![1][1]
  expect(weight.sources).toContain('Q[1,0]')
  expect(weight.sources).not.toContain('Q[0,0]')
  expect(weight.sources.filter((id) => id.startsWith('K'))).toHaveLength(6)
  expect(weight.derivation).toContain('softmax')
  expect(Y[0][1].sources).toEqual(['P[0,0]', 'P[0,1]', 'P[0,2]', 'V[0,1]', 'V[1,1]', 'V[2,1]'])
})

it('门控可按元素设置，归一化可处理常数行，试算不改动示例', () => {
  const edits = { 'g[0,0]': '1', 'g[0,1]': '0' }
  expect(runTrial('gate', edits, true).output?.Y[0].map((cell) => cell.value)).toEqual([1, 1])
  expect(runTrial('gate', edits).output?.Y[0].map((cell) => cell.value)).toEqual([1, 2])
  expect(runTrial('gate').output?.Y[0][0].value).toBe(0.7)
  const constant = runTrial('layer_norm', { 'X[0,0]': '2', 'X[0,2]': '2' })
  expect(constant.output?.Y[0].map((cell) => cell.value)).toEqual([0, 0, 0])
})

it('仅允许受支持的算子和有效数字，错误时清空输出', () => {
  for (const key of ['other', 'constructor', '__proto__', 'bad()']) expect(knownOperation(key)).toBe(false)
  for (const value of ['', '-', 'NaN', 'Infinity', '1e300', '0x2', '2 + 2', 'Math.exp(2)']) {
    const trial = runTrial('linear', { 'X[0,1]': value })
    expect(trial.error).toBeTruthy()
    expect(trial.fields[0].cells[0][1].invalid).toBe(true)
    expect(trial.output).toBeUndefined()
  }
  expect(runTrial('gate', { 'g[1,0]': '1.2' }, true).error).toContain('门控')
  expect(runTrial('embedding', { 'ids[0,2]': '0.5' }).error).toContain('整数')
  expect(runTrial('embedding', { 'ids[0,1]': '3' }).output).toBeUndefined()
})

it('手选算子、编辑、选取输出、记入旁注和恢复示例保持一致', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const onRecord = vi.fn()
  const button = (name: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!
  try {
    await act(async () => root.render(createElement(Trial, { operation: 'other', onRecord })))
    const select = host.querySelector('select')!
    expect(select.value).toBe('')
    await act(async () => {
      select.value = 'add'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const input = host.querySelector<HTMLInputElement>('input[aria-label="A[1,0]"]')!
    const edit = (text: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    await edit('4')
    await act(async () => button('Y[1,0] = 3.9').click())
    expect(input.dataset.source).toBe('true')
    await act(async () => button('记入旁注').click())
    expect(onRecord).toHaveBeenCalledWith(
      expect.stringMatching(/示例试算.*逐项相加[\s\S]*Y\[1,0\] = 4 \+ \(-0.1\) ≈ 3.9/),
    )
    await edit('')
    expect(button('记入旁注').disabled).toBe(true)
    expect(host.querySelector('[aria-pressed]')).toBeNull()
    await act(async () => button('恢复示例').click())
    expect(input.value).toBe('3')
    expect(button('Y[0,0] = 1.1').getAttribute('aria-pressed')).toBe('true')
    await act(async () => root.render(createElement(Trial, { operation: 'attention' })))
    expect(host.querySelector('select')?.value).toBe('attention')
    expect(button('记入旁注')).toBeNull()
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
