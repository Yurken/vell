import { useCallback, useEffect, useRef, useState } from 'react'
import type { PackageReport } from './checkPackage'
import type { CheckEvent } from './packageWorker'
import { maxZip, tooLarge } from './packageFormat'

type CheckState = { name: string; progress?: string; error?: string; report?: PackageReport }

export async function verifyPackage(file: File, signal: AbortSignal, progress?: (text: string) => void) {
  signal.throwIfAborted()
  if (!/\.zip$/iu.test(file.name)) throw Error('请选择 ZIP 资料包。')
  if (file.size > maxZip) throw Error(tooLarge)
  progress?.('正在读取文件清单…')
  const worker = new Worker(new URL('./packageWorker.ts', import.meta.url), { type: 'module' })
  let timer: number | undefined
  let cancel: () => void
  try {
    return await new Promise<PackageReport>((resolve, reject) => {
      cancel = () => reject(signal.reason)
      signal.addEventListener('abort', cancel, { once: true })
      timer = window.setTimeout(() => reject(Error('核对超时，已停止读取。')), 60000)
      worker.onmessage = ({ data }: MessageEvent<CheckEvent>) => {
        if ('done' in data) progress?.('正在核对 ' + data.done + ' / ' + data.total)
        else if ('report' in data) resolve(data.report)
        else reject(Error(data.error))
      }
      worker.onerror = () => reject(Error('无法完成核对，请检查资料包后重试。'))
      worker.postMessage(file)
    })
  } finally {
    worker.terminate()
    window.clearTimeout(timer)
    signal.removeEventListener('abort', cancel!)
  }
}

export function usePackageCheck() {
  const [result, setResult] = useState<CheckState>()
  const current = useRef<AbortController | null>(null)
  const stop = useCallback(() => {
    current.current?.abort()
    current.current = null
  }, [])
  useEffect(() => stop, [stop])

  async function select(file?: File) {
    if (!file) return
    stop()
    const name = file.name
    const controller = new AbortController()
    current.current = controller
    try {
      const report = await verifyPackage(file, controller.signal, (progress) => setResult({ name, progress }))
      if (!controller.signal.aborted) setResult({ name, report })
    } catch (e) {
      if (!controller.signal.aborted)
        setResult({
          name,
          error:
            e instanceof Error && !(e instanceof DOMException) ? e.message : '当前环境无法启动离线核对。',
        })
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
