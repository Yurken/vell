import { useEffect, useRef, useState } from 'react'
import { parseRunSheet, type RunInput, type RunSheet } from './shared'

export function useLogImport(notify: (text: string) => void) {
  const fileInput = useRef<HTMLInputElement>(null)
  const active = useRef(0)
  const [reading, setReading] = useState(false)
  const [sheet, setSheet] = useState<RunSheet>()
  const [record, setRecord] = useState<RunInput>()
  useEffect(
    () => () => {
      active.current++
    },
    [],
  )

  async function openLog(file: File) {
    const id = ++active.current
    try {
      setReading(true)
      if (file.size > 2 * 1024 * 1024) throw new Error('文件超过 2 MiB，请截取需要的日志或分批导入。')
      if (!/\.(txt|log|csv|tsv)$/i.test(file.name)) throw new Error('请选择 TXT、LOG、CSV 或 TSV 文件。')
      const text = await file.text()
      if (id !== active.current) return
      if (!text.trim()) throw new Error('文件为空。')
      if (text.includes('\0') || text.includes('\uFFFD')) throw new Error('请将日志另存为 UTF-8 文本后重试。')
      if (/\.(csv|tsv)$/i.test(file.name)) setSheet(parseRunSheet(file.name, text))
      else setRecord({ name: file.name.replace(/\.[^.]+$/, ''), log: text, config: '', result: '' })
    } catch (error) {
      if (id === active.current) notify(error instanceof Error ? error.message : '日志读取失败。')
    } finally {
      if (id === active.current) setReading(false)
    }
  }

  return { fileInput, reading, record, sheet, setRecord, setSheet, openLog }
}
