import { expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import { analysisRequest } from '../experiments/comparisonData'
import { activeResult, nextResult } from '../../shared/resultNavigation'
import { compose, materialConflicts, projectMaterials, toggleMaterial, type Material } from './shared'
import { filterPicker, pickerOptions, pickerRows, type PickerRow } from './materialPickerRows'

const key = (row: PickerRow) => row.item.id
const disabled = (row: PickerRow) => row.disabled
function fixture() {
  const p = createProject('研究')
  p.runs = ['41', '43']
    .map((seed, i) => ({
      id: 'run' + i,
      name: '复测',
      created: i,
      seed,
      result: '误差 0%',
      config: '重复 5 次',
      log: '不可检索的日志',
    }))
    .reverse()
  function rows(pending: Material[]) {
    const items = projectMaterials(p)
    return pickerRows(pickerOptions(items, p.runs), pending, materialConflicts(p, pending, items))
  }
  return { p, rows }
}

it('重复实验支持名称、序号与全角字符，保留原标签和正文，排除运行日志', () => {
  const { p } = fixture()
  const items = projectMaterials(p)
  const before = structuredClone(items)
  const options = pickerOptions(items, p.runs)
  for (const term of ['第 2 次', '第２次', '复测 第 2 次', '复测 · 第 2 次 · 种子 43']) {
    const matches = filterPicker(options, term)
    expect(matches).toHaveLength(1)
    expect(matches[0].item.originRunId).toBe('run1')
  }
  expect(filterPicker(options, '误差 0%')).toHaveLength(2)
  expect(filterPicker(options, '不可检索的日志')).toEqual([])
  expect(items).toEqual(before)
  expect(compose('核对', items)).not.toMatch(/第 2 次|run1|不可检索的日志/)
})

it('同一条分析预填可以取消，不要扩大结果授权、替换原对象或追加重复材料', () => {
  const { p, rows } = fixture()
  const prior = { ...analysisRequest([p.runs[0]]).materials[0], id: 'temporary' }
  const result = { id: 'limited', runId: p.runs[0].id, label: '实验结果 · 复测', text: p.runs[0].result }
  const [chosen, other] = rows([prior, result])
  expect(chosen.checked).toBe(true)
  expect(chosen.toggle).toBe(prior)
  expect(other.checked).toBe(false)
  const retained = toggleMaterial([prior, result], chosen.toggle)
  expect(retained).toEqual([result])
  expect(rows(retained)[0].checked).toBe(false)
  expect(compose('核对', retained)).not.toContain('重复 5 次')
})

it('预填分析过期时回车不能替换原材料，也不能跳到同名项，移除后可明确选用', () => {
  const { p, rows } = fixture()
  const grant = { ...analysisRequest([p.runs[0]]).materials[0], id: 'temporary' }
  p.runs = p.runs.map((run, i) => (i ? run : { ...run, result: '误差 3%' }))
  const stale = rows([grant])
  expect(stale[0]).toMatchObject({ checked: false, stale: true, disabled: true })
  expect(activeResult(stale, key(stale[0]), key, disabled)).toBeUndefined()
  expect(nextResult(stale, key(stale[0]), 1, key, disabled)).toBe(stale[1])
  expect(rows([])[0].disabled).toBe(false)
  expect(grant.text).not.toContain('误差 3%')
})

it('按稳定标识恢复定位，不因重排移动到另一项，资料删除时拒绝默认切换', () => {
  const { p, rows } = fixture()
  const current = key(rows([])[1])
  p.notes = [{ id: 'note', text: '新的资料', modified: 1 }]
  expect(activeResult(rows([]), current, key)?.item.originRunId).toBe('run0')
  p.runs = p.runs.slice(0, 1)
  expect(activeResult(rows([]), current, key)).toBeUndefined()
})

it('重新勾选改过的笔记只刷新对应快照，其他条目保留且反复切换不重复', () => {
  const { p, rows } = fixture()
  p.notes = [{ id: 'note', text: '上一稿', modified: 1 }]
  const selected = projectMaterials(p)
  p.notes[0].text = '第二稿'
  const [changed] = rows(selected)
  expect(changed).toMatchObject({ checked: false, disabled: false, stale: true })
  const confirmed = toggleMaterial(selected, changed.toggle)
  expect(confirmed).toHaveLength(selected.length)
  expect(confirmed[0].text).toBe('第二稿')
  expect(confirmed[1]).toBe(selected[1])
  expect(selected[0].text).toBe('上一稿')
  expect(toggleMaterial(confirmed, rows(confirmed)[0].toggle)).toEqual(selected.slice(1))
})
