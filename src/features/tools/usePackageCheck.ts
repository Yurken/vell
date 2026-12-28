import { useCallback, useEffect, useRef, useState } from 'react'
import type { PackageReport } from './checkPackage'
import type { CheckEvent } from './packageWorker'
import { maxZip, tooLarge } from './packageFormat'

type CheckState = { name: string; progress?: string; error?: string; report?: PackageReport }

export function usePackageCheck() {
  const [result, setResult] = useState<CheckState>()
  const current = useRef<Worker | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const stop = useCallback(() => {
    current.current?.terminate()
    current.current = null
    window.clearTimeout(timer.current)
  }, [])
  useEffect(() => stop, [stop])

  function select(file?: File) {
    if (!file) return
    stop()
    const name = file.name
    if (!/\.zip$/iu.test(name)) return setResult({ name, error: '请选择 ZIP 资料包。' })
    if (file.size > maxZip) return setResult({ name, error: tooLarge })
    setResult({ name, progress: '正在读取文件清单…' })
    try {
      const worker = new Worker(new URL('./packageWorker.ts', import.meta.url), { type: 'module' })
      current.current = worker
      const finish = (result: CheckState) => {
        if (current.current !== worker) return
        stop()
        setResult(result)
      }
      timer.current = window.setTimeout(() => finish({ name, error: '核对超时，已停止读取。' }), 60_000)
      worker.onmessage = ({ data }: MessageEvent<CheckEvent>) => {
        if (current.current !== worker) return
        if ('done' in data) setResult({ name, progress: '正在核对 ' + data.done + ' / ' + data.total })
        else finish({ name, ...data })
      }
      worker.onerror = () => finish({ name, error: '无法完成核对，请检查资料包后重试。' })
      worker.postMessage(file)
    } catch {
      stop()
      setResult({ name, error: '当前环境无法启动离线核对。' })
    }
  }

  return {
    result,
    select,
    cancel: () => {
      stop()
      setResult(undefined)
    },
  }
}
