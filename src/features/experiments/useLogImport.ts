import { useEffect, useRef, useState } from 'react'
import type { CodeFile } from '../../shared/model'
import { parseRunSheet, type RunInput, type RunSheet } from './shared'

type ReadProblem = { file: File | CodeFile; codeSnapshotId?: string; message: string }
export function useLogImport() {
  const fileInput = useRef<HTMLInputElement>(null)
  const active = useRef(0)
  const [reading, setReading] = useState(false)
  const [problem, setProblem] = useState<ReadProblem>()
  const [paste, setPaste] = useState(false)
  const [sheet, setSheet] = useState<RunSheet>()
  const [record, setRecord] = useState<RunInput>()
  useEffect(
    () => () => {
      active.current++
    },
    [],
  )

  async function openLog(file: File | CodeFile, codeSnapshotId?: string) {
    const id = ++active.current
    try {
      setReading(true)
      setProblem(undefined)
      if ('size' in file && file.size > 2 * 1024 * 1024)
        throw new Error('文件超过 2 MiB，请截取需要的日志或分批导入。')
      const filename = 'path' in file ? file.path.split('/').at(-1)! : file.name
      if (!/\.(txt|log|csv|tsv)$/i.test(filename)) throw new Error('请选择 TXT、LOG、CSV 或 TSV 文件。')
      const text = typeof file.text === 'string' ? file.text : await file.text()
      if (id !== active.current) return
      if (!text.trim()) throw new Error('文件为空。')
      if (text.includes('\0') || text.includes('\uFFFD')) throw new Error('请将日志另存为 UTF-8 文本后重试。')
      if (/\.(csv|tsv)$/i.test(filename))
        setSheet({ ...parseRunSheet(filename, text, 'review'), codeSnapshotId })
      else
        setRecord({
          name: filename.replace(/\.[^.]+$/, ''),
          log: text,
          config: '',
          result: '',
          codeSnapshotId,
        })
    } catch (error) {
      if (id === active.current)
        setProblem({
          file,
          codeSnapshotId,
          message: error instanceof Error ? error.message : '日志读取失败。',
        })
    } finally {
      if (id === active.current) setReading(false)
    }
  }

  return {
    fileInput,
    reading,
    record,
    sheet,
    setRecord,
    setSheet,
    openLog,
    problem,
    paste,
    setPaste,
    closeProblem: () => setProblem(undefined),
    retryRead: () => {
      if (problem) void openLog(problem.file, problem.codeSnapshotId)
    },
    preview: (next: RunSheet) => {
      setPaste(false)
      setSheet(next)
    },
  }
}
