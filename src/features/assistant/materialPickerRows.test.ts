import { expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import { analysisRequest } from '../experiments/comparisonData'
import { activeResult, nextResult } from '../../shared/resultNavigation'
import { compose, materialConflicts, projectMaterials, toggleMaterial, type Material } from './shared'
import { filterPicker, memoryPickerRows, pickerOptions, pickerRows, type PickerRow } from './materialPickerRows'
import { readMaterial } from './taskMaterials'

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

it('记忆匹配与搜索保留项目中的序号，筛选和自动预估都不会改变手动授权', () => {
  const a = { id: 'a', updated: 5, text: '手动规范' }
  const b = { id: 'b', updated: 6, text: '先写结论', scope: 'write', recall: 'always' } as const
  const c = { id: 'c', updated: 7, text: '保留缩写', recall: 'relevant' } as const
  const items = [a, b, c]
  const matches = [c, b]
  const all = memoryPickerRows(items, [], '', matches, false)
  expect(all.map((row) => row.rank)).toEqual([undefined, 1, 0])
  expect(all.every((row) => !row.checked)).toBe(true)
  const selected = [all[0].item, all[1].item]
  const matching = memoryPickerRows(items, selected, '', matches, true)
  expect(matching.map((row) => [row.label, row.checked])).toEqual([
    ['项目记忆 · 3', false],
    ['项目记忆 · 2', true],
  ])
  expect(memoryPickerRows(items, selected, '写作', matches, true)[0].toggle).toBe(selected[1])
  expect(memoryPickerRows(items, selected, '手动规范', matches, true)).toHaveLength(0)
  expect(memoryPickerRows(items, selected, '手动规范', [], false)[0].checked).toBe(true)
  expect(items.map((row) => row.id)).toEqual(['a', 'b', 'c'])
})

it('可按单个触发短语搜索并手动勾选，短语和筛选词不会附到发送的正文', () => {
  const entry = {
    id: 'b',
    updated: 3,
    recall: 'relevant' as const,
    text: '批量大小设为 16。',
    triggers: ['每批样本数', 'Mini-batch size'],
  }
  const items = [{ id: 'a', text: '另一条记忆', updated: 1 }, entry]
  const results = memoryPickerRows(items, [], ' ＭＩＮＩ–batch ', [], false)
  expect(results).toHaveLength(1)
  const [row] = results
  expect(row).toMatchObject({ label: '项目记忆 · 2', checked: false, rank: undefined })
  expect(row.toggle).not.toHaveProperty('triggers')
  const selected = toggleMaterial([], row.toggle)
  const { result } = readMaterial(selected, { id: 'M1' })
  expect(result).toMatchObject({ kind: 'memory', text: entry.text })
  expect(JSON.stringify([result, compose('核对', selected)])).not.toMatch(/每批|batch|ＭＩＮＩ/i)
  expect(memoryPickerRows(items, [row.toggle], '样本', [entry], true)[0].checked).toBe(true)
  expect(memoryPickerRows(items, [row.toggle], '样本', [], true)).toHaveLength(0)
  expect(memoryPickerRows(items, [], '批量大小', [], false)).toHaveLength(1)
  expect(memoryPickerRows(items, [], '样本数Mini', [], false)).toHaveLength(0)
})
