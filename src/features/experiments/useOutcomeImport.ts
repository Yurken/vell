import { useEffect, useRef, useState } from 'react'
import { outcomeLimit, parseOutcome, outcomePatch, type OutcomeTable } from './outcomeTable'

export function useOutcomeImport() {
  const [text, setText] = useState('')
  const [table, preview] = useState<OutcomeTable>()
  const [rowIndex, select] = useState(-1)
  const [indices, check] = useState<number[]>([])
  const [problem, error] = useState('')
  const [reading, busy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  function choose(index: number) {
    select(index)
    check([])
  }
  function toggle(index: number) {
    check((items) => (items.includes(index) ? items.filter((v) => v !== index) : [...items, index]))
  }
  function paste(value: string) {
    setText(value)
    error('')
  }
  async function load(file?: File) {
    const ticket = ++request.current
    try {
      busy(true)
      error('')
      if (file && !/\.(csv|tsv)$/i.test(file.name)) throw new Error('请选择 CSV 或 TSV 文件。')
      if (file && file.size > outcomeLimit) throw new Error('结果表超过 2 MiB，请截取需要的记录。')
      const value = file ? await file.text() : text
      if (ticket !== request.current) return
      const table = parseOutcome(value, file?.name)
      preview(table)
      choose(table.rows.length === 1 && !table.rows[0].issue ? 0 : -1)
    } catch (reason) {
      if (ticket === request.current) error(reason instanceof Error ? reason.message : '无法读取结果表。')
    } finally {
      if (ticket === request.current) busy(false)
    }
  }
  function back() {
    preview(undefined)
    choose(-1)
  }
  const row = table?.rows[rowIndex]
  const patch = outcomePatch(row, indices)
  const draft = { text, source: table?.source, rowIndex, indices }
  return {
    text,
    table,
    problem,
    reading,
    input,
    rowIndex,
    row,
    indices,
    patch,
    draft,
    paste,
    choose,
    toggle,
    load,
    back,
  }
}
