import { useState, useEffect } from 'react'

export function useOperation() {
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [copied, mark] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => mark(false), 1600)
    return () => window.clearTimeout(t)
  }, [copied])
  async function run(work: () => Promise<unknown>) {
    if (busy) return
    wait(true)
    fail('')
    try {
      await work()
    } catch (e) {
      fail(e instanceof Error ? e.message : typeof e === 'string' ? e : '操作未完成')
    } finally {
      wait(false)
    }
  }
  function copy(value: string) {
    return run(async () => {
      try {
        await navigator.clipboard.writeText(value)
        mark(true)
      } catch {
        throw Error('请选中文字复制')
      }
    })
  }
  return { busy, error, run, copy, copied }
}
