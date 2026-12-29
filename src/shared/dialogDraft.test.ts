import { expect, it } from 'vitest'
import { sameDraft } from './dialogDraft'

it('改回原值不再确认，空白可选字段与未填写等价', () => {
  const initial = { title: '对照', sources: [{ paperId: 'a', page: 2, quote: '正文' }] }
  expect(sameDraft(initial, { ...structuredClone(initial), seed: '' })).toBe(true)
  expect(sameDraft({ seed: undefined }, { seed: '' })).toBe(true)
  expect(sameDraft(initial, { ...initial, title: '对照 ' })).toBe(false)
  expect(sameDraft(initial, { ...initial, sources: [{ ...initial.sources[0], page: 4 }] })).toBe(false)
  expect(sameDraft(initial, { ...initial, sources: [] })).toBe(false)
  expect(sameDraft({ checked: false }, {})).toBe(false)
  expect(sameDraft({ value: 0 }, { value: '' })).toBe(false)
})
